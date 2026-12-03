//! IPC に載る型。`src/lib/types.ts` が正で、ここはそれに合わせる（JSON は camelCase）。

use serde::{Deserialize, Serialize};
use serde_json::Value as JsonValue;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum NodeStatus {
    Draft,
    Planned,
    Running,
    Done,
    Reviewed,
    Skipped,
    /// issue のみ。
    Open,
    /// issue のみ。
    Closed,
    /// 出発点のみ（常にこれ）。
    Start,
}

impl NodeStatus {
    pub fn parse(s: &str) -> Option<Self> {
        match s {
            "draft" => Some(Self::Draft),
            "planned" => Some(Self::Planned),
            "running" => Some(Self::Running),
            "done" => Some(Self::Done),
            "reviewed" => Some(Self::Reviewed),
            "skipped" => Some(Self::Skipped),
            "open" => Some(Self::Open),
            "closed" => Some(Self::Closed),
            "start" => Some(Self::Start),
            _ => None,
        }
    }

    pub fn as_str(self) -> &'static str {
        match self {
            Self::Draft => "draft",
            Self::Planned => "planned",
            Self::Running => "running",
            Self::Done => "done",
            Self::Reviewed => "reviewed",
            Self::Skipped => "skipped",
            Self::Open => "open",
            Self::Closed => "closed",
            Self::Start => "start",
        }
    }

    /// experiment が取りうるステータス。
    pub fn is_experiment_status(self) -> bool {
        matches!(
            self,
            Self::Draft
                | Self::Planned
                | Self::Running
                | Self::Done
                | Self::Reviewed
                | Self::Skipped
        )
    }

    /// 結果が入る前の、人間が手で選べるステータス。
    pub fn is_manual(self) -> bool {
        matches!(self, Self::Draft | Self::Planned | Self::Running)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum NodeType {
    Experiment,
    /// 次にやりたいこと・疑問。そこから実験を生やす。ファイル上の旧名 `question` もこれとして読む。
    Issue,
    /// 出発点。新しい木の最初に置き、「なぜここから始めるか」（`## 問い`）と出発時の条件（config.yaml）を持つ。
    /// 親を持たず、子は実験だけ。予測のロック・ステータスの自動判定・ゲートは無い。
    Start,
}

impl NodeType {
    pub fn parse(s: &str) -> Option<Self> {
        match s {
            "experiment" => Some(Self::Experiment),
            "issue" | "question" => Some(Self::Issue),
            "start" => Some(Self::Start),
            _ => None,
        }
    }

    pub fn as_str(self) -> &'static str {
        match self {
            Self::Experiment => "experiment",
            Self::Issue => "issue",
            Self::Start => "start",
        }
    }
}

/// issue を閉じた理由。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum IssueCloseReason {
    /// 解決した
    Completed,
    /// やらないと決めた
    NotPlanned,
}

impl IssueCloseReason {
    pub fn parse(s: &str) -> Option<Self> {
        match s {
            "completed" => Some(Self::Completed),
            "not_planned" => Some(Self::NotPlanned),
            _ => None,
        }
    }

