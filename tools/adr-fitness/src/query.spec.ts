import { SELECTION_EMPTY, TYPE_ONLY, createQuery, type QueryRealm } from "./query.js";
import {
  IMPORT_KIND,
  IMPORT_TARGET_KIND,
  STATEMENT_KIND,
  type Evidence,
  type ImportTarget,
  type JsonValue,
  type ModelCall,
  type ModelConfig,
  type ModelExport,
  type ModelImport,
  type ModelModule,
  type ModelPackage,
  type RepoModel,
  type StatementKind,
} from "./model.js";

const realm: QueryRealm = { Array, Object };

const at = (file: string, line = 1): Evidence => ({ file, line });

function pkg(name: string, directory: string): ModelPackage {
  const file = directory === "" ? "package.json" : `${directory}/package.json`;
  return {
    name,
    directory,
    dependencies: {},
    devDependencies: {},
    peerDependencies: {},
    at: at(file),
  };
}

function mod(path: string, packageName: string | null = null): ModelModule {
  return { path, package: packageName, at: at(path) };
}

function cfg(path: string, raw: JsonValue, compilerOptions?: ModelConfig["compilerOptions"]): ModelConfig {
  return compilerOptions === undefined
    ? { path, raw, at: at(path) }
    : { path, raw, compilerOptions, at: at(path) };
}

function imp(
  from: string,
  specifier: string,
  target: ImportTarget,
  typeOnly: boolean,
  kind: ModelImport["kind"] = IMPORT_KIND.STATIC,
  line = 1,
): ModelImport {
  return { from, specifier, target, kind, typeOnly, at: at(from, line) };
}

function call(module: string, callee: string, line = 1): ModelCall {
  return { module, callee, at: at(module, line) };
}

function exp(module: string, name: string, from: string | null = null): ModelExport {
  return { module, name, from, at: at(module) };
}

const pointerDoc: JsonValue = {
  nested: { key: 7 },
  items: ["zero", "one"],
  "slash/key": { "tilde~key": 3 },
  scalar: "text",
  nullable: null,
};

const modelMod = mod("packages/model/src/index.ts", "@sw3d/model");
const utilMod = mod("packages/model/src/util.ts", "@sw3d/model");
const mainMod = mod("packages/viewer/src/main.ts", "@sw3d/viewer");
const typesMod = mod("packages/viewer/src/types.ts", "@sw3d/viewer");
const entryMod = mod("src/entry.ts", null);

const threeRuntime = imp("packages/viewer/src/main.ts", "three", { kind: IMPORT_TARGET_KIND.EXTERNAL, name: "three" }, false, IMPORT_KIND.STATIC, 1);
const threeTypeOnly = imp("packages/viewer/src/types.ts", "three", { kind: IMPORT_TARGET_KIND.EXTERNAL, name: "three" }, true, IMPORT_KIND.STATIC, 1);
const utilImport = imp(
  "packages/model/src/index.ts",
  "./util.js",
  { kind: IMPORT_TARGET_KIND.MODULE, path: "packages/model/src/util.ts" },
  false,
);

const allKinds: readonly StatementKind[] = [
  STATEMENT_KIND.IMPORT,
  STATEMENT_KIND.REEXPORT,
  STATEMENT_KIND.EXPORT,
  STATEMENT_KIND.DECLARATION,
  STATEMENT_KIND.EXPRESSION,
  STATEMENT_KIND.OTHER,
];

function sampleModel(): RepoModel {
  return {
    packages: [pkg("@sw3d/viewer", "packages/viewer"), pkg("other", "packages/other"), pkg("@sw3d/model", "packages/model")],
    modules: [typesMod, mainMod, utilMod, modelMod, entryMod],
    configs: [
      cfg("tsconfig.b.json", { name: "b" }),
      cfg("config.json", pointerDoc),
      cfg("tsconfig.a.json", { name: "a" }),
    ],
    imports: [threeTypeOnly, utilImport, threeRuntime],
    calls: [call("packages/viewer/src/types.ts", "unused"), call("packages/viewer/src/main.ts", "JSON.stringify")],
    exports: [exp("packages/model/src/index.ts", "helper", "./util.js"), exp("packages/model/src/util.ts", "helper")],
    statements: new Map<string, readonly StatementKind[]>([
      [entryMod.path, allKinds],
      [modelMod.path, [STATEMENT_KIND.IMPORT]],
    ]),
  };
}

