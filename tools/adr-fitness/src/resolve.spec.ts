import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseConfigFiles } from "./configs.js";
import { IMPORT_TARGET_KIND, type ImportTarget, type ModelConfig } from "./model.js";
import {
  effectiveTsconfig,
  governingTsconfigPath,
  isSolutionTsconfig,
  resolveImportTarget,
  tsconfigCoversModule,
} from "./resolve.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "fixtures", "model-tsconfig");

const MODULES = new Set([
  "src/app.ts",
  "src/util.ts",
  "from-spec/util.ts",
  "packages/nested/src/index.ts",
  "packages/nested/src/util.ts",
  "packages/nested/src/override/util.ts",
  "packages/nested/from-spec/util.ts",
]);

const CONFIG_RELS = [
  "tsconfig.spec.json",
  "tsconfig.json",
  "packages/nested/tsconfig.spec.json",
  "packages/nested/tsconfig.json",
  "package.json",
  "packages/nested/package.json",
];

function loadConfigs(): ModelConfig[] {
  const { configs, error } = parseConfigFiles(
    root,
    CONFIG_RELS.map((rel) => join(root, rel)),
  );
  if (error !== undefined) throw new Error(error);
  return configs;
}

function resolve(
  fromModule: string,
  specifier: string,
  configs: readonly ModelConfig[],
  modules: ReadonlySet<string> = MODULES,
): ImportTarget {
  return resolveImportTarget({
    root,
    fromModule,
    specifier,
    modules,
    configs,
  });
}

describe("governingTsconfigPath", () => {
  it("returns the nearer tsconfig.json over an outer one", () => {
    expect(
      governingTsconfigPath("packages/nested/src/index.ts", [
        "tsconfig.json",
        "packages/nested/tsconfig.json",
      ]),
    ).toBe("packages/nested/tsconfig.json");
  });

  it("ignores tsconfig.spec.json even when it is listed first", () => {
    expect(
      governingTsconfigPath("src/app.ts", ["tsconfig.spec.json", "tsconfig.json"]),
    ).toBe("tsconfig.json");
  });

  it("returns null when no ancestor tsconfig.json exists", () => {
    expect(governingTsconfigPath("src/app.ts", ["tsconfig.spec.json"])).toBeNull();
  });
});

describe("resolveImportTarget", () => {
  const configs = loadConfigs();

  it("treats fs and node:fs as the same node: builtin", () => {
    expect(resolve("src/app.ts", "fs", configs)).toEqual({
      kind: IMPORT_TARGET_KIND.EXTERNAL,
      name: "node:fs",
    });
    expect(resolve("src/app.ts", "node:fs", configs)).toEqual({
      kind: IMPORT_TARGET_KIND.EXTERNAL,
      name: "node:fs",
    });
    expect(resolve("src/app.ts", "fs/promises", configs)).toEqual({
      kind: IMPORT_TARGET_KIND.EXTERNAL,
      name: "node:fs/promises",
    });
  });

  it("keeps the scoped package name for a subpath", () => {
    expect(resolve("src/app.ts", "@scope/pkg/sub", configs)).toEqual({
      kind: IMPORT_TARGET_KIND.EXTERNAL,
      name: "@scope/pkg",
    });
  });

  it("resolves a paths mapping to a model module", () => {
    expect(resolve("src/app.ts", "@app/util", configs)).toEqual({
      kind: IMPORT_TARGET_KIND.MODULE,
      path: "src/util.ts",
    });
  });

  it("uses the nearer tsconfig.json instead of the outer paths mapping", () => {
    expect(resolve("packages/nested/src/index.ts", "@app/util", configs)).toEqual({
      kind: IMPORT_TARGET_KIND.MODULE,
      path: "packages/nested/src/override/util.ts",
    });
  });

  it("returns unresolved for a missing relative specifier", () => {
    expect(resolve("src/app.ts", "./missing", configs)).toEqual({ kind: IMPORT_TARGET_KIND.UNRESOLVED });
  });

  it("returns external by name for a bare uninstalled package", () => {
    expect(resolve("src/app.ts", "definitely-not-installed-xyz", configs)).toEqual({
      kind: IMPORT_TARGET_KIND.EXTERNAL,
      name: "definitely-not-installed-xyz",
    });
  });

  it("follows tsconfig.json paths when tsconfig.spec.json is listed first", () => {
    expect(configs[0]?.path).toBe("tsconfig.spec.json");
    expect(resolve("src/app.ts", "@app/util", configs)).toEqual({
      kind: IMPORT_TARGET_KIND.MODULE,
      path: "src/util.ts",
    });
    expect(resolve("packages/nested/src/index.ts", "@nested/util", configs)).toEqual({
      kind: IMPORT_TARGET_KIND.MODULE,
      path: "packages/nested/src/util.ts",
    });
  });

  it("leaves ./util.js unresolved when no ancestor tsconfig.json exists", () => {
    const withoutJson = configs.filter((c) => !c.path.endsWith("/tsconfig.json") && c.path !== "tsconfig.json");
    expect(withoutJson.some((c) => c.path.endsWith("tsconfig.json"))).toBe(false);
    expect(
      resolve("src/app.ts", "./util.js", withoutJson, new Set(["src/app.ts", "src/util.ts"])),
    ).toEqual({ kind: IMPORT_TARGET_KIND.UNRESOLVED });
  });

  it("maps ./types.js to types.d.ts under empty compiler options", () => {
    expect(resolve("src/app.ts", "./types.js", [], new Set(["src/types.d.ts"]))).toEqual({
      kind: IMPORT_TARGET_KIND.MODULE,
      path: "src/types.d.ts",
    });
  });

  it("maps ./util.js to util.ts under a NodeNext governing tsconfig", () => {
    const rootConfig = configs.find((c) => c.path === "tsconfig.json");
    expect(rootConfig?.compilerOptions?.module).toBe(199);
    expect(rootConfig?.compilerOptions?.moduleResolution).toBe(99);
    expect(resolve("src/app.ts", "./util.js", configs, new Set(["src/app.ts", "src/util.ts"]))).toEqual({
      kind: IMPORT_TARGET_KIND.MODULE,
      path: "src/util.ts",
    });
  });
});

