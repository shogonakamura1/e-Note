import { describe, expect, it } from "vitest";
import { SKIP_TRIGGER_LABELS, hasActiveSkip, listDebtNodes, listPresentationReminders, missingReflection } from "./debt";
import { makeNode, makeSkip, makeStartNode } from "./testFixtures";

describe("hasActiveSkip", () => {
  it("is true for a skip that is not resolved", () => {
    expect(hasActiveSkip(makeNode({ id: "0001", meta: { skip: makeSkip() } }))).toBe(true);
  });

  it("is false for a resolved skip", () => {
    const skip = makeSkip({ resolvedAt: "2026-11-13T10:00:00+09:00" });
    expect(hasActiveSkip(makeNode({ id: "0001", meta: { skip } }))).toBe(false);
  });

  it("is false when there is no skip", () => {
    expect(hasActiveSkip(makeNode({ id: "0001" }))).toBe(false);
  });
});

describe("listDebtNodes", () => {
  it("returns only active-skip nodes, oldest skip first", () => {
    const newer = makeNode({
      id: "0001",
      meta: { skip: makeSkip({ createdAt: "2026-11-12T10:00:00+09:00" }) },
    });
    const older = makeNode({
      id: "0002",
      meta: { skip: makeSkip({ createdAt: "2026-11-10T10:00:00+09:00" }) },
    });
    const resolved = makeNode({
      id: "0003",
      meta: { skip: makeSkip({ resolvedAt: "2026-11-11T00:00:00+09:00" }) },
    });
    const none = makeNode({ id: "0004" });

    const result = listDebtNodes([newer, older, resolved, none]);
    expect(result.map((node) => node.id)).toEqual(["0002", "0001"]);
  });

  it("orders by instant, not by string, across time zones", () => {
    const earlier = makeNode({
      id: "0002",
      meta: { skip: makeSkip({ createdAt: "2026-11-12T09:00:00+09:00" }) },
    });
    const later = makeNode({
      id: "0001",
      meta: { skip: makeSkip({ createdAt: "2026-11-12T01:00:00Z" }) },
    });
    // 09:00+09:00 == 00:00Z, which is before 01:00Z
    expect(listDebtNodes([later, earlier]).map((n) => n.id)).toEqual(["0002", "0001"]);
  });

  it("breaks ties by id and does not mutate the input", () => {
    const a = makeNode({ id: "0002", meta: { skip: makeSkip() } });
    const b = makeNode({ id: "0001", meta: { skip: makeSkip() } });
    const input = [a, b];
    expect(listDebtNodes(input).map((n) => n.id)).toEqual(["0001", "0002"]);
    expect(input.map((n) => n.id)).toEqual(["0002", "0001"]);
  });

  it("出発点は考察負債に入らない（ファイル上で skip が書かれていても）", () => {
    const start = makeStartNode({ id: "0001", meta: { skip: makeSkip() } });
    const experiment = makeNode({ id: "0002", parent: "0001", meta: { skip: makeSkip() } });
    expect(listDebtNodes([start, experiment]).map((n) => n.id)).toEqual(["0002"]);
  });
});

describe("listPresentationReminders", () => {
  const filled = { gap: "ズレ", discussion: "考察" };

  it("lists path experiment nodes whose gap or discussion is empty, in path order", () => {
    const nodes = [
      makeNode({ id: "0001", sections: filled }),
      makeNode({ id: "0002", sections: { gap: "ズレ", discussion: "" } }),
      makeNode({ id: "0003", sections: { gap: "", discussion: "考察" } }),
      makeNode({ id: "0004", sections: { gap: "", discussion: "" } }),
    ];
    const result = listPresentationReminders(nodes, ["0001", "0002", "0003"]);
    expect(result.map((n) => n.id)).toEqual(["0002", "0003"]);
  });

  it("ignores nodes off the path, issue nodes and unknown ids", () => {
    const nodes = [
      makeNode({ id: "0001", sections: filled }),
      makeNode({ id: "0002", meta: { type: "issue", status: "open" } }),
      makeNode({ id: "0003" }),
    ];
    expect(listPresentationReminders(nodes, ["0001", "0002", "0999"])).toEqual([]);
  });

  it("経路上の出発点は再通知しない（ズレ・考察の欄を持たない）", () => {
    const nodes = [makeStartNode({ id: "0001" }), makeNode({ id: "0002", parent: "0001", sections: filled })];
    expect(listPresentationReminders(nodes, ["0001", "0002"])).toEqual([]);
  });

  it("treats whitespace-only sections as empty and ignores skip state", () => {
    const node = makeNode({
      id: "0001",
      sections: { gap: "  \n", discussion: "考察" },
      meta: { skip: makeSkip({ triggerType: "presentation" }) },
    });
    expect(listPresentationReminders([node], ["0001"])).toEqual([node]);
  });
});

describe("missingReflection", () => {
  it("空の振り返り欄（予測とのズレ・考察）を順に返す", () => {
    expect(missingReflection(makeNode({ id: "0001", sections: { gap: " ", discussion: "" } }))).toEqual(["gap", "discussion"]);
    expect(missingReflection(makeNode({ id: "0001", sections: { gap: "外れた", discussion: "" } }))).toEqual(["discussion"]);
    expect(missingReflection(makeNode({ id: "0001", sections: { gap: "a", discussion: "b" } }))).toEqual([]);
  });
});

describe("SKIP_TRIGGER_LABELS", () => {
  it("すべてのトリガーに文言がある", () => {
    expect(SKIP_TRIGGER_LABELS.next_child).toBe("次の子ノード作成時");
    expect(Object.keys(SKIP_TRIGGER_LABELS).sort()).toEqual(["after_n_nodes", "date", "next_child", "presentation", "sibling_result"]);
  });
});
