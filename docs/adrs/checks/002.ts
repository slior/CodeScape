import type { Check, Config, JsonValue, Query, Violation } from "adr-fitness";

const ROOT_PACKAGE_JSON = "package.json";
const ENGINES_NODE = "/engines/node";
const WORKSPACES = "/workspaces";
const PACKAGES_WORKSPACE = "packages/*";

function isJsonArray(value: JsonValue | undefined): value is readonly JsonValue[] {
  return Array.isArray(value);
}

function requiresNode18(value: JsonValue | undefined): boolean {
  return typeof value === "string" && (value.includes("18") || value.includes(">=18"));
}

function includesWorkspace(value: JsonValue | undefined): boolean {
  if (!isJsonArray(value)) return false;
  for (const item of value) {
    if (item === PACKAGES_WORKSPACE) return true;
  }
  return false;
}

export const rootRequiresNode18: Check = (query) => {
  const node = query.configValue(ROOT_PACKAGE_JSON, ENGINES_NODE);
  if (requiresNode18(node)) return [];
  return [
    {
      message: `${ROOT_PACKAGE_JSON} engines.node does not require Node 18 or newer`,
      file: ROOT_PACKAGE_JSON,
    },
  ];
};

export const rootWorkspacesPackages: Check = (query) => {
  const workspaces = query.configValue(ROOT_PACKAGE_JSON, WORKSPACES);
  if (includesWorkspace(workspaces)) return [];
  return [
    {
      message: `${ROOT_PACKAGE_JSON} workspaces does not include ${PACKAGES_WORKSPACE}`,
      file: ROOT_PACKAGE_JSON,
    },
  ];
};

const NX_JSON = "nx.json";
const TSCONFIG_BASE = "tsconfig.base.json";
const PROJECT_JSONS = "packages/*/project.json";
const PACKAGE_TSCONFIGS = "packages/*/tsconfig*.json";
const VIEWER_DIR = "packages/viewer/";
const PACKAGES_DIR = "packages/";
const WORKSPACE_SCOPE = "@sw3d/";

/** Nx targets every project defines, and that the Nx cache covers. */
const STANDARD_TARGETS: readonly string[] = ["typecheck", "lint", "test", "build"];

/** Nx project names, one per pipeline package. */
const NX_PROJECTS: readonly string[] = ["model", "parser-typescript", "compose", "layout", "analyze", "viewer"];

/** Pinned tool versions in the root package.json devDependencies. */
const PINNED_TOOLS: Readonly<Record<string, string>> = {
  typescript: "5.9.3",
  eslint: "9.32.0",
  nx: "21.6.8",
};

const TYPESCRIPT_ESLINT = "typescript-eslint";

/** Boolean flags tsconfig.base.json must turn on. */
const BASE_FLAGS: readonly string[] = [
  "strict",
  "noUncheckedIndexedAccess",
  "exactOptionalPropertyTypes",
  "isolatedModules",
  "esModuleInterop",
  "skipLibCheck",
  "forceConsistentCasingInFileNames",
  "declaration",
  "sourceMap",
];

/** Numeric values of TypeScript's enums, as resolved compiler options store them. */
const TS_ENUM = {
  MODULE_NODENEXT: 199,
  RESOLUTION_NODENEXT: 99,
  RESOLUTION_BUNDLER: 100,
} as const;

type JsonObject = { readonly [key: string]: JsonValue };

function isJsonObject(value: JsonValue | undefined): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function projectName(config: Config): string {
  return config.path.slice(PACKAGES_DIR.length).split("/")[0] ?? config.path;
}

function targetsOf(config: Config): JsonObject {
  const targets = isJsonObject(config.raw) ? config.raw["targets"] : undefined;
  return isJsonObject(targets) ? targets : {};
}

function nxTargetDefault(query: Query, target: string, key: string): JsonValue | undefined {
  return query.configValue(NX_JSON, `/targetDefaults/${target}/${key}`, { allowEmpty: true });
}

function dependsOnList(value: JsonValue | undefined): readonly JsonValue[] {
  return Array.isArray(value) ? value : [];
}

function dependsOnViewerBuild(list: readonly JsonValue[]): boolean {
  return list.some((item) => {
    if (item === "viewer:build") return true;
    if (!isJsonObject(item) || item["target"] !== "build") return false;
    const projects = item["projects"];
    return Array.isArray(projects) && projects.includes("viewer");
  });
}

/** A tsconfig that only lists project references and compiles nothing itself. */
function isSolutionConfig(config: Config): boolean {
  if (!isJsonObject(config.raw)) return false;
  const files = config.raw["files"];
  return Array.isArray(config.raw["references"]) && Array.isArray(files) && files.length === 0;
}

