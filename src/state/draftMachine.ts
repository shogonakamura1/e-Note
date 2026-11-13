/**
 * 入力欄の下書きと、ファイル（スナップショット）の値の同期。docs/architecture.md 6.7。
 *
 * - draft:    いま欄に出ている値（ローカル）
 * - synced:   最後にファイルと一致していた値
 * - lastSent: 保存に送った値。スナップショットでその値が戻ってきたら「自分の保存の反響」として扱い、
 *             入力中の文字を巻き戻さない・衝突扱いしない
 * - conflict: 編集中に外部で別の値に変わったときのその値
 *
 * 変換中（composing）に届いた外部の値は pendingRemote に置き、変換が終わってから適用する。
 */

export interface DraftState {
  draft: string;
  synced: string;
  lastSent: string | null;
  conflict: string | null;
  composing: boolean;
  pendingRemote: string | null;
  saving: boolean;
  /** 直前の保存が失敗した（次に成功するまで立てたまま）。 */
  failed: boolean;
}

export type DraftEvent =
  | { type: "edit"; value: string }
  | { type: "remote"; value: string }
  | { type: "compositionStart" }
  | { type: "compositionEnd"; value: string }
  | { type: "saveStart"; value: string }
  | { type: "saveSuccess"; value: string }
  | { type: "saveFailure" }
  | { type: "acceptRemote" }
  | { type: "keepMine" }
  | { type: "discard" };

/** 比較用の正規化。バックエンドは前後の空行・空白を落として返すので、それで差を作らない。 */
export function normalizeText(text: string): string {
  return text.replace(/\r\n?/g, "\n").trim();
}

export function sameText(a: string, b: string): boolean {
  return normalizeText(a) === normalizeText(b);
}

export function initDraft(remote: string): DraftState {
  return {
    draft: remote,
    synced: remote,
    lastSent: null,
    conflict: null,
    composing: false,
    pendingRemote: null,
    saving: false,
    failed: false,
  };
}

export function isDirty(state: DraftState): boolean {
  return !sameText(state.draft, state.synced);
}

/** 保存すべきか（変換中・衝突中・未変更なら保存しない）。 */
export function shouldSave(state: DraftState): boolean {
  return !state.composing && state.conflict === null && isDirty(state);
}

function applyRemote(state: DraftState, value: string): DraftState {
  if (sameText(value, state.draft)) {
    // 欄の内容と同じ（自分の保存の反響を含む）。draft は差し替えない（末尾の改行などを消さない）
    return { ...state, synced: value, conflict: null, lastSent: state.saving ? state.lastSent : null };
  }
  if (state.lastSent !== null && sameText(value, state.lastSent)) {
    // 保存したあとも打ち続けている。反響で入力中の文字を巻き戻さない
    return { ...state, synced: value };
  }
  if (!isDirty(state)) {
    return { ...state, draft: value, synced: value, conflict: null, lastSent: null };
  }
  // 外部の値が最後に同期した値へ戻った（衝突していた変更が取り消された）なら、衝突表示を消す
  if (sameText(value, state.synced)) return state.conflict === null ? state : { ...state, conflict: null };
  return { ...state, conflict: value };
}

export function draftReducer(state: DraftState, event: DraftEvent): DraftState {
  switch (event.type) {
    case "edit":
      return { ...state, draft: event.value };
    case "remote":
      if (state.composing) return { ...state, pendingRemote: event.value };
      return applyRemote(state, event.value);
    case "compositionStart":
      return { ...state, composing: true };
    case "compositionEnd": {
      const settled = { ...state, composing: false, draft: event.value, pendingRemote: null };
      return state.pendingRemote === null ? settled : applyRemote(settled, state.pendingRemote);
    }
    case "saveStart":
      return { ...state, lastSent: event.value, saving: true };
    case "saveSuccess":
      return { ...state, synced: event.value, saving: false, failed: false };
    case "saveFailure":
      return { ...state, lastSent: null, saving: false, failed: true };
    case "acceptRemote":
      if (state.conflict === null) return state;
      return { ...state, draft: state.conflict, synced: state.conflict, conflict: null, lastSent: null, failed: false };
    case "keepMine":
      // 外部の値を「見た」ことにして、自分の内容を保存できる状態にする
      if (state.conflict === null) return state;
      return { ...state, synced: state.conflict, conflict: null, lastSent: null };
    case "discard":
      return { ...state, draft: state.synced, conflict: null, failed: false };
  }
}
