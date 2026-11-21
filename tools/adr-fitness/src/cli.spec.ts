import { jest } from "@jest/globals";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const runPlan = jest.fn(async () => ({ code: 0, text: "" }));

jest.unstable_mockModule("./plan-cmd.js", () => ({
  runPlan,
}));

const { CLI_EXIT, COMMAND, PLAN_USAGE, USAGE, main } = await import("./cli.js");

const fixtureRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "fixtures", "plan-none");
const planPath = "fixtures/plan-none/plan.md";

describe("main", () => {
  beforeEach(() => {
    runPlan.mockClear();
  });

  it("prints usage and exits 2 with no args", async () => {
    const err: string[] = [];
    const orig = process.stderr.write.bind(process.stderr);
    process.stderr.write = ((chunk: string | Uint8Array) => {
      err.push(String(chunk));
      return true;
    }) as typeof process.stderr.write;
    try {
      await expect(main([])).resolves.toBe(CLI_EXIT.USAGE);
      expect(err.join("")).toBe(USAGE);
    } finally {
      process.stderr.write = orig;
    }
  });

  it("prints plan usage and exits 2 when the plan path is missing", async () => {
    const err: string[] = [];
    const orig = process.stderr.write.bind(process.stderr);
    process.stderr.write = ((chunk: string | Uint8Array) => {
      err.push(String(chunk));
      return true;
    }) as typeof process.stderr.write;
    try {
      await expect(main([COMMAND.PLAN])).resolves.toBe(CLI_EXIT.USAGE);
      const stderr = err.join("");
      expect(stderr).toBe(PLAN_USAGE);
      expect(stderr).not.toMatch(/unknown command/);
    } finally {
      process.stderr.write = orig;
    }
  });

  it("resolves the plan path from cwd and passes the optional root", async () => {
    const out: string[] = [];
    const orig = process.stdout.write.bind(process.stdout);
    process.stdout.write = ((chunk: string | Uint8Array) => {
      out.push(String(chunk));
      return true;
    }) as typeof process.stdout.write;
    try {
      await main([COMMAND.PLAN, planPath, fixtureRoot]);
      expect(runPlan).toHaveBeenCalledWith(fixtureRoot, resolve(process.cwd(), planPath));
    } finally {
      process.stdout.write = orig;
    }
  });
});
