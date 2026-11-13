import { sha256Hex } from "./hash.js";

const HEADING = /^(#{1,6})\s+(.+?)\s*$/;

export function normalizeWhitespace(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function sectionText(lines: readonly string[], start: number, end: number): string {
  const body = lines.slice(start, end).join("\n");
  return body.startsWith("\n") ? body.slice(1) : body;
}

export function extractDecisionSection(
  markdown: string,
  heading: string,
): string | null {
  const lines = markdown.split(/\r?\n/);
  let start = -1;
  let level = 0;
  for (let i = 0; i < lines.length; i++) {
    const m = HEADING.exec(lines[i] ?? "");
    if (!m) continue;
    const text = (m[2] ?? "").trim();
    if (start < 0 && text === heading) {
      start = i + 1;
      level = (m[1] ?? "#").length;
      continue;
    }
    if (start >= 0 && (m[1] ?? "#").length <= level) {
      return sectionText(lines, start, i);
    }
  }
  if (start < 0) return null;
  return sectionText(lines, start, lines.length);
}

export function decisionHash(markdown: string, heading: string): string {
  const section = extractDecisionSection(markdown, heading);
  if (section === null) {
    throw new Error(`missing heading: ${heading}`);
  }
  return sha256Hex(normalizeWhitespace(section));
}
