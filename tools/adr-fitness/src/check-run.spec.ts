import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildModel } from "./build-model.js";
import { runClaimCheck, type ClaimCheckResult } from "./check-run.js";
import { loadConfig } from "./config.js";
import type { RepoModel } from "./model.js";
import { SELECTION_EMPTY } from "./query.js";
import { CHECK_STATUS, type ProjectConfig } from "./types.js";

const TIMEOUT_MS = 200;
const fixtures = join(dirname(fileURLToPath(import.meta.url)), "..", "fixtures");

const PREAMBLE = `import type { Query, Violation } from "adr-fitness";\n`;

function writeTree(root: string, files: Record<string, string>): void {
  for (const [rel, text] of Object.entries(files)) {
    const abs = join(root, rel);
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, text);
  }
}

function tempProject(files: Record<string, string>): { cfg: ProjectConfig; model: RepoModel } {
  const root = mkdtempSync(join(tmpdir(), "adr-run-"));
  writeTree(root, {
    "package.json": JSON.stringify({ name: "tmp" }),
    "src/a.ts": "export const n = 1;\n",
    ...files,
  });
  const cfg = loadConfig(root);
  const built = buildModel(cfg);
  if (!built.ok) throw new Error(built.error);
  return { cfg, model: built.model };
}

function run(
  project: { cfg: ProjectConfig; model: RepoModel },
  adrNumber: string,
  exportName: string,
  checkTimeoutMs?: number,
): ClaimCheckResult {
  const cfg = checkTimeoutMs === undefined ? project.cfg : { ...project.cfg, checkTimeoutMs };
  return runClaimCheck({ cfg, model: project.model, adrNumber, exportName });
}

function expectError(result: ClaimCheckResult): asserts result is { status: typeof CHECK_STATUS.ERROR; message: string } {
  expect(result.status).toBe(CHECK_STATUS.ERROR);
  if (result.status !== CHECK_STATUS.ERROR) throw new Error("expected error");
}

function expectViolation(
  result: ClaimCheckResult,
): asserts result is { status: typeof CHECK_STATUS.VIOLATION; violations: readonly { message: string }[] } {
  expect(result.status).toBe(CHECK_STATUS.VIOLATION);
  if (result.status !== CHECK_STATUS.VIOLATION) throw new Error("expected violation");
}

function fixtureProject(name: string): { cfg: ProjectConfig; model: RepoModel } {
  const cfg = loadConfig(join(fixtures, name));
  const built = buildModel(cfg);
  if (!built.ok) throw new Error(built.error);
  return { cfg, model: built.model };
}

