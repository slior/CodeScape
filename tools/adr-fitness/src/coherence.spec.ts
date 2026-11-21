import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildModel } from "./build-model.js";
import { assertModelCoherence } from "./coherence.js";
import { loadConfig } from "./config.js";
import {
  IMPORT_KIND,
  IMPORT_TARGET_KIND,
  STATEMENT_KIND,
  type ModelImport,
  type RepoModel,
  type StatementKind,
} from "./model.js";

const fixture = join(dirname(fileURLToPath(import.meta.url)), "..", "fixtures", "model-basic");

function baseModel(overrides: Partial<RepoModel> = {}): RepoModel {
  const path = "src/a.ts";
  return {
    packages: [],
    modules: [{ path, package: null, at: { file: path, line: 1 } }],
    configs: [],
    imports: [],
    calls: [],
    exports: [],
    statements: new Map<string, readonly StatementKind[]>([[path, []]]),
    ...overrides,
  };
}

describe("assertModelCoherence", () => {
  it("returns null for a coherent model", () => {
    const result = buildModel(loadConfig(fixture));
    if (!result.ok) throw new Error(result.error);
    expect(assertModelCoherence(result.model, fixture)).toBeNull();
  });

  it("returns a string for a dangling import", () => {
    const dangling: ModelImport = {
      from: "src/a.ts",
      specifier: "./missing.js",
      target: { kind: IMPORT_TARGET_KIND.MODULE, path: "src/missing.ts" },
      kind: IMPORT_KIND.DYNAMIC,
      typeOnly: false,
      at: { file: "src/a.ts", line: 1 },
    };
    const message = assertModelCoherence(baseModel({ imports: [dangling] }));
    expect(message).toEqual(expect.any(String));
    expect(message).toContain("src/missing.ts");
  });

  it("returns a string naming a statements key that is not a module path", () => {
    const ghost = "src/not-a-module.ts";
    const model = baseModel({
      statements: new Map<string, readonly StatementKind[]>([
        ["src/a.ts", []],
        [ghost, [STATEMENT_KIND.EXPRESSION]],
      ]),
    });
    const message = assertModelCoherence(model);
    expect(message).toEqual(expect.any(String));
    expect(message).toContain(ghost);
  });

  it("returns a string when a package.json name is not a string", () => {
    const path = "packages/lib/package.json";
    const message = assertModelCoherence(
      baseModel({
        configs: [
          {
            path,
            raw: { name: 1 },
            at: { file: path, line: 1 },
          },
        ],
      }),
    );
    expect(message).toEqual(expect.any(String));
    expect(message).toContain("name must be a string");
    expect(message).toContain(path);
  });
});