function run(model: RepoModel = sampleModel()) {
  return createQuery(model, realm);
}

describe("createQuery", () => {
  it("exposes exactly the Check API query members", () => {
    const { query } = run();
    expect(Object.keys(query).sort()).toEqual([
      "callsIn",
      "configValue",
      "configs",
      "exportsOf",
      "importersOf",
      "importsFrom",
      "modules",
      "packages",
      "statementsOf",
    ]);
  });

  it("reports inspected nothing when no subject selector is called", () => {
    const { inspectedSomething, selectionError } = run();
    expect(inspectedSomething()).toBe(false);
    expect(selectionError()).toBeUndefined();
  });
});

describe("subject selectors", () => {
  it("records selection matched nothing when modules match nothing", () => {
    const { query, selectionError, inspectedSomething } = run();
    expect(query.modules("no-such/**")).toEqual([]);
    expect(selectionError()).toBe(SELECTION_EMPTY);
    expect(inspectedSomething()).toBe(false);
  });

  it("records selection matched nothing when packages match nothing", () => {
    const { query, selectionError } = run();
    expect(query.packages("no-such-*")).toEqual([]);
    expect(selectionError()).toBe(SELECTION_EMPTY);
  });

  it("records selection matched nothing when configs match nothing", () => {
    const { query, selectionError } = run();
    expect(query.configs("no-such/**")).toEqual([]);
    expect(selectionError()).toBe(SELECTION_EMPTY);
  });

  it("records selection matched nothing when configValue is missing", () => {
    const { query, selectionError, inspectedSomething } = run();
    expect(query.configValue("config.json", "/nested/missing/key")).toBeUndefined();
    expect(selectionError()).toBe(SELECTION_EMPTY);
    expect(inspectedSomething()).toBe(false);
  });

  it("does not record a selection error when a subject selector uses allowEmpty", () => {
    const { query, selectionError, inspectedSomething } = run();
    expect(query.modules("no-such/**", { allowEmpty: true })).toEqual([]);
    expect(query.packages("no-such-*", { allowEmpty: true })).toEqual([]);
    expect(query.configs("no-such/**", { allowEmpty: true })).toEqual([]);
    expect(query.configValue("missing.json", "/name", { allowEmpty: true })).toBeUndefined();
    expect(selectionError()).toBeUndefined();
    expect(inspectedSomething()).toBe(false);
    expect(query.modules("**/*.ts", { allowEmpty: true }).length).toBeGreaterThan(0);
    expect(inspectedSomething()).toBe(true);
  });

  it("matches module paths with picomatch globs in canonical order", () => {
    const { query, inspectedSomething, selectionError } = run();
    expect(query.modules("packages/model/**").map((m) => m.path)).toEqual([
      "packages/model/src/index.ts",
      "packages/model/src/util.ts",
    ]);
    expect(query.modules(["packages/viewer/src/main.ts", "src/entry.ts"]).map((m) => m.path)).toEqual([
      "packages/viewer/src/main.ts",
      "src/entry.ts",
    ]);
    expect(inspectedSomething()).toBe(true);
    expect(selectionError()).toBeUndefined();
  });

  it("matches package names with picomatch including @sw3d/*", () => {
    const { query } = run();
    expect(query.packages("@sw3d/*").map((p) => p.name)).toEqual(["@sw3d/model", "@sw3d/viewer"]);
    expect(query.packages("other").map((p) => p.name)).toEqual(["other"]);
  });

  it("matches config paths with picomatch in canonical order", () => {
    const { query } = run();
    expect(query.configs("tsconfig*.json").map((c) => c.path)).toEqual(["tsconfig.a.json", "tsconfig.b.json"]);
  });

  it("keeps a selection error after a later non-empty selection", () => {
    const { query, inspectedSomething, selectionError } = run();
    query.modules("no-such/**");
    query.modules("**/*.ts");
    expect(inspectedSomething()).toBe(true);
    expect(selectionError()).toBe(SELECTION_EMPTY);
  });
});

