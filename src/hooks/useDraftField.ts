/**
 * 素の textarea / input に下書き・自動保存・外部変更の扱いを付けるフック。docs/architecture.md 6.7。
 *
 * - autosave: 入力が止まって delayMs 後と、フォーカスを外したときに保存する
 * - autosave でない欄（config.yaml・summary.md・タイトル）は、呼ぶ側が flush() したときだけ保存する
 * - 変換中（composition 中）は保存しない・外の値を差し替えない
 * - どの欄も保存の待ち合わせ（pendingSaves）に登録する。衝突中・明示保存の編集中・保存の失敗は
 *   「保存できていない」として名前つきで返し、ノード移動・プロジェクト切り替え・終了を止める
 * - disabled（予測がロックされた等）の欄は、拒否されると分かっている保存を送らない
 *
 * 状態は ref に同期的に持つ（dispatch のたびに reducer を通す）。保存の完了を待った直後でも
 * 再描画を待たずに最新の状態で判断するため。
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef } from "react";
import type { ChangeEvent, CompositionEvent } from "react";
import { draftReducer, initDraft, isDirty, shouldSave, type DraftEvent, type DraftState } from "../state/draftMachine";
import { useOrphanDraftStore, type OrphanTarget } from "../state/orphanDrafts";
import { registerFlusher, type UnsavedItem } from "../state/pendingSaves";
import { notify, reportError } from "../state/toastStore";

export const AUTOSAVE_DELAY_MS = 800;
/** 保存中に打ち足された分を追いかけて保存する回数の上限。 */
const MAX_SAVE_ROUNDS = 5;

type TextElement = HTMLTextAreaElement | HTMLInputElement;

export interface UseDraftFieldOptions {
  /** スナップショット上の値。 */
  remote: string;
  /** 保存する。失敗したら reject する（エラーはこのフックがトーストに出す）。 */
  save: (value: string) => Promise<void>;
  /** 保存されていないときに伝える欄の名前（例: 考察、config.yaml）。 */
  label?: string;
  autosave?: boolean;
  /** true のあいだは保存を送らない（読み取り専用になった欄）。 */
  disabled?: boolean;
  delayMs?: number;
  /** false なら保存の失敗をトーストに出さない（呼ぶ側がその場に出すとき）。 */
  reportErrors?: boolean;
  /**
   * 欄が消える（アンマウント）ときに保存できていない下書きの退避先。渡すと、最後の保存に失敗した下書きを
   * 捨てずに「保存できなかった入力」として残す（src/state/orphanDrafts.ts）。
   */
  stashAs?: OrphanTarget;
}

export interface DraftInputProps {
  value: string;
  onChange: (event: ChangeEvent<TextElement>) => void;
  onCompositionStart: () => void;
  onCompositionEnd: (event: CompositionEvent<TextElement>) => void;
  onBlur: () => void;
}

export interface DraftField {
  value: string;
  dirty: boolean;
  saving: boolean;
  composing: boolean;
  /** 直前の保存が失敗した。 */
  failed: boolean;
  /** 編集中に外部で変わったときの外部の値。 */
  conflict: string | null;
  inputProps: DraftInputProps;
  /** 保存できるならいま保存する。終わった時点で欄がファイルと一致していれば true。 */
  flush: () => Promise<boolean>;
  acceptRemote: () => void;
  keepMine: () => void;
  /** ローカルの変更を捨ててファイルの値に戻す。 */
  discard: () => void;
}

function useLatest<T>(value: T) {
  const ref = useRef(value);
  useLayoutEffect(() => {
    ref.current = value;
  });
  return ref;
}

/** 保存できずに残っている理由を、欄の名前つきの文にする。 */
export function describeUnsaved(state: DraftState, label: string, autosave: boolean): UnsavedItem | null {
  if (!isDirty(state)) return null;
  const message = state.composing
    ? `「${label}」は変換中です`
    : state.conflict !== null
      ? `「${label}」はファイルの側でも変更されています。どちらを残すか選んでください`
      : state.failed
        ? `「${label}」を保存できませんでした`
        : !autosave
          ? `${label} の編集が保存されていません`
          : `「${label}」が保存されていません`;
  return { label, message };
}

function isComposingEvent(event: Event): boolean {
  return "isComposing" in event && event.isComposing === true;
}

