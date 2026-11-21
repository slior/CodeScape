import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { buildModel } from "./build-model.js";
import { compilerOptionsFromRaw } from "./configs.js";
import { loadConfig } from "./config.js";
import { DECLARED_CHANGES_KIND, DEP_SECTION, type DeclaredChanges } from "./declared-changes.js";
import {
  deepFreeze,
  IMPORT_KIND,
  IMPORT_TARGET_KIND,
  STATEMENT_KIND,
  type CompilerOptionsJson,
  type Evidence,
  type ImportKind,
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
import { applyDeclaredChanges, type OverlayResult } from "./overlay.js";
import { comparePath } from "./paths.js";

const fixtureRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "fixtures", "overlay-base");
const cfg = loadConfig(fixtureRoot);
const PLAN = "docs/adrs/0001-plan.md";

const at = (file: string, line = 1): Evidence => ({ file, line });

function packageConfigPath(directory: string): string {
  return directory === "" ? "package.json" : `${directory}/package.json`;
}

function packageOf(
  name: string,
  directory = "",
  sections: {
    dependencies?: { readonly [key: string]: string };
    devDependencies?: { readonly [key: string]: string };
    peerDependencies?: { readonly [key: string]: string };
  } = {},
): ModelPackage {
  return {
    name,
    directory,
    dependencies: sections.dependencies ?? {},
    devDependencies: sections.devDependencies ?? {},
    peerDependencies: sections.peerDependencies ?? {},
    at: at(packageConfigPath(directory)),
  };
}

function moduleOf(path: string, packageName: string | null = "app"): ModelModule {
  return { path, package: packageName, at: at(path) };
}

function configOf(
  path: string,
  raw: JsonValue,
  compilerOptions?: CompilerOptionsJson,
): ModelConfig {
  if (compilerOptions === undefined) return { path, raw, at: at(path) };
  return { path, raw, compilerOptions, at: at(path) };
}

function importOf(
  from: string,
  specifier: string,
  options: {
    kind?: ImportKind;
    typeOnly?: boolean;
    line?: number;
    target?: ImportTarget;
  } = {},
): ModelImport {
  return {
    from,
    specifier,
    target: options.target ?? { kind: IMPORT_TARGET_KIND.MODULE, path: "src/util.ts" },
    kind: options.kind ?? IMPORT_KIND.STATIC,
    typeOnly: options.typeOnly ?? false,
    at: at(from, options.line ?? 1),
  };
}

function callOf(module: string, callee: string, line: number): ModelCall {
  return { module, callee, at: at(module, line) };
}

function exportOf(module: string, name: string, from: string | null = null): ModelExport {
  return { module, name, from, at: at(module) };
}

function repo(overrides: {
  packages?: readonly ModelPackage[];
  modules?: readonly ModelModule[];
  configs?: readonly ModelConfig[];
  imports?: readonly ModelImport[];
  calls?: readonly ModelCall[];
  exports?: readonly ModelExport[];
  statements?: ReadonlyMap<string, readonly StatementKind[]>;
} = {}): RepoModel {
  return {
    packages: overrides.packages ?? [packageOf("app")],
    modules: overrides.modules ?? [moduleOf("src/a.ts")],
    configs: overrides.configs ?? [configOf("package.json", { name: "app" })],
    imports: overrides.imports ?? [],
    calls: overrides.calls ?? [],
    exports: overrides.exports ?? [],
    statements: overrides.statements ?? new Map([["src/a.ts", [STATEMENT_KIND.EXPORT]]]),
  };
}

function frozen(overrides?: Parameters<typeof repo>[0]): RepoModel {
  return deepFreeze(repo(overrides));
}

function lists(
  blockLine: number,
  changes: Omit<DeclaredChanges, "kind" | "blockLine">,
): DeclaredChanges {
  return { kind: DECLARED_CHANGES_KIND.LISTS, blockLine, ...changes };
}

function apply(base: RepoModel, changes: DeclaredChanges, planRelPath = PLAN): OverlayResult {
  return applyDeclaredChanges(cfg, base, changes, planRelPath);
}

function fixtureModel(): RepoModel {
  const result = buildModel(cfg);
  if (!result.ok) throw new Error(result.error);
  return result.model;
}

function kindsPlus(
  base: RepoModel,
  modulePath: string,
  extra: readonly StatementKind[],
): StatementKind[] {
  return [...(base.statements.get(modulePath) ?? []), ...extra];
}

