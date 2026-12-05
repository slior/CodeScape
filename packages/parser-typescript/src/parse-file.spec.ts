import { describe, expect, it, jest } from "@jest/globals";
import type { ParseInput } from "@sw3d/model";
import type ts from "typescript";

const actual = (await import("typescript")).default;
const createProgram = jest.fn(actual.createProgram);
const readConfigFile = jest.fn(actual.readConfigFile);
const findConfigFile = jest.fn(actual.findConfigFile);
jest.unstable_mockModule("typescript", () => ({
  default: { ...actual, createProgram, readConfigFile, findConfigFile },
}));
const { parseFile } = await import("./parse-file.js");

describe("parseFile", () => {
  it("[010.2] [010.3] parses one file through an in-memory host with fixed compiler options", () => {
    const input: ParseInput = {
      root: "/repo",
      files: [{ path: "src/a.ts", text: "export class A {}\n" }],
      includedPaths: ["src/a.ts"],
      packages: [],
    };
    const result = parseFile("src/a.ts", "export class A {}\n", input);
    expect(result.units.map((unit) => unit.name)).toEqual(["A"]);
    expect(createProgram).toHaveBeenCalledTimes(1);
    const [rootNames, options, host] = createProgram.mock.calls[0] as unknown as [
      readonly string[],
      ts.CompilerOptions,
      ts.CompilerHost,
    ];
    expect(rootNames).toEqual(["src/a.ts"]);
    expect(options.target).toBe(actual.ScriptTarget.Latest);
    expect(options.module).toBe(actual.ModuleKind.NodeNext);
    expect(options.configFilePath).toBeUndefined();
    expect(options.project).toBeUndefined();
    expect(host.getSourceFile("src/a.ts", actual.ScriptTarget.Latest)?.text).toBe("export class A {}\n");
    expect(host.getSourceFile("src/other.ts", actual.ScriptTarget.Latest)).toBeUndefined();
    expect(host.fileExists("src/other.ts")).toBe(false);
    expect(host.readFile("src/other.ts")).toBeUndefined();
    expect(readConfigFile).not.toHaveBeenCalled();
    expect(findConfigFile).not.toHaveBeenCalled();
  });
});
