import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { loadConfig } from "./config.js";
import { COUNTING_MODIFIER, SKIPPED_TEST_PREFIX, collectClaimTags } from "./tags.js";

function writeTree(files: Record<string, string>): ReturnType<typeof loadConfig> {
  const root = mkdtempSync(join(tmpdir(), "adr-tags-"));
  for (const [rel, text] of Object.entries(files)) {
    const dest = join(root, rel);
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, text);
  }
  return loadConfig(root);
}

function collected(files: Record<string, string>): Record<string, string[]> {
  const { tags } = collectClaimTags(writeTree(files));
  return Object.fromEntries([...tags].map(([id, paths]) => [id, [...paths]]));
}

describe("collectClaimTags", () => {
  it("returns no tags when no test files match", () => {
    expect(collected({ "src/a.ts": "export {};\n" })).toEqual({});
  });

  it("counts a tag on it", () => {
    expect(collected({ "src/a.spec.ts": 'it("[001.1] it", () => {});\n' })).toEqual({
      "001.1": ["src/a.spec.ts"],
    });
  });

  it("counts a tag on test", () => {
    expect(collected({ "src/a.spec.ts": 'test("[001.1] test", () => {});\n' })).toEqual({
      "001.1": ["src/a.spec.ts"],
    });
  });

  it("counts a tag on it.only", () => {
    expect(collected({ "src/a.spec.ts": `it.${COUNTING_MODIFIER.ONLY}("[001.1] only", () => {});\n` })).toEqual({
      "001.1": ["src/a.spec.ts"],
    });
  });

  it("counts a tag on test.only", () => {
    expect(collected({ "src/a.spec.ts": `test.${COUNTING_MODIFIER.ONLY}("[001.1] only", () => {});\n` })).toEqual({
      "001.1": ["src/a.spec.ts"],
    });
  });

  it("counts a tag on it.each", () => {
    expect(
      collected({ "src/a.spec.ts": `it.${COUNTING_MODIFIER.EACH}([1])("[001.1] each %s", (n) => {});\n` }),
    ).toEqual({
      "001.1": ["src/a.spec.ts"],
    });
  });

  it("counts a tag on test.each", () => {
    expect(
      collected({ "src/a.spec.ts": `test.${COUNTING_MODIFIER.EACH}([1])("[001.1] each", () => {});\n` }),
    ).toEqual({
      "001.1": ["src/a.spec.ts"],
    });
  });

  it("counts a tag in a .test.ts file", () => {
    expect(collected({ "src/a.test.ts": 'it("[001.1] from test.ts", () => {});\n' })).toEqual({
      "001.1": ["src/a.test.ts"],
    });
  });

  it("uses cfg.testFunctions", () => {
    const root = mkdtempSync(join(tmpdir(), "adr-tags-"));
    writeFileSync(
      join(root, "adr-fitness.config.json"),
      JSON.stringify({ testFunctions: ["specify"] }),
    );
    writeFileSync(
      join(root, "a.spec.ts"),
      'specify("[001.1] specify", () => {});\nit("[001.2] default it", () => {});\n',
    );
    const { tags } = collectClaimTags(loadConfig(root));
    expect(Object.fromEntries([...tags].map(([id, paths]) => [id, [...paths]]))).toEqual({
      "001.1": ["a.spec.ts"],
    });
  });

  it("does not treat [none] or [001.0] as claim tags", () => {
    expect(
      collected({
        "src/a.spec.ts": 'it("[001.1] handles [none] and [001.0]", () => {});\n',
      }),
    ).toEqual({
      "001.1": ["src/a.spec.ts"],
    });
  });

  it("records every claim-shaped tag in a title", () => {
    expect(
      collected({
        "src/a.spec.ts": 'it("[001.1] and [001.2] plus [001.10]", () => {});\n',
      }),
    ).toEqual({
      "001.1": ["src/a.spec.ts"],
      "001.10": ["src/a.spec.ts"],
      "001.2": ["src/a.spec.ts"],
    });
  });

  it("maps one claim to every proving file, once", () => {
    expect(
      collected({
        "a.spec.ts": 'it("[001.1] a", () => {});\nit("[001.1] again", () => {});\n',
        "b.test.ts": 'test("[001.1] b", () => {});\n',
      }),
    ).toEqual({
      "001.1": ["a.spec.ts", "b.test.ts"],
    });
  });

  it("does not count a tag on describe", () => {
    expect(
      collected({ "src/a.spec.ts": 'describe("[001.1] suite", () => {});\n' }),
    ).toEqual({});
  });

  it("does not count a tag on it.skip", () => {
    expect(
      collected({ "src/a.spec.ts": 'it.skip("[001.1] skip", () => {});\n' }),
    ).toEqual({});
  });

  it("does not count a tag on it.todo", () => {
    expect(collected({ "src/a.spec.ts": 'it.todo("[001.1] todo");\n' })).toEqual({});
  });

  it("does not count a tag on xit or xtest", () => {
    expect(
      collected({
        "src/a.spec.ts": `${SKIPPED_TEST_PREFIX}it("[001.1] xit", () => {});\n${SKIPPED_TEST_PREFIX}test("[001.2] xtest", () => {});\n`,
      }),
    ).toEqual({});
  });

  it("does not count a tag on a call with no function body", () => {
    expect(collected({ "src/a.spec.ts": 'it("[001.1] pending");\n' })).toEqual({});
  });

  it("does not count a tag in a comment", () => {
    expect(
      collected({ "src/a.spec.ts": '// it("[001.1] commented", () => {});\n' }),
    ).toEqual({});
  });

  it("does not collect a tag that lives only under node_modules", () => {
    expect(
      collected({
        "src/a.spec.ts": 'it("[001.1] in src", () => {});\n',
        "node_modules/pkg/a.spec.ts": 'it("[002.1] in dep", () => {});\n',
      }),
    ).toEqual({
      "001.1": ["src/a.spec.ts"],
    });
  });
});
