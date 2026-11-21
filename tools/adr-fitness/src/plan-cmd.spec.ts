import { cpSync, existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { runCheck } from "./check-cmd.js";
import { DECLARED_CHANGES_ERROR } from "./declared-changes.js";
import { runPlan } from "./plan-cmd.js";
import { CHECK_STATUS, META_RULE } from "./types.js";

const fixtures = join(dirname(fileURLToPath(import.meta.url)), "..", "fixtures");

interface PlanReport {
  planPath: string;
  blockFound: boolean;
  blockErrors: string[];
  entryErrors: string[];
  metaFailures: { rule: number; message: string; adr?: string; file?: string }[];
  claims: {
    id: string;
    status: string;
    reason?: string;
    message?: string;
    file?: string;
    line?: number;
  }[];
  counts: {
    pass: number;
    violation: number;
    notCovered: number;
    notCoveredBy: {
      spec: number;
      llm: number;
      manual: number;
      none: number;
      superseded: number;
      notEvaluated: number;
    };
  };
}

const VIOLATION_FIXTURES = [
  "plan-add-package",
  "plan-remove-package",
  "plan-add-module",
  "plan-remove-module",
  "plan-remove-import",
  "plan-add-dep",
  "plan-remove-dep",
  "plan-set-config",
  "plan-remove-config",
  "plan-remove-call",
  "plan-remove-export",
  "plan-set-statements",
] as const;

function fence(body: string): string {
  return `# Plan\n\n\`\`\`adr-fitness\n${body}\`\`\`\n`;
}

const INVALID_REFERENCE_ROWS: readonly {
  row: string;
  body: string;
  config?: string;
}[] = [
  {
    row: "addPackages",
    config: '{ "adrDir": "docs/adrs", "configFiles": ["package.json"] }\n',
    body: "addPackages:\n  - name: extra\n    directory: packages/extra\n",
  },
  {
    row: "removePackages",
    body: "removePackages:\n  - name: no-such\n",
  },
  {
    row: "addModules",
    body: "addModules:\n  - path: src/new.ts\n",
  },
  {
    row: "removeModules",
    body: "removeModules:\n  - path: src/nope.ts\n",
  },
  {
    row: "addImports",
    body: "addImports:\n  - from: src/nope.ts\n    specifier: fs\n",
  },
  {
    row: "addPackageDependencies",
    body: "addPackageDependencies:\n  - package: no-such\n    dependency: left-pad\n    version: \"1.0.0\"\n",
  },
  {
    row: "removePackageDependencies",
    body: "removePackageDependencies:\n  - package: app\n    dependency: no-such\n",
  },
  {
    row: "setConfig",
    body: "setConfig:\n  - file: package.json\n    path: /dependencies/left-pad\n    value: \"1.0.0\"\n",
  },
  {
    row: "addCalls",
    body: "addCalls:\n  - module: src/nope.ts\n    callee: eval\n",
  },
  {
    row: "removeCalls",
    body: "removeCalls:\n  - module: src/a.ts\n    callee: no-such\n",
  },
  {
    row: "addExports",
    body: "addExports:\n  - module: src/nope.ts\n    name: secret\n",
  },
  {
    row: "setTopLevelStatements",
    body: "setTopLevelStatements:\n  - module: src/nope.ts\n    kinds: []\n",
  },
];

async function runFixture(name: string): Promise<{ code: number; report: PlanReport }> {
  const root = join(fixtures, name);
  const { code, text } = await runPlan(root, join(root, "plan.md"));
  const report = JSON.parse(text) as PlanReport;
  expect(report.planPath).toBe("plan.md");
  return { code, report };
}

describe("runPlan", () => {
  it("passes plan-none when the declared changes are none", async () => {
    const { code, report } = await runFixture("plan-none");
    expect(code).toBe(0);
    expect(report.blockFound).toBe(true);
    expect(report.blockErrors).toEqual([]);
    expect(report.entryErrors).toEqual([]);
    expect(report.metaFailures).toEqual([]);
    expect(report.claims).toEqual([{ id: "001.1", status: CHECK_STATUS.PASS }]);
    expect(report.counts).toEqual({
      pass: 1,
      violation: 0,
      notCovered: 0,
      notCoveredBy: {
        spec: 0,
        llm: 0,
        manual: 0,
        none: 0,
        superseded: 0,
        notEvaluated: 0,
      },
    });
  });

  it("fails plan-add-import on the check after a coherent overlay", async () => {
    const { code, report } = await runFixture("plan-add-import");
    expect(code).toBe(1);
    expect(report.entryErrors).toEqual([]);
    expect(report.blockErrors).toEqual([]);
    expect(report.claims).toEqual([
      expect.objectContaining({ id: "001.1", status: CHECK_STATUS.VIOLATION }),
    ]);
    const claim = report.claims[0];
    expect(claim?.message).toMatch(/node:fs/);
  });

  it("runCheck on a written fs import reports the same message as plan-add-import", async () => {
    const { report } = await runFixture("plan-add-import");
    const planMessage = report.claims[0]?.message;
    const root = mkdtempSync(join(tmpdir(), "adr-fitness-plan-fs-"));
    cpSync(join(fixtures, "plan-add-import"), root, { recursive: true });
    writeFileSync(join(root, "src/added.ts"), 'import "fs";\n');
    const checked = await runCheck(root);
    expect(checked.code).toBe(1);
    expect(checked.text).toContain(planMessage);
  });

  it("passes plan-add-import when the specifier is node:fs", async () => {
    const root = mkdtempSync(join(tmpdir(), "adr-fitness-plan-node-fs-"));
    cpSync(join(fixtures, "plan-add-import"), root, { recursive: true });
    writeFileSync(join(root, "plan.md"), `# Plan

\`\`\`adr-fitness
addModules:
  - path: src/added.ts
addImports:
  - from: src/added.ts
    specifier: node:fs
setTopLevelStatements:
  - module: src/added.ts
    kinds: [import]
\`\`\`
`);
    const { code, text } = await runPlan(root, join(root, "plan.md"));
    const report = JSON.parse(text) as PlanReport;
    expect(code).toBe(0);
    expect(report.entryErrors).toEqual([]);
    expect(report.claims).toEqual([
      expect.objectContaining({ id: "001.1", status: CHECK_STATUS.PASS }),
    ]);
  });

  it("fails plan-block-missing with blockFound false", async () => {
    const { code, report } = await runFixture("plan-block-missing");
    expect(code).toBe(1);
    expect(report.blockFound).toBe(false);
    expect(report.blockErrors).toEqual([DECLARED_CHANGES_ERROR.MISSING_BLOCK]);
    expect(report.entryErrors).toEqual([]);
    expect(report.claims).toEqual([
      { id: "001.1", status: "not-covered", reason: "not-evaluated" },
    ]);
  });

  it("fails plan-block-double with blockFound true", async () => {
    const { code, report } = await runFixture("plan-block-double");
    expect(code).toBe(1);
    expect(report.blockFound).toBe(true);
    expect(report.blockErrors).toEqual([DECLARED_CHANGES_ERROR.MULTIPLE_BLOCKS]);
    expect(report.claims).toEqual([
      { id: "001.1", status: "not-covered", reason: "not-evaluated" },
    ]);
  });

  it("fails plan-block-malformed without running checks", async () => {
    const { code, report } = await runFixture("plan-block-malformed");
    expect(code).toBe(1);
    expect(report.blockFound).toBe(true);
    expect(report.blockErrors.length).toBeGreaterThan(0);
    expect(report.entryErrors).toEqual([]);
    expect(report.claims).toEqual([
      { id: "001.1", status: "not-covered", reason: "not-evaluated" },
    ]);
  });

  it("fails plan-entry-bad and still runs checks", async () => {
    const { code, report } = await runFixture("plan-entry-bad");
    expect(code).toBe(1);
    expect(report.entryErrors.length).toBeGreaterThan(0);
    expect(report.entryErrors.some((message) => message.includes("fs"))).toBe(true);
    expect(report.blockErrors).toEqual([]);
    expect(report.claims).toEqual([{ id: "001.1", status: CHECK_STATUS.PASS }]);
  });

  it("passes plan-unevaluated with four not-covered reasons", async () => {
    const { code, report } = await runFixture("plan-unevaluated");
    expect(code).toBe(0);
    expect(report.metaFailures).toEqual([]);
    expect(report.blockErrors).toEqual([]);
    expect(report.entryErrors).toEqual([]);
    expect(report.claims).toEqual([
      { id: "001.1", status: "not-covered", reason: "none" },
      { id: "001.2", status: "not-covered", reason: "manual" },
      { id: "001.3", status: "not-covered", reason: "llm" },
      { id: "001.4", status: "not-covered", reason: CHECK_STATUS.SPEC },
    ]);
    expect(report.counts.pass).toBe(0);
    expect(report.counts.violation).toBe(0);
    expect(report.counts.notCovered).toBe(4);
    expect(report.counts.notCoveredBy.notEvaluated).toBe(0);
    expect(report.counts.notCoveredBy).toEqual({
      spec: 1,
      llm: 1,
      manual: 1,
      none: 1,
      superseded: 0,
      notEvaluated: 0,
    });
  });

  it("fails plan-add-call when the overlay adds eval", async () => {
    const { code, report } = await runFixture("plan-add-call");
    expect(code).toBe(1);
    expect(report.entryErrors).toEqual([]);
    expect(report.blockErrors).toEqual([]);
    expect(report.claims).toEqual([
      expect.objectContaining({ id: "001.1", status: CHECK_STATUS.VIOLATION }),
    ]);
  });

  it("fails plan-add-export when the overlay adds secret", async () => {
    const { code, report } = await runFixture("plan-add-export");
    expect(code).toBe(1);
    expect(report.entryErrors).toEqual([]);
    expect(report.blockErrors).toEqual([]);
    expect(report.claims).toEqual([
      expect.objectContaining({ id: "001.1", status: CHECK_STATUS.VIOLATION }),
    ]);
  });

  it("fails plan-remove-config-missing and names the pointer", async () => {
    const { code, report } = await runFixture("plan-remove-config-missing");
    expect(code).toBe(1);
    expect(report.entryErrors.some((message) => message.includes("/not-a-real-key"))).toBe(true);
    expect(report.blockErrors).toEqual([]);
    expect(report.claims).toEqual([{ id: "001.1", status: CHECK_STATUS.PASS }]);
  });

  it("fails plan-remove-export-missing and names the export", async () => {
    const { code, report } = await runFixture("plan-remove-export-missing");
    expect(code).toBe(1);
    expect(report.entryErrors.some((message) => message.includes("missing"))).toBe(true);
    expect(report.blockErrors).toEqual([]);
    expect(report.claims).toEqual([{ id: "001.1", status: CHECK_STATUS.PASS }]);
  });

  it("fails plan-invalid-sidecar with a rule 2 meta failure and no claim row", async () => {
    const { code, report } = await runFixture("plan-invalid-sidecar");
    expect(code).toBe(1);
    expect(report.entryErrors).toEqual([]);
    expect(report.blockErrors).toEqual([]);
    expect(report.claims).toEqual([]);
    expect(report.metaFailures).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          rule: META_RULE.SIDECAR_PARSE,
          message: expect.stringContaining("docs/adrs/001-example.fitness.yaml"),
        }),
      ]),
    );
  });

  it("exits 2 when config cannot be loaded", async () => {
    const root = mkdtempSync(join(tmpdir(), "adr-fitness-plan-cfg-"));
    writeFileSync(join(root, "adr-fitness.config.json"), "{");
    const { code, text } = await runPlan(root, join(root, "plan.md"));
    expect(code).toBe(2);
    expect(text).toMatch(/adr-fitness.config.json/);
  });

  it("exits 2 when the plan file cannot be read", async () => {
    const root = join(fixtures, "plan-none");
    const { code, text } = await runPlan(root, join(root, "missing-plan.md"));
    expect(code).toBe(2);
    expect(text).toMatch(/cannot read/);
  });

  it("exits 2 when the model fails to build", async () => {
    const root = mkdtempSync(join(tmpdir(), "adr-fitness-plan-model-"));
    cpSync(join(fixtures, "plan-none"), root, { recursive: true });
    writeFileSync(join(root, "src/bad.ts"), "const x = {");
    const { code, text } = await runPlan(root, join(root, "plan.md"));
    expect(code).toBe(2);
    expect(text).toMatch(/src\/bad\.ts/);
  });

  it.each(VIOLATION_FIXTURES)(
    "fails %s with empty entryErrors and status violation",
    async (name) => {
      const { code, report } = await runFixture(name);
      expect(code).toBe(1);
      expect(report.entryErrors).toEqual([]);
      expect(report.claims).toEqual([
        expect.objectContaining({ id: "001.1", status: CHECK_STATUS.VIOLATION }),
      ]);
    },
  );

  it.each(INVALID_REFERENCE_ROWS)(
    "rejects invalid $row",
    async (row) => {
      const root = mkdtempSync(join(tmpdir(), "adr-fitness-plan-invalid-"));
      cpSync(join(fixtures, "checks-ok"), root, { recursive: true });
      if (row.config !== undefined) {
        writeFileSync(join(root, "adr-fitness.config.json"), row.config);
      }
      writeFileSync(join(root, "plan.md"), fence(row.body));
      const { code, text } = await runPlan(root, join(root, "plan.md"));
      const report = JSON.parse(text) as PlanReport;
      expect(code).toBe(1);
      expect(report.entryErrors.length).toBeGreaterThanOrEqual(1);
      if (row.row === "addPackages") {
        expect(existsSync(join(root, "packages/extra/package.json"))).toBe(false);
      }
    },
  );
});