describe("applyDeclaredChanges", () => {
  it("returns a deep-frozen clone when changes are none", () => {
    const base = frozen();
    const result = apply(base, { kind: DECLARED_CHANGES_KIND.NONE, blockLine: 3 });

    expect(result.errors).toEqual([]);
    expect(result.model).not.toBe(base);
    expect(result.model).toEqual(base);
    expect(result.model.statements).not.toBe(base.statements);
    expect(Object.isFrozen(result.model)).toBe(true);
    expect(Object.isFrozen(result.model.modules)).toBe(true);
    expect(Object.isFrozen(result.model.statements)).toBe(true);
    const kinds = result.model.statements.get("src/a.ts");
    expect(kinds).toEqual([STATEMENT_KIND.EXPORT]);
    expect(Object.isFrozen(kinds)).toBe(true);
    expect(base.packages).toEqual([packageOf("app")]);
  });

  it("removeCalls removes every matching call", () => {
    const base = frozen({
      calls: [
        callOf("src/a.ts", "foo", 1),
        callOf("src/b.ts", "foo", 2),
        callOf("src/a.ts", "bar", 3),
        callOf("src/a.ts", "foo", 4),
      ],
      modules: [moduleOf("src/a.ts"), moduleOf("src/b.ts")],
    });

    const result = apply(base, lists(2, {
      removeCalls: [{ module: "src/a.ts", callee: "foo" }],
    }));

    expect(result.errors).toEqual([]);
    expect(result.model.calls).toEqual([
      callOf("src/a.ts", "bar", 3),
      callOf("src/b.ts", "foo", 2),
    ]);
    expect(Object.isFrozen(result.model)).toBe(true);
    expect(base.calls).toHaveLength(4);
  });

  it("matches removals against the base snapshot", () => {
    const base = frozen({
      calls: [callOf("src/a.ts", "foo", 1), callOf("src/a.ts", "foo", 2)],
    });

    const result = apply(base, lists(1, {
      removeModules: [{ path: "src/a.ts" }],
      removeCalls: [
        { module: "src/a.ts", callee: "foo" },
        { module: "src/a.ts", callee: "foo" },
      ],
    }));

    expect(result.errors).toEqual([]);
    expect(result.model.modules).toEqual([]);
    expect(result.model.calls).toEqual([]);
  });

  it("removeImports typeOnly removes only imports with that typeOnly flag", () => {
    const valueImport = importOf("src/a.ts", "./util.js", { typeOnly: false, line: 1 });
    const typeStatic = importOf("src/a.ts", "./util.js", { typeOnly: true, line: 2 });
    const typeDynamic = importOf("src/a.ts", "./util.js", {
      kind: IMPORT_KIND.DYNAMIC,
      typeOnly: true,
      line: 3,
    });
    const other = importOf("src/a.ts", "./other.js", { typeOnly: true, line: 4 });
    const base = frozen({
      imports: [valueImport, typeStatic, typeDynamic, other],
      statements: new Map<string, readonly StatementKind[]>([
        ["src/a.ts", [STATEMENT_KIND.IMPORT, STATEMENT_KIND.IMPORT]],
      ]),
    });

    const result = apply(base, lists(5, {
      removeImports: [{ from: "src/a.ts", specifier: "./util.js", typeOnly: true }],
    }));

    expect(result.errors).toEqual([]);
    expect(result.model.imports).toEqual([
      { ...valueImport, target: { kind: IMPORT_TARGET_KIND.UNRESOLVED } },
      { ...other, target: { kind: IMPORT_TARGET_KIND.UNRESOLVED } },
    ]);
  });

  it("removeExports matching nothing is an entry error", () => {
    const kept = exportOf("src/a.ts", "kept");
    const base = frozen({ exports: [kept] });

    const result = apply(base, lists(6, {
      removeExports: [{ module: "src/a.ts", name: "missing" }],
    }));

    expect(result.errors).toEqual([
      { kind: "entry", message: "removeExports matched nothing: src/a.ts missing" },
    ]);
    expect(result.model).not.toBe(base);
    expect(result.model.exports).toEqual([kept]);
    expect(Object.isFrozen(result.model)).toBe(true);
  });

  it("addModules without setTopLevelStatements is an entry error", () => {
    const base = frozen();

    const result = apply(base, lists(7, {
      addModules: [{ path: "src/new.ts", package: "app" }],
    }));

    expect(result.errors).toEqual([
      { kind: "entry", message: "addModules missing setTopLevelStatements: src/new.ts" },
    ]);
    expect(result.model.modules.map((mod) => mod.path)).toEqual(["src/a.ts"]);
    expect(result.model.statements.has("src/new.ts")).toBe(false);
  });

  it("removeModules drops the module and its imports, calls, exports, and statements", () => {
    const keptImport = importOf("src/b.ts", "./a.js", {
      target: { kind: IMPORT_TARGET_KIND.MODULE, path: "src/a.ts" },
      line: 2,
    });
    const base = frozen({
      modules: [moduleOf("src/a.ts"), moduleOf("src/b.ts")],
      imports: [
        importOf("src/a.ts", "./b.js", { target: { kind: IMPORT_TARGET_KIND.MODULE, path: "src/b.ts" }, line: 1 }),
        keptImport,
      ],
      calls: [callOf("src/a.ts", "foo", 1), callOf("src/b.ts", "bar", 2)],
      exports: [exportOf("src/a.ts", "A"), exportOf("src/b.ts", "B")],
      statements: new Map<string, readonly StatementKind[]>([
        ["src/a.ts", [STATEMENT_KIND.IMPORT, STATEMENT_KIND.EXPRESSION]],
        ["src/b.ts", [STATEMENT_KIND.IMPORT]],
      ]),
    });

    const result = apply(base, lists(8, {
      removeModules: [{ path: "src/a.ts" }],
    }));

    expect(result.errors).toEqual([
      {
        kind: "entry",
        message: "removeModules left import of src/a.ts from src/b.ts ./a.js",
      },
    ]);
    expect(result.model.modules).toEqual([moduleOf("src/b.ts")]);
    expect(result.model.imports).toEqual([{ ...keptImport, target: { kind: IMPORT_TARGET_KIND.UNRESOLVED } }]);
    expect(result.model.calls).toEqual([callOf("src/b.ts", "bar", 2)]);
    expect(result.model.exports).toEqual([exportOf("src/b.ts", "B")]);
    expect(result.model.statements.get("src/a.ts")).toBeUndefined();
    expect(result.model.statements.get("src/b.ts")).toEqual([STATEMENT_KIND.IMPORT]);
  });

  it("removeModules of a path that is not a module is an entry error", () => {
    const base = frozen({ modules: [moduleOf("src/a.ts")] });

    const result = apply(base, lists(9, {
      removeModules: [{ path: "src/nope.ts" }],
    }));

    expect(result.errors).toEqual([
      { kind: "entry", message: "removeModules matched nothing: src/nope.ts" },
    ]);
    expect(result.model.modules).toEqual([moduleOf("src/a.ts")]);
  });

  it("removePackages with leftover modules removes the package and reports an entry error", () => {
    const base = frozen({
      packages: [packageOf("app"), packageOf("lib", "packages/lib")],
      modules: [moduleOf("src/a.ts", "app"), moduleOf("packages/lib/src/b.ts", "lib")],
      configs: [
        configOf("package.json", { name: "app" }),
        configOf("packages/lib/package.json", { name: "lib" }),
        configOf("tsconfig.json", { compilerOptions: { strict: true } }),
      ],
      statements: new Map<string, readonly StatementKind[]>([
        ["src/a.ts", [STATEMENT_KIND.EXPORT]],
        ["packages/lib/src/b.ts", [STATEMENT_KIND.EXPORT]],
      ]),
    });

    const result = apply(base, lists(10, {
      removePackages: [{ name: "app" }],
    }));

    expect(result.errors).toEqual([
      { kind: "entry", message: "removePackages left modules in app: src/a.ts" },
    ]);
    expect(result.model.packages).toEqual([packageOf("lib", "packages/lib")]);
    expect(result.model.configs.map((config) => config.path)).toEqual([
      "packages/lib/package.json",
      "tsconfig.json",
    ]);
    expect(result.model.modules.map((mod) => mod.path)).toEqual([
      "packages/lib/src/b.ts",
      "src/a.ts",
    ]);
  });

  it("removePackages succeeds when that package's modules are removed too", () => {
    const base = frozen({
      packages: [packageOf("app"), packageOf("lib", "packages/lib")],
      modules: [moduleOf("src/a.ts", "app"), moduleOf("packages/lib/src/b.ts", "lib")],
      configs: [
        configOf("package.json", { name: "app" }),
        configOf("packages/lib/package.json", { name: "lib" }),
        configOf("tsconfig.json", { compilerOptions: { strict: true } }),
      ],
      statements: new Map<string, readonly StatementKind[]>([
        ["src/a.ts", [STATEMENT_KIND.EXPORT]],
        ["packages/lib/src/b.ts", [STATEMENT_KIND.EXPORT]],
      ]),
    });

    const result = apply(base, lists(11, {
      removePackages: [{ name: "app" }],
      removeModules: [{ path: "src/a.ts" }],
    }));

    expect(result.errors).toEqual([]);
    expect(result.model.packages).toEqual([packageOf("lib", "packages/lib")]);
    expect(result.model.modules).toEqual([moduleOf("packages/lib/src/b.ts", "lib")]);
    expect(result.model.configs.map((config) => config.path)).toEqual([
      "packages/lib/package.json",
      "tsconfig.json",
    ]);
  });

  it("removePackages of a name that is not a package is an entry error", () => {
    const base = frozen();

    const result = apply(base, lists(12, {
      removePackages: [{ name: "no-such" }],
    }));

    expect(result.errors).toEqual([
      { kind: "entry", message: "removePackages matched nothing: no-such" },
    ]);
    expect(result.model.packages).toEqual([packageOf("app")]);
    expect(result.model.configs.map((config) => config.path)).toEqual(["package.json"]);
  });

  it("two additions writing the same pointer or a prefix are an entry error", () => {
    const raw = { compilerOptions: { strict: true, target: "ES2022" } };
    const base = frozen({
      configs: [
        configOf("package.json", { name: "app" }),
        configOf("tsconfig.json", raw, { strict: true, target: "ES2022" }),
      ],
    });

    const result = apply(base, lists(13, {
      setConfig: [
        { file: "tsconfig.json", path: "/compilerOptions", value: { strict: false } },
        { file: "tsconfig.json", path: "/compilerOptions/strict", value: false },
      ],
    }));

    expect(result.errors).toEqual([
      { kind: "entry", message: "pointer conflict: setConfig tsconfig.json /compilerOptions" },
      { kind: "entry", message: "pointer conflict: setConfig tsconfig.json /compilerOptions/strict" },
    ]);
    const tsconfig = result.model.configs.find((config) => config.path === "tsconfig.json");
    expect(tsconfig?.raw).toEqual(raw);
    expect(tsconfig?.compilerOptions).toEqual(
      compilerOptionsFromRaw(cfg.root, tsconfig!, result.model.configs),
    );
    expect(Object.isFrozen(result.model)).toBe(true);
  });

  it("addPackageDependencies creates a missing section and sets the member", () => {
    const base = fixtureModel();
    const result = apply(base, lists(14, {
      addPackageDependencies: [
        { package: "app", dependency: "left-pad", version: "^1.0.0" },
        { package: "app", dependency: "@scope/pkg", version: "1.2.3", type: DEP_SECTION.DEV_DEPENDENCIES },
      ],
    }));

    expect(result.errors).toEqual([]);
    expect(result.model.configs.find((config) => config.path === "package.json")?.raw).toEqual({
      name: "app",
      dependencies: { "left-pad": "^1.0.0" },
      devDependencies: { "@scope/pkg": "1.2.3" },
    });
    expect(base.configs.find((config) => config.path === "package.json")?.raw).toEqual({ name: "app" });
    const app = result.model.packages.find((pkg) => pkg.name === "app");
    const baseApp = base.packages.find((pkg) => pkg.name === "app");
    expect(app?.dependencies).toEqual({ "left-pad": "^1.0.0" });
    expect(app?.devDependencies).toEqual({ "@scope/pkg": "1.2.3" });
    expect(app?.peerDependencies).toEqual({});
    expect(app?.at).toEqual(baseApp?.at);
    expect(result.model.packages.map((pkg) => pkg.name)).toEqual(base.packages.map((pkg) => pkg.name));
    expect(Object.isFrozen(result.model)).toBe(true);
  });

  it("addPackageDependencies sets a member when the section already exists", () => {
    const base = frozen({
      packages: [packageOf("app", "", { dependencies: { other: "1.0.0" } })],
      configs: [configOf("package.json", { name: "app", dependencies: { other: "1.0.0" } })],
    });

    const result = apply(base, lists(15, {
      addPackageDependencies: [{ package: "app", dependency: "left-pad", version: "^1.0.0" }],
    }));

    expect(result.errors).toEqual([]);
    expect(result.model.configs.find((config) => config.path === "package.json")?.raw).toEqual({
      name: "app",
      dependencies: { other: "1.0.0", "left-pad": "^1.0.0" },
    });
    expect(result.model.packages[0]?.dependencies).toEqual({
      other: "1.0.0",
      "left-pad": "^1.0.0",
    });
  });

  it("chains setConfig and addPackageDependencies on the same raw", () => {
    const base = frozen();

    const result = apply(base, lists(16, {
      setConfig: [{ file: "package.json", path: "/private", value: true }],
      addPackageDependencies: [{ package: "app", dependency: "left-pad", version: "^1.0.0" }],
    }));

    expect(result.errors).toEqual([]);
    expect(result.model.configs.find((config) => config.path === "package.json")?.raw).toEqual({
      name: "app",
      private: true,
      dependencies: { "left-pad": "^1.0.0" },
    });
  });

  it("addImports defaults kind and typeOnly, resolves targets, and rejects typeOnly dynamic or require", () => {
    const base = fixtureModel();
    const result = apply(base, lists(4, {
      addImports: [
        { from: "src/index.ts", specifier: "./types.js", typeOnly: true },
        { from: "src/index.ts", specifier: "fs", kind: IMPORT_KIND.DYNAMIC, typeOnly: true },
        { from: "src/index.ts", specifier: "path", kind: IMPORT_KIND.REQUIRE, typeOnly: true },
        { from: "src/index.ts", specifier: "left-pad" },
      ],
      setTopLevelStatements: [{
        module: "src/index.ts",
        kinds: [...(base.statements.get("src/index.ts") ?? []), STATEMENT_KIND.IMPORT, STATEMENT_KIND.IMPORT],
      }],
    }));

    expect(result.errors).toEqual([
      {
        kind: "entry",
        message: "addImports typeOnly is incompatible with dynamic: src/index.ts fs",
      },
      {
        kind: "entry",
        message: "addImports typeOnly is incompatible with require: src/index.ts path",
      },
    ]);
    const added = result.model.imports.filter((entry) => entry.at.file === PLAN);
    expect(added).toEqual([
      {
        from: "src/index.ts",
        specifier: "./types.js",
        target: { kind: IMPORT_TARGET_KIND.UNRESOLVED },
        kind: IMPORT_KIND.STATIC,
        typeOnly: true,
        at: { file: PLAN, line: 4 },
      },
      {
        from: "src/index.ts",
        specifier: "left-pad",
        target: { kind: IMPORT_TARGET_KIND.EXTERNAL, name: "left-pad" },
        kind: IMPORT_KIND.STATIC,
        typeOnly: false,
        at: { file: PLAN, line: 4 },
      },
    ]);
    expect(result.model.imports.find((entry) => entry.specifier === "./util.js")?.target).toEqual({
      kind: IMPORT_TARGET_KIND.MODULE,
      path: "src/util.ts",
    });
    expect(result.model.imports.find((entry) => entry.specifier === "fs")?.target).toEqual({
      kind: IMPORT_TARGET_KIND.EXTERNAL,
      name: "node:fs",
    });
  });

  it("addModules writes the enclosing package, sorts, and rejects a mismatch", () => {
    const base = frozen({
      modules: [moduleOf("src/m.ts", "app")],
      calls: [callOf("src/m.ts", "z", 1)],
      statements: new Map<string, readonly StatementKind[]>([["src/m.ts", [STATEMENT_KIND.EXPRESSION]]]),
    });

    const result = apply(base, lists(17, {
      addModules: [{ path: "src/a.ts", package: "other" }],
      addCalls: [{ module: "src/a.ts", callee: "m" }],
      setTopLevelStatements: [{ module: "src/a.ts", kinds: [STATEMENT_KIND.DECLARATION] }],
    }));

    expect(result.errors).toEqual([
      {
        kind: "entry",
        message: 'addModules package "other" does not match "app" for src/a.ts',
      },
    ]);
    expect(result.model.modules.map((mod) => mod.path)).toEqual(["src/a.ts", "src/m.ts"]);
    expect(result.model.modules[0]).toEqual({
      path: "src/a.ts",
      package: "app",
      at: { file: PLAN, line: 17 },
    });
    expect(result.model.statements.get("src/a.ts")).toEqual([STATEMENT_KIND.DECLARATION]);
    expect(result.model.calls).toEqual([
      { module: "src/a.ts", callee: "m", at: { file: PLAN, line: 17 } },
      callOf("src/m.ts", "z", 1),
    ]);
    expect(Object.isFrozen(result.model)).toBe(true);
  });

  it("setConfig replaces raw and refreshes compilerOptions", () => {
    const base = frozen({
      configs: [
        configOf("package.json", { name: "app" }),
        configOf("tsconfig.json", { compilerOptions: { strict: true } }, { strict: true, module: "NodeNext" }),
      ],
    });

    const result = apply(base, lists(18, {
      setConfig: [{ file: "tsconfig.json", path: "/compilerOptions/strict", value: false }],
    }));

    expect(result.errors).toEqual([]);
    const tsconfig = result.model.configs.find((config) => config.path === "tsconfig.json");
    expect(tsconfig?.raw).toEqual({
      compilerOptions: { strict: false },
    });
    expect(tsconfig?.compilerOptions?.strict).toBe(false);
    expect(tsconfig?.compilerOptions).toEqual(
      compilerOptionsFromRaw(cfg.root, tsconfig!, result.model.configs),
    );
  });

  it("removeConfig removes a present pointer and errors when it matches nothing", () => {
    const base = frozen({
      configs: [
        configOf("package.json", { name: "app" }),
        configOf("tsconfig.json", { compilerOptions: { strict: true, target: "ES2022" } }),
      ],
    });

    const removed = apply(base, lists(19, {
      removeConfig: [{ file: "tsconfig.json", path: "/compilerOptions/strict" }],
    }));
    expect(removed.errors).toEqual([]);
    expect(removed.model.configs.find((config) => config.path === "tsconfig.json")?.raw).toEqual({
      compilerOptions: { target: "ES2022" },
    });

    const missing = apply(base, lists(19, {
      removeConfig: [{ file: "tsconfig.json", path: "/compilerOptions/noImplicitAny" }],
    }));
    expect(missing.errors).toEqual([
      {
        kind: "entry",
        message: "removeConfig matched nothing: tsconfig.json /compilerOptions/noImplicitAny",
      },
    ]);
    expect(missing.model.configs.find((config) => config.path === "tsconfig.json")?.raw).toEqual({
      compilerOptions: { strict: true, target: "ES2022" },
    });
  });

  it("removePackageDependencies removes the dependency from the package and the config raw", () => {
    const base = frozen({
      packages: [packageOf("app", "", {
        dependencies: { "left-pad": "1.0.0", other: "2.0.0" },
      })],
      configs: [configOf("package.json", {
        name: "app",
        dependencies: { "left-pad": "1.0.0", other: "2.0.0" },
      })],
    });

    const result = apply(base, lists(20, {
      removePackageDependencies: [{ package: "app", dependency: "left-pad" }],
    }));

    expect(result.errors).toEqual([]);
    expect(result.model.packages[0]?.dependencies).toEqual({ other: "2.0.0" });
    expect(result.model.configs.find((config) => config.path === "package.json")?.raw).toEqual({
      name: "app",
      dependencies: { other: "2.0.0" },
    });

    const missing = apply(base, lists(20, {
      removePackageDependencies: [{ package: "app", dependency: "no-such" }],
    }));
    expect(missing.errors).toEqual([
      {
        kind: "entry",
        message: "removePackageDependencies matched nothing: app dependencies no-such",
      },
    ]);
    expect(missing.model.packages[0]?.dependencies).toEqual({
      "left-pad": "1.0.0",
      other: "2.0.0",
    });
  });

  it("addPackages rebuilds packages from the appended config", () => {
    const base = frozen();

    const result = apply(base, lists(21, {
      addPackages: [{ name: "lib", directory: "packages/lib" }],
      addExports: [{ module: "src/a.ts", name: "helper", from: "./util.js" }],
    }));

    expect(result.errors).toEqual([
      {
        kind: "entry",
        message: 'addExports missing reexport import: src/a.ts helper from "./util.js"',
      },
      {
        kind: "coherence",
        message: 'src/a.ts: export helper from "./util.js" has no matching reexport import',
      },
    ]);
    expect(result.model.packages).toEqual([packageOf("app"), packageOf("lib", "packages/lib")]);
    expect(result.model.configs.map((config) => config.path)).toEqual([
      "package.json",
      "packages/lib/package.json",
    ]);
    expect(result.model.configs[1]).toEqual({
      path: "packages/lib/package.json",
      raw: { name: "lib" },
      at: { file: PLAN, line: 21 },
    });
    expect(result.model.exports).toEqual([
      {
        module: "src/a.ts",
        name: "helper",
        from: "./util.js",
        at: { file: PLAN, line: 21 },
      },
    ]);
  });

  it("addPackageDependencies reports an unknown package", () => {
    const base = frozen();
    const result = apply(base, lists(22, {
      addPackageDependencies: [{ package: "no-such", dependency: "left-pad", version: "^1.0.0" }],
    }));

    expect(result.errors).toEqual([
      { kind: "entry", message: "addPackageDependencies unknown package: no-such" },
    ]);
    expect(result.model.configs.find((config) => config.path === "package.json")?.raw).toEqual({
      name: "app",
    });
  });

  it("setTopLevelStatements replaces kinds for an existing module", () => {
    const base = frozen({
      statements: new Map<string, readonly StatementKind[]>([["src/a.ts", [STATEMENT_KIND.EXPORT]]]),
    });
    const result = apply(base, lists(23, {
      setTopLevelStatements: [{ module: "src/a.ts", kinds: [STATEMENT_KIND.DECLARATION, STATEMENT_KIND.EXPRESSION] }],
    }));

    expect(result.errors).toEqual([]);
    expect(result.model.statements.get("src/a.ts")).toEqual([STATEMENT_KIND.DECLARATION, STATEMENT_KIND.EXPRESSION]);
  });

  it("resolves an added fs import to node:fs", () => {
    const base = fixtureModel();
    const result = apply(base, lists(4, {
      addImports: [{ from: "src/index.ts", specifier: "fs" }],
      setTopLevelStatements: [{
        module: "src/index.ts",
        kinds: kindsPlus(base, "src/index.ts", [STATEMENT_KIND.IMPORT]),
      }],
    }));

    expect(result.errors).toEqual([]);
    expect(result.model.imports.find((entry) => entry.at.file === PLAN)?.target).toEqual({
      kind: IMPORT_TARGET_KIND.EXTERNAL,
      name: "node:fs",
    });
  });

  it("resolves a relative import to a module added in the same plan", () => {
    const base = fixtureModel();
    const result = apply(base, lists(5, {
      addModules: [{ path: "src/added.ts", package: "app" }],
      addImports: [{ from: "src/index.ts", specifier: "./added.js" }],
      setTopLevelStatements: [
        { module: "src/added.ts", kinds: [] },
        { module: "src/index.ts", kinds: kindsPlus(base, "src/index.ts", [STATEMENT_KIND.IMPORT]) },
      ],
    }));

    expect(result.errors).toEqual([]);
    expect(result.model.imports.find((entry) => entry.specifier === "./added.js")?.target).toEqual({
      kind: IMPORT_TARGET_KIND.MODULE,
      path: "src/added.ts",
    });
  });

  it("leaves a relative import of a missing path unresolved", () => {
    const base = fixtureModel();
    const result = apply(base, lists(6, {
      addImports: [{ from: "src/index.ts", specifier: "./missing.js" }],
      setTopLevelStatements: [{
        module: "src/index.ts",
        kinds: kindsPlus(base, "src/index.ts", [STATEMENT_KIND.IMPORT]),
      }],
    }));

    expect(result.errors).toEqual([]);
    expect(result.model.imports.find((entry) => entry.specifier === "./missing.js")?.target).toEqual({
      kind: IMPORT_TARGET_KIND.UNRESOLVED,
    });
  });

  it("applies setConfig compilerOptions paths when resolving an added import", () => {
    const base = fixtureModel();
    const result = apply(base, lists(7, {
      setConfig: [
        { file: "tsconfig.json", path: "/compilerOptions/baseUrl", value: "." },
        { file: "tsconfig.json", path: "/compilerOptions/paths", value: { "@app/*": ["src/*"] } },
      ],
      addImports: [{ from: "src/index.ts", specifier: "@app/util" }],
      setTopLevelStatements: [{
        module: "src/index.ts",
        kinds: kindsPlus(base, "src/index.ts", [STATEMENT_KIND.IMPORT]),
      }],
    }));

    expect(result.errors).toEqual([]);
    expect(result.model.imports.find((entry) => entry.specifier === "@app/util")?.target).toEqual({
      kind: IMPORT_TARGET_KIND.MODULE,
      path: "src/util.ts",
    });
  });

  it("resolves a bare uninstalled package to an external name", () => {
    const base = fixtureModel();
    const result = apply(base, lists(8, {
      addImports: [{ from: "src/index.ts", specifier: "left-pad" }],
      setTopLevelStatements: [{
        module: "src/index.ts",
        kinds: kindsPlus(base, "src/index.ts", [STATEMENT_KIND.IMPORT]),
      }],
    }));

    expect(result.errors).toEqual([]);
    expect(result.model.imports.find((entry) => entry.specifier === "left-pad")?.target).toEqual({
      kind: IMPORT_TARGET_KIND.EXTERNAL,
      name: "left-pad",
    });
  });

  it("treats addPackageDependencies as the same raw write as setConfig when the section exists", () => {
    const base = frozen({
      packages: [packageOf("app", "", { dependencies: {} })],
      configs: [configOf("package.json", { name: "app", dependencies: {} })],
    });
    const added = apply(base, lists(9, {
      addPackageDependencies: [{ package: "app", dependency: "left-pad", version: "1.0.0" }],
    }));
    const written = apply(base, lists(9, {
      setConfig: [{ file: "package.json", path: "/dependencies/left-pad", value: "1.0.0" }],
    }));

    expect(added.errors).toEqual([]);
    expect(written.errors).toEqual([]);
    expect(added.model).toEqual(written.model);
    expect(added.model.packages[0]?.dependencies).toEqual({ "left-pad": "1.0.0" });
    expect(added.model.configs.find((config) => config.path === "package.json")?.raw).toEqual({
      name: "app",
      dependencies: { "left-pad": "1.0.0" },
    });
  });

  it("creates dependencies from addPackageDependencies and rejects setConfig without that parent", () => {
    const base = fixtureModel();
    const added = apply(base, lists(10, {
      addPackageDependencies: [{ package: "app", dependency: "left-pad", version: "^1.0.0" }],
    }));
    expect(added.errors).toEqual([]);
    expect(added.model.packages.find((pkg) => pkg.name === "app")?.dependencies).toEqual({
      "left-pad": "^1.0.0",
    });

    const missingParent = apply(base, lists(10, {
      setConfig: [{ file: "package.json", path: "/dependencies/left-pad", value: "^1.0.0" }],
    }));
    expect(missingParent.errors).toEqual([
      {
        kind: "entry",
        message: "setConfig missing parent: package.json /dependencies/left-pad",
      },
    ]);
  });

  it("encloses an added module in a package added by the same plan", () => {
    const base = fixtureModel();
    const added = apply(base, lists(11, {
      addPackages: [{ name: "extra", directory: "packages/extra" }],
      addModules: [{ path: "packages/extra/src/a.ts", package: "extra" }],
      setTopLevelStatements: [{ module: "packages/extra/src/a.ts", kinds: [] }],
    }));
    expect(added.errors).toEqual([]);
    expect(added.model.modules.find((mod) => mod.path === "packages/extra/src/a.ts")?.package).toBe("extra");

    const mismatch = apply(base, lists(11, {
      addPackages: [{ name: "extra", directory: "packages/extra" }],
      addModules: [{ path: "packages/extra/src/a.ts", package: "app" }],
      setTopLevelStatements: [{ module: "packages/extra/src/a.ts", kinds: [] }],
    }));
    expect(mismatch.errors).toEqual([
      {
        kind: "entry",
        message: 'addModules package "app" does not match "extra" for packages/extra/src/a.ts',
      },
    ]);
    expect(mismatch.model.modules.find((mod) => mod.path === "packages/extra/src/a.ts")?.package).toBe("extra");
  });

  it("writes the derived package when addModules omits package", () => {
    const result = apply(frozen(), lists(12, {
      addModules: [{ path: "src/b.ts" }],
      setTopLevelStatements: [{ module: "src/b.ts", kinds: [] }],
    }));

    expect(result.errors).toEqual([]);
    expect(result.model.modules.find((mod) => mod.path === "src/b.ts")?.package).toBe("app");
  });

  it("renames a package and its enclosing modules when setConfig changes name", () => {
    const base = fixtureModel();
    const result = apply(base, lists(13, {
      setConfig: [{ file: "package.json", path: "/name", value: "renamed" }],
    }));

    expect(result.errors).toEqual([]);
    expect(result.model.packages.map((pkg) => pkg.name)).toEqual(["renamed"]);
    expect(result.model.modules.map((mod) => mod.package)).toEqual(["renamed", "renamed"]);
  });

  it("follows an in-memory extends when refreshing compilerOptions", () => {
    const base = frozen({
      configs: [
        configOf("package.json", { name: "app" }),
        configOf("tsconfig.base.json", {
          compilerOptions: { strict: true, target: "ES2022" },
        }),
        configOf("tsconfig.json", {
          compilerOptions: { skipLibCheck: true, module: "NodeNext", moduleResolution: "NodeNext" },
        }),
      ],
    });
    const result = apply(base, lists(14, {
      setConfig: [{ file: "tsconfig.json", path: "/extends", value: "./tsconfig.base.json" }],
    }));

    expect(result.errors).toEqual([]);
    const child = result.model.configs.find((config) => config.path === "tsconfig.json");
    expect(child?.compilerOptions?.strict).toBe(true);
    expect(child?.compilerOptions?.skipLibCheck).toBe(true);
    expect(child?.compilerOptions?.target).toBe(ts.ScriptTarget.ES2022);
    expect(child?.compilerOptions).toEqual(
      compilerOptionsFromRaw(cfg.root, child!, result.model.configs),
    );
  });

  it("rejects a sourced export that has no reexport import", () => {
    const named = apply(frozen(), lists(15, {
      addExports: [{ module: "src/a.ts", name: "helper", from: "./util.js" }],
    }));
    const wildcard = apply(frozen(), lists(15, {
      addExports: [{ module: "src/a.ts", name: "*", from: "./util.js" }],
    }));

    expect(named.errors).toEqual([
      {
        kind: "entry",
        message: 'addExports missing reexport import: src/a.ts helper from "./util.js"',
      },
      {
        kind: "coherence",
        message: 'src/a.ts: export helper from "./util.js" has no matching reexport import',
      },
    ]);
    expect(wildcard.errors).toEqual([
      {
        kind: "entry",
        message: 'addExports missing reexport import: src/a.ts * from "./util.js"',
      },
      {
        kind: "coherence",
        message: 'src/a.ts: export * from "./util.js" has no matching reexport import',
      },
    ]);
  });

  it("applies addExports when the reexport import and statements are present", () => {
    const result = apply(frozen(), lists(16, {
      addImports: [{ from: "src/a.ts", specifier: "./util.js", kind: IMPORT_KIND.REEXPORT }],
      addExports: [{ module: "src/a.ts", name: "helper", from: "./util.js" }],
      setTopLevelStatements: [{ module: "src/a.ts", kinds: [STATEMENT_KIND.REEXPORT] }],
    }));

    expect(result.errors).toEqual([]);
    expect(result.model.exports).toEqual([
      {
        module: "src/a.ts",
        name: "helper",
        from: "./util.js",
        at: { file: PLAN, line: 16 },
      },
    ]);
    expect(result.model.imports.find((entry) => entry.kind === IMPORT_KIND.REEXPORT)?.specifier).toBe("./util.js");
  });

  it("rejects removeImports of a reexport that leaves sourced exports", () => {
    const base = frozen({
      imports: [importOf("src/a.ts", "./util.js", { kind: IMPORT_KIND.REEXPORT, line: 2 })],
      exports: [exportOf("src/a.ts", "helper", "./util.js")],
      statements: new Map<string, readonly StatementKind[]>([["src/a.ts", [STATEMENT_KIND.REEXPORT]]]),
    });
    const result = apply(base, lists(17, {
      removeImports: [{ from: "src/a.ts", specifier: "./util.js", kind: IMPORT_KIND.REEXPORT }],
    }));

    expect(result.errors).toEqual([
      {
        kind: "entry",
        message: 'removeImports left sourced exports: src/a.ts helper from "./util.js"',
      },
      {
        kind: "coherence",
        message: "src/a.ts: import/reexport statement counts do not match imports",
      },
    ]);
  });

  it("rejects a static import whose module statements were not updated", () => {
    const base = fixtureModel();
    const result = apply(base, lists(18, {
      addImports: [{ from: "src/index.ts", specifier: "left-pad" }],
    }));

    expect(result.errors.length).toBeGreaterThan(0);
    expect(result.errors.some((error) => error.message.includes("src/index.ts"))).toBe(true);
  });

  it("accepts a static import when setTopLevelStatements counts that import", () => {
    const base = fixtureModel();
    const result = apply(base, lists(19, {
      addImports: [{ from: "src/index.ts", specifier: "left-pad" }],
      setTopLevelStatements: [{
        module: "src/index.ts",
        kinds: kindsPlus(base, "src/index.ts", [STATEMENT_KIND.IMPORT]),
      }],
    }));

    expect(result.errors).toEqual([]);
    expect(result.model.imports.some((entry) => entry.specifier === "left-pad")).toBe(true);
  });

  it("names a setTopLevelStatements module that is not in the overlay", () => {
    const result = apply(fixtureModel(), lists(20, {
      setTopLevelStatements: [{ module: "src/nope.ts", kinds: [] }],
    }));

    expect(result.errors.length).toBeGreaterThan(0);
    expect(result.errors).toEqual([
      { kind: "coherence", message: "src/nope.ts is not a module" },
    ]);
  });

  it("lists source facts before overlay facts on the returned model", () => {
    const sourceImport = importOf("src/a.ts", "zod", {
      line: 40,
      target: { kind: IMPORT_TARGET_KIND.EXTERNAL, name: "zod" },
    });
    const base = frozen({
      imports: [sourceImport],
      calls: [callOf("src/a.ts", "zeta", 40)],
      statements: new Map<string, readonly StatementKind[]>([["src/a.ts", [STATEMENT_KIND.IMPORT]]]),
    });
    const result = apply(base, lists(2, {
      addImports: [{ from: "src/a.ts", specifier: "left-pad" }],
      addCalls: [{ module: "src/a.ts", callee: "alpha" }],
      setTopLevelStatements: [{ module: "src/a.ts", kinds: [STATEMENT_KIND.IMPORT, STATEMENT_KIND.IMPORT] }],
    }));

    expect(result.errors).toEqual([]);
    expect(result.model.imports).toEqual([
      sourceImport,
      {
        from: "src/a.ts",
        specifier: "left-pad",
        target: { kind: IMPORT_TARGET_KIND.EXTERNAL, name: "left-pad" },
        kind: IMPORT_KIND.STATIC,
        typeOnly: false,
        at: { file: PLAN, line: 2 },
      },
    ]);
    expect(result.model.calls).toEqual([
      callOf("src/a.ts", "zeta", 40),
      { module: "src/a.ts", callee: "alpha", at: { file: PLAN, line: 2 } },
    ]);
  });

  it("matches buildModel after dropping at and sorting facts by fields", () => {
    const root = mkdtempSync(join(tmpdir(), "adr-fitness-overlay-"));
    mkdirSync(join(root, "src"), { recursive: true });
    writeFileSync(join(root, "package.json"), JSON.stringify({ name: "app" }));
    writeFileSync(join(root, "tsconfig.json"), JSON.stringify({
      compilerOptions: { module: "NodeNext", moduleResolution: "NodeNext" },
    }));
    writeFileSync(join(root, "base.json"), JSON.stringify({
      compilerOptions: { strict: true, target: "ES2022" },
    }));
    writeFileSync(join(root, "src/util.ts"), "export function helper(): number {\n  return 1;\n}\n");
    writeFileSync(
      join(root, "src/index.ts"),
      'import { helper } from "./util.js";\nimport * as fs from "fs";\n\nJSON.stringify({ helper, fs });\n',
    );

    const project = loadConfig(root);
    const built = buildModel(project);
    if (!built.ok) throw new Error(built.error);
    const result = applyDeclaredChanges(project, built.model, lists(4, {
      addModules: [{ path: "src/extra.ts", package: "app" }],
      addImports: [
        { from: "src/extra.ts", specifier: "./util.js", kind: IMPORT_KIND.STATIC },
        { from: "src/extra.ts", specifier: "./util.js", kind: IMPORT_KIND.REEXPORT },
      ],
      addExports: [{ module: "src/extra.ts", name: "helper", from: "./util.js" }],
      addCalls: [{ module: "src/extra.ts", callee: "helper" }],
      setTopLevelStatements: [{
        module: "src/extra.ts",
        kinds: [STATEMENT_KIND.IMPORT, STATEMENT_KIND.REEXPORT, STATEMENT_KIND.EXPRESSION],
      }],
      setConfig: [
        { file: "package.json", path: "/private", value: true },
        { file: "tsconfig.json", path: "/extends", value: "./base.json" },
      ],
      addPackageDependencies: [{ package: "app", dependency: "left-pad", version: "^1.0.0" }],
    }), PLAN);
    expect(result.errors).toEqual([]);

    writeFileSync(join(root, "package.json"), JSON.stringify({
      name: "app",
      private: true,
      dependencies: { "left-pad": "^1.0.0" },
    }));
    writeFileSync(join(root, "tsconfig.json"), JSON.stringify({
      extends: "./base.json",
      compilerOptions: { module: "NodeNext", moduleResolution: "NodeNext" },
    }));
    writeFileSync(
      join(root, "src/extra.ts"),
      'import { helper } from "./util.js";\nexport { helper } from "./util.js";\nhelper();\n',
    );
    const implemented = buildModel(project);
    if (!implemented.ok) throw new Error(implemented.error);
    expect(equivalenceView(result.model)).toEqual(equivalenceView(implemented.model));
  });

  it("rejects addPackages when the path misses configFiles", () => {
    const narrow = { ...cfg, configFiles: ["package.json"] };
    const result = applyDeclaredChanges(narrow, frozen(), lists(21, {
      addPackages: [{ name: "extra", directory: "packages/extra" }],
    }), PLAN);

    expect(result.errors).toEqual([
      {
        kind: "entry",
        message: "addPackages path does not match configFiles: packages/extra/package.json",
      },
    ]);
  });

  it("rejects addPackages when that config path is already present", () => {
    const result = apply(frozen(), lists(22, {
      addPackages: [{ name: "other", directory: "" }],
    }));

    expect(result.errors).toEqual([
      { kind: "entry", message: "addPackages config already present: package.json" },
    ]);
  });

  it("rejects an already present addPackages path even when the glob misses", () => {
    const narrow = { ...cfg, configFiles: ["package.json"] };
    const base = frozen({
      packages: [packageOf("app"), packageOf("extra", "packages/extra")],
      configs: [
        configOf("package.json", { name: "app" }),
        configOf("packages/extra/package.json", { name: "extra" }),
      ],
    });
    const result = applyDeclaredChanges(narrow, base, lists(23, {
      addPackages: [{ name: "extra", directory: "packages/extra" }],
    }), PLAN);

    expect(result.errors).toEqual([
      {
        kind: "entry",
        message: "addPackages config already present: packages/extra/package.json",
      },
      {
        kind: "entry",
        message: "addPackages path does not match configFiles: packages/extra/package.json",
      },
    ]);
  });

  it("removeCalls of a callee that occurs twice removes both, and one addCalls leaves one", () => {
    const base = frozen({
      calls: [callOf("src/a.ts", "foo", 1), callOf("src/a.ts", "foo", 4)],
    });

    const removed = apply(base, lists(24, {
      removeCalls: [{ module: "src/a.ts", callee: "foo" }],
    }));
    expect(removed.errors).toEqual([]);
    expect(removed.model.calls).toEqual([]);
    expect(base.calls).toHaveLength(2);

    const left = apply(base, lists(25, {
      removeCalls: [{ module: "src/a.ts", callee: "foo" }],
      addCalls: [{ module: "src/a.ts", callee: "foo" }],
    }));
    expect(left.errors).toEqual([]);
    expect(left.model.calls).toEqual([
      { module: "src/a.ts", callee: "foo", at: { file: PLAN, line: 25 } },
    ]);
  });

  it("removePackageDependencies honors type, and removeConfig drops that member from packages", () => {
    const sections = {
      dependencies: { "left-pad": "1.0.0", kept: "1.0.0" },
      devDependencies: { "left-pad": "2.0.0", kept: "2.0.0" },
      peerDependencies: { "left-pad": "3.0.0" },
    };
    const base = frozen({
      packages: [packageOf("app", "", sections)],
      configs: [configOf("package.json", { name: "app", ...sections })],
    });

    const typed = apply(base, lists(26, {
      removePackageDependencies: [{
        package: "app",
        dependency: "left-pad",
        type: DEP_SECTION.DEV_DEPENDENCIES,
      }],
    }));
    expect(typed.errors).toEqual([]);
    expect(typed.model.packages[0]?.dependencies).toEqual({ "left-pad": "1.0.0", kept: "1.0.0" });
    expect(typed.model.packages[0]?.devDependencies).toEqual({ kept: "2.0.0" });
    expect(typed.model.packages[0]?.peerDependencies).toEqual({ "left-pad": "3.0.0" });
    expect(typed.model.configs[0]?.raw).toEqual({
      name: "app",
      dependencies: { "left-pad": "1.0.0", kept: "1.0.0" },
      devDependencies: { kept: "2.0.0" },
      peerDependencies: { "left-pad": "3.0.0" },
    });

    const all = apply(base, lists(27, {
      removePackageDependencies: [{ package: "app", dependency: "left-pad" }],
    }));
    expect(all.errors).toEqual([]);
    expect(all.model.packages[0]?.dependencies).toEqual({ kept: "1.0.0" });
    expect(all.model.packages[0]?.devDependencies).toEqual({ kept: "2.0.0" });
    expect(all.model.packages[0]?.peerDependencies).toEqual({});
    expect(all.model.configs[0]?.raw).toEqual({
      name: "app",
      dependencies: { kept: "1.0.0" },
      devDependencies: { kept: "2.0.0" },
      peerDependencies: {},
    });

    const viaConfig = apply(base, lists(28, {
      removeConfig: [{ file: "package.json", path: "/dependencies/left-pad" }],
    }));
    expect(viaConfig.errors).toEqual([]);
    expect(viaConfig.model.configs[0]?.raw).toEqual({
      name: "app",
      dependencies: { kept: "1.0.0" },
      devDependencies: { "left-pad": "2.0.0", kept: "2.0.0" },
      peerDependencies: { "left-pad": "3.0.0" },
    });
    expect(viaConfig.model.packages[0]?.dependencies).toEqual({ kept: "1.0.0" });
    expect(viaConfig.model.packages[0]?.devDependencies).toEqual({
      "left-pad": "2.0.0",
      kept: "2.0.0",
    });
    expect(viaConfig.model.packages[0]?.peerDependencies).toEqual({ "left-pad": "3.0.0" });
  });

  it("addModules without setTopLevelStatements is an entry error for calls, dynamic imports, and require", () => {
    const base = frozen();
    const callsOnly = apply(base, lists(29, {
      addModules: [{ path: "src/calls.ts", package: "app" }],
      addCalls: [{ module: "src/calls.ts", callee: "foo" }],
    }));
    const dynamicOnly = apply(base, lists(30, {
      addModules: [{ path: "src/dyn.ts", package: "app" }],
      addImports: [{ from: "src/dyn.ts", specifier: "fs", kind: IMPORT_KIND.DYNAMIC }],
    }));
    const requireOnly = apply(base, lists(31, {
      addModules: [{ path: "src/req.ts", package: "app" }],
      addImports: [{ from: "src/req.ts", specifier: "fs", kind: IMPORT_KIND.REQUIRE }],
    }));

    expect(callsOnly.errors).toEqual([
      { kind: "entry", message: "addModules missing setTopLevelStatements: src/calls.ts" },
      { kind: "coherence", message: "src/calls.ts is not a module" },
    ]);
    expect(dynamicOnly.errors).toEqual([
      { kind: "entry", message: "addModules missing setTopLevelStatements: src/dyn.ts" },
      { kind: "coherence", message: "src/dyn.ts is not a module" },
    ]);
    expect(requireOnly.errors).toEqual([
      { kind: "entry", message: "addModules missing setTopLevelStatements: src/req.ts" },
      { kind: "coherence", message: "src/req.ts is not a module" },
    ]);
    expect(callsOnly.model.modules.map((mod) => mod.path)).toEqual(["src/a.ts"]);
    expect(dynamicOnly.model.modules.map((mod) => mod.path)).toEqual(["src/a.ts"]);
    expect(requireOnly.model.modules.map((mod) => mod.path)).toEqual(["src/a.ts"]);
  });

  it("removeModules applies when the remaining import is removed too", () => {
    const base = frozen({
      modules: [moduleOf("src/a.ts"), moduleOf("src/b.ts")],
      imports: [
        importOf("src/a.ts", "./b.js", { target: { kind: IMPORT_TARGET_KIND.MODULE, path: "src/b.ts" }, line: 1 }),
        importOf("src/b.ts", "./a.js", { target: { kind: IMPORT_TARGET_KIND.MODULE, path: "src/a.ts" }, line: 2 }),
      ],
      calls: [callOf("src/a.ts", "foo", 1), callOf("src/b.ts", "bar", 2)],
      exports: [exportOf("src/a.ts", "A"), exportOf("src/b.ts", "B")],
      statements: new Map<string, readonly StatementKind[]>([
        ["src/a.ts", [STATEMENT_KIND.IMPORT, STATEMENT_KIND.EXPRESSION]],
        ["src/b.ts", [STATEMENT_KIND.IMPORT]],
      ]),
    });

    const result = apply(base, lists(32, {
      removeModules: [{ path: "src/a.ts" }],
      removeImports: [{ from: "src/b.ts", specifier: "./a.js" }],
      setTopLevelStatements: [{ module: "src/b.ts", kinds: [] }],
    }));

    expect(result.errors).toEqual([]);
    expect(result.model.modules).toEqual([moduleOf("src/b.ts")]);
    expect(result.model.imports).toEqual([]);
    expect(result.model.calls).toEqual([callOf("src/b.ts", "bar", 2)]);
    expect(result.model.exports).toEqual([exportOf("src/b.ts", "B")]);
    expect(result.model.statements.get("src/a.ts")).toBeUndefined();
    expect(result.model.statements.get("src/b.ts")).toEqual([]);
  });
});

