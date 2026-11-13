import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { loadConfig } from "./config.js";
import { loadProject } from "./load.js";
import { decisionHash } from "./decision.js";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "fixtures", "ok-manual");

describe("loadProject", () => {
  it("pairs the ADR with its sidecar", () => {
    const cfg = loadConfig(root);
    const { adrs, sidecars } = loadProject(cfg);
    expect(adrs).toHaveLength(1);
    expect(sidecars).toHaveLength(1);
    expect(adrs[0]?.number).toBe("001");
    expect(sidecars[0]?.adr).toBe("001");
    expect(sidecars[0]?.claims[0]?.id).toBe("001.1");
    const text = readFileSync(adrs[0]!.path, "utf8");
    expect(sidecars[0]?.decisionHash).toBe(decisionHash(text, cfg.decisionHeading));
  });

  it("ignores index.md", () => {
    const indexPath = join(root, "docs/adrs/index.md");
    expect(readFileSync(indexPath, "utf8").length).toBeGreaterThan(0);
    const { adrs } = loadProject(loadConfig(root));
    expect(adrs.map((a) => a.number)).toEqual(["001"]);
    expect(adrs.some((a) => a.path.endsWith("index.md"))).toBe(false);
  });

  it("returns readError when adrDir is missing", () => {
    const bare = mkdtempSync(join(tmpdir(), "adr-fitness-"));
    writeFileSync(join(bare, "adr-fitness.config.json"), "{}\n");
    const loaded = loadProject(loadConfig(bare));
    expect(loaded.readError).toMatch(/cannot read/);
    expect(loaded.adrs).toEqual([]);
  });
});
