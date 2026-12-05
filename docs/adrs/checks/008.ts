import type { Check, Violation } from "adr-fitness";

const WORKSPACES_MODULE = "packages/analyze/src/workspaces.ts";
const SNAPSHOT_MODULE = "packages/analyze/src/snapshot.ts";
const LOAD_WORKSPACES = "loadWorkspaces";
const SELECT_WORKSPACE_PACKAGES = "selectWorkspacePackages";

export const analyzeBuildsDistrictsFromWorkspaces: Check = (query) => {
  const violations: Violation[] = [];
  const workspaces = query.modules(WORKSPACES_MODULE);
  const defined = new Set(
    query
      .exportsOf(workspaces)
      .filter((exp) => exp.from === null)
      .map((exp) => exp.name),
  );
  for (const name of [LOAD_WORKSPACES, SELECT_WORKSPACE_PACKAGES]) {
    if (defined.has(name)) continue;
    violations.push({ message: `${WORKSPACES_MODULE} does not define ${name}`, file: WORKSPACES_MODULE });
  }
  if (query.callsIn(workspaces, SELECT_WORKSPACE_PACKAGES).length === 0) {
    violations.push({
      message: `${WORKSPACES_MODULE} never calls ${SELECT_WORKSPACE_PACKAGES}`,
      file: WORKSPACES_MODULE,
    });
  }
  const snapshot = query.modules(SNAPSHOT_MODULE);
  if (query.callsIn(snapshot, LOAD_WORKSPACES).length === 0) {
    violations.push({ message: `${SNAPSHOT_MODULE} never calls ${LOAD_WORKSPACES}`, file: SNAPSHOT_MODULE });
  }
  return violations;
};
