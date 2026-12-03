/**
 * Rust バックエンドとフロントの間でやり取りする型（IPC 契約）。
 *
 * - ファイル上の frontmatter は snake_case だが、IPC を渡る時点で camelCase に揃える
 *   （Rust 側は `#[serde(rename_all = "camelCase")]`）。
 * - この型を変えるときは `src-tauri/src/model.rs` と `docs/architecture.md` も同時に直すこと。
 */

export type JsonValue =
  | string
  | number
  | boolean
  | null
  | JsonValue[]
  | { [key: string]: JsonValue };

/** 実験ノードのステータス。 */
export type ExperimentStatus =
  | "draft"
  | "planned"
  | "running"
  | "done"
  | "reviewed"
  | "skipped";

/** issue ノードのステータス。 */
export type IssueStatus = "open" | "closed";

/** 出発点のステータス（常に start）。 */
export type StartStatus = "start";

/** experiment なら ExperimentStatus、issue なら IssueStatus、出発点なら start。 */
export type NodeStatus = ExperimentStatus | IssueStatus | StartStatus;

/** 結果が無いあいだだけ人間が手で切り替えられるステータス。done 以降はアプリが決める。 */
export type ManualNodeStatus = "draft" | "planned" | "running";

/**
 * - experiment: 実験（1 ノード＝1 条件設定）
 * - issue: 実験の途中でも書ける「次にやりたいこと・疑問」。そこから実験を生やす（GitHub の issue → PR）。
 *   ファイル上の旧名 `question` も issue として読む。
 * - start: 出発点。木の最初に置く「なぜここから始めるか」（本文は `## 問い`）と出発時の config.yaml。
 *   親を持たず、子は実験だけ。結果・予測のロック・ゲートは無い（2026-12-03）。
 */
export type NodeType = "experiment" | "issue" | "start";

/** issue を閉じた理由。completed＝解決した、not_planned＝やらないと決めた。 */
export type IssueCloseReason = "completed" | "not_planned";

export type SkipTriggerType =
  | "next_child"
  | "presentation"
  | "date"
  | "after_n_nodes"
  | "sibling_result";

/** フェーズ1で選べるトリガー。 */
export type Phase1SkipTriggerType = "next_child" | "presentation";

export interface SkipInfo {
  reason: string;
  triggerType: SkipTriggerType;
  createdAt: string;
  /** 「予測とのズレ」「考察」が両方書かれて負債が解消された日時。未解消なら null。 */
  resolvedAt: string | null;
}

export interface NodeMeta {
  id: string;
  title: string;
  /** ルートは null。存在しない id を指している場合もそのまま入る（issues に警告が出る）。 */
  parent: string | null;
  status: NodeStatus;
  type: NodeType;
  createdAt: string | null;
  /** 親から見た「次の判断」。なぜこのノードを作ったか。 */
  rationale: string | null;
  diffOverrideReason: string | null;
  predictionLockedAt: string | null;
  predictionHash: string | null;
  predictionLate: boolean;
  skip: SkipInfo | null;
  /**
   * experiment のみ。親が issue のとき、この実験が考察済み（reviewed）になったらその issue を閉じる
   * （GitHub の「Closes #番号」）。それ以外は false。
   */
  closes: boolean;
  /** issue のみ。閉じた日時。開いていれば null。 */
  closedAt: string | null;
  /** issue のみ。自動で閉じたときの実験の id。手で閉じた・開いているときは null。 */
  closedBy: string | null;
  /** issue のみ。閉じた理由。開いていれば null。 */
  closeReason: IssueCloseReason | null;
  /**
   * experiment のページの欄の並び（2026-12-03）。builtin のキー（RowKey）か、足した欄のラベル。
   * 読むときに補ったあとの値（prediction / gap / discussion は必ず入る）。experiment 以外は既定の並び。
   */
  rows: string[];
  /** 消した（隠した）欄。中身は残る。prediction / gap / discussion は入らない。 */
  hidden: string[];
  /** 条件と結果の欄の中身の種類。 */
  kinds: RowKinds;
}