describe("solution-style tsconfig and Bundler resolution", () => {
  const solutionRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "fixtures", "model-solution");
  const solutionModules = new Set([
    "src/app.ts",
    "src/app.spec.ts",
    "src/util.ts",
    "web/src/main.ts",
    "web/src/helpers.ts",
    "scripts/a.ts",
    "scripts/b.ts",
  ]);
  const solutionConfigs = (() => {
    const { configs, error } = parseConfigFiles(
      solutionRoot,
      ["tsconfig.json", "tsconfig.lib.json", "tsconfig.spec.json", "web/tsconfig.json"].map((rel) =>
        join(solutionRoot, rel),
      ),
    );
    if (error !== undefined) throw new Error(error);
    return configs;
  })();

  function configAt(path: string): ModelConfig {
    const found = solutionConfigs.find((c) => c.path === path);
    if (found === undefined) throw new Error(`no config ${path}`);
    return found;
  }

  function resolveIn(fromModule: string, specifier: string, configs: readonly ModelConfig[] = solutionConfigs): ImportTarget {
    return resolveImportTarget({
      root: solutionRoot,
      fromModule,
      specifier,
      modules: solutionModules,
      configs,
    });
  }

  it("recognizes a references-only tsconfig as solution-style", () => {
    expect(isSolutionTsconfig(configAt("tsconfig.json").raw)).toBe(true);
    expect(isSolutionTsconfig(configAt("tsconfig.lib.json").raw)).toBe(false);
    expect(isSolutionTsconfig({ references: [{ path: "./a" }], include: ["src"], files: [] })).toBe(false);
    expect(isSolutionTsconfig({ references: [], files: [] })).toBe(false);
  });

  it("matches include, exclude, and a bare directory include the way tsc does", () => {
    expect(tsconfigCoversModule(configAt("tsconfig.lib.json"), "src/app.ts")).toBe(true);
    expect(tsconfigCoversModule(configAt("tsconfig.lib.json"), "src/app.spec.ts")).toBe(false);
    expect(tsconfigCoversModule(configAt("tsconfig.spec.json"), "src/app.spec.ts")).toBe(true);
    expect(tsconfigCoversModule(configAt("tsconfig.lib.json"), "scripts/a.ts")).toBe(false);
    expect(tsconfigCoversModule(configAt("tsconfig.json"), "src/app.ts")).toBe(false);
  });

  it("follows references to the first config that covers the module", () => {
    expect(effectiveTsconfig("src/app.ts", solutionConfigs)?.path).toBe("tsconfig.lib.json");
    expect(effectiveTsconfig("src/app.spec.ts", solutionConfigs)?.path).toBe("tsconfig.spec.json");
  });

  it("keeps the nearer tsconfig.json over the referenced directory project", () => {
    expect(effectiveTsconfig("web/src/main.ts", solutionConfigs)?.path).toBe("web/tsconfig.json");
  });

  it("falls back to the solution tsconfig when no reference covers the module", () => {
    expect(effectiveTsconfig("scripts/a.ts", solutionConfigs)?.path).toBe("tsconfig.json");
    expect(resolveIn("scripts/a.ts", "./b.js")).toEqual({ kind: IMPORT_TARGET_KIND.UNRESOLVED });
  });

  it("maps ./util.js to util.ts through the referenced NodeNext config", () => {
    expect(resolveIn("src/app.ts", "./util.js")).toEqual({ kind: IMPORT_TARGET_KIND.MODULE, path: "src/util.ts" });
    expect(resolveIn("src/app.spec.ts", "./util.js")).toEqual({
      kind: IMPORT_TARGET_KIND.MODULE,
      path: "src/util.ts",
    });
  });

  it("leaves ./util.js unresolved when the referenced config is not in the model", () => {
    const withoutLib = solutionConfigs.filter((c) => c.path !== "tsconfig.lib.json" && c.path !== "tsconfig.spec.json");
    expect(resolveIn("src/app.ts", "./util.js", withoutLib)).toEqual({ kind: IMPORT_TARGET_KIND.UNRESOLVED });
  });

  it("maps ./helpers.js to helpers.ts under Bundler resolution", () => {
    const web = configAt("web/tsconfig.json");
    expect(web.compilerOptions?.moduleResolution).toBe(100);
    expect(resolveIn("web/src/main.ts", "./helpers.js")).toEqual({
      kind: IMPORT_TARGET_KIND.MODULE,
      path: "web/src/helpers.ts",
    });
  });
});
