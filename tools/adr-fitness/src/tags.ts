import { readFileSync } from "node:fs";
import fg from "fast-glob";
import ts from "typescript";
import { comparePath, relativePosix } from "./paths.js";
import type { ProjectConfig } from "./types.js";

/**
 * Property names on a test callee that still count as a real test.
 * `only` and `each` count. `skip` and `todo` do not.
 */
export const COUNTING_MODIFIER = {
  ONLY: "only",
  EACH: "each",
} as const;

const COUNTING_MODIFIERS = new Set<string>(Object.values(COUNTING_MODIFIER));

/**
 * Prefix that disables a test function, as in `xit` and `xtest`.
 */
export const SKIPPED_TEST_PREFIX = "x";

const NODE_MODULES_GLOB = "**/node_modules/**";

const TEXT_ENCODING = "utf8";

const TSX_SUFFIX = ".tsx";

const TITLE_ARGUMENT = 0;

/** Bracketed claim id in a test title. Group 1 is the text inside the brackets. */
const CLAIM_TAG = /\[([^\]]+)\]/g;

const CLAIM_TAG_ID_GROUP = 1;

/** Digits, a dot, then a positive integer. `[001.0]` does not match. */
const CLAIM_ID = /^\d+\.[1-9]\d*$/;

type CalleeInfo = {
  readonly name: string;
  readonly modifiers: readonly string[];
};

function globTestFiles(cfg: ProjectConfig): string[] {
  if (cfg.testGlobs.length === 0) return [];
  return fg
    .sync([...cfg.testGlobs], {
      cwd: cfg.root,
      absolute: true,
      dot: false,
      ignore: [NODE_MODULES_GLOB],
    })
    .sort((a, b) => comparePath(relativePosix(cfg.root, a), relativePosix(cfg.root, b)));
}

function calleeName(expr: ts.Expression): CalleeInfo | undefined {
  const modifiers: string[] = [];
  let current: ts.Expression = expr;
  while (true) {
    if (ts.isCallExpression(current)) {
      current = current.expression;
      continue;
    }
    if (ts.isPropertyAccessExpression(current)) {
      modifiers.push(current.name.text);
      current = current.expression;
      continue;
    }
    if (ts.isIdentifier(current)) {
      return { name: current.text, modifiers };
    }
    return undefined;
  }
}

function isCountingCall(info: CalleeInfo, testFunctions: ReadonlySet<string>): boolean {
  if (
    info.name.startsWith(SKIPPED_TEST_PREFIX) &&
    testFunctions.has(info.name.slice(SKIPPED_TEST_PREFIX.length))
  ) {
    return false;
  }
  if (!testFunctions.has(info.name)) return false;
  return info.modifiers.every((modifier) => COUNTING_MODIFIERS.has(modifier));
}

function firstStringArg(call: ts.CallExpression): string | undefined {
  const first = call.arguments[TITLE_ARGUMENT];
  if (first === undefined) return undefined;
  if (ts.isStringLiteral(first) || ts.isNoSubstitutionTemplateLiteral(first)) {
    return first.text;
  }
  return undefined;
}

function hasFunctionArg(call: ts.CallExpression): boolean {
  return call.arguments.some(
    (arg) => ts.isFunctionExpression(arg) || ts.isArrowFunction(arg),
  );
}

function claimIdsIn(title: string): string[] {
  return [...title.matchAll(CLAIM_TAG)].flatMap((match) => {
    const id = match[CLAIM_TAG_ID_GROUP];
    return id !== undefined && CLAIM_ID.test(id) ? [id] : [];
  });
}

function claimIdsOfCall(call: ts.CallExpression, testFunctions: ReadonlySet<string>): readonly string[] {
  const info = calleeName(call.expression);
  const title = firstStringArg(call);
  if (info === undefined || title === undefined || !hasFunctionArg(call) || !isCountingCall(info, testFunctions)) {
    return [];
  }
  return claimIdsIn(title);
}

function recordClaimFile(filesByClaim: Map<string, string[]>, id: string, relPath: string): void {
  const files = filesByClaim.get(id);
  if (files === undefined) {
    filesByClaim.set(id, [relPath]);
    return;
  }
  if (!files.includes(relPath)) files.push(relPath);
}

function collectFromFile(
  absPath: string,
  relPath: string,
  testFunctions: ReadonlySet<string>,
  filesByClaim: Map<string, string[]>,
): void {
  const text = readFileSync(absPath, TEXT_ENCODING);
  const kind = relPath.endsWith(TSX_SUFFIX) ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const source = ts.createSourceFile(relPath, text, ts.ScriptTarget.Latest, true, kind);

  function visit(node: ts.Node): void {
    if (ts.isCallExpression(node)) {
      for (const id of claimIdsOfCall(node, testFunctions)) {
        recordClaimFile(filesByClaim, id, relPath);
      }
    }
    ts.forEachChild(node, visit);
  }

  visit(source);
}

/**
 * Maps each claim id found in counting test titles to the test files that tag it.
 * A call counts when its callee is one of `testFunctions`, every property is `only` or `each`, the first argument is a string, and some argument is a function.
 *
 * @param cfg - Project configuration. `testGlobs` selects files and `testFunctions` selects callees.
 * @returns Claim ids mapped to project-relative paths, each list sorted by path.
 */
export function collectClaimTags(
  cfg: ProjectConfig,
): { readonly tags: ReadonlyMap<string, readonly string[]> } {
  const testFunctions = new Set(cfg.testFunctions);
  const filesByClaim = new Map<string, string[]>();
  for (const absPath of globTestFiles(cfg)) {
    const relPath = relativePosix(cfg.root, absPath);
    collectFromFile(absPath, relPath, testFunctions, filesByClaim);
  }
  const tags = new Map<string, readonly string[]>();
  for (const id of [...filesByClaim.keys()].sort(comparePath)) {
    const files = filesByClaim.get(id) ?? [];
    tags.set(id, Object.freeze([...files].sort(comparePath)));
  }
  return { tags };
}
