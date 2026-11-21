// Finishes the adr-fitness build after tsc. The Nx build target in
// project.json runs `tsc -p tsconfig.lib.json && node scripts/postbuild.mjs`
// with its working directory set to tools/adr-fitness.
//
// tsc emits JavaScript and nothing else. dist/bin.js still needs a Node
// shebang and the executable bit before it can be run as a program. The
// shebang is written only when it is missing, so running this script twice
// does not stack a second line. api-contract.json and llm-prompt.md are not
// TypeScript, so they stay in src/. meta.ts, rehash.ts, and llm-prompt.ts
// load them with readFileSync(new URL("./…", import.meta.url)) from the
// compiled module in dist/, so both files are copied next to dist/bin.js.

import { chmodSync, copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const dir = dirname(fileURLToPath(import.meta.url));
const p = join(dir, "..", "dist", "bin.js");
const body = readFileSync(p, "utf8");
if (!body.startsWith("#!/usr/bin/env node")) {
  writeFileSync(p, "#!/usr/bin/env node\n" + body);
}
chmodSync(p, 0o755);
copyFileSync(join(dir, "..", "src", "api-contract.json"), join(dir, "..", "dist", "api-contract.json"));
copyFileSync(join(dir, "..", "src", "llm-prompt.md"), join(dir, "..", "dist", "llm-prompt.md"));
