import { main } from "./cli.js";

try {
  const code = await main(process.argv.slice(2));
  process.exit(code);
} catch (error: unknown) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}
