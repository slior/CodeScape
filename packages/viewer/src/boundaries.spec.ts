import { readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const packageDir = fileURLToPath(new URL("..", import.meta.url));
const srcDir = path.join(packageDir, "src");
const THREE = "three";

interface ModuleUse {
  /** Imports `three` in any form, type-only included. */
  readonly importsThree: boolean;
  /** Imports `three` in a form that loads it at runtime. */
  readonly runtimeImportsThree: boolean;
  /** Value-position names whose every declaration is in lib.dom.d.ts, as `line:name`. */
  readonly dom: readonly string[];
}

function isDomSymbol(symbol: ts.Symbol | undefined): boolean {
  const declarations = symbol?.declarations ?? [];
  return (
    declarations.length > 0 &&
    declarations.every((declaration) => /[\\/]lib\.dom\.d\.ts$/.test(declaration.getSourceFile().fileName))
  );
}

function isRuntimeImport(statement: ts.ImportDeclaration | ts.ExportDeclaration): boolean {
  if (ts.isExportDeclaration(statement)) return !statement.isTypeOnly;
  const clause = statement.importClause;
  if (clause === undefined) return true;
  if (clause.isTypeOnly) return false;
  if (clause.name !== undefined) return true;
  const bindings = clause.namedBindings;
  if (bindings === undefined || ts.isNamespaceImport(bindings)) return true;
  return bindings.elements.length === 0 || bindings.elements.some((element) => !element.isTypeOnly);
}

/** Reads each non-spec module under src with the viewer's own compiler options, DOM lib included. */
function viewerModuleUse(): Map<string, ModuleUse> {
  const configPath = path.join(packageDir, "tsconfig.json");
  const config = ts.getParsedCommandLineOfConfigFile(configPath, {}, { ...ts.sys, onUnRecoverableConfigFileDiagnostic: () => undefined });
  if (config === undefined) throw new Error("cannot read packages/viewer/tsconfig.json");
  const files = readdirSync(srcDir)
    .filter((name) => name.endsWith(".ts") && !name.endsWith(".spec.ts"))
    .map((name) => path.join(srcDir, name));
  const program = ts.createProgram(files, config.options);
  const checker = program.getTypeChecker();
  const uses = new Map<string, ModuleUse>();
  for (const file of files) {
    const source = program.getSourceFile(file);
    if (source === undefined) throw new Error(`missing ${file}`);
    let importsThree = false;
    let runtimeImportsThree = false;
    const dom: string[] = [];
    const visit = (node: ts.Node): void => {
      if (ts.isTypeNode(node) || ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node)) return;
      if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier !== undefined) {
        if (ts.isStringLiteral(node.moduleSpecifier) && node.moduleSpecifier.text === THREE) {
          importsThree = true;
          if (isRuntimeImport(node)) runtimeImportsThree = true;
        }
        return;
      }
      if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
        const [specifier] = node.arguments;
        if (specifier !== undefined && ts.isStringLiteral(specifier) && specifier.text === THREE) {
          importsThree = true;
          runtimeImportsThree = true;
        }
      }
      if (ts.isIdentifier(node) && isDomSymbol(checker.getSymbolAtLocation(node))) {
        dom.push(`${source.getLineAndCharacterOfPosition(node.getStart()).line + 1}:${node.text}`);
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
    uses.set(path.basename(file), { importsThree, runtimeImportsThree, dom });
  }
  return uses;
}

describe("viewer module boundaries", () => {
  it("[021.3] [021.6] only main.ts runtime-imports three and touches the DOM; scene.ts and helpers.ts never import three", () => {
    const uses = viewerModuleUse();
    expect([...uses.keys()].sort()).toEqual(expect.arrayContaining(["helpers.ts", "main.ts", "scene.ts"]));
    const main = uses.get("main.ts");
    expect(main?.runtimeImportsThree).toBe(true);
    expect(main?.dom.length).toBeGreaterThan(0);
    for (const [name, use] of uses) {
      if (name === "main.ts") continue;
      expect({ name, runtimeImportsThree: use.runtimeImportsThree, dom: use.dom }).toEqual({
        name,
        runtimeImportsThree: false,
        dom: [],
      });
    }
    for (const name of ["scene.ts", "helpers.ts"]) {
      expect({ name, importsThree: uses.get(name)?.importsThree }).toEqual({ name, importsThree: false });
    }
  });
});