/** experiment のページの決まった欄。 */
export type RowKey = "rationale" | "question" | "prediction" | "conditions" | "results" | "gap" | "discussion";

/** 消せない欄（ブレーキに使う）。 */
export const FIXED_ROWS: readonly RowKey[] = ["prediction", "gap", "discussion"];

/** 既定の並び。 */
export const DEFAULT_ROWS: readonly RowKey[] = ["rationale", "question", "prediction", "conditions", "results", "gap", "discussion"];

/**
 * 条件と結果の中身の種類（ブロック）。
 * - conditions: config＝config.yaml と比較相手との差分 ／ text＝`## 条件` の文章（例：Claude に投げたプロンプト）／ none＝まだ選んでいない（＋だけ）
 * - results: runs＝runs/ の表と図＋summary.md ／ text＝summary.md だけ ／ none＝まだ選んでいない（中身が届けば自動で出す）
 */
export interface RowKinds {
  conditions: "none" | "config" | "text";
  results: "none" | "runs" | "text";
}

/** node.md に kinds が無いとき（2026-12-03 より前のノード）の種類。 */
export const DEFAULT_KINDS: RowKinds = { conditions: "config", results: "runs" };

/** 引き継ぐ欄の設定が無い新しい実験の種類（欄は空で、＋から選ぶ）。node.md には明示して書く。 */
export const NEW_NODE_KINDS: RowKinds = { conditions: "none", results: "none" };

/** 欄の並び・消した欄・種類をまとめて置き換える（NodeMetaPatch.layout）。 */
export interface NodeLayout {
  rows: string[];
  hidden: string[];
  kinds: RowKinds;
}

/** node.md 本文の欄。前後の空行を除いた本文。 */
export interface NodeSections {
  /** ## 問い */
  question: string;
  /** ## 予測 */
  prediction: string;
  /** ## 予測とのズレ */
  gap: string;
  /** ## 考察 */
  discussion: string;
  /** ## 条件（条件の欄を文章にしたとき。experiment だけ） */
  conditions: string;
  /** 足した欄（`## <ラベル>`）。rows の順。experiment だけ */
  extra: Array<{ label: string; content: string }>;
}

/** 本文の決まった欄のキー（saveSection の section には、これか足した欄のラベルを渡す）。 */
export type SectionKey = "question" | "prediction" | "gap" | "discussion" | "conditions";

export interface RunData {
  /** runs/ 直下のフォルダ名（例: seed0）。 */
  name: string;
  /** metrics.json が無い run は null（まだ結果が出ていない）。 */
  metrics: Record<string, number> | null;
  /** metrics.json が壊れている・数値以外を含むときの説明。問題なければ null。 */
  error: string | null;
  hasOutputs: boolean;
}

/**
 * 予測欄の状態。
 * - open:     結果がまだ無い。自由に編集できる
 * - locked:   結果投入時に予測が書かれていて、いまもハッシュが一致する
 * - missing:  予測が空のまま結果が入った（「予測なし」）
 * - late:     結果が入った後に予測を書いた（「後付け」）
 * - tampered: ロック後に予測本文が書き換えられている
 */
export type PredictionState =
  | "open"
  | "locked"
  | "missing"
  | "late"
  | "tampered";

/**
 * 子ノードゲートの状態。
 * - clear:    「予測とのズレ」「考察」が両方書かれている
 * - required: どちらかが空。子を作るにはモーダルで「書く」か「理由付きスキップ」
 * - deferred: どちらかが空だが、presentation トリガーでスキップ済み（発表準備まで再通知しない）
 */
export type GateState = "clear" | "required" | "deferred";

