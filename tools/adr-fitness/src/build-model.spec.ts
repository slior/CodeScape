import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join } from "node:path";
import { fileURLToPath } from "node:url";
import { assertModelCoherence, buildModel } from "./build-model.js";
import { loadConfig } from "./config.js";
import {
  IMPORT_KIND,
  IMPORT_TARGET_KIND,
  STATEMENT_KIND,
  type Evidence,
  type ModelConfig,
  type ModelExport,
  type ModelImport,
  type ModelModule,
  type ModelPackage,
  type RepoModel,
  type StatementKind,
} from "./model.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "fixtures", "model-basic");

function built(options?: { readonly sourceOrder?: readonly string[] }): RepoModel {
  const result = buildModel(loadConfig(root), options);
  if (!result.ok) throw new Error(result.error);
  return result.model;
}

function projection(model: RepoModel): string {
  return JSON.stringify({
    imports: model.imports,
    calls: model.calls,
    exports: model.exports,
    modules: model.modules,
  });
}

const at = (file: string, line = 1): Evidence => ({ file, line });

function coherentModel(overrides: Partial<RepoModel> = {}): RepoModel {
  const path = "src/a.ts";
  return {
    packages: [],
    modules: [{ path, package: null, at: at(path) }],
    configs: [],
    imports: [],
    calls: [],
    exports: [],
    statements: new Map<string, readonly StatementKind[]>([[path, []]]),
    ...overrides,
  };
}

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

function mod(path: string, pkgName: string | null = null): ModelModule {
  return { path, package: pkgName, at: at(path) };
}

function cfg(
  path: string,
  raw: ModelConfig["raw"],
  compilerOptions: NonNullable<ModelConfig["compilerOptions"]>,
): ModelConfig {
  return { path, raw, compilerOptions, at: at(path) };
}

function imp(
  from: string,
  specifier: string,
  target: ModelImport["target"],
  kind: ModelImport["kind"] = IMPORT_KIND.DYNAMIC,
): ModelImport {
  return {
    from,
    specifier,
    target,
    kind,
    typeOnly: false,
    at: at(from),
  };
}

function exp(module: string, name: string, from: string | null): ModelExport {
  return { module, name, from, at: at(module) };
}

describe("buildModel", () => {
  it("builds a frozen model from model-basic", () => {
    const result = buildModel(loadConfig(root));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(Object.isFrozen(result.model)).toBe(true);
    expect(result.model.modules.map((m) => m.path)).toEqual(["src/index.ts", "src/util.ts"]);
  });

  it("resolves ./util.js to the util module", () => {
    const util = built().imports.find((entry) => entry.specifier === "./util.js");
    expect(util?.target).toEqual({ kind: IMPORT_TARGET_KIND.MODULE, path: "src/util.ts" });
  });

  it("resolves fs to node:fs", () => {
    const fsImport = built().imports.find((entry) => entry.specifier === "fs");
    expect(fsImport?.target).toEqual({ kind: IMPORT_TARGET_KIND.EXTERNAL, name: "node:fs" });
  });

  it("does not treat a checksDir file as a module", () => {
    expect(built().modules.map((m) => m.path)).not.toContain("docs/adrs/checks/001.ts");
  });

  it("does not treat a *.spec.ts file as a module", () => {
    expect(built().modules.map((m) => m.path)).not.toContain("src/index.spec.ts");
  });

  it("assigns the root package app to src/index.ts and src/util.ts", () => {
    const modules = built().modules;
    expect(modules.find((m) => m.path === "src/index.ts")?.package).toBe("app");
    expect(modules.find((m) => m.path === "src/util.ts")?.package).toBe("app");
  });

  it("JSON.stringifies the same sorted projection for reversed sourceOrder", () => {
    const forward = built({ sourceOrder: ["src/index.ts", "src/util.ts"] });
    const reversed = built({ sourceOrder: ["src/util.ts", "src/index.ts"] });
    expect(projection(forward)).toBe(projection(reversed));
  });

  it("uses the nested tsconfig when a shorter path is a suffix of it", () => {
    const tmp = mkdtempSync(join(tmpdir(), "adr-fitness-suffix-"));
    writeFileSync(join(tmp, "package.json"), JSON.stringify({ name: "app" }));
    mkdirSync(join(tmp, "lib"), { recursive: true });
    mkdirSync(join(tmp, "packages/lib"), { recursive: true });
    writeFileSync(
      join(tmp, "lib/tsconfig.json"),
      JSON.stringify({
        compilerOptions: { skipLibCheck: true, strict: false },
      }),
    );
    writeFileSync(
      join(tmp, "packages/lib/tsconfig.json"),
      JSON.stringify({
        compilerOptions: { strict: true, noUnusedLocals: true },
      }),
    );
    writeFileSync(
      join(tmp, "packages/lib/tsconfig.build.json"),
      JSON.stringify({ extends: "./tsconfig.json" }),
    );

    const result = buildModel(loadConfig(tmp));
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const nested = result.model.configs.find((c) => c.path === "packages/lib/tsconfig.json");
    expect(nested?.compilerOptions?.strict).toBe(true);
    expect(nested?.compilerOptions?.noUnusedLocals).toBe(true);
    expect(nested?.compilerOptions?.skipLibCheck).not.toBe(true);

    const child = result.model.configs.find((c) => c.path === "packages/lib/tsconfig.build.json");
    expect(child?.compilerOptions?.strict).toBe(true);
    expect(child?.compilerOptions?.noUnusedLocals).toBe(true);
    expect(child?.compilerOptions?.skipLibCheck).not.toBe(true);
  });

  it("stores outDir as an absolute path and still builds", () => {
    const tmp = mkdtempSync(join(tmpdir(), "adr-fitness-outdir-"));
    writeFileSync(join(tmp, "package.json"), JSON.stringify({ name: "app" }));
    writeFileSync(
      join(tmp, "tsconfig.json"),
      JSON.stringify({ compilerOptions: { outDir: "dist" } }),
    );

    const result = buildModel(loadConfig(tmp));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const tsconfig = result.model.configs.find((c) => c.path === "tsconfig.json");
    expect(typeof tsconfig?.compilerOptions?.outDir).toBe("string");
    expect(isAbsolute(String(tsconfig?.compilerOptions?.outDir))).toBe(true);
  });

  it("does not replace a disk extends target with a shorter in-model tsconfig.json suffix", () => {
    const tmp = mkdtempSync(join(tmpdir(), "adr-fitness-disk-extends-"));
    writeFileSync(join(tmp, "package.json"), JSON.stringify({ name: "app" }));
    writeFileSync(
      join(tmp, "tsconfig.json"),
      JSON.stringify({ compilerOptions: { strict: false } }),
    );
    mkdirSync(join(tmp, "src"), { recursive: true });
    writeFileSync(
      join(tmp, "src/tsconfig.json"),
      JSON.stringify({ extends: "../node_modules/dep/tsconfig.json" }),
    );
    mkdirSync(join(tmp, "node_modules/dep"), { recursive: true });
    writeFileSync(
      join(tmp, "node_modules/dep/tsconfig.json"),
      JSON.stringify({
        compilerOptions: { skipLibCheck: true, noUnusedLocals: true, strict: true },
      }),
    );

    const result = buildModel(loadConfig(tmp));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.model.configs.map((c) => c.path)).not.toContain("node_modules/dep/tsconfig.json");
    const nested = result.model.configs.find((c) => c.path === "src/tsconfig.json");
    expect(nested?.compilerOptions?.skipLibCheck).toBe(true);
    expect(nested?.compilerOptions?.noUnusedLocals).toBe(true);
    expect(nested?.compilerOptions?.strict).toBe(true);
  });
});

