import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import ts from "typescript";
import { compilerOptionsFromRaw, packagesFromConfigs, parseConfigFiles } from "./configs.js";
import type { ModelConfig } from "./model.js";

function tempRoot(): string {
  return mkdtempSync(join(tmpdir(), "adr-fitness-configs-"));
}

function writeFiles(root: string, files: Record<string, string>): string[] {
  const paths: string[] = [];
  for (const [rel, text] of Object.entries(files)) {
    const abs = join(root, rel);
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, text);
    paths.push(abs);
  }
  return paths;
}

function configByPath(configs: readonly ModelConfig[], path: string): ModelConfig {
  const found = configs.find((c) => c.path === path);
  expect(found).toBeDefined();
  return found!;
}

describe("parseConfigFiles", () => {
  it("derives a package from package.json", () => {
    const root = tempRoot();
    const paths = writeFiles(root, {
      "package.json": JSON.stringify({
        name: "app",
        dependencies: { leftpad: "1.0.0" },
      }),
      "packages/foo/package.json": JSON.stringify({
        name: "foo",
        devDependencies: { jest: "29.0.0" },
        peerDependencies: { typescript: ">=5.0.0" },
      }),
    });
    const { configs, packages, error } = parseConfigFiles(root, paths);
    expect(error).toBeUndefined();
    expect(configs.map((c) => c.path)).toEqual(["package.json", "packages/foo/package.json"]);
    expect(configs.every((c) => c.at.line === 1)).toBe(true);
    expect(packages).toEqual([
      {
        name: "app",
        directory: "",
        dependencies: { leftpad: "1.0.0" },
        devDependencies: {},
        peerDependencies: {},
        at: { file: "package.json", line: 1 },
      },
      {
        name: "foo",
        directory: "packages/foo",
        dependencies: {},
        devDependencies: { jest: "29.0.0" },
        peerDependencies: { typescript: ">=5.0.0" },
        at: { file: "packages/foo/package.json", line: 1 },
      },
    ]);
  });

  it("merges tsconfig extends from another file in the model", () => {
    const root = tempRoot();
    const paths = writeFiles(root, {
      "tsconfig.base.json": JSON.stringify({
        compilerOptions: { strict: true, target: "ES2022" },
      }),
      "tsconfig.json": JSON.stringify({
        extends: "./tsconfig.base.json",
        compilerOptions: { skipLibCheck: true },
      }),
    });
    const { configs, error } = parseConfigFiles(root, paths);
    expect(error).toBeUndefined();
    const child = configByPath(configs, "tsconfig.json");
    expect(child.compilerOptions?.strict).toBe(true);
    expect(child.compilerOptions?.skipLibCheck).toBe(true);
    expect(child.raw).not.toHaveProperty("compileOnSave");
    expect(child.compilerOptions).not.toHaveProperty("configFilePath");
    expect(child.compilerOptions).not.toHaveProperty("pathsBasePath");
  });

  it("stores NodeNext module settings as numbers and JSON.stringifies", () => {
    const root = tempRoot();
    const paths = writeFiles(root, {
      "tsconfig.json": `{
        // comments and a trailing comma must parse
        "compilerOptions": {
          "module": "NodeNext",
          "moduleResolution": "NodeNext",
        }
      }`,
    });
    const { configs, error } = parseConfigFiles(root, paths);
    expect(error).toBeUndefined();
    const cfg = configByPath(configs, "tsconfig.json");
    expect(cfg.compilerOptions?.module).toBe(199);
    expect(cfg.compilerOptions?.moduleResolution).toBe(99);
    expect(cfg.raw).not.toHaveProperty("compileOnSave");
    expect(cfg.compilerOptions).not.toHaveProperty("configFilePath");
    expect(cfg.compilerOptions).not.toHaveProperty("pathsBasePath");
    expect(() => JSON.stringify(cfg)).not.toThrow();
  });

  it("returns error when extends is missing from disk and the model", () => {
    const root = tempRoot();
    const paths = writeFiles(root, {
      "tsconfig.json": JSON.stringify({
        extends: "./missing-base.json",
        compilerOptions: { strict: true },
      }),
    });
    const { error } = parseConfigFiles(root, paths);
    expect(error).toBe("tsconfig.json");
  });
});

describe("packagesFromConfigs", () => {
  it("reads a dependency from in-memory raw instead of the file", () => {
    const root = tempRoot();
    writeFiles(root, {
      "package.json": JSON.stringify({ name: "app" }),
    });
    const configs: ModelConfig[] = [{
      path: "package.json",
      raw: { name: "app", dependencies: { "left-pad": "1.0.0" } },
      at: { file: "package.json", line: 1 },
    }];

    expect(packagesFromConfigs(configs)).toEqual([{
      name: "app",
      directory: "",
      dependencies: { "left-pad": "1.0.0" },
      devDependencies: {},
      peerDependencies: {},
      at: { file: "package.json", line: 1 },
    }]);
    expect(JSON.parse(readFileSync(join(root, "package.json"), "utf8"))).toEqual({ name: "app" });
  });
});

describe("compilerOptionsFromRaw", () => {
  it("follows an in-memory extends and does not re-read that file from disk", () => {
    const root = tempRoot();
    writeFiles(root, {
      "tsconfig.base.json": JSON.stringify({
        compilerOptions: { strict: false, target: "ES2015" },
      }),
      "tsconfig.json": JSON.stringify({
        extends: "./tsconfig.base.json",
        compilerOptions: { strict: true },
      }),
    });
    const base: ModelConfig = {
      path: "tsconfig.base.json",
      raw: { compilerOptions: { strict: true, target: "ES2022" } },
      at: { file: "tsconfig.base.json", line: 1 },
    };
    const child: ModelConfig = {
      path: "tsconfig.json",
      raw: { extends: "./tsconfig.base.json", compilerOptions: { skipLibCheck: true } },
      at: { file: "tsconfig.json", line: 1 },
    };

    const options = compilerOptionsFromRaw(root, child, [base, child]);
    expect(options?.strict).toBe(true);
    expect(options?.skipLibCheck).toBe(true);
    expect(options?.target).toBe(ts.ScriptTarget.ES2022);
    expect(options?.target).not.toBe(ts.ScriptTarget.ES2015);
  });
});