describe("configValue JSON Pointer", () => {
  it("reads a nested key", () => {
    const { query, inspectedSomething, selectionError } = run();
    expect(query.configValue("config.json", "/nested/key")).toBe(7);
    expect(inspectedSomething()).toBe(true);
    expect(selectionError()).toBeUndefined();
  });

  it("reads an array index", () => {
    const { query } = run();
    expect(query.configValue("config.json", "/items/1")).toBe("one");
  });

  it("decodes ~1 and ~0 escapes", () => {
    const { query } = run();
    expect(query.configValue("config.json", "/slash~1key/tilde~0key")).toBe(3);
  });

  it("returns undefined when an intermediate token is missing", () => {
    const { query, selectionError } = run();
    expect(query.configValue("config.json", "/nested/missing/key")).toBeUndefined();
    expect(selectionError()).toBe(SELECTION_EMPTY);
  });

  it("returns undefined when reading through a scalar", () => {
    const { query, selectionError } = run();
    expect(query.configValue("config.json", "/scalar/length")).toBeUndefined();
    expect(selectionError()).toBe(SELECTION_EMPTY);
  });

  it("throws on an empty pointer", () => {
    const { query } = run();
    expect(() => query.configValue("config.json", "")).toThrow();
  });

  it("treats a present null as a non-empty selection", () => {
    const { query, inspectedSomething, selectionError } = run();
    expect(query.configValue("config.json", "/nullable")).toBeNull();
    expect(inspectedSomething()).toBe(true);
    expect(selectionError()).toBeUndefined();
  });
});