describe("assertModelCoherence", () => {
  it("returns null for the model-basic model", () => {
    expect(assertModelCoherence(built())).toBeNull();
  });

  it("returns a string when packages do not match package.json configs", () => {
    const model = coherentModel({
      packages: [pkg("app", "")],
    });
    expect(assertModelCoherence(model)).toEqual(expect.any(String));
  });

  it("returns a string when a tsconfig compilerOptions is not the converted form", () => {
    const model = coherentModel({
      configs: [
        cfg(
          "tsconfig.json",
          { compilerOptions: { module: "NodeNext", moduleResolution: "NodeNext" } },
          { module: "NodeNext", moduleResolution: "NodeNext" },
        ),
      ],
    });
    expect(assertModelCoherence(model)).toEqual(expect.any(String));
  });

  it("returns a string naming a statements key that is not a module path", () => {
    const ghost = "src/not-a-module.ts";
    const model = coherentModel({
      statements: new Map<string, readonly StatementKind[]>([
        ["src/a.ts", []],
        [ghost, [STATEMENT_KIND.EXPRESSION]],
      ]),
    });
    const message = assertModelCoherence(model);
    expect(message).toEqual(expect.any(String));
    expect(message).toContain(ghost);
  });

  it("returns a string when an import target module is missing", () => {
    const model = coherentModel({
      imports: [imp("src/a.ts", "./missing.js", { kind: IMPORT_TARGET_KIND.MODULE, path: "src/missing.ts" })],
    });
    expect(assertModelCoherence(model)).toEqual(expect.any(String));
  });

  it("returns a string when a module package name does not exist", () => {
    const model = coherentModel({
      modules: [mod("src/a.ts", "ghost-pkg")],
    });
    expect(assertModelCoherence(model)).toEqual(expect.any(String));
  });

  it("returns a string when import statement count differs from static imports", () => {
    const model = coherentModel({
      statements: new Map<string, readonly StatementKind[]>([["src/a.ts", [STATEMENT_KIND.IMPORT]]]),
    });
    expect(assertModelCoherence(model)).toEqual(expect.any(String));
  });

  it("returns a string when reexport statement count differs from reexport imports", () => {
    const model = coherentModel({
      statements: new Map<string, readonly StatementKind[]>([["src/a.ts", [STATEMENT_KIND.REEXPORT]]]),
    });
    expect(assertModelCoherence(model)).toEqual(expect.any(String));
  });

  it("returns a string when an export from has no matching reexport import", () => {
    const model = coherentModel({
      exports: [exp("src/a.ts", "x", "./m")],
    });
    expect(assertModelCoherence(model)).toEqual(expect.any(String));
  });
});
