import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, jest } from "@jest/globals";
import { main, parseSnapshotArgs } from "./cli.js";

const roots: string[] = [];
const tinyFixture = fileURLToPath(new URL("../fixtures/tiny/", import.meta.url));
const isRoot = process.getuid?.() === 0;

/** Runs main with console.error captured, and returns the exit code and the printed lines. */
async function runMain(argv: readonly string[]): Promise<{ code: number; printed: string[] }> {
  const printed: string[] = [];
  const spy = jest.spyOn(console, "error").mockImplementation((...args: unknown[]) => {
    printed.push(args.map(String).join(" "));
  });
  try {
    return { code: await main(argv), printed };
  } finally {
    spy.mockRestore();
  }
}

afterEach(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
  roots.length = 0;
});

describe("parseSnapshotArgs", () => {
  it("reads folder, --out, repeated --ignore, --config, and --open", () => {
    expect(parseSnapshotArgs(["src", "--out", "dist", "--ignore", "a", "--ignore", "b", "--config", "c.json", "--open"])).toEqual({
      folder: "src",
      out: "dist",
      ignore: ["a", "b"],
      config: "c.json",
      open: true,
    });
  });

  it("requires --out and exactly one folder", () => {
    expect(() => parseSnapshotArgs(["src"])).toThrow(/--out/);
    expect(() => parseSnapshotArgs(["--out", "dist"])).toThrow(/exactly one folder/);
    expect(() => parseSnapshotArgs(["src", "extra", "--out", "dist"])).toThrow(/exactly one folder/);
  });
});

describe("main", () => {
  it("returns 1 for view when world.json is missing and does not create files", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "sw3d-cli-"));
    roots.push(dir);
    writeFileSync(path.join(dir, "index.html"), "<p>x</p>\n");
    const code = await main(["view", dir]);
    expect(code).toBe(1);
    expect(readFileSync(path.join(dir, "index.html"), "utf8")).toBe("<p>x</p>\n");
  });

  it("[024.1] knows snapshot and view, and prints usage and returns 1 for anything else", async () => {
    for (const argv of [[], ["nope"], ["Snapshot"], ["--help"]]) {
      const { code, printed } = await runMain(argv);
      expect({ argv, code }).toEqual({ argv, code: 1 });
      expect(printed).toHaveLength(1);
      expect(printed[0]).toMatch(/^usage: codescape snapshot <folder> --out <dir>/);
      expect(printed[0]).toContain("codescape view <dir>");
    }
    expect(await runMain(["snapshot"])).toEqual({ code: 1, printed: ["snapshot requires exactly one folder"] });
    expect(await runMain(["view"])).toEqual({ code: 1, printed: ["view requires exactly one directory"] });
  });

  it("[019.2] still writes the city and returns 0 with syntax errors, unresolved specifiers, an outside symlink, and an unreadable file", async () => {
    const root = mkdtempSync(path.join(tmpdir(), "sw3d-warn-"));
    roots.push(root);
    const folder = path.join(root, "repo");
    cpSync(tinyFixture, folder, { recursive: true });
    const cliSrc = path.join(folder, "packages", "cli", "src");
    writeFileSync(path.join(cliSrc, "broken.ts"), "export const = ;\n");
    writeFileSync(path.join(cliSrc, "dangling.ts"), 'import "./missing.js";\nimport "tiny-core/nope";\nexport const d = 1;\n');
    writeFileSync(path.join(root, "outside.ts"), "export const outside = 1;\n");
    symlinkSync(path.join(root, "outside.ts"), path.join(cliSrc, "link.ts"));
    const secret = path.join(folder, "packages", "core", "src", "secret.ts");
    writeFileSync(secret, "export const secret = 1;\n");
    if (!isRoot) chmodSync(secret, 0);
    const out = path.join(root, "out");
    let result: { code: number; printed: string[] };
    try {
      result = await runMain(["snapshot", folder, "--out", out]);
    } finally {
      chmodSync(secret, 0o644);
    }
    expect(result.code).toBe(0);
    const world = JSON.parse(readFileSync(path.join(out, "world.json"), "utf8")) as {
      nodes: { kind: string }[];
      warnings: { path: string; message: string }[];
    };
    expect(world.nodes.some((node) => node.kind === "city")).toBe(true);
    expect(world.warnings).toEqual(
      expect.arrayContaining([
        { path: "packages/cli/src/broken.ts", message: "syntax error" },
        { path: "packages/cli/src/dangling.ts", message: "unresolved specifier ./missing.js" },
        { path: "packages/cli/src/dangling.ts", message: "unresolved specifier tiny-core/nope" },
        { path: "packages/cli/src/link.ts", message: "symlink outside root" },
      ]),
    );
    if (!isRoot) {
      expect(world.warnings.some((warning) => warning.path === "packages/core/src/secret.ts" && warning.message.startsWith("unreadable"))).toBe(true);
    }
  });

  it("[019.3] prints a SnapshotFatal message, returns 1, and neither creates nor modifies --out", async () => {
    const root = mkdtempSync(path.join(tmpdir(), "sw3d-fatal-cli-"));
    roots.push(root);
    const missing = path.join(root, "missing");
    const fresh = path.join(root, "fresh");
    expect(await runMain(["snapshot", missing, "--out", fresh])).toEqual({
      code: 1,
      printed: [`folder is missing or unreadable: ${missing}`],
    });
    expect(existsSync(fresh)).toBe(false);
    const existing = path.join(root, "existing");
    mkdirSync(existing);
    writeFileSync(path.join(existing, "world.json"), "OLD\n");
    const config = path.join(root, "bad.json");
    writeFileSync(config, "{ not json");
    const { code, printed } = await runMain(["snapshot", tinyFixture, "--out", existing, "--config", config]);
    expect(code).toBe(1);
    expect(printed).toHaveLength(1);
    expect(readdirSync(existing)).toEqual(["world.json"]);
    expect(readFileSync(path.join(existing, "world.json"), "utf8")).toBe("OLD\n");
    expect(readdirSync(root).filter((name) => name.startsWith(".sw3d-staging-"))).toEqual([]);
  });

  it("returns 1 for an unknown command", async () => {
    expect(await main(["nope"])).toBe(1);
  });

  it("declares the codescape bin", () => {
    const pkg = JSON.parse(readFileSync(fileURLToPath(new URL("../package.json", import.meta.url)), "utf8")) as {
      bin: { codescape: string };
    };
    expect(pkg.bin.codescape).toBe("./dist/bin.js");
  });

  it("maps the package entry at dist", () => {
    const pkg = JSON.parse(readFileSync(fileURLToPath(new URL("../package.json", import.meta.url)), "utf8")) as {
      exports: { ".": { types: string; import: string } };
    };
    expect(pkg.exports["."]).toEqual({
      types: "./dist/index.d.ts",
      import: "./dist/index.js",
    });
  });
});
