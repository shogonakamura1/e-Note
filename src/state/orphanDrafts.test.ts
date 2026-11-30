import { beforeEach, describe, expect, it } from "vitest";
import { draftsFor, useOrphanDraftStore } from "./orphanDrafts";

const store = () => useOrphanDraftStore.getState();

describe("保存できなかった入力の退避", () => {
  beforeEach(() => useOrphanDraftStore.setState({ drafts: [] }));

  it("退避して、プロジェクト・ノード・欄で引ける", () => {
    store().stash({ root: "/r", nodeId: "0003", field: "field-gap", label: "予測とのズレ", text: "書きかけ" });
    store().stash({ root: "/r", nodeId: "0003", field: "field-discussion", label: "考察", text: "別の欄" });
    store().stash({ root: "/other", nodeId: "0003", field: "field-gap", label: "予測とのズレ", text: "別プロジェクト" });
    expect(draftsFor(store().drafts, "/r", "0003", "field-gap").map((d) => d.text)).toEqual(["書きかけ"]);
    expect(store().drafts).toHaveLength(3);
    expect(store().drafts[0].savedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it("空白だけの入力は退避しない。閉じると消える", () => {
    store().stash({ root: "/r", nodeId: "0003", field: "field-gap", label: "予測とのズレ", text: "  \n" });
    expect(store().drafts).toHaveLength(0);
    store().stash({ root: "/r", nodeId: "0003", field: "field-gap", label: "予測とのズレ", text: "x" });
    store().dismiss(store().drafts[0].key);
    expect(store().drafts).toHaveLength(0);
  });
});