    pub fn as_str(self) -> &'static str {
        match self {
            Self::Completed => "completed",
            Self::NotPlanned => "not_planned",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SkipTriggerType {
    NextChild,
    Presentation,
    Date,
    AfterNNodes,
    SiblingResult,
}

impl SkipTriggerType {
    pub fn parse(s: &str) -> Option<Self> {
        match s {
            "next_child" => Some(Self::NextChild),
            "presentation" => Some(Self::Presentation),
            "date" => Some(Self::Date),
            "after_n_nodes" => Some(Self::AfterNNodes),
            "sibling_result" => Some(Self::SiblingResult),
            _ => None,
        }
    }

    /// フェーズ1で人間が選べるトリガーだけを受け付ける。
    pub fn parse_phase1(s: &str) -> Option<Self> {
        match s {
            "next_child" => Some(Self::NextChild),
            "presentation" => Some(Self::Presentation),
            _ => None,
        }
    }

    pub fn as_str(self) -> &'static str {
        match self {
            Self::NextChild => "next_child",
            Self::Presentation => "presentation",
            Self::Date => "date",
            Self::AfterNNodes => "after_n_nodes",
            Self::SiblingResult => "sibling_result",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SkipInfo {
    pub reason: String,
    /// 未知のトリガーは `next_child` として扱う（ゲートは required になる）。
    pub trigger_type: SkipTriggerType,
    pub created_at: String,
    pub resolved_at: Option<String>,
    /// ファイルに書かれていたトリガー名そのもの。書き戻すときに使う（IPC には載せない）。
    #[serde(skip)]
    pub trigger_raw: String,
}

impl SkipInfo {
    /// 解消されていない skip（＝考察負債）か。
    pub fn is_active(&self) -> bool {
        self.resolved_at.is_none()
    }
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NodeMeta {
    pub id: String,
    pub title: String,
    pub parent: Option<String>,
    pub status: NodeStatus,
    #[serde(rename = "type")]
    pub node_type: NodeType,
    pub created_at: Option<String>,
    pub rationale: Option<String>,
    pub diff_override_reason: Option<String>,
    pub prediction_locked_at: Option<String>,
    pub prediction_hash: Option<String>,
    pub prediction_late: bool,
    pub skip: Option<SkipInfo>,
    /// experiment のみ。親の issue を、考察済みになったときに閉じる。
    pub closes: bool,
    /// issue のみ。
    pub closed_at: Option<String>,
    /// issue のみ。自動で閉じたときの実験の id。
    pub closed_by: Option<String>,
    /// issue のみ。
    pub close_reason: Option<IssueCloseReason>,
    /// experiment のページの欄の並び（builtin のキーか足した欄のラベル。読むときに補ったあと）。
    /// experiment 以外は既定の並び。`layout.rs`
    pub rows: Vec<String>,
    /// 消した（隠した）欄。中身は残る。消せない欄（prediction / gap / discussion）は入らない。
    pub hidden: Vec<String>,
    /// 条件と結果の欄の中身の種類。
    pub kinds: RowKinds,
}

/// 条件の欄の中身：config.yaml と比較相手との差分か、`## 条件` の文章か、まだ選んでいないか。
/// 既定（`kinds` の無い node.md＝2026-12-03 より前のノード）は config。
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum ConditionsKind {
    /// まだ選んでいない（画面は＋だけ出す）。ファイル・IPC では `none`。
    #[serde(rename = "none")]
    Unset,
    #[default]
    Config,
    Text,
}

impl ConditionsKind {
    pub fn parse(s: &str) -> Option<Self> {
        match s {
            "none" => Some(Self::Unset),
            "config" => Some(Self::Config),
            "text" => Some(Self::Text),
            _ => None,
        }
    }

    pub fn as_str(self) -> &'static str {
        match self {
            Self::Unset => "none",
            Self::Config => "config",
            Self::Text => "text",
        }
    }
}

/// 結果の欄の中身：runs/ の表と図＋summary.md か、summary.md だけか、まだ選んでいないか。
/// 既定（`kinds` の無い node.md）は runs。どれでも、結果が入ったか・予測のロックには関係しない。
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum ResultsKind {
    /// まだ選んでいない（中身が届けば画面が自動で出す）。ファイル・IPC では `none`。
    #[serde(rename = "none")]
    Unset,
    #[default]
    Runs,
    Text,
}

impl ResultsKind {
    pub fn parse(s: &str) -> Option<Self> {
        match s {
            "none" => Some(Self::Unset),
            "runs" => Some(Self::Runs),
            "text" => Some(Self::Text),
            _ => None,
        }
    }

    pub fn as_str(self) -> &'static str {
        match self {
            Self::Unset => "none",
            Self::Runs => "runs",
            Self::Text => "text",
        }
    }
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RowKinds {
    pub conditions: ConditionsKind,
    pub results: ResultsKind,
}

impl NodeMeta {
    pub fn is_issue(&self) -> bool {
        self.node_type == NodeType::Issue
    }

    pub fn is_start(&self) -> bool {
        self.node_type == NodeType::Start
    }

    /// 予測のロック・ステータスの自動判定・ゲートの対象（experiment だけ）。
    pub fn is_experiment(&self) -> bool {
        self.node_type == NodeType::Experiment
    }

    /// config.yaml を持つ種別（experiment と start）。
    pub fn has_config(&self) -> bool {
        !self.is_issue()
    }

    pub fn active_skip(&self) -> Option<&SkipInfo> {
        self.skip.as_ref().filter(|s| s.is_active())
    }
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NodeSections {
    pub question: String,
    pub prediction: String,
    pub gap: String,
    pub discussion: String,
    /// `## 条件`（条件の欄を文章にしたとき）。experiment だけ。
    pub conditions: String,
    /// 足した欄（`## <ラベル>`）。rows の順。experiment だけ。
    pub extra: Vec<ExtraSection>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExtraSection {
    pub label: String,
    pub content: String,
}

/// 本文の決まった欄。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SectionKey {
    Question,
    Prediction,
    Gap,
    Discussion,
    /// experiment だけ。
    Conditions,
}

impl SectionKey {
    /// どの種別の node.md にもある 4 つの見出し（規約の順）。
    pub const CORE: [SectionKey; 4] = [
        SectionKey::Question,
        SectionKey::Prediction,
        SectionKey::Gap,
        SectionKey::Discussion,
    ];

    pub fn parse(s: &str) -> Option<Self> {
        match s {
            "question" => Some(Self::Question),
            "prediction" => Some(Self::Prediction),
            "gap" => Some(Self::Gap),
            "discussion" => Some(Self::Discussion),
            "conditions" => Some(Self::Conditions),
            _ => None,
        }
    }

    /// 見出しのラベル（node.md の `## <ラベル>`）。
    pub fn label(self) -> &'static str {
        match self {
            Self::Question => "問い",
            Self::Prediction => "予測",
            Self::Gap => "予測とのズレ",
            Self::Discussion => "考察",
            Self::Conditions => "条件",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RunData {
    pub name: String,
    /// 指標名 → 数値。ファイルに書かれた順を保つ。
    pub metrics: Option<serde_json::Map<String, JsonValue>>,
    pub error: Option<String>,
    pub has_outputs: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum PredictionState {
    Open,
    Locked,
    Missing,
    Late,
    Tampered,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum GateState {
    Clear,
    Required,
    Deferred,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExperimentNode {
    pub id: String,
    pub dir_name: String,
    pub meta: NodeMeta,
    pub sections: NodeSections,
    pub config_raw: Option<String>,
    pub config: Option<JsonValue>,
    pub config_error: Option<String>,
    pub summary: Option<String>,
    /// run-notes.md（Claude がまとめた実行の記録）。experiment だけ。結果が入ったかには関係しない。
    pub run_notes: Option<String>,
    pub runs: Vec<RunData>,
    pub figures: Vec<String>,
    pub has_results: bool,
    pub prediction_state: PredictionState,
    pub gate: GateState,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConfigTemplate {
    pub required: Vec<String>,
    pub ignore_in_diff: Vec<String>,
    pub env_keys: Vec<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Severity {
    Error,
    Warning,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectIssue {
    pub severity: Severity,
    pub node_id: Option<String>,
    pub path: String,
    pub message: String,
}

impl ProjectIssue {
    pub fn error(node_id: Option<&str>, path: &str, message: impl Into<String>) -> Self {
        Self::new(Severity::Error, node_id, path, message)
    }

    pub fn warning(node_id: Option<&str>, path: &str, message: impl Into<String>) -> Self {
        Self::new(Severity::Warning, node_id, path, message)
    }

    fn new(
        severity: Severity,
        node_id: Option<&str>,
        path: &str,
        message: impl Into<String>,
    ) -> Self {
        Self {
            severity,
            node_id: node_id.map(str::to_string),
            path: path.to_string(),
            message: message.into(),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum ExperimentsMdState {
    Missing,
    Current,
    Outdated,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectSnapshot {
    /// スナップショットの通し番号。プロセス全体で単調増加（開き直しても戻らない）。
    /// フロントは手元より小さい revision のスナップショットを捨てる。スキャン直後は 0。
    pub revision: u64,
    pub root: String,
    pub name: String,
    pub template: ConfigTemplate,
    pub template_exists: bool,
    pub nodes: Vec<ExperimentNode>,
    pub issues: Vec<ProjectIssue>,
    pub experiments_md: ExperimentsMdState,
}

impl ProjectSnapshot {
    pub fn node(&self, id: &str) -> Option<&ExperimentNode> {
        self.nodes.iter().find(|n| n.id == id)
    }

    /// revision 以外が同じか（監視で「前回送った内容と同じなら送らない」の判定に使う）。
    pub fn same_content(&self, other: &ProjectSnapshot) -> bool {
        let ProjectSnapshot {
            revision: _,
            root,
            name,
            template,
            template_exists,
            nodes,
            issues,
            experiments_md,
        } = self;
        *root == other.root
            && *name == other.name
            && *template == other.template
            && *template_exists == other.template_exists
            && *nodes == other.nodes
            && *issues == other.issues
            && *experiments_md == other.experiments_md
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecentProject {
    pub path: String,
    pub name: String,
    pub opened_at: String,
    pub exists: bool,
}

/// フロントからの入力。列挙値は文字列で受け、ops 側で検証して日本語のエラーを返す。
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ParentSkipInput {
    pub reason: String,
    pub trigger_type: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateNodeInput {
    pub parent_id: Option<String>,
    pub title: String,
    pub slug: String,
    pub node_type: String,
    pub rationale: String,
    /// issue と start（`## 問い` に書く。start では必須）。
    #[serde(default)]
    pub body: String,
    pub parent_skip: Option<ParentSkipInput>,
    /// experiment で親が issue のときだけ意味を持つ。
    #[serde(default)]
    pub closes: bool,
    /// 親を持たないノード（start と、従来のルートの experiment）だけ。config.yaml をこのノード
    /// （experiment か start）からコピーする（無ければ雛形）。
    #[serde(default)]
    pub config_from: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateNodeResult {
    pub snapshot: ProjectSnapshot,
    pub node_id: String,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NodeMetaPatch {
    pub title: Option<String>,
    pub rationale: Option<String>,
    pub diff_override_reason: Option<String>,
    pub status: Option<String>,
    pub closes: Option<bool>,
    pub issue_state: Option<IssueStatePatch>,
    /// experiment のみ。欄の並び・消した欄・種類をまとめて置き換える。
    pub layout: Option<NodeLayoutInput>,
}

/// 欄の並び・消した欄・種類（`NodeMetaPatch.layout`）。値は文字列で受け、ops 側で検証する。
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NodeLayoutInput {
    pub rows: Vec<String>,
    pub hidden: Vec<String>,
    pub kinds: RowKindsInput,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RowKindsInput {
    pub conditions: String,
    pub results: String,
}

/// アプリの設定（機械ごと。プロジェクトのファイルには書かない）。
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectSettings {
    /// 実験コードのフォルダ（Claude が「実行の記録」をまとめるときに読む）。
    pub code_dir: Option<String>,
}

/// issue を閉じる（`{ status: "closed", reason }`）か開き直す（`{ status: "open" }`）。
/// 値は文字列で受け、ops 側で検証する。
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IssueStatePatch {
    pub status: String,
    #[serde(default)]
    pub reason: Option<String>,
}
