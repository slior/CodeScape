import ts from "typescript";
import {
  IMPORT_KIND,
  STATEMENT_KIND,
  type Evidence,
  type ModelCall,
  type ModelExport,
  type ModelImport,
  type StatementKind,
} from "./model.js";

export interface ParsedModuleFacts {
  readonly imports: readonly Omit<ModelImport, "target">[];
  readonly calls: readonly ModelCall[];
  readonly exports: readonly ModelExport[];
  readonly statements: readonly StatementKind[];
}

type ImportFact = Omit<ModelImport, "target">;

function literalText(node: ts.Expression): string | undefined {
  if (ts.isStringLiteral(node)) return node.text;
  return undefined;
}

function hasModifier(node: ts.Node, kind: ts.SyntaxKind): boolean {
  const modifiers = ts.canHaveModifiers(node) ? ts.getModifiers(node) : undefined;
  return modifiers?.some((modifier) => modifier.kind === kind) ?? false;
}

function isTypeOnlyImport(decl: ts.ImportDeclaration): boolean {
  const clause = decl.importClause;
  if (!clause) return false;
  if (clause.isTypeOnly) return true;
  if (clause.name !== undefined) return false;
  const bindings = clause.namedBindings;
  if (!bindings || !ts.isNamedImports(bindings)) return false;
  const { elements } = bindings;
  return elements.length > 0 && elements.every((element) => element.isTypeOnly);
}

function declarationName(node: ts.NamedDeclaration): string | undefined {
  if (!node.name) return undefined;
  if (ts.isIdentifier(node.name) || ts.isStringLiteral(node.name)) return node.name.text;
  return undefined;
}

function classifyStatement(stmt: ts.Statement): StatementKind {
  if (ts.isImportDeclaration(stmt)) return STATEMENT_KIND.IMPORT;
  if (ts.isExportDeclaration(stmt) && stmt.moduleSpecifier !== undefined) return STATEMENT_KIND.REEXPORT;
  if (ts.isExportDeclaration(stmt) || ts.isExportAssignment(stmt)) return STATEMENT_KIND.EXPORT;
  if (ts.isImportEqualsDeclaration(stmt)) return STATEMENT_KIND.DECLARATION;
  if (
    ts.isVariableStatement(stmt) ||
    ts.isFunctionDeclaration(stmt) ||
    ts.isClassDeclaration(stmt) ||
    ts.isInterfaceDeclaration(stmt) ||
    ts.isTypeAliasDeclaration(stmt) ||
    ts.isEnumDeclaration(stmt) ||
    ts.isModuleDeclaration(stmt)
  ) {
    return STATEMENT_KIND.DECLARATION;
  }
  if (ts.isExpressionStatement(stmt)) return STATEMENT_KIND.EXPRESSION;
  return STATEMENT_KIND.OTHER;
}

/**
 * Property that carries a failure message when a module fails to parse.
 * Model building uses the same property for its own failures.
 */
export const ERROR_FIELD = "error";

function parseSource(
  relativePath: string,
  text: string,
): ts.SourceFile | { [ERROR_FIELD]: string } {
  const scriptKind = relativePath.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const host: ts.CompilerHost = {
    getSourceFile(name: string): ts.SourceFile | undefined {
      if (name !== relativePath) return undefined;
      return ts.createSourceFile(relativePath, text, ts.ScriptTarget.Latest, true, scriptKind);
    },
    getDefaultLibFileName: () => "lib.d.ts",
    writeFile: () => undefined,
    getCurrentDirectory: () => "",
    getCanonicalFileName: (name: string) => name,
    useCaseSensitiveFileNames: () => true,
    getNewLine: () => "\n",
    fileExists: (name: string) => name === relativePath,
    readFile: (name: string) => (name === relativePath ? text : undefined),
  };
  const program = ts.createProgram(
    [relativePath],
    {
      noResolve: true,
      noLib: true,
      types: [],
      target: ts.ScriptTarget.Latest,
      module: ts.ModuleKind.NodeNext,
    },
    host,
  );
  const file = program.getSourceFile(relativePath);
  if (!file) {
    return { [ERROR_FIELD]: `${relativePath}: source file not found` };
  }
  const diagnostic = program
    .getSyntacticDiagnostics(file)
    .find((entry) => entry.category === ts.DiagnosticCategory.Error);
  if (diagnostic !== undefined) {
    const message = ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n");
    return { [ERROR_FIELD]: `${relativePath}: ${message}` };
  }
  return file;
}

function collectBindingNames(name: ts.BindingName): string[] {
  if (ts.isIdentifier(name)) return [name.text];
  const names: string[] = [];
  for (const element of name.elements) {
    if (ts.isOmittedExpression(element)) continue;
    names.push(...collectBindingNames(element.name));
  }
  return names;
}

function addExportedVariables(
  stmt: ts.VariableStatement,
  relativePath: string,
  at: (node: ts.Node) => Evidence,
  exports: ModelExport[],
): void {
  if (!hasModifier(stmt, ts.SyntaxKind.ExportKeyword)) return;
  for (const decl of stmt.declarationList.declarations) {
    for (const name of collectBindingNames(decl.name)) {
      exports.push({
        module: relativePath,
        name,
        from: null,
        at: at(stmt),
      });
    }
  }
}

