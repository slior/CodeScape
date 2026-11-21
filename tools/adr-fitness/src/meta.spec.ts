import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { resolveCheckClosure } from "./check-resolve.js";
import { computeChecksHash } from "./checks-hash.js";
import { loadConfig } from "./config.js";
import { decisionHash } from "./decision.js";
import { loadProject } from "./load.js";
import { runMetaChecks } from "./meta.js";
import { META_RULE, type MetaFailure, type ProjectConfig } from "./types.js";

const fixtures = join(dirname(fileURLToPath(import.meta.url)), "..", "fixtures");
const MD = "# T\n\n## Decision\n\nHello.\n\n## Consequences\n\nNone.\n";
const HASH = decisionHash(MD, "Decision");
const CONTRACT = new Uint8Array(readFileSync(new URL("./api-contract.json", import.meta.url)));
const DUMMY_HASH = `sha256:${"a".repeat(64)}`;
const CHECK_FN =
  'import type { Query } from "adr-fitness";\nexport function check(_q: Query) { return []; }\n';
const HELPER_CHECK =
  'import type { Query } from "adr-fitness";\nimport { n } from "./helper.ts";\nexport function check(_q: Query) { return n; }\n';
const HELPER_FN = "export function n() { return 1; }\n";

function failures(name: string): MetaFailure[] {
  const cfg = loadConfig(join(fixtures, name));
  const loaded = loadProject(cfg);
  return [...loaded.loadErrors, ...runMetaChecks(cfg, loaded)];
}

function yaml(adr: string, claims: string, hash = HASH, checksHash?: string): string {
  const extra = checksHash === undefined ? "" : `checksHash: "${checksHash}"\n`;
  return `adr: "${adr}"\ndecisionHash: "${hash}"\n${extra}claims:\n${claims}\n`;
}

function noneClaim(id: string): string {
  return `  - id: "${id}"\n    statement: S.\n    kind: structure\n    status: none\n    reason: Later.\n`;
}

function autoClaim(id: string, check: string): string {
  return `  - id: "${id}"\n    statement: S.\n    kind: structure\n    status: automated\n    check: ${check}\n`;
}

function specClaim(id: string): string {
  return `  - id: "${id}"\n    statement: S.\n    kind: structure\n    status: automated\n    spec: true\n`;
}

function sup(id: string, by: string): string {
  return `  - id: "${id}"\n    statement: S.\n    kind: structure\n    status: superseded\n    supersededBy: "${by}"\n`;
}

function tree(files: Record<string, string>): { readonly root: string; readonly cfg: ProjectConfig } {
  const root = mkdtempSync(join(tmpdir(), "adr-fitness-"));
  mkdirSync(join(root, "docs/adrs"), { recursive: true });
  writeFileSync(join(root, "adr-fitness.config.json"), "{\"adrDir\":\"docs/adrs\"}\n");
  for (const [name, text] of Object.entries(files)) {
    const dest = join(root, "docs/adrs", name);
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, text);
  }
  return { root, cfg: loadConfig(root) };
}

function metaOf(cfg: ProjectConfig): MetaFailure[] {
  const loaded = loadProject(cfg);
  return [...loaded.loadErrors, ...runMetaChecks(cfg, loaded)];
}

function checksHashFor(cfg: ProjectConfig, adrNumber: string): string {
  const checkFile = join(cfg.checksDir, `${adrNumber}.ts`);
  const closure = resolveCheckClosure(cfg.checksDir, checkFile);
  if (!closure.ok) throw new Error(closure.message);
  return computeChecksHash(CONTRACT, cfg.checksDir, closure.files);
}

function project(files: Record<string, string>): MetaFailure[] {
  return metaOf(tree(files).cfg);
}

