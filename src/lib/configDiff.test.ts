import { describe, expect, it } from "vitest";
import {
  classifyKey,
  diffConfigs,
  findMissingRequired,
  flattenConfig,
  foldUnchangedLines,
  formatConfigValue,
  matchesKeyPattern,
} from "./configDiff";
import {
  SAMPLE_CONFIG_0001,
  SAMPLE_CONFIG_0002,
  SAMPLE_CONFIG_0003,
  SAMPLE_TEMPLATE,
} from "./testFixtures";
import type { ConfigTemplate, JsonValue } from "./types";

const EMPTY_TEMPLATE: ConfigTemplate = { required: [], ignoreInDiff: [], envKeys: [] };

function keysOf(entries: readonly { key: string }[]): string[] {
  return entries.map((entry) => entry.key);
}

describe("flattenConfig", () => {
  it("descends into objects with dotted keys in original order", () => {
    expect(flattenConfig({ b: { y: 1, x: 2 }, a: 3 })).toEqual([
      ["b.y", 1],
      ["b.x", 2],
      ["a", 3],
    ]);
  });

  it("treats arrays, null and empty objects as leaves", () => {
    expect(flattenConfig({ a: [1, { b: 2 }], c: null, d: {} })).toEqual([
      ["a", [1, { b: 2 }]],
      ["c", null],
      ["d", {}],
    ]);
  });

  it("returns nothing for null and non-object roots", () => {
    expect(flattenConfig(null)).toEqual([]);
    expect(flattenConfig("x")).toEqual([]);
    expect(flattenConfig([1, 2])).toEqual([]);
  });
});

describe("matchesKeyPattern", () => {
  it("matches the same key and keys beneath it", () => {
    expect(matchesKeyPattern("run.seeds", "run")).toBe(true);
    expect(matchesKeyPattern("run.seeds", "run.seeds")).toBe(true);
    expect(matchesKeyPattern("env.libs.a", "env")).toBe(true);
  });

  it("does not match sibling keys that merely share a prefix", () => {
    expect(matchesKeyPattern("run.seeds", "run.seed")).toBe(false);
    expect(matchesKeyPattern("running", "run")).toBe(false);
  });
});

describe("classifyKey", () => {
  it("classifies ignored, env and normal keys", () => {
    expect(classifyKey("run.seeds", SAMPLE_TEMPLATE)).toBe("ignored");
    expect(classifyKey("env.git_commit", SAMPLE_TEMPLATE)).toBe("env");
    expect(classifyKey("generation.temperature", SAMPLE_TEMPLATE)).toBe("normal");
  });

  it("prefers ignored when both lists match", () => {
    const template: ConfigTemplate = {
      required: [],
      ignoreInDiff: ["env.git_commit"],
      envKeys: ["env"],
    };
    expect(classifyKey("env.git_commit", template)).toBe("ignored");
    expect(classifyKey("env.libs", template)).toBe("env");
  });
});

describe("formatConfigValue", () => {
  it("prints strings as is and other scalars plainly", () => {
    expect(formatConfigValue("abc")).toBe("abc");
    expect(formatConfigValue(0.7)).toBe("0.7");
    expect(formatConfigValue(true)).toBe("true");
    expect(formatConfigValue(null)).toBe("null");
  });

  it("prints arrays and objects JSON-like", () => {
    expect(formatConfigValue([0, 1])).toBe("[0, 1]");
    expect(formatConfigValue(["a", { b: null }])).toBe('["a", {"b": null}]');
    expect(formatConfigValue({})).toBe("{}");
  });
});

describe("diffConfigs on the sample project", () => {
  it("0001 -> 0002 changes only prompt.template with a line diff", () => {
    const result = diffConfigs(SAMPLE_CONFIG_0001, SAMPLE_CONFIG_0002, SAMPLE_TEMPLATE);

    expect(keysOf(result.changes)).toEqual(["prompt.template"]);
    expect(result.countedChangeCount).toBe(1);
    expect(result.needsControlReason).toBe(false);

    const lines = result.changes[0]?.lines ?? [];
    expect(lines.map((line) => line.kind)).toEqual(["removed", "added", "context"]);
    expect(lines[2]?.text).toBe("記録: {record}");
    expect(lines[2]?.segments).toBeNull();
    const removed = lines[0]?.segments ?? [];
    const added = lines[1]?.segments ?? [];
    expect(removed.map((s) => s.text).join("")).toBe(lines[0]?.text);
    expect(added.map((s) => s.text).join("")).toBe(lines[1]?.text);
    expect(added.some((s) => s.changed && s.text.includes("JSON"))).toBe(true);
    // 旧行は新行の部分列（純粋な挿入）なので、旧側に強調は付かない
    expect(removed.some((s) => s.changed)).toBe(false);
  });

  it("0001 -> 0003 counts temperature and env.git_commit and needs a reason", () => {
    const result = diffConfigs(SAMPLE_CONFIG_0001, SAMPLE_CONFIG_0003, SAMPLE_TEMPLATE);

    expect(keysOf(result.changes)).toEqual(["generation.temperature", "env.git_commit"]);
    expect(result.countedChangeCount).toBe(2);
    expect(result.envChangeCount).toBe(1);
    expect(result.needsControlReason).toBe(true);
    expect(result.changes.map((c) => c.keyClass)).toEqual(["normal", "env"]);
    expect(result.changes[0]?.oldText).toBe("0.7");
    expect(result.changes[0]?.newText).toBe("0.2");
    expect(result.changes[0]?.lines).toBeNull();
  });
});