function useDraftState(remote: string) {
  const stateRef = useRef<DraftState | null>(null);
  if (stateRef.current === null) stateRef.current = initDraft(remote);
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  const send = useCallback((event: DraftEvent) => {
    const current = stateRef.current ?? initDraft("");
    const next = draftReducer(current, event);
    if (next === current) return;
    stateRef.current = next;
    rerender();
  }, []);
  const read = useCallback((): DraftState => stateRef.current ?? initDraft(""), []);
  return { state: read(), read, send };
}

export function useDraftField(options: UseDraftFieldOptions): DraftField {
  const { remote, autosave = true, disabled = false, delayMs = AUTOSAVE_DELAY_MS, label = "入力" } = options;
  const { state, read, send } = useDraftState(remote);
  const saveRef = useLatest(options.save);
  const reportRef = useLatest(options.reportErrors ?? true);
  const disabledRef = useLatest(disabled);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inflightRef = useRef<Promise<boolean> | null>(null);

  useEffect(() => {
    send({ type: "remote", value: remote });
  }, [remote, send]);

  const clearTimer = () => {
    if (timerRef.current !== null) clearTimeout(timerRef.current);
    timerRef.current = null;
  };

  const saveOnce = useCallback(
    async (value: string): Promise<boolean> => {
      send({ type: "saveStart", value });
      try {
        await saveRef.current(value);
        send({ type: "saveSuccess", value });
        return true;
      } catch (error) {
        send({ type: "saveFailure" });
        if (reportRef.current) reportError(error);
        return false;
      }
    },
    [send, saveRef, reportRef],
  );

  const flush = useCallback(async (): Promise<boolean> => {
    clearTimer();
    while (inflightRef.current) await inflightRef.current;
    if (disabledRef.current) return true;
    const run = (async () => {
      for (let round = 0; round < MAX_SAVE_ROUNDS && shouldSave(read()); round += 1) {
        if (!(await saveOnce(read().draft))) return false;
      }
      return !isDirty(read());
    })();
    inflightRef.current = run;
    try {
      return await run;
    } finally {
      inflightRef.current = null;
    }
  }, [read, saveOnce, disabledRef]);

  const schedule = useCallback(() => {
    if (!autosave || disabledRef.current) return;
    clearTimer();
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      void flush();
    }, delayMs);
  }, [autosave, delayMs, flush, disabledRef]);

  useEffect(() => {
    if (disabled) clearTimer();
  }, [disabled]);

  // 待ち合わせへの登録。autosave の欄は保存を試み、明示保存の欄は勝手に保存せず残りを報告する
  const labelRef = useLatest(label);
  const stashRef = useLatest(options.stashAs);
  useEffect(() => {
    const unregister = registerFlusher(async () => {
      if (disabledRef.current) return null;
      if (autosave) await flush();
      else while (inflightRef.current) await inflightRef.current;
      return describeUnsaved(read(), labelRef.current, autosave);
    });
    return () => {
      unregister();
      // 最後に保存を試み、保存できなかった下書きは退避する（ノードが消えた・ロックされた・明示保存の編集中など）
      const target = stashRef.current;
      void (async () => {
        const saved = disabledRef.current ? false : autosave ? await flush() : !isDirty(read());
        const last = read();
        if (saved || !isDirty(last) || !target) return;
        useOrphanDraftStore.getState().stash({ ...target, label: labelRef.current, text: last.draft });
        notify(`「${labelRef.current}」の入力を保存できなかったので、上部バーの「保存できなかった入力」に残しました`);
      })();
    };
  }, [autosave, flush, read, labelRef, disabledRef, stashRef]);

  const inputProps = useMemo<DraftInputProps>(
    () => ({
      value: state.draft,
      onChange: (event) => {
        send({ type: "edit", value: event.target.value });
        if (!read().composing && !isComposingEvent(event.nativeEvent)) schedule();
      },
      onCompositionStart: () => {
        clearTimer();
        send({ type: "compositionStart" });
      },
      onCompositionEnd: (event) => {
        send({ type: "compositionEnd", value: event.currentTarget.value });
        schedule();
      },
      onBlur: () => {
        if (autosave && !read().composing) void flush();
      },
    }),
    [state.draft, send, read, schedule, flush, autosave],
  );

  return {
    value: state.draft,
    dirty: isDirty(state),
    saving: state.saving,
    composing: state.composing,
    failed: state.failed,
    conflict: state.conflict,
    inputProps,
    flush,
    acceptRemote: () => send({ type: "acceptRemote" }),
    keepMine: () => {
      send({ type: "keepMine" });
      if (autosave) void flush();
    },
    discard: () => send({ type: "discard" }),
  };
}
