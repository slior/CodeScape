import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseConfigFiles } from "./configs.js";
import { IMPORT_TARGET_KIND, type ImportTarget, type ModelConfig } from "./model.js";
import { governingTsconfigPath, resolveImportTarget } from "./resolve.js";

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