describe("runMetaChecks", () => {
  it("ok-manual passes rules 1-4 and 8", () => {
    expect(failures("ok-manual")).toEqual([]);
  });

  it("rule 1: ADR without sidecar", () => {
    expect(failures("missing-sidecar")).toEqual([
      expect.objectContaining({
        rule: META_RULE.PAIRING,
        adr: "001",
        message: "docs/adrs/001-example.md has no sidecar (expected docs/adrs/001-example.fitness.yaml)",
      }),
    ]);
  });

  it("rule 1: sidecar without ADR", () => {
    expect(project({ "999-other.fitness.yaml": yaml("999", noneClaim("999.1")) })).toEqual([
      expect.objectContaining({
        rule: META_RULE.PAIRING,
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
      expect.objectContaining({ rule: META_RULE.CLAIM_ID, message: "claim id 001.1 appears more than once" }),
    ]);
  });

  it("rule 3: claim id not prefixed by adr", () => {
    expect(project({
      "001-example.md": MD,
      "001-example.fitness.yaml": yaml("001", noneClaim("002.1")),
    })).toEqual([
      expect.objectContaining({
        rule: META_RULE.CLAIM_ID,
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
        rule: META_RULE.DECISION_HASH,
        adr: "001",
        message: 'docs/adrs/001-example.md: no "Decision" section to hash',
      }),
    ]);
  });

  it("rule 4: stale decisionHash names the hash and points at rehash", () => {
    expect(failures("stale-decision-hash")).toEqual([
      expect.objectContaining({
        rule: META_RULE.DECISION_HASH,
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
        rule: META_RULE.SUPERSESSION,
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
      expect.objectContaining({ rule: META_RULE.SUPERSESSION, message: "supersededBy forms a cycle through ADRs 001" }),
    ]);
  });

  it("rule 8: two ADRs supersede each other", () => {
    expect(project({
      "001-example.md": MD,
      "002-example.md": MD,
      "001-example.fitness.yaml": yaml("001", sup("001.1", "002")),
      "002-example.fitness.yaml": yaml("002", sup("002.1", "001")),
    })).toEqual([
      expect.objectContaining({ rule: META_RULE.SUPERSESSION, message: "supersededBy forms a cycle through ADRs 001, 002" }),
    ]);
  });

  it("rule 8: three-ADR cycle fixture", () => {
    expect(failures("superseded-cycle")).toEqual([
      expect.objectContaining({ rule: META_RULE.SUPERSESSION, message: "supersededBy forms a cycle through ADRs 001, 002, 003" }),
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

  it("checks-ok passes rules 5 and 6", () => {
    expect(failures("checks-ok")).toEqual([]);
  });

  it("rule 5: 001.tsx is not a check file", () => {
    expect(
      project({
        "001-example.md": MD,
        "001-example.fitness.yaml": yaml("001", autoClaim("001.1", "check")),
        "checks/001.tsx": CHECK_FN,
      }),
    ).toEqual([]);
  });

  it("rule 5: check file without checksHash", () => {
    expect(project({
      "001-example.md": MD,
      "001-example.fitness.yaml": yaml("001", autoClaim("001.1", "check")),
      "checks/001.ts": CHECK_FN,
    })).toEqual([
      expect.objectContaining({
        rule: META_RULE.CHECKS_HASH,
        adr: "001",
        message: "docs/adrs/001-example.fitness.yaml: missing checksHash",
      }),
    ]);
  });

  it("rule 5: checksHash without a check file", () => {
    expect(project({
      "001-example.md": MD,
      "001-example.fitness.yaml": yaml("001", noneClaim("001.1"), HASH, DUMMY_HASH),
      "checks/helper.ts": HELPER_FN,
    })).toEqual([
      expect.objectContaining({
        rule: META_RULE.CHECKS_HASH,
        adr: "001",
        message: "docs/adrs/001-example.fitness.yaml: checksHash without a check file",
      }),
    ]);
  });

  it("rule 5: forbidden import fails with the specifier", () => {
    expect(failures("checks-forbidden-import")).toEqual([
      expect.objectContaining({
        rule: META_RULE.CHECKS_HASH,
        adr: "001",
        message: 'docs/adrs/checks/001.ts: unsupported import "node:fs"',
      }),
    ]);
  });

  it("rule 5: imported helper is hashed and is not a check file", () => {
    const { root, cfg } = tree({
      "001-example.md": MD,
      "checks/001.ts": HELPER_CHECK,
      "checks/helper.ts": HELPER_FN,
    });
    mkdirSync(join(root, "docs/adrs/checks"), { recursive: true });
    writeFileSync(
      join(root, "docs/adrs/001-example.fitness.yaml"),
      yaml("001", autoClaim("001.1", "check"), HASH, checksHashFor(cfg, "001")),
    );
    expect(metaOf(cfg)).toEqual([]);
  });

  it("rule 5: changed helper fails once with rehash hint", () => {
    const { root, cfg } = tree({
      "001-example.md": MD,
      "checks/001.ts": HELPER_CHECK,
      "checks/helper.ts": HELPER_FN,
    });
    mkdirSync(join(root, "docs/adrs/checks"), { recursive: true });
    writeFileSync(
      join(root, "docs/adrs/001-example.fitness.yaml"),
      yaml("001", autoClaim("001.1", "check"), HASH, checksHashFor(cfg, "001")),
    );
    writeFileSync(join(cfg.checksDir, "helper.ts"), "export function n() { return 2; }\n");
    const found = metaOf(cfg);
    expect(found).toEqual([
      expect.objectContaining({
        rule: META_RULE.CHECKS_HASH,
        adr: "001",
        message: "docs/adrs/001-example.fitness.yaml: checksHash is stale; run adr-fitness rehash",
      }),
    ]);
    expect(found.some((f) => /helper\.ts/.test(f.message) && /checksHash/.test(f.message))).toBe(false);
  });

  it("rule 6: claim.check is not a function export", () => {
    const { root, cfg } = tree({
      "001-example.md": MD,
      "checks/001.ts": "export const value = 1;\n",
    });
    writeFileSync(
      join(root, "docs/adrs/001-example.fitness.yaml"),
      yaml("001", autoClaim("001.1", "missingFn"), HASH, checksHashFor(cfg, "001")),
    );
    expect(metaOf(cfg)).toEqual([
      expect.objectContaining({
        rule: META_RULE.CHECK_EXPORT,
        adr: "001",
        message: 'claim 001.1: check "missingFn" is not a function export',
      }),
    ]);
  });

  it("rule 6: exported function not named by any claim", () => {
    const extra =
      'import type { Query } from "adr-fitness";\nexport function check(_q: Query) { return []; }\nexport function extra(_q: Query) { return []; }\n';
    const { root, cfg } = tree({
      "001-example.md": MD,
      "checks/001.ts": extra,
    });
    writeFileSync(
      join(root, "docs/adrs/001-example.fitness.yaml"),
      yaml("001", autoClaim("001.1", "check"), HASH, checksHashFor(cfg, "001")),
    );
    expect(metaOf(cfg)).toEqual([
      expect.objectContaining({
        rule: META_RULE.CHECK_EXPORT,
        adr: "001",
        message: "docs/adrs/checks/001.ts: exported function extra is not named by any claim",
      }),
    ]);
  });

  it("tags-ok passes rule 7", () => {
    expect(failures("tags-ok")).toEqual([]);
  });

  it("rule 7: spec claim without a counting tag", () => {
    expect(project({
      "001-example.md": MD,
      "001-example.fitness.yaml": yaml("001", specClaim("001.1")),
    })).toEqual([
      expect.objectContaining({
        rule: META_RULE.SPEC_TAG,
        adr: "001",
        message: "claim 001.1: spec: true has no tagged test",
      }),
    ]);
  });

  it("rule 7: tag names no claim", () => {
    expect(project({
      "001-example.md": MD,
      "001-example.fitness.yaml": yaml("001", noneClaim("001.1")),
      "extra.spec.ts": 'it("[999.1] unknown", () => {});\n',
    })).toEqual([
      expect.objectContaining({
        rule: META_RULE.SPEC_TAG,
        message: "tag [999.1] names no claim",
      }),
    ]);
  });

  it("rule 7: [none] in a proving title is not an unknown tag", () => {
    expect(project({
      "001-example.md": MD,
      "001-example.fitness.yaml": yaml("001", specClaim("001.1")),
      "extra.spec.ts": 'it("[001.1] handles [none] and [001.0]", () => {});\n',
    })).toEqual([]);
  });

  it("rule 7: comment, describe, and skip tags of an unknown id do not fail", () => {
    expect(project({
      "001-example.md": MD,
      "001-example.fitness.yaml": yaml("001", noneClaim("001.1")),
      "extra.spec.ts":
        '// it("[999.1] comment", () => {});\n' +
        'describe("[999.1] container", () => {});\n' +
        'it.skip("[999.1] skipped", () => {});\n',
    })).toEqual([]);
  });

  it("rule 7: a node_modules tag does not prove a spec claim", () => {
    const { root, cfg } = tree({
      "001-example.md": MD,
      "001-example.fitness.yaml": yaml("001", specClaim("001.1")),
    });
    mkdirSync(join(root, "node_modules/pkg"), { recursive: true });
    writeFileSync(
      join(root, "node_modules/pkg/a.spec.ts"),
      'it("[001.1] from a dependency", () => {});\n',
    );
    expect(metaOf(cfg)).toEqual([
      expect.objectContaining({
        rule: META_RULE.SPEC_TAG,
        adr: "001",
        message: "claim 001.1: spec: true has no tagged test",
      }),
    ]);
  });
});