export interface ExperimentNode {
  id: string;
  /** nodes/ 直下のフォルダ名（例: 0002-list-format）。 */
  dirName: string;
  meta: NodeMeta;
  sections: NodeSections;
  /** config.yaml の中身そのまま。ファイルが無ければ null。 */
  configRaw: string | null;
  /** config.yaml をパースした値。無い・壊れているときは null。 */
  config: JsonValue | null;
  configError: string | null;
  /** summary.md の中身。無ければ null。 */
  summary: string | null;
  /** run-notes.md の中身（Claude がまとめた「実行した内容」）。無ければ null。experiment だけ。 */
  runNotes: string | null;
  runs: RunData[];
  /** figures/ 内の画像ファイル名。 */
  figures: string[];
  /** runs/<run>/metrics.json が1つでもある。 */
  hasResults: boolean;
  predictionState: PredictionState;
  gate: GateState;
}

export interface ConfigTemplate {
  required: string[];
  ignoreInDiff: string[];
  envKeys: string[];
}

export interface ProjectIssue {
  severity: "error" | "warning";
  nodeId: string | null;
  /** プロジェクトルートからの相対パス。 */
  path: string;
  message: string;
}

export type ExperimentsMdState = "missing" | "current" | "outdated";

export interface ProjectSnapshot {
  /**
   * バックエンドが発行する通し番号。新しいスナップショットほど大きい（プロジェクトを開き直しても増え続ける）。
   * コマンドの応答とイベントは届く順序が保証されないので、手元より小さい番号は古いものとして捨てる。
   */
  revision: number;
  /** プロジェクトフォルダの絶対パス。 */
  root: string;
  /** フォルダ名。 */
  name: string;
  template: ConfigTemplate;
  templateExists: boolean;
  /** id の昇順。 */
  nodes: ExperimentNode[];
  issues: ProjectIssue[];
  experimentsMd: ExperimentsMdState;
}

export interface RecentProject {
  path: string;
  name: string;
  openedAt: string;
  /** フォルダがいまも存在するか。 */
  exists: boolean;
}

export interface ParentSkipInput {
  reason: string;
  triggerType: Phase1SkipTriggerType;
}

export interface CreateNodeInput {
  /**
   * null ならルートを作る。
   * - experiment の親：experiment か issue（issue から実験を生やす）
   * - issue の親：experiment か null（issue の下に issue は作れない）
   */
  parentId: string | null;
  title: string;
  /** フォルダ名の後半。`^[a-z0-9][a-z0-9-]{0,39}$` */
  slug: string;
  nodeType: NodeType;
  /** 次の判断（なぜこのノードを作るか）。experiment では必須、issue では任意（空文字可）。 */
  rationale: string;
  /** issue のみ。本文（node.md の「## 問い」に書く）。experiment では空文字。 */
  body: string;
  /**
   * experiment のみ。ゲートを持つノード（親が experiment ならその親、親が issue ならその issue の親の実験）の
   * gate が required のときだけ必要。そのノードに skip を記録してから作る。issue を作るときは無視される。
   */
  parentSkip: ParentSkipInput | null;
  /** experiment で親が issue のときだけ意味を持つ（`NodeMeta.closes`）。それ以外は false を送る。 */
  closes: boolean;
  /**
   * 親を持たない experiment（新しい出発点）だけ。config.yaml をこの実験からコピーする。null なら雛形。
   * 親があるとき・issue を作るとき・コピー元が issue のときは invalid_input。コピー元のゲートは見ない。
   */
  configFrom: string | null;
}

export interface CreateNodeResult {
  snapshot: ProjectSnapshot;
  nodeId: string;
}

/** 指定したフィールドだけ更新する。rationale / diffOverrideReason は空文字で null に戻す。 */
export interface NodeMetaPatch {
  title?: string;
  rationale?: string;
  /** experiment のみ。 */
  diffOverrideReason?: string;
  /** experiment のみ。結果が入ったあとは変えられない。 */
  status?: ManualNodeStatus;
  /** experiment のみ。親が issue でないときは false しか受け付けない。 */
  closes?: boolean;
  /** issue のみ。閉じる（理由つき）か、開き直す。 */
  issueState?: IssueStatePatch;
  /** experiment のみ。欄の並び・消した欄・種類をまとめて置き換える。 */
  layout?: NodeLayout;
}