describe("diffConfigs rules", () => {
  it("does not count changes under ignoreInDiff keys", () => {
    const parent = { run: { seeds: [0, 1] }, a: 1 };
    const child = { run: { seeds: [0, 1, 2] }, a: 1 };
    const result = diffConfigs(parent, child, SAMPLE_TEMPLATE);

    expect(result.changes).toHaveLength(1);
    expect(result.changes[0]?.keyClass).toBe("ignored");
    expect(result.countedChangeCount).toBe(0);
  });

  it("matches ignore patterns on descendants but not on sibling prefixes", () => {
    const template: ConfigTemplate = { ...EMPTY_TEMPLATE, ignoreInDiff: ["run"] };
    const parent = { run: { seeds: 1 } };
    const child = { run: { seeds: 2 } };
    expect(diffConfigs(parent, child, template).countedChangeCount).toBe(0);

    const narrow: ConfigTemplate = { ...EMPTY_TEMPLATE, ignoreInDiff: ["run.seed"] };
    expect(diffConfigs(parent, child, narrow).countedChangeCount).toBe(1);
  });

  it("reports added and removed keys", () => {
    const result = diffConfigs({ a: 1, b: 2 }, { a: 1, c: 3 }, EMPTY_TEMPLATE);
    const byKey = new Map(result.entries.map((e) => [e.key, e]));

    expect(byKey.get("b")?.kind).toBe("removed");
    expect(byKey.get("b")?.oldValue).toBe(2);
    expect(byKey.get("b")?.newValue).toBeUndefined();
    expect(byKey.get("b")?.newText).toBeNull();
    expect(byKey.get("c")?.kind).toBe("added");
    expect(byKey.get("c")?.oldText).toBeNull();
    expect(byKey.get("a")?.kind).toBe("unchanged");
    expect(result.countedChangeCount).toBe(2);
  });

  it("compares arrays deeply", () => {
    const same = diffConfigs({ s: [0, 1] }, { s: [0, 1] }, EMPTY_TEMPLATE);
    expect(same.entries[0]?.kind).toBe("unchanged");

    const different = diffConfigs({ s: [0, 1] }, { s: [1, 0] }, EMPTY_TEMPLATE);
    expect(different.entries[0]?.kind).toBe("changed");
    expect(different.entries[0]?.newText).toBe("[1, 0]");
  });

  it("compares nested objects inside arrays by value, not identity", () => {
    const parent: JsonValue = { s: [{ a: 1, b: [2] }] };
    const child: JsonValue = { s: [{ b: [2], a: 1 }] };
    expect(diffConfigs(parent, child, EMPTY_TEMPLATE).changes).toHaveLength(0);
  });

  it("distinguishes values of different types", () => {
    const result = diffConfigs({ a: 1 }, { a: "1" }, EMPTY_TEMPLATE);
    expect(result.entries[0]?.kind).toBe("changed");
  });

  it("handles an object turning into a scalar as remove plus add", () => {
    const result = diffConfigs({ a: { b: 1, c: 2 } }, { a: 5 }, EMPTY_TEMPLATE);
    const kinds = Object.fromEntries(result.entries.map((e) => [e.key, e.kind]));
    expect(kinds).toEqual({ a: "added", "a.b": "removed", "a.c": "removed" });
  });

  it("marks every key added when the parent is null", () => {
    const result = diffConfigs(null, { a: 1, b: { c: 2 } }, EMPTY_TEMPLATE);
    expect(result.entries.map((e) => e.kind)).toEqual(["added", "added"]);
    expect(keysOf(result.entries)).toEqual(["a", "b.c"]);
    expect(result.countedChangeCount).toBe(2);
  });

  it("marks every key removed when the child is null", () => {
    const result = diffConfigs({ a: 1 }, null, EMPTY_TEMPLATE);
    expect(result.entries.map((e) => e.kind)).toEqual(["removed"]);
  });

  it("returns an empty result when both are null", () => {
    const result = diffConfigs(null, null, EMPTY_TEMPLATE);
    expect(result.entries).toEqual([]);
    expect(result.needsControlReason).toBe(false);
  });

  it("orders entries by child key order with removed keys at their parent position", () => {
    const parent = { a: 1, x: 2, b: 3, y: 4 };
    const child = { b: 3, c: 9, a: 1 };
    const result = diffConfigs(parent, child, EMPTY_TEMPLATE);
    expect(keysOf(result.entries)).toEqual(["b", "y", "c", "a", "x"]);
  });

  it("puts a removed key right after the parent key that preceded it", () => {
    const parent = { a: 1, x: 2, b: 3 };
    const child = { a: 1, b: 3, c: 4 };
    expect(keysOf(diffConfigs(parent, child, EMPTY_TEMPLATE).entries)).toEqual([
      "a",
      "x",
      "b",
      "c",
    ]);
  });

  it("puts a removed first key at the front", () => {
    const result = diffConfigs({ x: 1, a: 2 }, { a: 2 }, EMPTY_TEMPLATE);
    expect(keysOf(result.entries)).toEqual(["x", "a"]);
  });

  it("builds a line diff when only one side is a long string", () => {
    const long = "x".repeat(100);
    const result = diffConfigs({ a: "short" }, { a: long }, EMPTY_TEMPLATE);
    expect(result.changes[0]?.lines).not.toBeNull();
  });

  it("keeps short single-line strings inline", () => {
    const result = diffConfigs({ a: "foo" }, { a: "bar" }, EMPTY_TEMPLATE);
    expect(result.changes[0]?.lines).toBeNull();
  });

  it("does not attach segments when removed and added line counts differ", () => {
    const result = diffConfigs({ a: "a\nb\n" }, { a: "x\ny\nz\n" }, EMPTY_TEMPLATE);
    const lines = result.changes[0]?.lines ?? [];
    expect(lines.map((l) => l.kind)).toEqual([
      "removed",
      "removed",
      "added",
      "added",
      "added",
    ]);
    expect(lines.every((l) => l.segments === null)).toBe(true);
  });

  it("does not mutate its inputs", () => {
    const parent: JsonValue = { a: { b: [1, 2] } };
    const child: JsonValue = { a: { b: [1, 3] } };
    const before = JSON.stringify([parent, child]);
    diffConfigs(parent, child, SAMPLE_TEMPLATE);
    expect(JSON.stringify([parent, child])).toBe(before);
  });
});

