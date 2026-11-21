import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { loadConfig } from "./config.js";
import { discoverPaths } from "./discover.js";
import { relativePosix } from "./paths.js";

function writeTree(root: string): void {
  mkdirSync(join(root, "src"), { recursive: true });
  mkdirSync(join(root, "docs/adrs/checks"), { recursive: true });
  mkdirSync(join(root, "node_modules/pkg"), { recursive: true });
  mkdirSync(join(root, "nested"), { recursive: true });
  mkdirSync(join(root, "-keep"), { recursive: true });
  writeFileSync(join(root, ".gitignore"), "secret.ts\nrestored.ts\n!node_modules\n");
  writeFileSync(join(root, "src/a.ts"), "export {};\n");
  writeFileSync(join(root, "src/a.spec.ts"), "export {};\n");
  writeFileSync(join(root, "src/secret.ts"), "export {};\n");
  writeFileSync(join(root, "docs/adrs/checks/001.ts"), "export {};\n");
  writeFileSync(join(root, "node_modules/pkg/package.json"), '{"name":"pkg"}\n');
  writeFileSync(join(root, "node_modules/pkg/tsconfig.json"), "{}\n");
  writeFileSync(join(root, "package.json"), '{"name":"app"}\n');
  writeFileSync(join(root, "tsconfig.json"), "{}\n");
  writeFileSync(join(root, "nested/.gitignore"), "ignored.ts\n");
  writeFileSync(join(root, "nested/ignored.ts"), "export {};\n");
  writeFileSync(join(root, "nested/ok.ts"), "export {};\n");
  writeFileSync(join(root, "-keep/.gitignore"), "!restored.ts\n");
  writeFileSync(join(root, "-keep/restored.ts"), "export {};\n");
  writeFileSync(
    join(root, "adr-fitness.config.json"),
    JSON.stringify({
      adrDir: "docs/adrs",
      sources: ["**/*.ts"],
      configFiles: ["**/package.json", "**/tsconfig*.json"],
      testGlobs: ["**/*.spec.ts"],
    }),
  );
}

describe("discoverPaths", () => {
  it("excludes gitignore, node_modules, checksDir, and testGlobs from sources", () => {
    const root = mkdtempSync(join(tmpdir(), "adr-disc-"));
    writeTree(root);
    const cfg = loadConfig(root);
    const { sources, configs } = discoverPaths(cfg);
    const rel = sources.map((p) => relativePosix(root, p));
    expect(rel).toEqual(["-keep/restored.ts", "nested/ok.ts", "src/a.ts"]);
    expect(rel).not.toContain("nested/ignored.ts");
    const crel = configs.map((p) => relativePosix(root, p));
    // configFiles is the design default, so both globs hit node_modules/pkg.
    // Root .gitignore has !node_modules; node_modules must still be excluded.
    // The root tsconfig.json is a glob hit that must remain; both files under
    // node_modules/pkg must not.
    expect(crel).toEqual(["package.json", "tsconfig.json"]);
    expect(crel).not.toContain("node_modules/pkg/package.json");
    expect(crel).not.toContain("node_modules/pkg/tsconfig.json");
  });
});
