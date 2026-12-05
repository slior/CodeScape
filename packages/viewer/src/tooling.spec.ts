import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const packageDir = fileURLToPath(new URL("..", import.meta.url));
const requireHere = createRequire(path.join(packageDir, "package.json"));

function readJson(file: string): unknown {
  return JSON.parse(readFileSync(path.join(packageDir, file), "utf8"));
}

/** The object literal passed to `defineConfig(...)` as the default export of a config file. */
function defineConfigObject(file: string): ts.ObjectLiteralExpression {
  const source = ts.createSourceFile(file, readFileSync(path.join(packageDir, file), "utf8"), ts.ScriptTarget.Latest, true);
  for (const statement of source.statements) {
    if (!ts.isExportAssignment(statement) || !ts.isCallExpression(statement.expression)) continue;
    const call = statement.expression;
    const [argument] = call.arguments;
    if (ts.isIdentifier(call.expression) && call.expression.text === "defineConfig" && argument !== undefined && ts.isObjectLiteralExpression(argument)) {
      return argument;
    }
  }
  throw new Error(`${file} does not export defineConfig({ ... })`);
}

function stringProperty(object: ts.ObjectLiteralExpression, name: string): string | undefined {
  for (const property of object.properties) {
    if (!ts.isPropertyAssignment(property) || !ts.isIdentifier(property.name) || property.name.text !== name) continue;
    return ts.isStringLiteral(property.initializer) ? property.initializer.text : undefined;
  }
  return undefined;
}

describe("viewer tooling", () => {
  it("[021.5] is a Vite app: vite.config.ts sets base to ./ and the build target runs vite build, not tsc", () => {
    const pkg = readJson("package.json") as { devDependencies?: Record<string, string> };
    expect(pkg.devDependencies?.vite).toBeDefined();
    expect(stringProperty(defineConfigObject("vite.config.ts"), "base")).toBe("./");
    const project = readJson("project.json") as { targets: { build: { executor: string; options: { command: string; cwd: string } } } };
    expect(project.targets.build.executor).toBe("nx:run-commands");
    expect(project.targets.build.options).toMatchObject({ command: "vite build", cwd: "packages/viewer" });
  });

  it("[022.4] the test target runs Vitest through executors/test.cjs with the package vitest.config.ts", async () => {
    const project = readJson("project.json") as { targets: { test: { executor: string } } };
    expect(project.targets.test.executor).toBe("@sw3d/viewer:test");
    expect((readJson("package.json") as { executors?: string }).executors).toBe("./executors.json");
    const executors = readJson("executors.json") as { executors: { test: { implementation: string } } };
    expect(executors.executors.test.implementation).toBe("./executors/test.cjs");

    const childProcess = requireHere("node:child_process") as typeof import("node:child_process");
    const realSpawn = childProcess.spawnSync;
    const calls: Array<{ command: string; args: readonly string[]; cwd: unknown }> = [];
    childProcess.spawnSync = ((command: string, args: readonly string[], options: { cwd?: unknown }) => {
      calls.push({ command, args, cwd: options.cwd });
      return { status: 0 };
    }) as unknown as typeof childProcess.spawnSync;
    const executorPath = requireHere.resolve("./executors/test.cjs");
    try {
      delete requireHere.cache[executorPath];
      const testExecutor = requireHere(executorPath) as (
        options: { testPathPattern?: string; coverage?: boolean },
        context: { root: string },
      ) => Promise<{ success: boolean }>;
      const result = await testExecutor({ testPathPattern: "scene", coverage: true }, { root: path.resolve(packageDir, "../..") });
      expect(result).toEqual({ success: true });
    } finally {
      childProcess.spawnSync = realSpawn;
      delete requireHere.cache[executorPath];
    }
    expect(calls).toHaveLength(1);
    const [call] = calls;
    expect(call?.command).toBe(process.execPath);
    expect(call?.cwd).toBe(path.resolve(packageDir));
    expect(call?.args[0]).toMatch(/[\\/]vitest[\\/]vitest\.mjs$/);
    expect(call?.args.slice(1)).toEqual(["run", "--config", path.join(path.resolve(packageDir), "vitest.config.ts"), "scene", "--coverage"]);
  });
});