describe("findMissingRequired", () => {
  const template: ConfigTemplate = {
    required: ["model.name", "generation.temperature", "eval.metric"],
    ignoreInDiff: [],
    envKeys: [],
  };

  it("returns nothing when all required keys are set", () => {
    const config = {
      model: { name: "m" },
      generation: { temperature: 0 },
      eval: { metric: "em" },
    };
    expect(findMissingRequired(config, template)).toEqual([]);
  });

  it("reports absent, null and empty-string keys but not zero or false", () => {
    const config = { model: { name: "" }, generation: { temperature: null } };
    expect(findMissingRequired(config, template)).toEqual([
      "model.name",
      "generation.temperature",
      "eval.metric",
    ]);
    expect(
      findMissingRequired(
        { model: { name: "m" }, generation: { temperature: 0 }, eval: { metric: false } },
        template,
      ),
    ).toEqual([]);
  });

  it("reports every key when the config is null", () => {
    expect(findMissingRequired(null, template)).toEqual(template.required);
  });
});

describe("foldUnchangedLines", () => {
  const ctx = (text: string) => ({ kind: "context" as const, text, segments: null });
  const add = (text: string) => ({ kind: "added" as const, text, segments: null });

  it("keeps changed lines with one line of context and folds the rest", () => {
    const lines = [ctx("a"), ctx("b"), ctx("c"), add("d"), ctx("e"), ctx("f"), ctx("g")];
    expect(foldUnchangedLines(lines, 1)).toEqual([
      { kind: "folded", count: 2 },
      ctx("c"),
      add("d"),
      ctx("e"),
      { kind: "folded", count: 2 },
    ]);
  });

  it("does not fold a single line", () => {
    const lines = [ctx("a"), ctx("b"), add("c")];
    expect(foldUnchangedLines(lines, 1)).toEqual([ctx("a"), ctx("b"), add("c")]);
  });

  it("folds everything when nothing changed", () => {
    expect(foldUnchangedLines([ctx("a"), ctx("b")], 1)).toEqual([{ kind: "folded", count: 2 }]);
  });
});
