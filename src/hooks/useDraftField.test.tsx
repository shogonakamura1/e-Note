import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { collectUnsaved, flushPendingSaves } from "../state/pendingSaves";
import { useOrphanDraftStore } from "../state/orphanDrafts";
import { useToastStore } from "../state/toastStore";
import { AUTOSAVE_DELAY_MS, useDraftField } from "./useDraftField";

interface HarnessProps {
  initial: string;
  save: (value: string) => Promise<void>;
  /** 保存が成功したらスナップショットとして戻す（バックエンドは前後の空白を落とす）。 */
  echo?: boolean;
  autosave?: boolean;
  disabled?: boolean;
  label?: string;
  stash?: boolean;
}

let setRemoteFromOutside: (value: string) => void = () => {};

let lastField: ReturnType<typeof useDraftField> | null = null;

function Harness({ initial, save, echo = true, autosave = true, disabled = false, label = "考察", stash = false }: HarnessProps) {
  const [remote, setRemote] = useState(initial);
  setRemoteFromOutside = setRemote;
  const field = useDraftField({
    remote,
    label,
    autosave,
    disabled,
    stashAs: stash ? { root: "/r", nodeId: "0003", field: "field-gap" } : undefined,
    save: async (value) => {
      await save(value);
      if (echo) setRemote(value.trim());
    },
  });
  lastField = field;
  return (
    <>
      <textarea aria-label="field" {...field.inputProps} />
      {field.conflict !== null ? <p role="alert">conflict:{field.conflict}</p> : null}
      {field.failed && field.dirty ? <p>unsaved</p> : null}
    </>
  );
}

const box = () => screen.getByLabelText("field") as HTMLTextAreaElement;

