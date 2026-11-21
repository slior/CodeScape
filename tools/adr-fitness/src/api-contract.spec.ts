import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { computeApiContract, shippedApiContract } from "./api-contract.js";
import { buildModel } from "./build-model.js";
import { loadConfig } from "./config.js";
import { toPosix } from "./paths.js";

const packageRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const srcDir = join(packageRoot, "src");
const fixtureRoot = join(packageRoot, "fixtures", "api-contract-ref");
const checkFile = join(fixtureRoot, "check.ts");
const noModelFile = join(fixtureRoot, "no-model-module.ts");
const tsc = createRequire(import.meta.url).resolve("typescript/bin/tsc");

const QUERY_MEMBERS = [
  "callsIn",
  "configValue",
  "configs",
  "exportsOf",
  "importersOf",
  "importsFrom",
  "modules",
  "packages",
  "statementsOf",
] as const;

const COMPILER_OPTIONS = {
  strict: true,
  exactOptionalPropertyTypes: true,
  noEmit: true,
  module: "NodeNext",
  moduleResolution: "NodeNext",
  moduleDetection: "force",
  target: "ES2022",
  baseUrl: ".",
} as const;

function runTsc(args: readonly string[], cwd: string): { status: number | null; out: string } {
  const result = spawnSync(process.execPath, [tsc, ...args], { cwd, encoding: "utf8" });
  return { status: result.status, out: `${result.stdout}${result.stderr}` };
}

function writeTmpTsconfig(dir: string, files: readonly string[], typesPath: string): string {
  const tsconfigPath = join(dir, "tsconfig.json");
  writeFileSync(
    tsconfigPath,
    `${JSON.stringify(
      {
        compilerOptions: {
          ...COMPILER_OPTIONS,
          paths: { "adr-fitness": [typesPath] },
        },
        files: [...files],
      },
      null,
      2,
    )}\n`,
  );
  return tsconfigPath;
}

function emitApiDeclarations(tmp: string): string {
  const dist = join(tmp, "dist");
  mkdirSync(dist, { recursive: true });
  const emitted = runTsc(["-p", "tsconfig.lib.json", "--emitDeclarationOnly", "--outDir", dist], packageRoot);
  expect(emitted.status).toBe(0);
  return join(dist, "api.d.ts");
}

function typecheckFile(dir: string, file: string, typesPath: string): { status: number | null; out: string } {
  const tsconfig = writeTmpTsconfig(dir, [file], typesPath);
  return runTsc(["--noEmit", "-p", tsconfig], dir);
}

describe("api-contract snapshot", () => {
  it("regenerates the shipped api-contract.json byte-for-byte", () => {
    const result = buildModel(loadConfig(fixtureRoot));
    if (!result.ok) throw new Error(result.error);
    const generated = computeApiContract(result.model);
    const shipped = shippedApiContract();
    expect(generated).toBe(shipped);
    expect(shipped).toBe(readFileSync(join(srcDir, "api-contract.json"), "utf8"));
    expect(shipped.endsWith("\n")).toBe(true);
  });

  it("calls every Query member in the reference fixture", () => {
    const text = readFileSync(checkFile, "utf8");
    for (const member of QUERY_MEMBERS) {
      expect(text).toContain(`query.${member}(`);
    }
    expect(text).toContain('import type { Check, Module, Query, Violation } from "adr-fitness"');
  });

  it("keeps a missing configValue distinct from a present JSON null", () => {
    const result = buildModel(loadConfig(fixtureRoot));
    if (!result.ok) throw new Error(result.error);
    const { configValue } = JSON.parse(computeApiContract(result.model)) as {
      configValue: { nullable: unknown; allowEmptyMissing?: unknown };
    };
    expect(configValue.nullable).toBeNull();
    expect(Object.hasOwn(configValue, "nullable")).toBe(true);
    expect(Object.hasOwn(configValue, "allowEmptyMissing")).toBe(false);
    expect(configValue.allowEmptyMissing).not.toEqual(configValue.nullable);
  });

  it("replaces only the fixture-root prefix in absolute compilerOptions paths", () => {
    const result = buildModel(loadConfig(fixtureRoot));
    if (!result.ok) throw new Error(result.error);
    const generated = computeApiContract(result.model);
    expect(generated).not.toContain("<abs:");
    expect(generated).not.toContain(toPosix(fixtureRoot));
    expect(generated).not.toMatch(/\/Users\//);
    const parsed = JSON.parse(generated) as {
      configs: { globString: Array<{ path: string; compilerOptions?: { baseUrl?: unknown; module?: unknown } }> };
    };
    const tsconfig = parsed.configs.globString.find((entry) => entry.path === "tsconfig.json");
    expect(tsconfig?.compilerOptions?.baseUrl).toBe("fixtures/api-contract-ref");
    expect(tsconfig?.compilerOptions?.module).toBe(199);
  });
});

describe("public names via emitted api.d.ts", () => {
  let tmp: string;
  let apiDts: string;

  beforeAll(() => {
    tmp = mkdtempSync(join(tmpdir(), "adr-fitness-api-contract-"));
    apiDts = emitApiDeclarations(tmp);
  });

  afterAll(() => {
    rmSync(tmp, { recursive: true, force: true });
  });

  it("typechecks check.ts against emitted api.d.ts", () => {
    const dir = join(tmp, "check");
    mkdirSync(dir);
    const result = typecheckFile(dir, checkFile, apiDts);
    expect(result.out).toBe("");
    expect(result.status).toBe(0);
  });

  it("rejects ModelModule from emitted api.d.ts with TS2305", () => {
    const dir = join(tmp, "no-model");
    mkdirSync(dir);
    const result = typecheckFile(dir, noModelFile, apiDts);
    expect(result.status).not.toBe(0);
    expect(result.out).toContain("TS2305");
    expect(result.out).toMatch(/ModelModule/);
  });
});

describe("public names via adr-fitness.d.ts", () => {
  it("typechecks check.ts with the fixture tsconfig", () => {
    const result = runTsc(["--noEmit", "-p", join(fixtureRoot, "tsconfig.json")], fixtureRoot);
    expect(result.out).toBe("");
    expect(result.status).toBe(0);
  });

  it("rejects ModelModule with the fixture no-model tsconfig", () => {
    const result = runTsc(["--noEmit", "-p", join(fixtureRoot, "tsconfig.no-model-module.json")], fixtureRoot);
    expect(result.status).not.toBe(0);
    expect(result.out).toContain("TS2305");
    expect(result.out).toMatch(/ModelModule/);
  });
});
