import type { Check, JsonValue } from "adr-fitness";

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
