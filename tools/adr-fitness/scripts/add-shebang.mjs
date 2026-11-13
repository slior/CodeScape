import { chmodSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const dir = dirname(fileURLToPath(import.meta.url));
const p = join(dir, "..", "dist", "bin.js");
const body = readFileSync(p, "utf8");
if (!body.startsWith("#!/usr/bin/env node")) {
  writeFileSync(p, "#!/usr/bin/env node\n" + body);
}
chmodSync(p, 0o755);
