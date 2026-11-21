import { resolve } from "node:path";
import { runCheck } from "./check-cmd.js";
import { runPlan } from "./plan-cmd.js";
import { runRehash } from "./rehash.js";

const PROGRAM = "adr-fitness";

/**
 * Commands `adr-fitness` accepts as its first argument.
 */
export const COMMAND = {
  CHECK: "check",
  REHASH: "rehash",
  PLAN: "plan",
} as const;

const HELP_FLAG = {
  LONG: "--help",
  SHORT: "-h",
} as const;

/**
 * Exit codes `main` chooses itself. A command's own code is returned unchanged.
 *
 * Help exits 0. A missing command, a missing plan path, or an unknown command exits 2.
 */
export const CLI_EXIT = {
  OK: 0,
  USAGE: 2,
} as const;

/** Index of the optional project root for `check` and `rehash`. */
const ROOT_ARG = 1;

/** Index of the plan path for `plan`. */
const PLAN_ARG = 1;

/** Index of the optional project root for `plan`. */
const PLAN_ROOT_ARG = 2;

/**
 * Usage line written to stderr when the command is missing or the user asks for help.
 */
export const USAGE = `Usage: ${PROGRAM} <${COMMAND.CHECK}|${COMMAND.REHASH}|${COMMAND.PLAN}> [args]\n`;

/**
 * Usage line written to stderr when `plan` is missing its plan path.
 */
export const PLAN_USAGE = `Usage: ${PROGRAM} ${COMMAND.PLAN} <plan.md> [root]\n`;

type CommandResult = { code: number; text: string };

async function runInProject(
  argv: readonly string[],
  run: (root: string) => CommandResult | Promise<CommandResult>,
): Promise<number> {
  const root = argv[ROOT_ARG] ?? process.cwd();
  const { code, text } = await run(root);
  process.stdout.write(text);
  return code;
}

async function runPlanCommand(argv: readonly string[]): Promise<number> {
  const planArg = argv[PLAN_ARG];
  if (planArg === undefined) {
    process.stderr.write(PLAN_USAGE);
    return CLI_EXIT.USAGE;
  }
  const root = argv[PLAN_ROOT_ARG] ?? process.cwd();
  const planAbs = resolve(process.cwd(), planArg);
  const { code, text } = await runPlan(root, planAbs);
  process.stdout.write(text);
  return code;
}

/**
 * Runs one adr-fitness command from the arguments after the program name.
 *
 * @param argv - Arguments after `adr-fitness`. The first is the command. `check` and `rehash` take an optional project root. `plan` takes a plan path and an optional root.
 * @returns The process exit code. Help exits 0. A missing or unknown command exits 2. Otherwise the command's own code.
 */
export async function main(argv: readonly string[]): Promise<number> {
  const [command] = argv;
  if (command === undefined || command === HELP_FLAG.LONG || command === HELP_FLAG.SHORT) {
    process.stderr.write(USAGE);
    return command === undefined ? CLI_EXIT.USAGE : CLI_EXIT.OK;
  }
  if (command === COMMAND.CHECK) return runInProject(argv, runCheck);
  if (command === COMMAND.REHASH) return runInProject(argv, runRehash);
  if (command === COMMAND.PLAN) return runPlanCommand(argv);
  process.stderr.write(`unknown command: ${command}\n`);
  return CLI_EXIT.USAGE;
}