/** アプリの設定（機械ごと。プロジェクトのファイルには書かない）。 */
export interface ProjectSettings {
  /** 実験コードのフォルダ（Claude が「実行の記録」をまとめるときに読む）。未設定なら null。 */
  codeDir: string | null;
}

export type IssueStatePatch =
  | { status: "closed"; reason: IssueCloseReason }
  | { status: "open" };

/*
 * ---- Claude 連携（サブスクの claude CLI を子プロセスで起動する。docs/architecture.md 3.7） ----
 *
 * Claude に渡す道具は読むだけ（Read / Glob / Grep）。ファイルに書くのはアプリで、
 * 書き先は summary.md と config.yaml だけ、それも人が保存を押したときだけ。
 * 問い・予測・予測とのズレ・考察・判断理由は人間の欄で、Claude には書かせない。
 */

/**
 * 頼む種類。
 * - ask: 自由な質問（会話を続けられる）
 * - summary: 結果サマリ（summary.md）の下書き
 * - config: 判断理由に沿った config.yaml の変更案
 */
export type ClaudeMode = "ask" | "summary" | "config" | "runNotes";

export interface ClaudeStatus {
  /** claude CLI が見つかった。 */
  available: boolean;
  /** 見つかった場所（表示用）。 */
  path: string | null;
  /** 見つからなかったときの説明と直し方。 */
  message: string | null;
}

export interface ClaudeRequest {
  /** 画面が決める実行の id（`^[A-Za-z0-9-]{1,64}$`）。イベントはこの id で届く。 */
  runId: string;
  mode: ClaudeMode;
  /** Claude に送る本文（画面で組み立てる。src/lib/claudePrompts.ts）。 */
  prompt: string;
  /** ask のみ：続けて聞くときの会話の id（UUID）。null なら新しい会話。 */
  resumeSessionId: string | null;
  /** 読むだけで足すフォルダ（claude の --add-dir）。存在するフォルダの絶対パスだけ。 */
  extraDirs: string[];
}

/**
 * 実行中に届く出来事。
 * - started: 起動した（会話の id）
 * - text: 本文の差分（少しずつ届く）
 * - tool: Claude が読んだもの（ファイル・検索）。detail はプロジェクトからの相対パスなど
 * - done: 終わった。text は最後の答えの全文（下書きにはこれを使う）
 * - failed: 失敗・中止。message は画面にそのまま出せる日本語
 */
export type ClaudeEvent =
  | { kind: "started"; sessionId: string; model: string | null }
  | { kind: "text"; text: string }
  | { kind: "tool"; name: string; detail: string }
  | { kind: "done"; text: string; sessionId: string | null }
  | { kind: "failed"; message: string };

export interface ClaudeEventPayload {
  runId: string;
  event: ClaudeEvent;
}

export type BackendErrorCode =
  | "no_project"
  | "not_found"
  | "invalid_input"
  | "gate_required"
  | "prediction_locked"
  /** 保存の宛先（root）が、いま開いているプロジェクトと違う。何も書かれない。 */
  | "project_changed"
  | "already_exists"
  | "parse"
  | "io"
  /** Claude がすでに動いている（同時に 1 つだけ）。 */
  | "busy";

/** コマンドが失敗したときに reject される値。message は画面にそのまま出せる日本語。 */
export interface BackendError {
  code: BackendErrorCode;
  message: string;
}

export function isBackendError(value: unknown): value is BackendError {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as { code?: unknown }).code === "string" &&
    typeof (value as { message?: unknown }).message === "string"
  );
}

/** 画面に出すエラーメッセージを取り出す。 */
export function errorMessage(value: unknown): string {
  if (isBackendError(value)) return value.message;
  if (value instanceof Error) return value.message;
  return String(value);
}
