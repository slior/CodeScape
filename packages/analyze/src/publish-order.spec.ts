import { afterEach, describe, expect, it, jest } from "@jest/globals";
import { tmpdir } from "node:os";
import path from "node:path";

const actual = await import("node:fs");
const renames: Array<{ from: string; to: string }> = [];
let takenIds = false;
const renameSync = jest.fn((from: Parameters<typeof actual.renameSync>[0], to: Parameters<typeof actual.renameSync>[1]) => {
  renames.push({ from: String(from), to: String(to) });
  actual.renameSync(from, to);
});
const existsSync = jest.fn((target: Parameters<typeof actual.existsSync>[0]) => {
  if (takenIds && /\.sw3d-(?:bak|quarantine)-/.test(String(target))) return true;
  return actual.existsSync(target);
});
jest.unstable_mockModule("node:fs", () => ({ ...actual, default: { ...actual, renameSync, existsSync }, renameSync, existsSync }));
const { publishSnapshot, publishSnapshotWithHook } = await import("./publish.js");

const ENTRIES = ["world.json", "index.html", "assets"] as const;
const roots: string[] = [];

afterEach(() => {
  takenIds = false;
  renames.length = 0;
  for (const root of roots) actual.rmSync(root, { recursive: true, force: true });
  roots.length = 0;
});

function setup(): { out: string; staging: string } {
  const root = actual.mkdtempSync(path.join(tmpdir(), "sw3d-order-"));
  roots.push(root);
  const out = path.join(root, "out");
  const staging = path.join(root, ".sw3d-staging-test");
  for (const [dir, label] of [
    [staging, "NEW"],
    [out, "OLD"],
  ] as const) {
    actual.mkdirSync(path.join(dir, "assets"), { recursive: true });
    actual.writeFileSync(path.join(dir, "world.json"), `${label} WORLD\n`);
    actual.writeFileSync(path.join(dir, "index.html"), `${label} INDEX\n`);
    actual.writeFileSync(path.join(dir, "assets", `${label}.js`), label);
  }
  renames.length = 0;
  return { out, staging };
}

function entryOf(file: string): string {
  const base = path.basename(file);
  return ENTRIES.find((entry) => base === entry || base.startsWith(`.${entry}.`)) ?? base;
}

function snapshotOf(out: string): Record<string, string> {
  return {
    world: actual.readFileSync(path.join(out, "world.json"), "utf8"),
    index: actual.readFileSync(path.join(out, "index.html"), "utf8"),
    assets: actual.readdirSync(path.join(out, "assets")).join(","),
    entries: actual.readdirSync(out).sort().join(","),
  };
}

describe("publishSnapshot rename order", () => {
  it("[023.1] installs world.json, then index.html, then assets", () => {
    const { out, staging } = setup();
    publishSnapshot(staging, out);
    const installs = renames.filter((rename) => rename.from.startsWith(staging));
    expect(installs.map((rename) => entryOf(rename.to))).toEqual([...ENTRIES]);
    // Each entry's backup rename comes right before its own install, never after a later entry's.
    expect(renames.map((rename) => entryOf(rename.from))).toEqual([
      "world.json",
      "world.json",
      "index.html",
      "index.html",
      "assets",
      "assets",
    ]);
  });

  it("[023.4] rollback walks the journal from newest to oldest", () => {
    const { out, staging } = setup();
    expect(() => publishSnapshotWithHook(staging, out, "assets")).toThrow("injected failure after assets");
    const restores = renames.filter((rename) => rename.from.includes(".sw3d-bak-"));
    expect(restores.map((rename) => entryOf(rename.to))).toEqual(["assets", "index.html", "world.json"]);
    expect(actual.readFileSync(path.join(out, "world.json"), "utf8")).toBe("OLD WORLD\n");
  });

  it("[023.3] with no free transaction id, deletes staging, throws, and leaves --out unchanged", () => {
    const { out, staging } = setup();
    const before = snapshotOf(out);
    takenIds = true;
    expect(() => publishSnapshot(staging, out)).toThrow("no free transaction id");
    takenIds = false;
    expect(actual.existsSync(staging)).toBe(false);
    expect(renames).toEqual([]);
    expect(snapshotOf(out)).toEqual(before);
  });
});
