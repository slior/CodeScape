import { main } from "./cli.js";

describe("main", () => {
  it("prints usage and exits 2 with no args", async () => {
    const err: string[] = [];
    const orig = process.stderr.write.bind(process.stderr);
    process.stderr.write = ((chunk: string | Uint8Array) => {
      err.push(String(chunk));
      return true;
    }) as typeof process.stderr.write;
    try {
      await expect(main([])).resolves.toBe(2);
      expect(err.join("")).toMatch(/Usage: adr-fitness/);
    } finally {
      process.stderr.write = orig;
    }
  });
});
