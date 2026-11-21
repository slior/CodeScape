import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { resolveCheckClosure } from "./check-resolve.js";
import { computeChecksHash } from "./checks-hash.js";
import { sha256OfRecords } from "./hash.js";

const CONTRACT = Buffer.from('{"fixture":true}\n');
const CHECK_TEXT =
  'import type { Query } from "adr-fitness";\nimport { n } from "./helper.js";\nexport function check(_q: Query) { return n; }\n';
const HELPER_TEXT = "export const n = 1;\n";
const KNOWN_HASH =
  "sha256:8a284c102c9081f6efac65e0e9d852e0555213ffe9739b1d13bf614419290479";

function tree(files: Record<string, string>): {
  readonly checksDir: string;
  readonly abs: (rel: string) => string;
} {
  const root = mkdtempSync(join(tmpdir(), "adr-hash-"));
  for (const [rel, text] of Object.entries(files)) {
    const abs = join(root, rel);
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, text);
  }
  const checksDir = join(root, "checks");
  return { checksDir, abs: (rel) => join(root, rel) };
}

describe("sha256OfRecords", () => {
  it("hashes path a with bc differently from path ab with c", () => {
    const aBc = sha256OfRecords([{ path: "a", content: Buffer.from("bc") }]);
    const abC = sha256OfRecords([{ path: "ab", content: Buffer.from("c") }]);
    expect(aBc).not.toBe(abC);
    expect(aBc).toBe("sha256:3fafa1cf2f19a7c1129beb20cf0983f73a489a221fc0dd2f16d1be292d089205");
    expect(abC).toBe("sha256:601d5476e2ccfe2c87a2bba7a322659734a05749d5b5aa781f513e4912db0d5f");
  });

  it("puts the contract record first with an empty path", () => {
    const withEmpty = sha256OfRecords([
      { path: "", content: Buffer.from("x") },
      { path: "a", content: Buffer.from("bc") },
    ]);
    const namedContract = sha256OfRecords([
      { path: "api-contract.json", content: Buffer.from("x") },
      { path: "a", content: Buffer.from("bc") },
    ]);
    const filesOnly = sha256OfRecords([{ path: "a", content: Buffer.from("bc") }]);
    expect(withEmpty).toBe(
      "sha256:3f75601560e6a29582d1b9f58333318e675a73060eb28d4295d53261ed4e591e",
    );
    expect(withEmpty).not.toBe(namedContract);
    expect(withEmpty).not.toBe(filesOnly);
  });
});

describe("computeChecksHash", () => {
  it("hashes a known fixture to a fixed value including the contract", () => {
    const { checksDir, abs } = tree({
      "checks/001.ts": CHECK_TEXT,
      "checks/helper.ts": HELPER_TEXT,
    });
    const hash = computeChecksHash(CONTRACT, checksDir, [
      abs("checks/001.ts"),
      abs("checks/helper.ts"),
    ]);
    expect(hash).toBe(KNOWN_HASH);
    expect(
      sha256OfRecords([
        { path: "", content: CONTRACT },
        { path: "001.ts", content: Buffer.from(CHECK_TEXT) },
        { path: "helper.ts", content: Buffer.from(HELPER_TEXT) },
      ]),
    ).toBe(KNOWN_HASH);
  });

  it("changes when a shared helper changes and stays the same for a check that does not import it", () => {
    const { checksDir, abs } = tree({
      "checks/001.ts": CHECK_TEXT,
      "checks/002.ts": `import type { Query } from "adr-fitness";\nexport function check(_q: Query) { return []; }\n`,
      "checks/helper.ts": HELPER_TEXT,
    });
    const before001 = computeChecksHash(CONTRACT, checksDir, [
      abs("checks/001.ts"),
      abs("checks/helper.ts"),
    ]);
    const before002 = computeChecksHash(CONTRACT, checksDir, [abs("checks/002.ts")]);
    writeFileSync(abs("checks/helper.ts"), "export const n = 2;\n");
    const after001 = computeChecksHash(CONTRACT, checksDir, [
      abs("checks/001.ts"),
      abs("checks/helper.ts"),
    ]);
    const after002 = computeChecksHash(CONTRACT, checksDir, [abs("checks/002.ts")]);
    expect(after001).not.toBe(before001);
    expect(after002).toBe(before002);
  });

  it("is the same whichever resolvable specifier names the helper", () => {
    const { checksDir, abs } = tree({
      "checks/from-js.ts": `import { n } from "./helper.js";\nexport const x = n;\n`,
      "checks/from-bare.ts": `import { n } from "./helper";\nexport const x = n;\n`,
      "checks/from-ts.ts": `import { n } from "./helper.ts";\nexport const x = n;\n`,
      "checks/helper.ts": HELPER_TEXT,
    });
    const hashes = ["checks/from-js.ts", "checks/from-bare.ts", "checks/from-ts.ts"].map(
      (rel) => {
        const result = resolveCheckClosure(checksDir, abs(rel));
        expect(result.ok).toBe(true);
        if (!result.ok) throw new Error(result.message);
        expect(result.files.slice(1)).toEqual([abs("checks/helper.ts")]);
        return computeChecksHash(CONTRACT, checksDir, result.files.slice(1));
      },
    );
    expect(hashes[0]).toBe(hashes[1]);
    expect(hashes[1]).toBe(hashes[2]);
  });

  it("sorts closure files by relative POSIX path and keeps the contract first", () => {
    const { checksDir, abs } = tree({
      "checks/b.ts": "export const b = 1;\n",
      "checks/a.ts": "export const a = 1;\n",
    });
    const fromCheckFirst = computeChecksHash(CONTRACT, checksDir, [
      abs("checks/b.ts"),
      abs("checks/a.ts"),
    ]);
    const fromSorted = computeChecksHash(CONTRACT, checksDir, [
      abs("checks/a.ts"),
      abs("checks/b.ts"),
    ]);
    expect(fromCheckFirst).toBe(fromSorted);
    expect(fromCheckFirst).toBe(
      sha256OfRecords([
        { path: "", content: CONTRACT },
        { path: "a.ts", content: Buffer.from("export const a = 1;\n") },
        { path: "b.ts", content: Buffer.from("export const b = 1;\n") },
      ]),
    );
    const otherContract = computeChecksHash(Buffer.from("{}"), checksDir, [
      abs("checks/b.ts"),
      abs("checks/a.ts"),
    ]);
    expect(otherContract).not.toBe(fromCheckFirst);
  });

  it("hashes path a with bc differently from path ab with c through files", () => {
    const left = tree({ "checks/a": "bc" });
    const right = tree({ "checks/ab": "c" });
    const hashLeft = computeChecksHash(CONTRACT, left.checksDir, [left.abs("checks/a")]);
    const hashRight = computeChecksHash(CONTRACT, right.checksDir, [right.abs("checks/ab")]);
    expect(hashLeft).not.toBe(hashRight);
  });
});
