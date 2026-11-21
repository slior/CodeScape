import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { resolveCheckClosure, type ClosureResult } from "./check-resolve.js";
import { relativePosix } from "./paths.js";

function tree(files: Record<string, string>): {
  readonly root: string;
  readonly checksDir: string;
  readonly abs: (rel: string) => string;
} {
  const root = mkdtempSync(join(tmpdir(), "adr-closure-"));
  for (const [rel, text] of Object.entries(files)) {
    const abs = join(root, rel);
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, text);
  }
  return {
    root,
    checksDir: join(root, "checks"),
    abs: (rel) => join(root, rel),
  };
}

function rels(checksDir: string, files: readonly string[]): string[] {
  return files.map((file) => relativePosix(checksDir, file));
}

function expectFail(result: ClosureResult): asserts result is Extract<ClosureResult, { ok: false }> {
  expect(result.ok).toBe(false);
  if (result.ok) throw new Error("expected failure");
}

describe("resolveCheckClosure", () => {
  it("puts the check file first and then unique deps", () => {
    const { checksDir, abs } = tree({
      "checks/001.ts": `import type { Query } from "adr-fitness";\nimport { n } from "./helper.js";\nimport { n as again } from "./helper.js";\nexport function check(_q: Query) { return again; }\n`,
      "checks/helper.ts": `export const n = 1;\n`,
    });
    const result = resolveCheckClosure(checksDir, abs("checks/001.ts"));
    expect(result).toEqual({
      ok: true,
      files: [abs("checks/001.ts"), abs("checks/helper.ts")],
    });
  });

  it("resolves ./helper.js to helper.ts", () => {
    const { checksDir, abs } = tree({
      "checks/001.ts": `import { n } from "./helper.js";\nexport const x = n;\n`,
      "checks/helper.ts": `export const n = 1;\n`,
    });
    const result = resolveCheckClosure(checksDir, abs("checks/001.ts"));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(rels(checksDir, result.files)).toEqual(["001.ts", "helper.ts"]);
  });

  it("resolves ./helper to helper.ts", () => {
    const { checksDir, abs } = tree({
      "checks/001.ts": `import { n } from "./helper";\nexport const x = n;\n`,
      "checks/helper.ts": `export const n = 1;\n`,
    });
    const result = resolveCheckClosure(checksDir, abs("checks/001.ts"));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(rels(checksDir, result.files)).toEqual(["001.ts", "helper.ts"]);
  });

  it("resolves ./dir to dir/index.ts", () => {
    const { checksDir, abs } = tree({
      "checks/001.ts": `import { n } from "./dir";\nexport const x = n;\n`,
      "checks/dir/index.ts": `export const n = 1;\n`,
    });
    const result = resolveCheckClosure(checksDir, abs("checks/001.ts"));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(rels(checksDir, result.files)).toEqual(["001.ts", "dir/index.ts"]);
  });

  it("resolves import \".\" to index.ts inside checksDir", () => {
    const { checksDir, abs } = tree({
      "checks/001.ts": `import { n } from ".";\nexport const x = n;\n`,
      "checks/index.ts": `export const n = 1;\n`,
    });
    const result = resolveCheckClosure(checksDir, abs("checks/001.ts"));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(rels(checksDir, result.files)).toEqual(["001.ts", "index.ts"]);
  });

  it("resolves import \"..\" to a parent index inside checksDir", () => {
    const { checksDir, abs } = tree({
      "checks/sub/001.ts": `import { n } from "..";\nexport const x = n;\n`,
      "checks/index.ts": `export const n = 1;\n`,
    });
    const result = resolveCheckClosure(checksDir, abs("checks/sub/001.ts"));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(rels(checksDir, result.files)).toEqual(["sub/001.ts", "index.ts"]);
  });

  it("resolves ./helper.ts to helper.ts", () => {
    const { checksDir, abs } = tree({
      "checks/001.ts": `import { n } from "./helper.ts";\nexport const x = n;\n`,
      "checks/helper.ts": `export const n = 1;\n`,
    });
    const result = resolveCheckClosure(checksDir, abs("checks/001.ts"));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(rels(checksDir, result.files)).toEqual(["001.ts", "helper.ts"]);
  });

  it("follows a transitive helper and a cycle without duplicating files", () => {
    const { checksDir, abs } = tree({
      "checks/001.ts": `import { b } from "./b.js";\nexport const a = b;\n`,
      "checks/b.ts": `import { c } from "./c.js";\nexport const b = c;\n`,
      "checks/c.ts": `import { b } from "./b.js";\nexport const c = b;\n`,
    });
    const result = resolveCheckClosure(checksDir, abs("checks/001.ts"));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.files[0]).toBe(abs("checks/001.ts"));
    expect(new Set(rels(checksDir, result.files))).toEqual(new Set(["001.ts", "b.ts", "c.ts"]));
    expect(result.files).toHaveLength(3);
  });

  it("allows adr-fitness and ignores it as a closure file", () => {
    const { checksDir, abs } = tree({
      "checks/001.ts": `import type { Query } from "adr-fitness";\nexport function check(_q: Query) { return []; }\n`,
    });
    const result = resolveCheckClosure(checksDir, abs("checks/001.ts"));
    expect(result).toEqual({ ok: true, files: [abs("checks/001.ts")] });
  });

  it("fails a Node built-in import", () => {
    const { checksDir, abs } = tree({
      "checks/001.ts": `import fs from "node:fs";\nexport const x = fs;\n`,
    });
    const result = resolveCheckClosure(checksDir, abs("checks/001.ts"));
    expectFail(result);
    expect(result.message).toMatch(/node:fs/);
    expect(result.file).toBe(abs("checks/001.ts"));
  });

  it("fails an external package import", () => {
    const { checksDir, abs } = tree({
      "checks/001.ts": `import _ from "lodash";\nexport const x = _;\n`,
    });
    const result = resolveCheckClosure(checksDir, abs("checks/001.ts"));
    expectFail(result);
    expect(result.message).toMatch(/lodash/);
    expect(result.file).toBe(abs("checks/001.ts"));
  });

  it("fails a path that resolves outside checksDir", () => {
    const { checksDir, abs } = tree({
      "checks/001.ts": `import { n } from "../outside.js";\nexport const x = n;\n`,
      "outside.ts": `export const n = 1;\n`,
    });
    const result = resolveCheckClosure(checksDir, abs("checks/001.ts"));
    expectFail(result);
    expect(result.message).toMatch(/outside/);
    expect(result.file).toBe(abs("checks/001.ts"));
  });

  it("fails a .js specifier with no matching .ts or .tsx", () => {
    const { checksDir, abs } = tree({
      "checks/001.ts": `import { n } from "./helper.js";\nexport const x = n;\n`,
      "checks/helper.js": `export const n = 1;\n`,
    });
    const result = resolveCheckClosure(checksDir, abs("checks/001.ts"));
    expectFail(result);
    expect(result.message).toMatch(/helper\.js/);
    expect(result.file).toBe(abs("checks/001.ts"));
  });
});
