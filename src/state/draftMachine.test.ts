import { describe, expect, it } from "vitest";
import { draftReducer, initDraft, isDirty, shouldSave, type DraftEvent, type DraftState } from "./draftMachine";

function run(state: DraftState, ...events: DraftEvent[]): DraftState {
  return events.reduce(draftReducer, state);
}

describe("draftReducer: 外部の値が届いたとき", () => {
  it("未編集なら新しい値を採用する", () => {
    const s = run(initDraft("a"), { type: "remote", value: "b" });
    expect(s.draft).toBe("b");
    expect(s.synced).toBe("b");
    expect(s.conflict).toBeNull();
  });

  it("編集中で外部の値が最後に同期した値と同じなら何もしない", () => {
    const s = run(initDraft("a"), { type: "edit", value: "ab" }, { type: "remote", value: "a" });
    expect(s.draft).toBe("ab");
    expect(s.conflict).toBeNull();
  });

  it("編集中に外部で別の値に変わったら衝突として知らせ、下書きは保つ", () => {
    const s = run(initDraft("a"), { type: "edit", value: "ab" }, { type: "remote", value: "z" });
    expect(s.draft).toBe("ab");
    expect(s.conflict).toBe("z");
    expect(shouldSave(s)).toBe(false);
  });

  it("自分の保存の反響では、保存のあとに打った文字を巻き戻さない", () => {
    const s = run(
      initDraft(""),
      { type: "edit", value: "ab" },
      { type: "saveStart", value: "ab" },
      { type: "edit", value: "abc" },
      { type: "remote", value: "ab" },
      { type: "saveSuccess", value: "ab" },
    );
    expect(s.draft).toBe("abc");
    expect(s.conflict).toBeNull();
    expect(isDirty(s)).toBe(true);
  });

  it("バックエンドが前後の空行を落として返しても、欄の末尾の改行は消さない", () => {
    const s = run(
      initDraft(""),
      { type: "edit", value: "考察\n" },
      { type: "saveStart", value: "考察\n" },
      { type: "remote", value: "考察" },
      { type: "saveSuccess", value: "考察\n" },
    );
    expect(s.draft).toBe("考察\n");
    expect(isDirty(s)).toBe(false);
  });

  it("保存の反響が済んだあとに外部で同じ値に戻されても、自分の古い値で上書きしない", () => {
    const s = run(
      initDraft(""),
      { type: "edit", value: "A" },
      { type: "saveStart", value: "A" },
      { type: "saveSuccess", value: "A" },
      { type: "remote", value: "A" },
      { type: "remote", value: "B" },
      { type: "remote", value: "A" },
    );
    expect(s.draft).toBe("A");
    expect(isDirty(s)).toBe(false);
  });
});

describe("draftReducer: 変換中（IME）", () => {
  it("変換中に届いた外部の値は差し替えず、変換が終わってから適用する", () => {
    const composing = run(initDraft("a"), { type: "compositionStart" }, { type: "remote", value: "b" });
    expect(composing.draft).toBe("a");
    expect(composing.pendingRemote).toBe("b");
    expect(shouldSave(composing)).toBe(false);

    const ended = draftReducer(composing, { type: "compositionEnd", value: "a" });
    expect(ended.draft).toBe("b");
    expect(ended.composing).toBe(false);
  });

  it("変換中に打った内容があれば、変換後に届いていた外部の値は衝突になる", () => {
    const s = run(
      initDraft("a"),
      { type: "compositionStart" },
      { type: "edit", value: "aか" },
      { type: "remote", value: "b" },
      { type: "compositionEnd", value: "a火" },
    );
    expect(s.draft).toBe("a火");
    expect(s.conflict).toBe("b");
  });

  it("変換中は保存しない", () => {
    const s = run(initDraft(""), { type: "compositionStart" }, { type: "edit", value: "けい" });
    expect(shouldSave(s)).toBe(false);
  });
});

describe("draftReducer: 衝突の解決", () => {
  const conflicted = run(initDraft("a"), { type: "edit", value: "mine" }, { type: "remote", value: "theirs" });

  it("読み込むと外部の値になる", () => {
    const s = draftReducer(conflicted, { type: "acceptRemote" });
    expect(s.draft).toBe("theirs");
    expect(isDirty(s)).toBe(false);
  });

  it("上書きを選ぶと自分の内容が保存対象になる", () => {
    const s = draftReducer(conflicted, { type: "keepMine" });
    expect(s.draft).toBe("mine");
    expect(s.conflict).toBeNull();
    expect(shouldSave(s)).toBe(true);
  });
});

describe("draftReducer: 衝突の自然な解消", () => {
  it("衝突中に外部の値が最後に同期した値へ戻ったら、衝突表示を消す", () => {
    const s = run(
      initDraft("a"),
      { type: "edit", value: "mine" },
      { type: "remote", value: "theirs" },
      { type: "remote", value: "a" },
    );
    expect(s.conflict).toBeNull();
    expect(s.draft).toBe("mine");
    expect(shouldSave(s)).toBe(true);
  });
});

describe("draftReducer: 保存の失敗", () => {
  it("失敗したら failed が立ち、次に成功したら下りる", () => {
    const failed = run(initDraft(""), { type: "edit", value: "x" }, { type: "saveStart", value: "x" }, { type: "saveFailure" });
    expect(failed.failed).toBe(true);
    const ok = run(failed, { type: "saveStart", value: "x" }, { type: "saveSuccess", value: "x" });
    expect(ok.failed).toBe(false);
  });
});
