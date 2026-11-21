import {
  DECLARED_CHANGE_LIST,
  DECLARED_CHANGE_LISTS,
  DECLARED_CHANGES_ERROR,
  DECLARED_CHANGES_KIND,
  parseDeclaredChangesBlock,
} from "./declared-changes.js";

describe("parseDeclaredChangesBlock", () => {
  it("parses changes: none", () => {
    const md = "# Plan\n\n```adr-fitness\nchanges: none\n```\n";
    const r = parseDeclaredChangesBlock(md);
    expect(r).toEqual({
      ok: true,
      changes: { kind: DECLARED_CHANGES_KIND.NONE, blockLine: 3 },
    });
  });

  it("rejects zero blocks", () => {
    const r = parseDeclaredChangesBlock("# no fence\n");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toBe(DECLARED_CHANGES_ERROR.MISSING_BLOCK);
  });

  it("rejects two blocks", () => {
    const md = "```adr-fitness\nchanges: none\n```\n\n```adr-fitness\nchanges: none\n```\n";
    const r = parseDeclaredChangesBlock(md);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toBe(DECLARED_CHANGES_ERROR.MULTIPLE_BLOCKS);
  });

  it("parses addImports list", () => {
    const md = [
      "```adr-fitness",
      "addImports:",
      "  - from: src/a.ts",
      "    specifier: fs",
      "```",
      "",
    ].join("\n");
    const r = parseDeclaredChangesBlock(md);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.changes.kind).toBe(DECLARED_CHANGES_KIND.LISTS);
      expect(r.changes.addImports).toEqual([
        { from: "src/a.ts", specifier: "fs" },
      ]);
    }
  });

  it("lists every model dimension", () => {
    expect(DECLARED_CHANGE_LISTS).toEqual([
      DECLARED_CHANGE_LIST.ADD_PACKAGES,
      DECLARED_CHANGE_LIST.REMOVE_PACKAGES,
      DECLARED_CHANGE_LIST.ADD_MODULES,
      DECLARED_CHANGE_LIST.REMOVE_MODULES,
      DECLARED_CHANGE_LIST.ADD_IMPORTS,
      DECLARED_CHANGE_LIST.REMOVE_IMPORTS,
      DECLARED_CHANGE_LIST.ADD_PACKAGE_DEPENDENCIES,
      DECLARED_CHANGE_LIST.REMOVE_PACKAGE_DEPENDENCIES,
      DECLARED_CHANGE_LIST.SET_CONFIG,
      DECLARED_CHANGE_LIST.REMOVE_CONFIG,
      DECLARED_CHANGE_LIST.ADD_CALLS,
      DECLARED_CHANGE_LIST.REMOVE_CALLS,
      DECLARED_CHANGE_LIST.ADD_EXPORTS,
      DECLARED_CHANGE_LIST.REMOVE_EXPORTS,
      DECLARED_CHANGE_LIST.SET_TOP_LEVEL_STATEMENTS,
    ]);
  });
});