describe("useDraftField", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    useToastStore.setState({ toasts: [] });
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("入力が止まって 800ms 後に保存する", async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    render(<Harness initial="" save={save} />);
    fireEvent.change(box(), { target: { value: "予測" } });
    await act(async () => {
      vi.advanceTimersByTime(AUTOSAVE_DELAY_MS - 10);
    });
    expect(save).not.toHaveBeenCalled();
    await act(async () => {
      vi.advanceTimersByTime(20);
    });
    expect(save).toHaveBeenCalledWith("予測");
  });

  it("フォーカスを外したら待たずに保存する", async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    render(<Harness initial="" save={save} />);
    fireEvent.change(box(), { target: { value: "考察" } });
    await act(async () => {
      fireEvent.blur(box());
    });
    expect(save).toHaveBeenCalledWith("考察");
  });

  it("変換中は保存せず、変換が終わってから保存する", async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    render(<Harness initial="" save={save} />);
    fireEvent.compositionStart(box());
    fireEvent.change(box(), { target: { value: "けいさつ" } });
    await act(async () => {
      fireEvent.blur(box());
      vi.advanceTimersByTime(AUTOSAVE_DELAY_MS * 2);
    });
    expect(save).not.toHaveBeenCalled();

    box().value = "考察";
    fireEvent.compositionEnd(box());
    await act(async () => {
      vi.advanceTimersByTime(AUTOSAVE_DELAY_MS + 10);
    });
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith("考察");
  });

  it("変換中に外部の値が届いても欄の内容を差し替えない", async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    render(<Harness initial="元" save={save} />);
    fireEvent.compositionStart(box());
    fireEvent.change(box(), { target: { value: "元か" } });
    act(() => setRemoteFromOutside("外部"));
    expect(box().value).toBe("元か");
  });

  it("自分の保存の反響で、保存中に打った文字が巻き戻らない", async () => {
    let resolveSave: () => void = () => {};
    const save = vi.fn(() => new Promise<void>((r) => (resolveSave = r)));
    render(<Harness initial="" save={save} />);
    fireEvent.change(box(), { target: { value: "あ" } });
    await act(async () => {
      vi.advanceTimersByTime(AUTOSAVE_DELAY_MS + 10);
    });
    fireEvent.change(box(), { target: { value: "あい" } });
    await act(async () => {
      resolveSave();
    });
    expect(box().value).toBe("あい");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("flushPendingSaves で保留中の保存を待てる（ノード切り替え・ゲートの前）", async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    render(<Harness initial="" save={save} />);
    fireEvent.change(box(), { target: { value: "ズレ" } });
    let ok = false;
    await act(async () => {
      ok = await flushPendingSaves();
    });
    expect(ok).toBe(true);
    expect(save).toHaveBeenCalledWith("ズレ");
  });

  it("保存に失敗したらトーストに出し、下書きは残す", async () => {
    const save = vi.fn().mockRejectedValue({ code: "prediction_locked", message: "予測はロックされています" });
    render(<Harness initial="" save={save} />);
    fireEvent.change(box(), { target: { value: "後から" } });
    await act(async () => {
      fireEvent.blur(box());
    });
    expect(box().value).toBe("後から");
    expect(useToastStore.getState().toasts.map((t) => t.message)).toContain("予測はロックされています");
  });

  it("編集中に外部で別の内容に変わったら、選ばせる", async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    render(<Harness initial="元" save={save} />);
    fireEvent.change(box(), { target: { value: "元に追記" } });
    act(() => setRemoteFromOutside("外部で書き換え"));
    expect(screen.getByRole("alert").textContent).toBe("conflict:外部で書き換え");
    expect(box().value).toBe("元に追記");
    await act(async () => {
      vi.advanceTimersByTime(AUTOSAVE_DELAY_MS * 2);
    });
    expect(save).not.toHaveBeenCalled();
  });

  it("衝突中の欄は保存できていない扱いになり、どの欄かが分かる", async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    render(<Harness initial="元" save={save} label="予測とのズレ" />);
    fireEvent.change(box(), { target: { value: "元に追記" } });
    act(() => setRemoteFromOutside("外部で書き換え"));
    let ok = true;
    await act(async () => {
      ok = await flushPendingSaves({ notify: false });
    });
    expect(ok).toBe(false);
    let items: Awaited<ReturnType<typeof collectUnsaved>> = [];
    await act(async () => {
      items = await collectUnsaved();
    });
    expect(items).toHaveLength(1);
    expect(items[0].message).toContain("予測とのズレ");
    expect(save).not.toHaveBeenCalled();
  });

  it("明示保存の欄（autosave: false）も待ち合わせの対象で、編集中なら勝手に保存せず false", async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    render(<Harness initial="model: a" save={save} autosave={false} label="config.yaml" />);
    fireEvent.change(box(), { target: { value: "model: b" } });
    let items: Awaited<ReturnType<typeof collectUnsaved>> = [];
    await act(async () => {
      items = await collectUnsaved();
    });
    expect(save).not.toHaveBeenCalled();
    expect(items.map((i) => i.message)).toEqual(["config.yaml の編集が保存されていません"]);
  });

  it("保存に失敗した欄は failed になり、未保存として待ち合わせに残る", async () => {
    const save = vi.fn().mockRejectedValue({ code: "io", message: "書けません" });
    render(<Harness initial="" save={save} />);
    fireEvent.change(box(), { target: { value: "考察" } });
    await act(async () => {
      fireEvent.blur(box());
    });
    expect(screen.getByText("unsaved")).toBeTruthy();
    let ok = true;
    await act(async () => {
      ok = await flushPendingSaves({ notify: false });
    });
    expect(ok).toBe(false);
  });

  it("disabled の欄は保存を送らず、待ち合わせも止めない（拒否されると分かっている保存）", async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    const { rerender } = render(<Harness initial="" save={save} />);
    fireEvent.change(box(), { target: { value: "予測の途中" } });
    rerender(<Harness initial="" save={save} disabled />);
    let ok = false;
    await act(async () => {
      vi.advanceTimersByTime(AUTOSAVE_DELAY_MS * 2);
      ok = await flushPendingSaves({ notify: false });
    });
    expect(save).not.toHaveBeenCalled();
    expect(ok).toBe(true);
    expect(lastField?.value).toBe("予測の途中");
  });

  it("保存の完了を待った直後でも、最新の状態で判断する（保存中に打った分も保存する）", async () => {
    let resolveFirst: () => void = () => {};
    const save = vi
      .fn()
      .mockImplementationOnce(() => new Promise<void>((r) => (resolveFirst = r)))
      .mockResolvedValue(undefined);
    render(<Harness initial="" save={save} echo={false} />);
    fireEvent.change(box(), { target: { value: "あ" } });
    let pending: Promise<boolean> = Promise.resolve(true);
    act(() => {
      pending = flushPendingSaves({ notify: false });
    });
    fireEvent.change(box(), { target: { value: "あい" } });
    let ok = false;
    await act(async () => {
      resolveFirst();
      ok = await pending;
    });
    expect(ok).toBe(true);
    expect(save).toHaveBeenLastCalledWith("あい");
  });

  it("消えたノードの欄がアンマウントされ、最後の保存に失敗したら、下書きを捨てずに退避する", async () => {
    useOrphanDraftStore.setState({ drafts: [] });
    const save = vi.fn().mockRejectedValue({ code: "not_found", message: "ノード 0003 が見つかりません。" });
    const { unmount } = render(<Harness initial="" save={save} stash label="予測とのズレ" />);
    fireEvent.change(box(), { target: { value: "800ms 前の書きかけ" } });
    await act(async () => {
      unmount();
    });
    await act(async () => {
      await Promise.resolve();
    });
    const drafts = useOrphanDraftStore.getState().drafts;
    expect(drafts).toHaveLength(1);
    expect(drafts[0]).toMatchObject({ root: "/r", nodeId: "0003", field: "field-gap", label: "予測とのズレ", text: "800ms 前の書きかけ" });
  });

  it("保存できてからアンマウントされたら退避しない", async () => {
    useOrphanDraftStore.setState({ drafts: [] });
    const save = vi.fn().mockResolvedValue(undefined);
    const { unmount } = render(<Harness initial="" save={save} stash />);
    fireEvent.change(box(), { target: { value: "保存される" } });
    await act(async () => {
      unmount();
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(save).toHaveBeenCalledWith("保存される");
    expect(useOrphanDraftStore.getState().drafts).toHaveLength(0);
  });
});

