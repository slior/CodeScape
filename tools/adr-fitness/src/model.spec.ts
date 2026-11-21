import {
  deepFreeze,
  IMPORT_KIND,
  IMPORT_TARGET_KIND,
  STATEMENT_KIND,
  sortModel,
  type Evidence,
  type ModelCall,
  type ModelConfig,
  type ModelExport,
  type ModelImport,
  type ModelModule,
  type ModelPackage,
  type RepoModel,
  type StatementKind,
} from "./model.js";

const at = (file: string, line: number): Evidence => ({ file, line });

function pkg(
  name: string,
  directory: string,
  line: number,
): ModelPackage {
  return {
    name,
    directory,
    dependencies: {},
    devDependencies: {},
    peerDependencies: {},
    at: at(`${directory}/package.json`, line),
  };
}

function mod(path: string, line: number): ModelModule {
  return { path, package: null, at: at(path, line) };
}

function cfg(path: string, line: number): ModelConfig {
  return { path, raw: { extends: path }, at: at(path, line) };
}

function imp(
  from: string,
  specifier: string,
  kind: ModelImport["kind"],
  line: number,
): ModelImport {
  return {
    from,
    specifier,
    target: { kind: IMPORT_TARGET_KIND.UNRESOLVED },
    kind,
    typeOnly: false,
    at: at(from, line),
  };
}

function call(module: string, callee: string, line: number): ModelCall {
  return { module, callee, at: at(module, line) };
}

function exp(module: string, name: string, from: string | null): ModelExport {
  return { module, name, from, at: at(module, 1) };
}

function shuffledModel(): RepoModel {
  return {
    packages: [
      pkg("zeta", "packages/a", 1),
      pkg("mid", "packages/b", 1),
      pkg("alpha", "packages/a", 1),
    ],
    modules: [mod("src/z.ts", 1), mod("src/a.ts", 1)],
    configs: [cfg("tsconfig.b.json", 1), cfg("tsconfig.a.json", 1)],
    imports: [
      imp("src/b.ts", "./z", IMPORT_KIND.STATIC, 1),
      imp("src/a.ts", "./z", IMPORT_KIND.STATIC, 10),
      imp("src/a.ts", "./z", IMPORT_KIND.STATIC, 2),
      imp("src/a.ts", "./a", IMPORT_KIND.STATIC, 2),
      imp("src/a.ts", "./a", IMPORT_KIND.DYNAMIC, 2),
    ],
    calls: [
      call("src/b.ts", "a", 1),
      call("src/a.ts", "z", 1),
      call("src/a.ts", "a", 3),
      call("src/a.ts", "a", 1),
    ],
    exports: [
      exp("src/b.ts", "a", null),
      exp("src/a.ts", "z", null),
      exp("src/a.ts", "a", "./x"),
    ],
    statements: new Map<string, readonly StatementKind[]>([
      ["src/z.ts", [STATEMENT_KIND.OTHER, STATEMENT_KIND.IMPORT]],
      ["src/a.ts", [STATEMENT_KIND.EXPORT, STATEMENT_KIND.DECLARATION]],
    ]),
  };
}

describe("deepFreeze", () => {
  it("throws in strict mode when a frozen array is mutated", () => {
    const frozen = deepFreeze(["a", "b"]);
    expect(Object.isFrozen(frozen)).toBe(true);
    expect(() => {
      "use strict";
      (frozen as string[])[0] = "x";
    }).toThrow(TypeError);
  });

  it("recursively freezes nested objects, arrays, and Map values", () => {
    const frozen = deepFreeze({
      packages: [] as ModelPackage[],
      modules: [] as ModelModule[],
      configs: [] as ModelConfig[],
      imports: [] as ModelImport[],
      calls: [] as ModelCall[],
      exports: [] as ModelExport[],
      statements: new Map<string, readonly StatementKind[]>([
        ["src/a.ts", [STATEMENT_KIND.IMPORT, STATEMENT_KIND.EXPORT]],
      ]),
    } satisfies RepoModel);

    expect(Object.isFrozen(frozen)).toBe(true);
    expect(Object.isFrozen(frozen.packages)).toBe(true);
    expect(Object.isFrozen(frozen.statements)).toBe(true);
    const kinds = frozen.statements.get("src/a.ts");
    expect(kinds).toEqual([STATEMENT_KIND.IMPORT, STATEMENT_KIND.EXPORT]);
    expect(Object.isFrozen(kinds)).toBe(true);
    expect(() => {
      "use strict";
      (kinds as StatementKind[]).push("other");
    }).toThrow(TypeError);
  });
});

describe("sortModel", () => {
  it("returns a stable canonical order from shuffled input", () => {
    const input = shuffledModel();
    const originalPackages = [...input.packages];
    const originalStatementOrder = [...input.statements.keys()];
    const sorted = sortModel(input);

    expect(input.packages).toEqual(originalPackages);
    expect([...input.statements.keys()]).toEqual(originalStatementOrder);

    expect(sorted.packages.map((p) => `${p.directory}:${p.name}`)).toEqual([
      "packages/a:alpha",
      "packages/a:zeta",
      "packages/b:mid",
    ]);
    expect(sorted.modules.map((m) => m.path)).toEqual(["src/a.ts", "src/z.ts"]);
    expect(sorted.configs.map((c) => c.path)).toEqual([
      "tsconfig.a.json",
      "tsconfig.b.json",
    ]);
    expect(
      sorted.imports.map((i) => `${i.from}:${i.at.line}:${i.specifier}:${i.kind}`),
    ).toEqual([
      "src/a.ts:2:./a:dynamic",
      "src/a.ts:2:./a:static",
      "src/a.ts:2:./z:static",
      "src/a.ts:10:./z:static",
      "src/b.ts:1:./z:static",
    ]);
    expect(
      sorted.calls.map((c) => `${c.module}:${c.at.line}:${c.callee}`),
    ).toEqual([
      "src/a.ts:1:a",
      "src/a.ts:1:z",
      "src/a.ts:3:a",
      "src/b.ts:1:a",
    ]);
    expect(sorted.exports.map((e) => `${e.module}:${e.name}`)).toEqual([
      "src/a.ts:a",
      "src/a.ts:z",
      "src/b.ts:a",
    ]);
    expect([...sorted.statements.keys()]).toEqual(["src/a.ts", "src/z.ts"]);
    expect(sorted.statements.get("src/z.ts")).toEqual([STATEMENT_KIND.OTHER, STATEMENT_KIND.IMPORT]);
    expect(sorted.statements.get("src/a.ts")).toEqual([STATEMENT_KIND.EXPORT, STATEMENT_KIND.DECLARATION]);
  });
});