describe("runClaimCheck", () => {
  it("passes checks-ok when src/** does not import node:fs", () => {
    const project = fixtureProject("checks-ok");
    expect(run(project, "001", "noFs")).toEqual({ status: CHECK_STATUS.PASS });
  });

  it("reports a violation when checks-violation imports fs", () => {
    const project = fixtureProject("checks-violation");
    const result = run(project, "001", "noFs");
    expectViolation(result);
    expect(result.violations.some((v) => /node:fs/.test(v.message) && v.file === "src/a.ts")).toBe(true);
  });

  it("times out a looping check body and still runs a later claim", () => {
    const project = tempProject({
      "docs/adrs/checks/001.ts": `${PREAMBLE}
export function loop(query: Query): readonly Violation[] {
  query.modules("src/**");
  while (true) {}
}
export function later(query: Query): readonly Violation[] {
  query.modules("src/**");
  return [];
}
`,
    });
    const looped = run(project, "001", "loop", TIMEOUT_MS);
    expectError(looped);
    expect(looped.message).toMatch(/timed out/);
    expect(looped.message).not.toMatch(/module evaluation/);
    expect(run(project, "001", "later", TIMEOUT_MS)).toEqual({ status: CHECK_STATUS.PASS });
  });

  it("times out an endless promise chain", () => {
    const project = tempProject({
      "docs/adrs/checks/001.ts": `${PREAMBLE}
export function chain(query: Query): readonly Violation[] {
  query.modules("src/**");
  function loop(): void {
    Promise.resolve().then(loop);
  }
  loop();
  return [];
}
`,
    });
    const result = run(project, "001", "chain", TIMEOUT_MS);
    expectError(result);
    expect(result.message).toMatch(/timed out/);
  });

  it("errors when the check returns a thenable", () => {
    const project = tempProject({
      "docs/adrs/checks/001.ts": `${PREAMBLE}
export function thenable(query: Query): readonly Violation[] {
  query.modules("src/**");
  return Promise.resolve([]) as unknown as readonly Violation[];
}
`,
    });
    const result = run(project, "001", "thenable");
    expectError(result);
    expect(result.message).toMatch(/thenable/i);
  });

  it("fails a claim that reads process, fetch, Date, Math.random, or requires a Node built-in", () => {
    const project = tempProject({
      "docs/adrs/checks/001.ts": `${PREAMBLE}
export function readProcess(query: Query): readonly Violation[] {
  query.modules("src/**");
  return process as unknown as readonly Violation[];
}
export function readFetch(query: Query): readonly Violation[] {
  query.modules("src/**");
  return fetch as unknown as readonly Violation[];
}
export function readDate(query: Query): readonly Violation[] {
  query.modules("src/**");
  return Date as unknown as readonly Violation[];
}
export function readRandom(query: Query): readonly Violation[] {
  query.modules("src/**");
  return Math.random as unknown as readonly Violation[];
}
`,
      "docs/adrs/checks/002.ts": `${PREAMBLE}
export function readFs(query: Query): readonly Violation[] {
  query.modules("src/**");
  const spec = "fs";
  return require(spec) as unknown as readonly Violation[];
}
`,
    });
    const processResult = run(project, "001", "readProcess");
    expectError(processResult);
    expect(processResult.message).toMatch(/process/);

    const fetchResult = run(project, "001", "readFetch");
    expectError(fetchResult);
    expect(fetchResult.message).toMatch(/fetch/);

    const dateResult = run(project, "001", "readDate");
    expectError(dateResult);
    expect(dateResult.message).toMatch(/Date/);

    const randomResult = run(project, "001", "readRandom");
    expectError(randomResult);
    expect(randomResult.message).toMatch(/Math\.random/);

    const fsResult = run(project, "002", "readFs");
    expectError(fsResult);
    expect(fsResult.message).toMatch(/fs/);
  });

  it("loads and runs export function and export const", () => {
    const project = tempProject({
      "docs/adrs/checks/001.ts": `${PREAMBLE}
export function asFn(query: Query): readonly Violation[] {
  query.modules("src/**");
  return [];
}
export const asConst = (query: Query): readonly Violation[] => {
  query.modules("src/**");
  return [];
};
`,
    });
    expect(run(project, "001", "asFn")).toEqual({ status: CHECK_STATUS.PASS });
    expect(run(project, "001", "asConst")).toEqual({ status: CHECK_STATUS.PASS });
  });

  it("shares module.exports for a helper imported twice and loads a helper cycle", () => {
    const project = tempProject({
      "docs/adrs/checks/helper.ts": `export const box = { runs: 0 };
box.runs += 1;
export function getBox() { return box; }
`,
      "docs/adrs/checks/other.ts": `import { box } from "./helper.js";
export function getBoxToo() { return box; }
`,
      "docs/adrs/checks/ping.ts": `import { pong } from "./pong.js";
export function ping(): string { return "ping"; }
export function viaPong(): string { return pong(); }
`,
      "docs/adrs/checks/pong.ts": `import { ping } from "./ping.js";
export function pong(): string { return ping() + "-pong"; }
`,
      "docs/adrs/checks/001.ts": `${PREAMBLE}
import { getBox } from "./helper.js";
import { getBoxToo } from "./other.js";
import { viaPong } from "./ping.js";
export function share(query: Query): readonly Violation[] {
  query.modules("src/**");
  const a = getBox();
  const b = getBoxToo();
  if (a !== b) return [{ message: "not same module.exports" }];
  if (a.runs !== 1) return [{ message: "helper top-level ran " + a.runs }];
  return [];
}
export function cycle(query: Query): readonly Violation[] {
  query.modules("src/**");
  const value = viaPong();
  if (value !== "ping-pong") return [{ message: value }];
  return [];
}
`,
    });
    expect(run(project, "001", "share")).toEqual({ status: CHECK_STATUS.PASS });
    expect(run(project, "001", "cycle")).toEqual({ status: CHECK_STATUS.PASS });
  });

  it("isolates helper state, globals, and prototypes across claims in either order", () => {
    const project = tempProject({
      "docs/adrs/checks/helper.ts": `let n = 0;
export function increment(): number {
  n += 1;
  return n;
}
`,
      "docs/adrs/checks/001.ts": `${PREAMBLE}
import { increment } from "./helper.js";
export function mutate(query: Query): readonly Violation[] {
  query.modules("src/**");
  if (increment() !== 1) return [{ message: "mutate counter" }];
  (Array.prototype as unknown as { adrFitnessMutated?: boolean }).adrFitnessMutated = true;
  (Object.prototype as unknown as { adrFitnessMutated?: boolean }).adrFitnessMutated = true;
  const modules = query.modules("src/**");
  (Object.getPrototypeOf(modules) as { adrFitnessMutated?: boolean }).adrFitnessMutated = true;
  (globalThis as unknown as { adrFitnessLeak?: number }).adrFitnessLeak = 1;
  return [];
}
export function observe(query: Query): readonly Violation[] {
  query.modules("src/**");
  const violations: Violation[] = [];
  if (increment() !== 1) violations.push({ message: "observe counter" });
  if ("adrFitnessLeak" in globalThis) violations.push({ message: "global leak" });
  if ("adrFitnessMutated" in Array.prototype) violations.push({ message: "Array leak" });
  if ("adrFitnessMutated" in Object.prototype) violations.push({ message: "Object leak" });
  const modules = query.modules("src/**");
  if ("adrFitnessMutated" in Object.getPrototypeOf(modules)) {
    violations.push({ message: "result proto leak" });
  }
  return violations;
}
`,
    });
    expect(Object.prototype.hasOwnProperty.call(Array.prototype, "adrFitnessMutated")).toBe(false);
    expect(run(project, "001", "mutate")).toEqual({ status: CHECK_STATUS.PASS });
    expect(run(project, "001", "observe")).toEqual({ status: CHECK_STATUS.PASS });
    expect(run(project, "001", "observe")).toEqual({ status: CHECK_STATUS.PASS });
    expect(run(project, "001", "mutate")).toEqual({ status: CHECK_STATUS.PASS });
    expect(Object.prototype.hasOwnProperty.call(Array.prototype, "adrFitnessMutated")).toBe(false);
  });

  it("leaves globalThis.exports, module, and require undefined inside a check", () => {
    const project = tempProject({
      "docs/adrs/checks/001.ts": `${PREAMBLE}
export function globals(query: Query): readonly Violation[] {
  query.modules("src/**");
  const violations: Violation[] = [];
  if (typeof (globalThis as { exports?: unknown }).exports !== "undefined") {
    violations.push({ message: "exports defined" });
  }
  if (typeof (globalThis as { module?: unknown }).module !== "undefined") {
    violations.push({ message: "module defined" });
  }
  if (typeof (globalThis as { require?: unknown }).require !== "undefined") {
    violations.push({ message: "require defined" });
  }
  return violations;
}
`,
    });
    expect(run(project, "001", "globals")).toEqual({ status: CHECK_STATUS.PASS });
  });

  it("times out looping check and helper files for every claim of that ADR and still runs another ADR", () => {
    const project = tempProject({
      "docs/adrs/checks/001.ts": `${PREAMBLE}
while (true) {}
export function one(query: Query): readonly Violation[] {
  query.modules("src/**");
  return [];
}
export function two(query: Query): readonly Violation[] {
  query.modules("src/**");
  return [];
}
`,
      "docs/adrs/checks/loop-helper.ts": `while (true) {}
export const x = 1;
`,
      "docs/adrs/checks/002.ts": `${PREAMBLE}
import { x } from "./loop-helper.js";
export function one(query: Query): readonly Violation[] {
  query.modules("src/**");
  void x;
  return [];
}
export function two(query: Query): readonly Violation[] {
  query.modules("src/**");
  void x;
  return [];
}
`,
      "docs/adrs/checks/003.ts": `${PREAMBLE}
export function ok(query: Query): readonly Violation[] {
  query.modules("src/**");
  return [];
}
`,
    });
    const first = run(project, "001", "one", TIMEOUT_MS);
    const second = run(project, "001", "two", TIMEOUT_MS);
    expectError(first);
    expectError(second);
    expect(first.message).toMatch(/timed out during module evaluation/);
    expect(first.message).toMatch(/001\.ts/);
    expect(second.message).toMatch(/timed out during module evaluation/);
    expect(second.message).toMatch(/001\.ts/);

    const helperOne = run(project, "002", "one", TIMEOUT_MS);
    const helperTwo = run(project, "002", "two", TIMEOUT_MS);
    expectError(helperOne);
    expectError(helperTwo);
    expect(helperOne.message).toMatch(/timed out during module evaluation/);
    expect(helperOne.message).toMatch(/loop-helper\.ts/);
    expect(helperTwo.message).toMatch(/timed out during module evaluation/);
    expect(helperTwo.message).toMatch(/loop-helper\.ts/);

    expect(run(project, "003", "ok", TIMEOUT_MS)).toEqual({ status: CHECK_STATUS.PASS });
  });

  it("fails claims when a helper's top-level throws", () => {
    const project = tempProject({
      "docs/adrs/checks/helper.ts": `throw new Error("helper-boom");
export const n = 1;
`,
      "docs/adrs/checks/001.ts": `${PREAMBLE}
import { n } from "./helper.js";
export function usesHelper(query: Query): readonly Violation[] {
  query.modules("src/**");
  void n;
  return [];
}
`,
    });
    const result = run(project, "001", "usesHelper");
    expectError(result);
    expect(result.message).toMatch(/helper-boom/);
  });

  it("names the .ts file and line in a thrown check's stack", () => {
    const source = `${PREAMBLE}export function boom(query: Query): readonly Violation[] {
  query.modules("src/**");
  throw new Error("from-check");
}
`;
    const throwLine = source.split("\n").findIndex((line) => line.includes("throw new Error(\"from-check\")")) + 1;
    const project = tempProject({ "docs/adrs/checks/001.ts": source });
    const result = run(project, "001", "boom");
    expectError(result);
    expect(result.message).toMatch(/from-check/);
    expect(result.message).toMatch(new RegExp(`001\\.ts:${throwLine}\\b`));
  });

  it("does not load NNN.tsx as a check file", () => {
    const project = tempProject({
      "docs/adrs/checks/001.tsx": `${PREAMBLE}
export function check(query: Query): readonly Violation[] {
  query.modules("src/**");
  throw new Error("tsx-check-executed");
}
`,
    });
    const result = run(project, "001", "check");
    expectError(result);
    expect(result.message).toMatch(/check file not found/);
    expect(result.message).not.toMatch(/tsx-check-executed/);
  });

  it("does not run a helper loaded only by computed require", () => {
    const project = tempProject({
      "docs/adrs/checks/helper.ts": `throw new Error("helper-body-ran");
export const n = 1;
`,
      "docs/adrs/checks/001.ts": `${PREAMBLE}
export function sneak(query: Query): readonly Violation[] {
  query.modules("src/**");
  const name = "./helper.js";
  require(name);
  return [];
}
`,
    });
    const result = run(project, "001", "sneak");
    expectError(result);
    expect(result.message).not.toMatch(/helper-body-ran/);
    expect(result.message).toMatch(/helper\.js|check closure/);
  });

  it("reports selection matched nothing and inspected nothing", () => {
    const project = tempProject({
      "docs/adrs/checks/001.ts": `${PREAMBLE}
export function emptySelect(query: Query): readonly Violation[] {
  query.modules("no-such/**");
  return [];
}
export function noInspect(query: Query): readonly Violation[] {
  return [];
}
`,
    });
    const empty = run(project, "001", "emptySelect");
    expectViolation(empty);
    expect(empty.violations.map((v) => v.message)).toEqual([SELECTION_EMPTY]);

    const none = run(project, "001", "noInspect");
    expectViolation(none);
    expect(none.violations.map((v) => v.message)).toEqual(["inspected nothing"]);
  });
});
