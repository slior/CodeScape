import { runCheck } from "./check-cmd.js";
import { runRehash } from "./rehash.js";

export async function main(argv: readonly string[]): Promise<number> {
  const [command] = argv;
  if (command === undefined || command === "--help" || command === "-h") {
    process.stderr.write("Usage: adr-fitness <check|rehash> [args]\n");
    return command === undefined ? 2 : 0;
  }
  if (command === "check") {
    const root = argv[1] ?? process.cwd();
    const { code, text } = await runCheck(root);
    process.stdout.write(text);
    return code;
  }
  if (command === "rehash") {
    const root = argv[1] ?? process.cwd();
    const { code, text } = runRehash(root);
    process.stdout.write(text);
    return code;
  }
  process.stderr.write(`unknown command: ${command}\n`);
  return 2;
}