function violation(message: string, file: string): Violation {
  return { message, file };
}

export const buildDependsOnUpstreamAndViewer: Check = (query) => {
  const violations: Violation[] = [];
  const defaultBuild = nxTargetDefault(query, "build", "dependsOn");
  for (const project of query.configs(PROJECT_JSONS)) {
    const targets = targetsOf(project);
    const build = targets["build"];
    const own = isJsonObject(build) ? build["dependsOn"] : undefined;
    const effective = dependsOnList(own ?? defaultBuild);
    if (!effective.includes("^build")) {
      violations.push(violation(`${project.path} build does not depend on ^build`, project.path));
    }
    if (projectName(project) !== "analyze") continue;
    for (const target of ["build", "test"]) {
      const entry = targets[target];
      const list = dependsOnList(isJsonObject(entry) ? entry["dependsOn"] : undefined);
      if (dependsOnViewerBuild(list)) continue;
      violations.push(violation(`${project.path} ${target} does not depend on viewer:build`, project.path));
    }
  }
  return violations;
};

export const pinnedTypeScriptAndEslint: Check = (query) => {
  const violations: Violation[] = [];
  for (const tool of ["typescript", "eslint"]) {
    const version = query.configValue(ROOT_PACKAGE_JSON, `/devDependencies/${tool}`, { allowEmpty: true });
    if (version !== PINNED_TOOLS[tool]) {
      violations.push(violation(`${ROOT_PACKAGE_JSON} pins ${tool} ${String(version)}, expected ${PINNED_TOOLS[tool]}`, ROOT_PACKAGE_JSON));
    }
  }
  if (query.configValue(ROOT_PACKAGE_JSON, `/devDependencies/${TYPESCRIPT_ESLINT}`, { allowEmpty: true }) === undefined) {
    violations.push(violation(`${ROOT_PACKAGE_JSON} does not list ${TYPESCRIPT_ESLINT}`, ROOT_PACKAGE_JSON));
  }
  for (const pkg of query.packages("@sw3d/*")) {
    for (const section of [pkg.dependencies, pkg.devDependencies, pkg.peerDependencies]) {
      for (const tool of ["typescript", "eslint"]) {
        const version = section[tool];
        if (version === undefined || version === PINNED_TOOLS[tool]) continue;
        violations.push({ message: `${pkg.name} lists ${tool} ${version}, expected ${PINNED_TOOLS[tool]}`, file: pkg.at.file, line: pkg.at.line });
      }
    }
  }
  return violations;
};

export const baseTsconfigSettings: Check = (query) => {
  const violations: Violation[] = [];
  const target = query.configValue(TSCONFIG_BASE, "/compilerOptions/target", { allowEmpty: true });
  if (typeof target !== "string" || target.toUpperCase() !== "ES2022") {
    violations.push(violation(`${TSCONFIG_BASE} target is ${String(target)}, expected ES2022`, TSCONFIG_BASE));
  }
  for (const flag of BASE_FLAGS) {
    const value = query.configValue(TSCONFIG_BASE, `/compilerOptions/${flag}`, { allowEmpty: true });
    if (value === true) continue;
    violations.push(violation(`${TSCONFIG_BASE} does not set ${flag} to true`, TSCONFIG_BASE));
  }
  return violations;
};

export const moduleSettingsPerPackage: Check = (query) => {
  const violations: Violation[] = [];
  for (const config of query.configs(PACKAGE_TSCONFIGS)) {
    if (isSolutionConfig(config)) continue;
    const options = config.compilerOptions ?? {};
    if (config.path.startsWith(VIEWER_DIR)) {
      if (options["moduleResolution"] !== TS_ENUM.RESOLUTION_BUNDLER) {
        violations.push(violation(`${config.path} moduleResolution is not bundler`, config.path));
      }
      continue;
    }
    if (options["module"] !== TS_ENUM.MODULE_NODENEXT || options["moduleResolution"] !== TS_ENUM.RESOLUTION_NODENEXT) {
      violations.push(violation(`${config.path} module and moduleResolution are not both NodeNext`, config.path));
    }
  }
  for (const pkg of query.packages("@sw3d/*")) {
    if (pkg.directory === "packages/viewer") continue;
    const file = `${pkg.directory}/package.json`;
    if (query.configValue(file, "/type", { allowEmpty: true }) === "module") continue;
    violations.push({ message: `${file} type is not module`, file: pkg.at.file, line: pkg.at.line });
  }
  return violations;
};

