import { readPointer, removePointer, setPointer } from "./json-pointer.js";
import type { JsonValue } from "./model.js";

function isRecord(value: JsonValue): value is { [key: string]: JsonValue } {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

const doc: JsonValue = {
  nested: { key: 7 },
  items: ["zero", "one"],
  "slash/key": { "tilde~key": 3 },
  scalar: "text",
};

describe("readPointer", () => {
  it("reads a nested key", () => {
    expect(readPointer(doc, "/nested/key")).toBe(7);
  });

  it("reads an array index", () => {
    expect(readPointer(doc, "/items/1")).toBe("one");
  });

  it("decodes ~1 and ~0 escapes", () => {
    expect(readPointer(doc, "/slash~1key/tilde~0key")).toBe(3);
  });

  it("returns undefined when an intermediate token is missing", () => {
    expect(readPointer(doc, "/nested/missing/key")).toBeUndefined();
  });

  it("returns undefined when reading through a scalar", () => {
    expect(readPointer(doc, "/scalar/length")).toBeUndefined();
  });

  it("throws on an empty pointer", () => {
    expect(() => readPointer(doc, "")).toThrow();
  });

  it("does not read prototype properties", () => {
    expect(readPointer({}, "/toString")).toBeUndefined();
    expect(readPointer({}, "/__proto__")).toBeUndefined();
  });
});

describe("setPointer", () => {
  it("sets an escaped key", () => {
    const input = { "slash/key": { keep: true } };
    const result = setPointer(input, "/slash~1key/tilde~0key", 3);
    expect(result).toEqual({
      ok: true,
      doc: { "slash/key": { keep: true, "tilde~key": 3 } },
    });
    expect(setPointer({}, "/a~1b~0c", 1)).toEqual({
      ok: true,
      doc: { "a/b~c": 1 },
    });
    expect(setPointer({}, "/~01", 1)).toEqual({
      ok: true,
      doc: { "~1": 1 },
    });
    expect(setPointer({ "tilde~key": 1 }, "/tilde~0key", 2)).toEqual({
      ok: true,
      doc: { "tilde~key": 2 },
    });
    expect(input).toEqual({ "slash/key": { keep: true } });
    if (result.ok) {
      expect(readPointer(result.doc, "/slash~1key/tilde~0key")).toBe(3);
    }
  });

  it("replaces an existing array index", () => {
    const input = { items: ["zero", "one"] };
    expect(setPointer(input, "/items/1", "ONE")).toEqual({
      ok: true,
      doc: { items: ["zero", "ONE"] },
    });
    expect(input).toEqual({ items: ["zero", "one"] });
  });

  it("appends with - when the parent is an array", () => {
    const input = { items: ["zero"] };
    expect(setPointer(input, "/items/-", "one")).toEqual({
      ok: true,
      doc: { items: ["zero", "one"] },
    });
    expect(setPointer([], "/-", "zero")).toEqual({
      ok: true,
      doc: ["zero"],
    });
    expect(input).toEqual({ items: ["zero"] });
  });

  it("rejects - when the parent is an object", () => {
    const input = { items: ["zero"] };
    expect(setPointer(input, "/-", 1)).toEqual({
      ok: false,
      error: "dash append requires an array",
    });
    expect(input).toEqual({ items: ["zero"] });
  });

  it("rejects a non-canonical array index", () => {
    const input = { items: ["zero", "one"] };
    expect(setPointer(input, "/items/01", "nope")).toEqual({
      ok: false,
      error: "invalid array index",
    });
    expect(setPointer(input, "/items/foo", "nope")).toEqual({
      ok: false,
      error: "invalid array index",
    });
    expect(input).toEqual({ items: ["zero", "one"] });
  });

  it("rejects a missing parent", () => {
    const input = { nested: { key: 7 }, items: ["zero"], scalar: "text" };
    expect(setPointer(input, "/missing/key", 1)).toEqual({
      ok: false,
      error: "missing parent",
    });
    expect(setPointer(input, "/scalar/length", 1)).toEqual({
      ok: false,
      error: "missing parent",
    });
    expect(setPointer(input, "/items/0/key", 1)).toEqual({
      ok: false,
      error: "missing parent",
    });
    expect(setPointer(input, "/items/-/key", 1)).toEqual({
      ok: false,
      error: "missing parent",
    });
    expect(input).toEqual({ nested: { key: 7 }, items: ["zero"], scalar: "text" });
  });

  it("rejects an index past the end", () => {
    const input = { items: ["zero", "one"] };
    expect(setPointer(input, "/items/2", "two")).toEqual({
      ok: false,
      error: "index past end",
    });
    expect(setPointer(input, "/items/9", "nine")).toEqual({
      ok: false,
      error: "index past end",
    });
    expect(input).toEqual({ items: ["zero", "one"] });
  });

  it("rejects an empty pointer", () => {
    const input = { nested: { key: 7 } };
    expect(setPointer(input, "", 1)).toEqual({
      ok: false,
      error: "empty JSON Pointer",
    });
    expect(input).toEqual({ nested: { key: 7 } });
  });

  it("rejects a pointer that does not start with /", () => {
    const input = { nested: { key: 7 } };
    expect(setPointer(input, "nested", 1)).toEqual({
      ok: false,
      error: "invalid JSON Pointer",
    });
    expect(input).toEqual({ nested: { key: 7 } });
  });

  it("returns a deep clone and does not mutate the input", () => {
    const input = { items: ["zero"], nested: { key: 7 } };
    const value: { added: boolean } = { added: true };
    const result = setPointer(input, "/nested/extra", value);
    expect(result).toEqual({
      ok: true,
      doc: { items: ["zero"], nested: { key: 7, extra: { added: true } } },
    });
    expect(input).toEqual({ items: ["zero"], nested: { key: 7 } });
    value.added = false;
    if (!result.ok || !isRecord(result.doc)) {
      throw new Error("expected object");
    }
    const nested = result.doc.nested;
    if (nested === undefined || !isRecord(nested)) {
      throw new Error("expected nested object");
    }
    expect(nested.extra).toEqual({ added: true });
    expect(result.doc.items).not.toBe(input.items);
    expect(nested).not.toBe(input.nested);
  });

  it("sets __proto__ as an own property", () => {
    const result = setPointer({}, "/__proto__", { polluted: true });
    expect(result.ok).toBe(true);
    if (!result.ok || !isRecord(result.doc)) {
      throw new Error("expected object");
    }
    expect(Object.hasOwn(result.doc, "__proto__")).toBe(true);
    expect(Object.getPrototypeOf(result.doc)).toBe(Object.prototype);
    expect("polluted" in result.doc).toBe(false);
  });
});

describe("removePointer", () => {
  it("deletes an escaped object key", () => {
    const input = { "a/b~c": 1, keep: 2 };
    expect(removePointer(input, "/a~1b~0c")).toEqual({
      ok: true,
      doc: { keep: 2 },
    });
    expect(input).toEqual({ "a/b~c": 1, keep: 2 });
  });

  it("splices an existing array element", () => {
    const input = { items: ["zero", "one", "two"] };
    expect(removePointer(input, "/items/1")).toEqual({
      ok: true,
      doc: { items: ["zero", "two"] },
    });
    expect(removePointer(["zero", "one"], "/0")).toEqual({
      ok: true,
      doc: ["one"],
    });
    expect(input).toEqual({ items: ["zero", "one", "two"] });
  });

  it("rejects a missing removal target", () => {
    const input = { nested: { key: 7 }, items: ["zero"] };
    expect(removePointer(input, "/nested/missing")).toEqual({
      ok: false,
      error: "missing target",
    });
    expect(removePointer(input, "/items/3")).toEqual({
      ok: false,
      error: "missing target",
    });
    expect(removePointer(input, "/missing/key")).toEqual({
      ok: false,
      error: "missing target",
    });
    expect(removePointer(input, "/items/-")).toEqual({
      ok: false,
      error: "missing target",
    });
    expect(removePointer({}, "/toString")).toEqual({
      ok: false,
      error: "missing target",
    });
    expect(input).toEqual({ nested: { key: 7 }, items: ["zero"] });
  });

  it("rejects an empty pointer", () => {
    const input = { nested: { key: 7 } };
    expect(removePointer(input, "")).toEqual({
      ok: false,
      error: "empty JSON Pointer",
    });
    expect(input).toEqual({ nested: { key: 7 } });
  });

  it("rejects a pointer that does not start with /", () => {
    const input = { nested: { key: 7 } };
    expect(removePointer(input, "nested")).toEqual({
      ok: false,
      error: "invalid JSON Pointer",
    });
    expect(input).toEqual({ nested: { key: 7 } });
  });

  it("removes a present null value", () => {
    expect(removePointer({ present: null, keep: 1 }, "/present")).toEqual({
      ok: true,
      doc: { keep: 1 },
    });
  });

  it("returns a deep clone and does not mutate the input", () => {
    const input = { items: ["zero", "one"], nested: { key: 7 } };
    const result = removePointer(input, "/items/0");
    expect(result).toEqual({
      ok: true,
      doc: { items: ["one"], nested: { key: 7 } },
    });
    expect(input).toEqual({ items: ["zero", "one"], nested: { key: 7 } });
    if (result.ok && isRecord(result.doc) && Array.isArray(result.doc.items)) {
      result.doc.items.push("mutated");
    }
    expect(input.items).toEqual(["zero", "one"]);
  });
});
