import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadConfig } from "./config.js";
import { decisionHash } from "./decision.js";
import { loadProject } from "./load.js";
import { runMetaChecks } from "./meta.js";
import type { MetaFailure } from "./types.js";

const fixtures = join(dirname(fileURLToPath(import.meta.url)), "..", "fixtures");
const MD = "# T\n\n## Decision\n\nHello.\n\n## Consequences\n\nNone.\n";
const HASH = decisionHash(MD, "Decision");

function failures(name: string): MetaFailure[] {
  const cfg = loadConfig(join(fixtures, name));
  const loaded = loadProject(cfg);
  return [...loaded.loadErrors, ...runMetaChecks(cfg, loaded)];
}

function yaml(adr: string, claims: string, hash = HASH): string {
  return `adr: "${adr}"\ndecisionHash: "${hash}"\nclaims:\n${claims}\n`;
}

function noneClaim(id: string): string {
  return `  - id: "${id}"\n    statement: S.\n    kind: structure\n    status: none\n    reason: Later.\n`;
}

function sup(id: string, by: string): string {
  return `  - id: "${id}"\n    statement: S.\n    kind: structure\n    status: superseded\n    supersededBy: "${by}"\n`;
}

function project(files: Record<string, string>): MetaFailure[] {
  const root = mkdtempSync(join(tmpdir(), "adr-fitness-"));
  mkdirSync(join(root, "docs/adrs"), { recursive: true });
  writeFileSync(join(root, "adr-fitness.config.json"), "{\"adrDir\":\"docs/adrs\"}\n");
  for (const [name, text] of Object.entries(files)) {
    writeFileSync(join(root, "docs/adrs", name), text);
  }
  const cfg = loadConfig(root);
  const loaded = loadProject(cfg);
  return [...loaded.loadErrors, ...runMetaChecks(cfg, loaded)];
}

describe("runMetaChecks", () => {
  it("ok-manual passes rules 1-4 and 8", () => {
    expect(failures("ok-manual")).toEqual([]);
  });

  it("rule 1: ADR without sidecar", () => {
    expect(failures("missing-sidecar")).toEqual([
      expect.objectContaining({
        rule: 1,
        adr: "001",
        message: "docs/adrs/001-example.md has no sidecar (expected docs/adrs/001-example.fitness.yaml)",
      }),
    ]);
  });

  it("rule 1: sidecar without ADR", () => {
    expect(project({ "999-other.fitness.yaml": yaml("999", noneClaim("999.1")) })).toEqual([
      expect.objectContaining({
        rule: 1,
        message: "docs/adrs/999-other.fitness.yaml has no matching ADR file",
      }),
    ]);
  });

  it("rule 1: does not pair a differently named sidecar by its adr field", () => {
    expect(project({
      "001-example.md": MD,
      "999-other.fitness.yaml": yaml("001", noneClaim("001.1")),
    }).map((f) => f.message)).toEqual([
      'docs/adrs/999-other.fitness.yaml: adr: is "001" but the ADR file\'s number is "999"',
      "docs/adrs/001-example.md has no sidecar (expected docs/adrs/001-example.fitness.yaml)",
      "docs/adrs/999-other.fitness.yaml has no matching ADR file",
    ]);
  });

  it("rule 2: invalid YAML is only rule 2", () => {
    const found = failures("invalid-sidecar");
    expect(found.length).toBeGreaterThan(0);
    expect(found.every((f) => f.rule === 2)).toBe(true);
  });

  it("rule 2: adr field that does not match the file name", () => {
    const found = project({
      "001-example.md": MD,
      "001-example.fitness.yaml": yaml("999", noneClaim("999.1")),
    });
    expect(found.map((f) => f.rule)).toEqual([2]);
    expect(found[0]?.message).toBe(
      'docs/adrs/001-example.fitness.yaml: adr: is "999" but the ADR file\'s number is "001"',
    );
  });

  it("rule 3: duplicate claim ids", () => {
    expect(project({
      "001-example.md": MD,
      "001-example.fitness.yaml": yaml("001", noneClaim("001.1") + noneClaim("001.1")),
    })).toEqual([
      expect.objectContaining({ rule: 3, message: "claim id 001.1 appears more than once" }),
    ]);
  });

  it("rule 3: claim id not prefixed by adr", () => {
    expect(project({
      "001-example.md": MD,
      "001-example.fitness.yaml": yaml("001", noneClaim("002.1")),
    })).toEqual([
      expect.objectContaining({
        rule: 3,
        adr: "001",
        message: 'docs/adrs/001-example.fitness.yaml: claim id 002.1 does not begin with "001."',
      }),
    ]);
  });

  it("rule 4: missing decision section does not throw", () => {
    expect(project({
      "001-example.md": "# T\n\nNo decision heading.\n",
      "001-example.fitness.yaml": yaml("001", noneClaim("001.1")),
    })).toEqual([
      expect.objectContaining({
        rule: 4,
        adr: "001",
        message: 'docs/adrs/001-example.md: no "Decision" section to hash',
      }),
    ]);
  });

  it("rule 4: stale decisionHash names the hash and points at rehash", () => {
    expect(failures("stale-decision-hash")).toEqual([
      expect.objectContaining({
        rule: 4,
        adr: "001",
        message: "docs/adrs/001-example.fitness.yaml: decisionHash is stale; run adr-fitness rehash",
      }),
    ]);
  });

  it("rule 8: supersededBy names no ADR", () => {
    expect(project({
      "001-example.md": MD,
      "001-example.fitness.yaml": yaml("001", sup("001.1", "009")),
    })).toEqual([
      expect.objectContaining({
        rule: 8,
        adr: "001",
        message: 'claim 001.1: supersededBy "009" names no ADR',
      }),
    ]);
  });

  it("rule 8: self-reference", () => {
    expect(project({
      "001-example.md": MD,
      "001-example.fitness.yaml": yaml("001", sup("001.1", "001")),
    })).toEqual([
      expect.objectContaining({ rule: 8, message: "supersededBy forms a cycle through ADRs 001" }),
    ]);
  });

  it("rule 8: two ADRs supersede each other", () => {
    expect(project({
      "001-example.md": MD,
      "002-example.md": MD,
      "001-example.fitness.yaml": yaml("001", sup("001.1", "002")),
      "002-example.fitness.yaml": yaml("002", sup("002.1", "001")),
    })).toEqual([
      expect.objectContaining({ rule: 8, message: "supersededBy forms a cycle through ADRs 001, 002" }),
    ]);
  });

  it("rule 8: three-ADR cycle fixture", () => {
    expect(failures("superseded-cycle")).toEqual([
      expect.objectContaining({ rule: 8, message: "supersededBy forms a cycle through ADRs 001, 002, 003" }),
    ]);
  });

  it("rule 8: valid chain 001 to 002", () => {
    expect(project({
      "001-example.md": MD,
      "002-example.md": MD,
      "001-example.fitness.yaml": yaml("001", sup("001.1", "002")),
      "002-example.fitness.yaml": yaml("002", noneClaim("002.1")),
    })).toEqual([]);
  });
});