export const workspaceStarVersionsAndNxCache: Check = (query) => {
  const violations: Violation[] = [];
  for (const pkg of query.packages("@sw3d/*")) {
    for (const section of [pkg.dependencies, pkg.devDependencies, pkg.peerDependencies]) {
      for (const [name, version] of Object.entries(section)) {
        if (!name.startsWith(WORKSPACE_SCOPE) || version === "*") continue;
        violations.push({ message: `${pkg.name} lists ${name} at ${version}, expected *`, file: pkg.at.file, line: pkg.at.line });
      }
    }
  }
  const projects = query.configs(PROJECT_JSONS);
  for (const target of STANDARD_TARGETS) {
    const byDefault = nxTargetDefault(query, target, "cache");
    for (const project of projects) {
      const entry = targetsOf(project)[target];
      const own = isJsonObject(entry) ? entry["cache"] : undefined;
      if ((own ?? byDefault) === true) continue;
      violations.push(violation(`${project.path} ${target} is not cached`, project.path));
    }
  }
  if (query.configValue(NX_JSON, "/defaultBase", { allowEmpty: true }) !== "main") {
    violations.push(violation(`${NX_JSON} defaultBase is not main`, NX_JSON));
  }
  return violations;
};

export const rootPackageIdentity: Check = (query) => {
  const violations: Violation[] = [];
  const expected: Readonly<Record<string, JsonValue>> = { "/name": "sw3d", "/private": true, "/version": "0.0.0" };
  for (const [pointer, value] of Object.entries(expected)) {
    const actual = query.configValue(ROOT_PACKAGE_JSON, pointer, { allowEmpty: true });
    if (actual === value) continue;
    violations.push(violation(`${ROOT_PACKAGE_JSON} ${pointer.slice(1)} is ${JSON.stringify(actual)}, expected ${JSON.stringify(value)}`, ROOT_PACKAGE_JSON));
  }
  if (!requiresNode18(query.configValue(ROOT_PACKAGE_JSON, ENGINES_NODE, { allowEmpty: true }))) {
    violations.push(violation(`${ROOT_PACKAGE_JSON} engines.node does not require Node 18 or newer`, ROOT_PACKAGE_JSON));
  }
  const workspaces = query.configValue(ROOT_PACKAGE_JSON, WORKSPACES, { allowEmpty: true });
  if (!isJsonArray(workspaces) || workspaces.length !== 1 || workspaces[0] !== PACKAGES_WORKSPACE) {
    violations.push(violation(`${ROOT_PACKAGE_JSON} workspaces is not exactly ["${PACKAGES_WORKSPACE}"]`, ROOT_PACKAGE_JSON));
  }
  return violations;
};

export const nxVersionProjectsAndTargets: Check = (query) => {
  const violations: Violation[] = [];
  const nx = query.configValue(ROOT_PACKAGE_JSON, "/devDependencies/nx", { allowEmpty: true });
  if (nx !== PINNED_TOOLS["nx"]) {
    violations.push(violation(`${ROOT_PACKAGE_JSON} pins nx ${String(nx)}, expected ${PINNED_TOOLS["nx"]}`, ROOT_PACKAGE_JSON));
  }
  const projects = query.configs(PROJECT_JSONS);
  const names = new Set<string>();
  for (const project of projects) {
    const name = isJsonObject(project.raw) ? project.raw["name"] : undefined;
    const label = typeof name === "string" ? name : projectName(project);
    names.add(label);
    if (!NX_PROJECTS.includes(label)) {
      violations.push(violation(`${project.path} defines Nx project ${label}, which is not one of the six`, project.path));
    }
    const targets = targetsOf(project);
    for (const target of STANDARD_TARGETS) {
      if (target in targets) continue;
      violations.push(violation(`${project.path} has no ${target} target`, project.path));
    }
  }
  for (const name of NX_PROJECTS) {
    if (!names.has(name)) violations.push({ message: `Nx project ${name} is missing` });
  }
  return violations;
};

const TOOL_PROJECT_JSON = "tools/adr-fitness/project.json";
const TOOL_PROJECT = "adr-fitness";
const TOOL_TARGETS: readonly string[] = [...STANDARD_TARGETS, "check"];

export const adrFitnessToolProject: Check = (query) => {
  const violations: Violation[] = [];
  for (const project of query.configs(TOOL_PROJECT_JSON)) {
    const name = isJsonObject(project.raw) ? project.raw["name"] : undefined;
    if (name !== TOOL_PROJECT) {
      violations.push(violation(`${project.path} names Nx project ${String(name)}, expected ${TOOL_PROJECT}`, project.path));
    }
    const targets = targetsOf(project);
    for (const target of TOOL_TARGETS) {
      if (target in targets) continue;
      violations.push(violation(`${project.path} has no ${target} target`, project.path));
    }
  }
  return violations;
};