function equivalenceView(model: RepoModel): unknown {
  return omitAt({
    ...model,
    imports: [...model.imports].sort(compareEquivImports),
    calls: [...model.calls].sort(compareEquivCalls),
  });
}

function compareEquivImports(a: ModelImport, b: ModelImport): number {
  return comparePath(a.from, b.from)
    || comparePath(a.specifier, b.specifier)
    || comparePath(a.kind, b.kind)
    || comparePath(targetKey(a.target), targetKey(b.target))
    || Number(a.typeOnly) - Number(b.typeOnly);
}

function compareEquivCalls(a: ModelCall, b: ModelCall): number {
  return comparePath(a.module, b.module) || comparePath(a.callee, b.callee);
}

function targetKey(target: ModelImport["target"]): string {
  if (target.kind === IMPORT_TARGET_KIND.MODULE) return `module:${target.path}`;
  if (target.kind === IMPORT_TARGET_KIND.EXTERNAL) return `external:${target.name}`;
  return IMPORT_TARGET_KIND.UNRESOLVED;
}

function omitAt(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((entry) => omitAt(entry));
  if (value instanceof Map) {
    return new Map([...value.entries()].map(([key, entry]) => [key, omitAt(entry)]));
  }
  if (value !== null && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value)) {
      if (key === "at") continue;
      out[key] = omitAt(entry);
    }
    return out;
  }
  return value;
}