describe("filters", () => {
  it("does not record a selection error on an empty filter result", () => {
    const { query, selectionError, inspectedSomething } = run();
    const modules = query.modules("**/*.ts");
    expect(query.importsFrom(modules, { typeOnly: TYPE_ONLY.ONLY }).filter((i) => i.from === "src/entry.ts")).toEqual([]);
    expect(query.callsIn(modules, "noSuchCallee")).toEqual([]);
    expect(query.exportsOf([entryMod])).toEqual([]);
    expect(selectionError()).toBeUndefined();
    expect(inspectedSomething()).toBe(true);
  });

  it("reports inspected nothing when only filters run", () => {
    const model = sampleModel();
    const { query, inspectedSomething, selectionError } = run(model);
    expect(query.importsFrom(model.modules).length).toBeGreaterThan(0);
    expect(query.callsIn(model.modules, "JSON.stringify").length).toBeGreaterThan(0);
    expect(query.exportsOf(model.modules).length).toBeGreaterThan(0);
    expect(query.statementsOf(entryMod)).toEqual(allKinds);
    expect(inspectedSomething()).toBe(false);
    expect(selectionError()).toBeUndefined();
  });

  it("includes type-only imports by default", () => {
    const { query } = run();
    const imports = query.importsFrom([mainMod, typesMod]);
    expect(imports.map((i) => i.typeOnly)).toEqual([false, true]);
    expect(query.importersOf({ kind: IMPORT_TARGET_KIND.EXTERNAL, name: "three" }).map((i) => i.typeOnly)).toEqual([false, true]);
  });

  it("excludes type-only imports when typeOnly is exclude", () => {
    const { query } = run();
    expect(query.importsFrom([mainMod, typesMod], { typeOnly: TYPE_ONLY.EXCLUDE }).map((i) => i.from)).toEqual([
      "packages/viewer/src/main.ts",
    ]);
    expect(query.importersOf({ kind: IMPORT_TARGET_KIND.EXTERNAL, name: "three" }, { typeOnly: TYPE_ONLY.EXCLUDE }).map((i) => i.from)).toEqual([
      "packages/viewer/src/main.ts",
    ]);
  });

  it("returns only type-only imports when typeOnly is only", () => {
    const { query } = run();
    expect(query.importsFrom([mainMod, typesMod], { typeOnly: TYPE_ONLY.ONLY }).map((i) => i.from)).toEqual([
      "packages/viewer/src/types.ts",
    ]);
    expect(query.importersOf({ kind: IMPORT_TARGET_KIND.EXTERNAL, name: "three" }, { typeOnly: TYPE_ONLY.ONLY }).map((i) => i.from)).toEqual([
      "packages/viewer/src/types.ts",
    ]);
  });

  it("matches importersOf an external target by name and a module target by path", () => {
    const { query } = run();
    expect(query.importersOf({ kind: IMPORT_TARGET_KIND.EXTERNAL, name: "three" }).map((i) => i.from)).toEqual([
      "packages/viewer/src/main.ts",
      "packages/viewer/src/types.ts",
    ]);
    expect(query.importersOf({ kind: IMPORT_TARGET_KIND.MODULE, path: "packages/model/src/util.ts" }).map((i) => i.from)).toEqual([
      "packages/model/src/index.ts",
    ]);
    expect(query.importersOf({ kind: IMPORT_TARGET_KIND.EXTERNAL, name: "packages/model/src/util.ts" })).toEqual([]);
    expect(query.importersOf({ kind: IMPORT_TARGET_KIND.MODULE, path: "three" })).toEqual([]);
  });

  it("filters calls by module and callee text", () => {
    const { query } = run();
    expect(query.callsIn([mainMod, typesMod], "JSON.stringify").map((c) => c.module)).toEqual([
      "packages/viewer/src/main.ts",
    ]);
    expect(query.callsIn([mainMod], ["JSON.stringify", "unused"])).toHaveLength(1);
  });

  it("returns exports of the given modules in canonical order", () => {
    const { query } = run();
    expect(query.exportsOf([modelMod, utilMod]).map((e) => `${e.module}:${e.name}`)).toEqual([
      "packages/model/src/index.ts:helper",
      "packages/model/src/util.ts:helper",
    ]);
  });

  it("returns each statement kind in source order", () => {
    const { query } = run();
    expect(query.statementsOf(entryMod)).toEqual(allKinds);
    expect(query.statementsOf(modelMod)).toEqual([STATEMENT_KIND.IMPORT]);
    expect(query.statementsOf(mainMod)).toEqual([]);
  });
});

describe("immutability", () => {
  it("returns new deep-frozen arrays allocated with the realm Array", () => {
    const model = sampleModel();
    const { query } = run(model);
    const modules = query.modules("**/*.ts");
    expect(Object.getPrototypeOf(modules)).toBe(Array.prototype);
    expect(modules).not.toBe(model.modules);
    expect(Object.isFrozen(modules)).toBe(true);
    expect(Object.isFrozen(modules[0])).toBe(true);
    expect(modules[0]).not.toBe(model.modules.find((m) => m.path === modules[0]?.path));
  });

  it("throws when a returned array is pushed", () => {
    const { query } = run();
    const modules = query.modules("**/*.ts");
    expect(modules.length).toBeGreaterThan(0);
    expect(() => {
      "use strict";
      (modules as ModelModule[]).push(modules[0]!);
    }).toThrow(TypeError);
  });

  it("throws when a returned entry is assigned", () => {
    const { query } = run();
    const modules = query.modules("**/*.ts");
    expect(modules[0]).toBeDefined();
    expect(() => {
      "use strict";
      (modules[0] as { path: string }).path = "mutated.ts";
    }).toThrow(TypeError);
  });

  it("throws when a returned config value is assigned", () => {
    const { query } = run();
    const nested = query.configValue("config.json", "/nested") as { key: number };
    expect(nested).toEqual({ key: 7 });
    expect(Object.isFrozen(nested)).toBe(true);
    expect(() => {
      "use strict";
      nested.key = 0;
    }).toThrow(TypeError);
  });
});
