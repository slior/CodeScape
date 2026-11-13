import { readFileSync, existsSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import type { ProjectConfig } from "./types.js";

interface RawConfig {
  adrDir?: string;
  adrPattern?: string;
  decisionHeading?: string;
  checksDir?: string;
  sources?: string[];
  configFiles?: string[];
  testGlobs?: string[];
  checkTimeoutMs?: number;
  testFunctions?: string[];
}

const DEFAULTS = {
  adrDir: "docs/adrs",
  adrPattern: "^(\\d+)-.+\\.md$",
  decisionHeading: "Decision",
  sources: ["**/*.ts", "**/*.tsx"] as const,
  configFiles: ["**/package.json", "**/tsconfig*.json"] as const,
  testGlobs: ["**/*.spec.ts", "**/*.test.ts"] as const,
  checkTimeoutMs: 5000,
  testFunctions: ["it", "test"] as const,
};

function resolveUnderRoot(root: string, value: string): string {
  return isAbsolute(value) ? value : join(root, value);
}

export function loadConfig(root: string): ProjectConfig {
  const absRoot = isAbsolute(root) ? root : join(process.cwd(), root);
  const configPath = join(absRoot, "adr-fitness.config.json");
  let raw: RawConfig = {};
  if (existsSync(configPath)) {
    let text: string;
    try {
      text = readFileSync(configPath, "utf8");
    } catch (err) {
      throw new Error(`cannot read adr-fitness.config.json: ${String(err)}`);
    }
    try {
      raw = JSON.parse(text) as RawConfig;
    } catch (err) {
      throw new Error(`invalid adr-fitness.config.json: ${String(err)}`);
    }
  }

  const adrDirRel = raw.adrDir ?? DEFAULTS.adrDir;
  const adrDir = resolveUnderRoot(absRoot, adrDirRel);
  const checksDir = resolveUnderRoot(
    absRoot,
    raw.checksDir ?? join(adrDirRel, "checks"),
  );
  const patternSource = raw.adrPattern ?? DEFAULTS.adrPattern;
  let adrPattern: RegExp;
  try {
    adrPattern = new RegExp(patternSource);
  } catch (err) {
    throw new Error(`invalid adrPattern: ${String(err)}`);
  }

  return {
    root: absRoot,
    adrDir,
    adrPattern,
    decisionHeading: raw.decisionHeading ?? DEFAULTS.decisionHeading,
    checksDir,
    sources: raw.sources ?? [...DEFAULTS.sources],
    configFiles: raw.configFiles ?? [...DEFAULTS.configFiles],
    testGlobs: raw.testGlobs ?? [...DEFAULTS.testGlobs],
    checkTimeoutMs: raw.checkTimeoutMs ?? DEFAULTS.checkTimeoutMs,
    testFunctions: raw.testFunctions ?? [...DEFAULTS.testFunctions],
  };
}