type ExportedNamedStatement =
  | ts.FunctionDeclaration
  | ts.ClassDeclaration
  | ts.InterfaceDeclaration
  | ts.TypeAliasDeclaration
  | ts.EnumDeclaration
  | ts.ModuleDeclaration;

function addExportedDeclaration(
  stmt: ExportedNamedStatement,
  relativePath: string,
  at: (node: ts.Node) => Evidence,
  exports: ModelExport[],
): void {
  if (!hasModifier(stmt, ts.SyntaxKind.ExportKeyword)) return;
  const name = hasModifier(stmt, ts.SyntaxKind.DefaultKeyword)
    ? "default"
    : declarationName(stmt);
  if (name === undefined) return;
  exports.push({
    module: relativePath,
    name,
    from: null,
    at: at(stmt),
  });
}

export function parseModuleText(
  relativePath: string,
  text: string,
): ParsedModuleFacts | { [ERROR_FIELD]: string } {
  const parsed = parseSource(relativePath, text);
  if (ERROR_FIELD in parsed) return parsed;
  const file = parsed;

  const imports: ImportFact[] = [];
  const calls: ModelCall[] = [];
  const exports: ModelExport[] = [];

  function at(node: ts.Node): Evidence {
    const { line } = ts.getLineAndCharacterOfPosition(file, node.getStart(file));
    return { file: relativePath, line: line + 1 };
  }

  function addImport(
    specifier: string,
    kind: ImportFact["kind"],
    typeOnly: boolean,
    node: ts.Node,
  ): void {
    imports.push({
      from: relativePath,
      specifier,
      kind,
      typeOnly,
      at: at(node),
    });
  }

  function visit(node: ts.Node): void {
    if (
      ts.isImportEqualsDeclaration(node) &&
      ts.isExternalModuleReference(node.moduleReference)
    ) {
      const specifier = literalText(node.moduleReference.expression);
      if (specifier !== undefined) {
        addImport(specifier, IMPORT_KIND.REQUIRE, node.isTypeOnly, node);
      }
    } else if (ts.isCallExpression(node)) {
      const callee = node.expression;
      const arg = node.arguments[0];
      if (arg !== undefined && ts.isStringLiteral(arg)) {
        if (callee.kind === ts.SyntaxKind.ImportKeyword) {
          addImport(arg.text, IMPORT_KIND.DYNAMIC, false, node);
        } else if (ts.isIdentifier(callee) && callee.text === "require") {
          addImport(arg.text, IMPORT_KIND.REQUIRE, false, node);
        }
      }
      calls.push({
        module: relativePath,
        callee: callee.getText(file),
        at: at(node),
      });
    }
    ts.forEachChild(node, visit);
  }

  visit(file);

  for (const stmt of file.statements) {
    if (ts.isImportDeclaration(stmt)) {
      const specifier = literalText(stmt.moduleSpecifier);
      if (specifier !== undefined) {
        addImport(specifier, IMPORT_KIND.STATIC, isTypeOnlyImport(stmt), stmt);
      }
      continue;
    }
    if (ts.isExportDeclaration(stmt)) {
      if (stmt.moduleSpecifier) {
        const specifier = literalText(stmt.moduleSpecifier);
        if (specifier !== undefined) {
          addImport(specifier, IMPORT_KIND.REEXPORT, stmt.isTypeOnly, stmt);
        }
      }
      const from = stmt.moduleSpecifier ? (literalText(stmt.moduleSpecifier) ?? null) : null;
      if (stmt.exportClause === undefined) {
        if (from !== null) {
          exports.push({ module: relativePath, name: "*", from, at: at(stmt) });
        }
      } else if (ts.isNamespaceExport(stmt.exportClause)) {
        exports.push({
          module: relativePath,
          name: stmt.exportClause.name.text,
          from,
          at: at(stmt),
        });
      } else {
        for (const element of stmt.exportClause.elements) {
          exports.push({
            module: relativePath,
            name: element.name.text,
            from,
            at: at(stmt),
          });
        }
      }
      continue;
    }
    if (ts.isExportAssignment(stmt) && !stmt.isExportEquals) {
      exports.push({
        module: relativePath,
        name: "default",
        from: null,
        at: at(stmt),
      });
      continue;
    }
    if (ts.isVariableStatement(stmt)) {
      addExportedVariables(stmt, relativePath, at, exports);
      continue;
    }
    if (ts.isImportEqualsDeclaration(stmt) && hasModifier(stmt, ts.SyntaxKind.ExportKeyword)) {
      exports.push({
        module: relativePath,
        name: stmt.name.text,
        from: null,
        at: at(stmt),
      });
      continue;
    }
    if (
      ts.isFunctionDeclaration(stmt) ||
      ts.isClassDeclaration(stmt) ||
      ts.isInterfaceDeclaration(stmt) ||
      ts.isTypeAliasDeclaration(stmt) ||
      ts.isEnumDeclaration(stmt) ||
      ts.isModuleDeclaration(stmt)
    ) {
      addExportedDeclaration(stmt, relativePath, at, exports);
    }
  }

  return {
    imports,
    calls,
    exports,
    statements: file.statements.map(classifyStatement),
  };
}
