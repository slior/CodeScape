export async function main(argv: readonly string[]): Promise<number> {
  const [command] = argv;
  if (command === undefined || command === "--help" || command === "-h") {
    process.stderr.write(
      "Usage: adr-fitness <check|rehash> [args]\n",
    );
    return command === undefined ? 2 : 0;
  }
  process.stderr.write(`unknown command: ${command}\n`);
  return 2;
}
