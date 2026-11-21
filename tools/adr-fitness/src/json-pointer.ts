import type { JsonValue } from "./model.js";

type JsonRecord = { [key: string]: JsonValue };
type JsonArray = JsonValue[];

const EMPTY_POINTER = "empty JSON Pointer";
const MISSING_PARENT = "missing parent";
const MISSING_TARGET = "missing target";
const INDEX_PAST_END = "index past end";
const INVALID_ARRAY_INDEX = "invalid array index";
const DASH_REQUIRES_ARRAY = "dash append requires an array";
const INVALID_POINTER = "invalid JSON Pointer";

function unescapePointerToken(token: string): string {
  return token.replace(/~1/g, "/").replace(/~0/g, "~");
}

function isArrayIndex(token: string): boolean {
  return /^(0|[1-9]\d*)$/.test(token);
}

function isJsonRecord(value: JsonValue): value is { readonly [key: string]: JsonValue } {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function cloneJson(value: JsonValue): JsonValue {
  if (value === null || typeof value !== "object") {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => cloneJson(item));
  }
  const copy: JsonRecord = {};
  for (const key of Object.keys(value)) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (descriptor === undefined || !("value" in descriptor)) {
      continue;
    }
    defineOwn(copy, key, cloneJson(descriptor.value as JsonValue));
  }
  return copy;
}

function defineOwn(record: JsonRecord, key: string, value: JsonValue): void {
  Object.defineProperty(record, key, {
    value,
    writable: true,
    enumerable: true,
    configurable: true,
  });
}

function ownChild(current: JsonValue, token: string): { ok: true; value: JsonValue } | { ok: false } {
  if (Array.isArray(current)) {
    if (!isArrayIndex(token)) return { ok: false };
    const index = Number(token);
    if (index >= current.length) return { ok: false };
    return { ok: true, value: current[index] as JsonValue };
  }
  if (!isJsonRecord(current) || !Object.hasOwn(current, token)) return { ok: false };
  return { ok: true, value: current[token] as JsonValue };
}

export type PointerWriteResult =
  | { ok: true; doc: JsonValue }
  | { ok: false; error: string };

function parsePointer(pointer: string): { ok: true; tokens: string[] } | { ok: false; error: string } {
  if (pointer === "") {
    return { ok: false, error: EMPTY_POINTER };
  }
  if (!pointer.startsWith("/")) {
    return { ok: false, error: INVALID_POINTER };
  }
  return { ok: true, tokens: pointer.split("/").slice(1).map(unescapePointerToken) };
}

function parentOf(
  root: JsonValue,
  tokens: readonly string[],
  missing: string,
): { ok: true; parent: JsonRecord | JsonArray; key: string } | { ok: false; error: string } {
  const key = tokens[tokens.length - 1];
  if (key === undefined) {
    return { ok: false, error: INVALID_POINTER };
  }
  let parent: JsonValue = root;
  for (const token of tokens.slice(0, -1)) {
    const child = ownChild(parent, token);
    if (!child.ok) {
      return { ok: false, error: missing };
    }
    parent = child.value;
  }
  if (Array.isArray(parent)) {
    return { ok: true, parent: parent as JsonArray, key };
  }
  if (isJsonRecord(parent)) {
    return { ok: true, parent: parent as JsonRecord, key };
  }
  return { ok: false, error: missing };
}

/** Returns undefined when missing; throws on empty pointer "". */
export function readPointer(doc: JsonValue, pointer: string): JsonValue | undefined {
  if (pointer === "") {
    throw new Error(EMPTY_POINTER);
  }
  if (!pointer.startsWith("/")) {
    return undefined;
  }
  const tokens = pointer.split("/").slice(1).map(unescapePointerToken);
  let current: JsonValue | undefined = doc;
  for (const token of tokens) {
    if (current === undefined || current === null || typeof current !== "object") {
      return undefined;
    }
    if (Array.isArray(current)) {
      if (!isArrayIndex(token)) return undefined;
      current = current[Number(token)];
      continue;
    }
    if (!isJsonRecord(current)) return undefined;
    if (!Object.hasOwn(current, token)) return undefined;
    current = current[token];
  }
  return current;
}

/** Deep-clone doc, apply set per design JSON paths rules. */
export function setPointer(doc: JsonValue, pointer: string, value: JsonValue): PointerWriteResult {
  const parsed = parsePointer(pointer);
  if (!parsed.ok) return parsed;
  const root = cloneJson(doc);
  const located = parentOf(root, parsed.tokens, MISSING_PARENT);
  if (!located.ok) return located;
  const { parent, key } = located;
  const clonedValue = cloneJson(value);
  if (Array.isArray(parent)) {
    if (key === "-") {
      parent.push(clonedValue);
      return { ok: true, doc: root };
    }
    if (!isArrayIndex(key)) {
      return { ok: false, error: INVALID_ARRAY_INDEX };
    }
    const index = Number(key);
    if (index >= parent.length) {
      return { ok: false, error: INDEX_PAST_END };
    }
    parent[index] = clonedValue;
    return { ok: true, doc: root };
  }
  if (key === "-") {
    return { ok: false, error: DASH_REQUIRES_ARRAY };
  }
  defineOwn(parent, key, clonedValue);
  return { ok: true, doc: root };
}

/** Deep-clone doc, remove target per design rules. */
export function removePointer(doc: JsonValue, pointer: string): PointerWriteResult {
  const parsed = parsePointer(pointer);
  if (!parsed.ok) return parsed;
  const root = cloneJson(doc);
  const located = parentOf(root, parsed.tokens, MISSING_TARGET);
  if (!located.ok) return located;
  const { parent, key } = located;
  if (Array.isArray(parent)) {
    if (!isArrayIndex(key) || Number(key) >= parent.length) {
      return { ok: false, error: MISSING_TARGET };
    }
    parent.splice(Number(key), 1);
    return { ok: true, doc: root };
  }
  if (!Object.hasOwn(parent, key)) {
    return { ok: false, error: MISSING_TARGET };
  }
  delete parent[key];
  return { ok: true, doc: root };
}
