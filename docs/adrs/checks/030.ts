import type { Check, JsonValue, Violation } from "adr-fitness";

const ROOT_PACKAGE_JSON = "package.json";
const ADR_FITNESS = "adr-fitness";
const PINNED_VERSION = "0.1.0";

const EXPECTED_SCRIPTS: Readonly<Record<string, string>> = {
  "/scripts/fitness": "adr-fitness check",
  "/scripts/fitness:rehash": "adr-fitness rehash",
  "/scripts/fitness:plan": "adr-fitness plan",
};

function violation(message: string): Violation {
  return { message, file: ROOT_PACKAGE_JSON };
}

function scriptValue(query: Parameters<Check>[0], pointer: string): JsonValue | undefined {
  return query.configValue(ROOT_PACKAGE_JSON, pointer, { allowEmpty: true });
}

/** Root package.json pins adr-fitness to the exact published version. */
export const exactAdrFitnessDevDependency: Check = (query) => {
  const version = query.configValue(ROOT_PACKAGE_JSON, `/devDependencies/${ADR_FITNESS}`, { allowEmpty: true });
  if (version === PINNED_VERSION) return [];
  return [violation(`${ROOT_PACKAGE_JSON} pins ${ADR_FITNESS} ${String(version)}, expected ${PINNED_VERSION}`)];
};

/** Fitness scripts invoke the installed adr-fitness executable. */
export const fitnessScriptsInvokeInstalledCli: Check = (query) => {
  const violations: Violation[] = [];
  for (const [pointer, expected] of Object.entries(EXPECTED_SCRIPTS)) {
    const actual = scriptValue(query, pointer);
    if (actual === expected) continue;
    violations.push(violation(`${ROOT_PACKAGE_JSON} ${pointer.slice(1)} is ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`));
  }
  return violations;
};

/** typecheck:adrs typechecks docs/adrs/checks against the installed package. */
export const typecheckAdrsUsesInstalledPackage: Check = (query) => {
  const actual = scriptValue(query, "/scripts/typecheck:adrs");
  const expected = "tsc --noEmit -p docs/adrs/checks/tsconfig.json";
  if (actual === expected) return [];
  return [violation(`${ROOT_PACKAGE_JSON} scripts.typecheck:adrs is ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`)];
};
