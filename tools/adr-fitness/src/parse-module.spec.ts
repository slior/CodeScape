import { ERROR_FIELD, parseModuleText, type ParsedModuleFacts } from "./parse-module.js";
import { IMPORT_KIND, STATEMENT_KIND, type ModelImport, type StatementKind } from "./model.js";

type ImportFact = Omit<ModelImport, "target">;

const FILE = "src/mod.ts";

function facts(relativePath: string, text: string): ParsedModuleFacts {
  const result = parseModuleText(relativePath, text);
  if (ERROR_FIELD in result) {
    throw new Error(result[ERROR_FIELD]);
  }
  return result;
}

function importAt(
  specifier: string,
  kind: ImportFact["kind"],
  typeOnly: boolean,
  line: number,
  file = FILE,
): ImportFact {
  return {
    from: file,
    specifier,
    kind,
    typeOnly,
    at: { file, line },
  };
}

describe("parseModuleText", () => {
  describe("imports", () => {
    it("records a static import", () => {
      const result = facts(FILE, 'import { x } from "./m";\n');
      expect(result.imports).toEqual([importAt("./m", IMPORT_KIND.STATIC, false, 1)]);
    });

    it("records a dynamic import()", () => {
      const result = facts(FILE, 'import("./m");\n');
      expect(result.imports).toEqual([importAt("./m", IMPORT_KIND.DYNAMIC, false, 1)]);
    });

    it("records a require() call", () => {
      const result = facts(FILE, 'require("fs");\n');
      expect(result.imports).toEqual([importAt("fs", IMPORT_KIND.REQUIRE, false, 1)]);
    });

    it("records export … from as a reexport import", () => {
      const result = facts(FILE, 'export { X } from "./m";\n');
      expect(result.imports).toEqual([importAt("./m", IMPORT_KIND.REEXPORT, false, 1)]);
    });

    it("marks import type as typeOnly", () => {
      const result = facts(FILE, 'import type { X } from "./m";\n');
      expect(result.imports).toEqual([importAt("./m", IMPORT_KIND.STATIC, true, 1)]);
    });

    it("marks an import whose bindings are all type-only as typeOnly", () => {
      const result = facts(FILE, 'import { type X } from "./m";\n');
      expect(result.imports).toEqual([importAt("./m", IMPORT_KIND.STATIC, true, 1)]);
    });

    it("marks export type { X } from as a type-only reexport", () => {
      const result = facts(FILE, 'export type { X } from "m";\n');
      expect(result.imports).toEqual([importAt("m", IMPORT_KIND.REEXPORT, true, 1)]);
    });

    it("marks a value reexport as typeOnly false", () => {
      const result = facts(FILE, 'export { Y } from "./n";\n');
      expect(result.imports).toEqual([importAt("./n", IMPORT_KIND.REEXPORT, false, 1)]);
    });

    it("records import x = require as a require import", () => {
      const result = facts(FILE, 'import fs = require("fs");\n');
      expect(result.imports).toEqual([importAt("fs", IMPORT_KIND.REQUIRE, false, 1)]);
    });

    it("does not record a static import inside declare module", () => {
      const result = facts(
        FILE,
        'declare module "foo" { import { Bar } from "bar"; }\n',
      );
      expect(result.imports).toEqual([]);
      expect(result.statements).toEqual([STATEMENT_KIND.DECLARATION]);
    });

    it("does not record a reexport or ModelExport inside declare module", () => {
      const result = facts(
        FILE,
        'declare module "foo" { export { x } from "bar"; }\n',
      );
      expect(result.imports).toEqual([]);
      expect(result.exports).toEqual([]);
      expect(result.statements).toEqual([STATEMENT_KIND.DECLARATION]);
    });
  });

  describe("calls", () => {
    it("records CallExpression callee source text", () => {
      const result = facts(
        FILE,
        'JSON.stringify({});\nfs.readFile("a");\nreadFileSync("b");\n',
      );
      expect(result.calls).toEqual([
        { module: FILE, callee: "JSON.stringify", at: { file: FILE, line: 1 } },
        { module: FILE, callee: "fs.readFile", at: { file: FILE, line: 2 } },
        { module: FILE, callee: "readFileSync", at: { file: FILE, line: 3 } },
      ]);
    });
  });

  describe("exports", () => {
    it("records named, default, star, and namespace reexports", () => {
      const result = facts(
        FILE,
        [
          "export { foo };",
          "export default bar;",
          'export * from "./m";',
          'export * as ns from "./n";',
        ].join("\n") + "\n",
      );
      expect(result.exports).toEqual([
        { module: FILE, name: "foo", from: null, at: { file: FILE, line: 1 } },
        { module: FILE, name: "default", from: null, at: { file: FILE, line: 2 } },
        { module: FILE, name: "*", from: "./m", at: { file: FILE, line: 3 } },
        { module: FILE, name: "ns", from: "./n", at: { file: FILE, line: 4 } },
      ]);
    });

    it("records local names from exported binding patterns", () => {
      const result = facts(
        FILE,
        "export const { a, b: c } = obj;\nexport const [d] = pair;\n",
      );
      expect(result.exports).toEqual([
        { module: FILE, name: "a", from: null, at: { file: FILE, line: 1 } },
        { module: FILE, name: "c", from: null, at: { file: FILE, line: 1 } },
        { module: FILE, name: "d", from: null, at: { file: FILE, line: 2 } },
      ]);
    });

    it("records an export for export import x = require", () => {
      const result = facts(FILE, 'export import x = require("m");\n');
      expect(result.exports).toEqual([
        { module: FILE, name: "x", from: null, at: { file: FILE, line: 1 } },
      ]);
    });
  });

  describe("statements", () => {
    it("classifies top-level statement kinds in source order", () => {
      const result = facts(
        FILE,
        [
          'import { a } from "./a";',
          'export { b } from "./b";',
          "export { c };",
          "const d = 1;",
          "foo();",
          "if (true) {}",
        ].join("\n") + "\n",
      );
      const kinds: readonly StatementKind[] = [
        STATEMENT_KIND.IMPORT,
        STATEMENT_KIND.REEXPORT,
        STATEMENT_KIND.EXPORT,
        STATEMENT_KIND.DECLARATION,
        STATEMENT_KIND.EXPRESSION,
        STATEMENT_KIND.OTHER,
      ];
      expect(result.statements).toEqual(kinds);
    });

    it("classifies import x = require as declaration, not import", () => {
      const result = facts(FILE, 'import fs = require("fs");\n');
      expect(result.statements).toEqual([STATEMENT_KIND.DECLARATION]);
    });

    it("classifies export default function and class as declaration with export name default", () => {
      const result = facts(
        FILE,
        "export default function foo() {}\nexport default class Bar {}\n",
      );
      expect(result.statements).toEqual([STATEMENT_KIND.DECLARATION, STATEMENT_KIND.DECLARATION]);
      expect(result.exports).toEqual([
        { module: FILE, name: "default", from: null, at: { file: FILE, line: 1 } },
        { module: FILE, name: "default", from: null, at: { file: FILE, line: 2 } },
      ]);
    });
  });

  describe("errors", () => {
    it("returns an error naming the path and diagnostic for unparseable input", () => {
      const result = parseModuleText("src/bad.ts", "const x = {");
      expect(ERROR_FIELD in result).toBe(true);
      if (!(ERROR_FIELD in result)) return;
      expect(result[ERROR_FIELD]).toContain("src/bad.ts");
      expect(result[ERROR_FIELD]).toMatch(/src\/bad\.ts: .+/);
    });
  });

  describe("positions", () => {
    it("stores at.line as 1-based so a first-line fact is line 1", () => {
      const result = facts(FILE, 'import { x } from "./m";\n');
      expect(result.imports[0]?.at).toEqual({ file: FILE, line: 1 });
    });
  });

  it("parses .tsx as TSX so JSX is not a syntax error", () => {
    const result = facts("src/a.tsx", "export const el = <div />;\n");
    expect(result.exports).toEqual([
      { module: "src/a.tsx", name: "el", from: null, at: { file: "src/a.tsx", line: 1 } },
    ]);
  });
});
