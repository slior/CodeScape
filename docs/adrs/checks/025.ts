import type { Check, Query, StatementKind, Violation } from "adr-fitness";
import { placementViolations } from "./helpers.js";

const ENTRY_PACKAGES = [
  "model",
  "parser-typescript",
  "compose",
  "layout",
  "analyze",
] as const;

const VIEWER_ENTRY = "packages/viewer/src/index.ts";

function isReexportEntry(kind: StatementKind): boolean {
  return kind === "import" || kind === "reexport";
}

function entryStatementViolations(query: Query): Violation[] {
  const violations: Violation[] = [];
  for (const name of ENTRY_PACKAGES) {
    const path = `packages/${name}/src/index.ts`;
    const modules = query.modules(path);
    for (const entry of modules) {
      for (const kind of query.statementsOf(entry)) {
        if (isReexportEntry(kind)) continue;
        violations.push({
          message: `${entry.path} has top-level statement ${kind}`,
          file: entry.at.file,
          line: entry.at.line,
        });
      }
    }
  }
  return violations;
}

export const packageEntriesOnlyReexport: Check = (query) => entryStatementViolations(query);

function viewerEntryExportViolations(query: Query): Violation[] {
  const modules = query.modules(VIEWER_ENTRY);
  const violations: Violation[] = [];
  for (const exp of query.exportsOf(modules)) {
    const from = exp.from === null ? "" : ` from ${exp.from}`;
    violations.push({
      message: `${exp.module} exports ${exp.name}${from}`,
      file: exp.at.file,
      line: exp.at.line,
    });
  }
  return violations;
}

export const viewerEntryExportsNothing: Check = (query) => viewerEntryExportViolations(query);

export const entriesDefineNothing: Check = (query) => {
  const violations: Violation[] = [...entryStatementViolations(query), ...viewerEntryExportViolations(query)];
  for (const name of ENTRY_PACKAGES) {
    const exports = query.exportsOf(query.modules(`packages/${name}/src/index.ts`));
    if (exports.length > 0 && exports.every((exp) => exp.from !== null)) continue;
    violations.push({ message: `packages/${name}/src/index.ts does not only re-export`, file: `packages/${name}/src/index.ts` });
  }
  return violations;
};

export const modelModulePlacement: Check = (query) =>
  placementViolations(query, "packages/model/src", {
    "types.ts": [
      "Warning", "WorkspacePackage", "CodeFile", "CodeUnit", "ImportFact", "CodeGraph", "ParseInput", "ParseResult",
      "SourceParser", "Pose", "Node", "Edge", "World", "CityNode", "CityEdge", "CityStructure", "SnapshotOptions",
      "SnapshotResult", "ViewOptions",
    ],
    "ids.ts": ["cityId", "districtId", "buildingId", "fileBoxId", "symbolBoxId", "portalId", "edgeId"],
    "serialize.ts": ["serializeWorld"],
  });

export const parserModulePlacement: Check = (query) =>
  placementViolations(query, "packages/parser-typescript/src", {
    "create-parser.ts": ["createTypeScriptParser"],
    "parse-file.ts": ["parseFile"],
    "resolve.ts": ["resolveSpecifier"],
  });

const COMPOSE_SRC = "packages/compose/src";
const COMPOSE_MODULES: ReadonlySet<string> = new Set([`${COMPOSE_SRC}/index.ts`, `${COMPOSE_SRC}/compose.ts`]);

export const composeModulePlacement: Check = (query) => {
  const violations = placementViolations(query, COMPOSE_SRC, { "compose.ts": ["compose", "EmptySourceError"] });
  for (const module of query.modules(`${COMPOSE_SRC}/**`)) {
    if (COMPOSE_MODULES.has(module.path)) continue;
    violations.push({ message: `${module.path} is a compose module besides compose.ts`, file: module.path });
  }
  return violations;
};

export const layoutModulePlacement: Check = (query) =>
  placementViolations(query, "packages/layout/src", {
    "layout.ts": ["layout"],
    "pack.ts": ["orderChildren", "targetRowWidth", "packRows", "packChildren"],
    "portals.ts": ["placePortals", "rimOf", "pointOnRim", "markersClear"],
    "roads.ts": ["routeRoad", "routePortal"],
  });

const ANALYZE_PACKAGE_JSON = "packages/analyze/package.json";
const ANALYZE_BIN = "packages/analyze/src/bin.ts";

export const analyzeModulePlacement: Check = (query) => {
  const violations = placementViolations(query, "packages/analyze/src", {
    "cli.ts": ["parseSnapshotArgs", "main"],
    "snapshot.ts": ["snapshot"],
    "config.ts": ["loadConfig"],
    "ignore.ts": ["mergeIgnorePatterns", "isIgnored"],
    "workspaces.ts": ["loadWorkspaces"],
    "walk.ts": ["walkSource"],
    "publish.ts": ["publishSnapshot"],
    "view.ts": ["view"],
    "fatal.ts": ["SnapshotFatal"],
  });
  const bin = query.configValue(ANALYZE_PACKAGE_JSON, "/bin/codescape");
  if (bin !== "./dist/bin.js") {
    violations.push({ message: `${ANALYZE_PACKAGE_JSON} bin codescape is ${String(bin)}, expected ./dist/bin.js`, file: ANALYZE_PACKAGE_JSON });
  }
  if (query.callsIn(query.modules(ANALYZE_BIN), "main").length === 0) {
    violations.push({ message: `${ANALYZE_BIN} does not call main`, file: ANALYZE_BIN });
  }
  return violations;
};

export const viewerModulePlacement: Check = (query) =>
  placementViolations(query, "packages/viewer/src", {
    "types.ts": ["WORLD_VERSION", "EYE_HEIGHT", "WALK_SPEED", "CELL_SIZE", "VIEW_ELEMENT", "MOVE_KEY"],
    "helpers.ts": ["walkDirection", "resolveWalk", "clampToWalkable"],
    "scene.ts": ["createSceneGraph", "wallSignPoses", "roofSignPose", "walkableCellKeys"],
  });
