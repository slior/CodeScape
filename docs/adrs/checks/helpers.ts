import type { Module, Query, Violation } from "adr-fitness";

/** External names treated as filesystem I/O. `node:path` is not in this set. */
const FILESYSTEM_MODULES: ReadonlySet<string> = new Set(["node:fs", "node:fs/promises"]);

/**
 * Imports in `modules` whose resolved external name is `node:fs` or `node:fs/promises`.
 *
 * @param query - Repository model for this claim.
 * @param modules - Modules already selected by the caller.
 * @returns One violation per matching import.
 */
export function filesystemImportViolations(
  query: Query,
  modules: readonly Module[],
): Violation[] {
  const violations: Violation[] = [];
  for (const imp of query.importsFrom(modules, { typeOnly: "include" })) {
    if (imp.target.kind !== "external") continue;
    if (!FILESYSTEM_MODULES.has(imp.target.name)) continue;
    violations.push({
      message: `${imp.from} imports ${imp.target.name}`,
      file: imp.at.file,
      line: imp.at.line,
    });
  }
  return violations;
}

/** npm scope of the workspace packages. */
const WORKSPACE_SCOPE = "@sw3d/*";

/**
 * One package-to-package link between workspace packages.
 * `dependency` comes from a package.json section, `import` from a source import.
 */
export interface WorkspaceEdge {
  readonly from: string;
  readonly to: string;
  readonly via: "dependency" | "import";
  readonly file: string;
  readonly line: number;
  /** The importing module, for `import` edges. */
  readonly module?: string;
}

/**
 * Every link from one `@sw3d/*` package to another: package.json dependencies in any
 * section, and source imports (type-only included) whose target is another workspace
 * package by name or a module inside another package's directory.
 *
 * @param query - Repository model for this claim.
 * @returns Links between different workspace packages.
 */
export function workspaceEdges(query: Query): WorkspaceEdge[] {
  const packages = query.packages(WORKSPACE_SCOPE);
  const names = new Set(packages.map((pkg) => pkg.name));
  const roots = packages.map((pkg) => ({ name: pkg.name, prefix: `${pkg.directory}/` }));
  const owner = (path: string): string | undefined =>
    roots.find((root) => path.startsWith(root.prefix))?.name;

  const edges: WorkspaceEdge[] = [];
  for (const pkg of packages) {
    const sections = [pkg.dependencies, pkg.devDependencies, pkg.peerDependencies];
    for (const section of sections) {
      for (const dep of Object.keys(section)) {
        if (!names.has(dep) || dep === pkg.name) continue;
        edges.push({ from: pkg.name, to: dep, via: "dependency", file: pkg.at.file, line: pkg.at.line });
      }
    }
  }

  const modules = query.modules(roots.map((root) => `${root.prefix}**`));
  for (const imp of query.importsFrom(modules, { typeOnly: "include" })) {
    const from = owner(imp.from);
    if (from === undefined) continue;
    let to: string | undefined;
    if (imp.target.kind === "external" && names.has(imp.target.name)) to = imp.target.name;
    else if (imp.target.kind === "module") to = owner(imp.target.path);
    if (to === undefined || to === from) continue;
    edges.push({ from, to, via: "import", file: imp.at.file, line: imp.at.line, module: imp.from });
  }
  return edges;
}

/**
 * Turns a workspace edge into a violation that names both packages.
 *
 * @param edge - The offending link.
 * @returns A violation located at the import or the package.json.
 */
export function edgeViolation(edge: WorkspaceEdge): Violation {
  const subject = edge.module ?? edge.from;
  const verb = edge.via === "import" ? "imports" : "depends on";
  return { message: `${subject} ${verb} ${edge.to}`, file: edge.file, line: edge.line };
}
