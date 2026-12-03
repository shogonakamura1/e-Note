//! Claude 連携。サブスクの claude CLI（Claude Code）を子プロセスで起動し、
//! `--output-format stream-json` の出力を画面向けの出来事（`ClaudeEvent`）に直す。設計は docs/architecture.md 3.7。
//!
//! 守ること：
//! - Claude に渡す道具は読むだけ（Read / Glob / Grep）。書く・実行する道具は渡さない。
//!   ファイルに書くのはアプリで、書き先は summary.md・config.yaml・run-notes.md だけ（人が保存を押したとき。既存のコマンド）
//! - 読める範囲はプロジェクトフォルダと、画面が足したフォルダ（実験コード。`--add-dir`）だけ
//! - 人間の欄を代わりに書かない、という指示（`GUARD_PROMPT`）はここで固定して付ける。画面からは外せない
//! - `--safe-mode`：ユーザーの hooks・MCP・プラグイン・CLAUDE.md を読まない（毎回同じ条件で動かす）
//! - サブスクの CLI を起動するだけ。トークンには触らない。API キーの環境変数は子に渡さない（サブスクの枠で動かす）
//!
//! Tauri に依存しない（`commands.rs` から使う）。起動から終わりまでの流れは `start` と `Run::finish`。

use crate::error::{AppError, AppResult, ErrorCode};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::io::{BufRead, BufReader, Read};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStderr, ChildStdout, Command, Stdio};
use std::sync::atomic::{AtomicU8, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

pub const CLAUDE_EVENT: &str = "claude-event";

/// Claude に渡す道具。読むだけ。
pub const READ_ONLY_TOOLS: &str = "Read,Glob,Grep";

/// どの頼み方でも付ける固定の指示。人間の欄を書かないこと、読むだけであること。
pub const GUARD_PROMPT: &str = "\
あなたは e-Note（実験の判断過程を記録するアプリ）の中で動く補助です。作業フォルダは研究プロジェクトで、\
nodes/<id>-<slug>/ に node.md（人間が書く欄）、config.yaml（実験の設定）、runs/<run名>/metrics.json（結果）、\
summary.md（結果のサマリ）、run-notes.md（実行の記録）、figures/（図）があります。
- ファイルは読むだけです。書き込みやコマンドの実行はできません。
- node.md の「問い」「予測」「予測とのズレ」「考察」と、判断理由（rationale）は人間が書く欄です。\
これらに入れる文面を代わりに書かないでください。頼まれても、考えるための問いかけと、ファイルにある事実の指摘にとどめてください。
- 事実と推測を分けて書き、ファイルに無いことは無いと言ってください。
- 日本語で、短く答えてください。";

/// 本文の上限（文字数）。画面が組み立てる本文はこれより十分短い。
const MAX_PROMPT_CHARS: usize = 20_000;
/// stderr は末尾だけ残す（失敗の説明に使う）。
const STDERR_TAIL_BYTES: usize = 4_000;
/// 読んだものの表示の長さ。
const MAX_DETAIL_CHARS: usize = 200;
/// 出力の 1 行の上限。大きなファイルを読んだ結果の行でも、これより先は読み捨てる（その行は JSON として読めず無視される）。
const MAX_LINE_BYTES: usize = 8 * 1024 * 1024;
/// 出力が閉じてから、終わるのを待つ時間。
const EXIT_GRACE: Duration = Duration::from_secs(3);

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ClaudeMode {
    Ask,
    Summary,
    Config,
    /// 実験コードを読んで「実行した内容」をまとめる（run-notes.md の下書き）。
    #[serde(rename = "runNotes")]
    RunNotes,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClaudeRequest {
    pub run_id: String,
    pub mode: ClaudeMode,
    pub prompt: String,
    pub resume_session_id: Option<String>,
    /// 読むだけで足すフォルダ（`--add-dir`）。存在するフォルダの絶対パスだけ。
    #[serde(default)]
    pub extra_dirs: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(
    tag = "kind",
    rename_all = "snake_case",
    rename_all_fields = "camelCase"
)]
pub enum ClaudeEvent {
    Started {
        session_id: String,
        model: Option<String>,
    },
    Text {
        text: String,
    },
    Tool {
        name: String,
        detail: String,
    },
    Done {
        text: String,
        session_id: Option<String>,
    },
    Failed {
        message: String,
    },
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClaudeEventPayload {
    pub run_id: String,
    pub event: ClaudeEvent,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClaudeStatus {
    pub available: bool,
    pub path: Option<String>,
    pub message: Option<String>,
}

fn is_run_id(s: &str) -> bool {
    !s.is_empty() && s.len() <= 64 && s.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
}

fn is_uuid(s: &str) -> bool {
    let parts: Vec<&str> = s.split('-').collect();
    let lens = [8, 4, 4, 4, 12];
    parts.len() == 5
        && parts
            .iter()
            .zip(lens)
            .all(|(p, n)| p.len() == n && p.chars().all(|c| c.is_ascii_hexdigit()))
}

/// 画面から来た頼みごとを確かめる。足すフォルダは正規化した絶対パスにして返す。
pub fn validate_request(req: &ClaudeRequest) -> AppResult<ClaudeRequest> {
    if !is_run_id(&req.run_id) {
        return Err(AppError::invalid("Claude の実行 id が正しくありません"));
    }
    if req.prompt.trim().is_empty() {
        return Err(AppError::invalid("Claude に頼む内容が空です"));
    }
    if req.prompt.chars().count() > MAX_PROMPT_CHARS {
        return Err(AppError::invalid(
            "Claude に頼む内容が長すぎます。短くしてください",
        ));
    }
    if let Some(id) = &req.resume_session_id
        && !is_uuid(id)
    {
        return Err(AppError::invalid(
            "続ける会話の id が正しくありません。新しい会話にしてください",
        ));
    }
    let extra_dirs = req
        .extra_dirs
        .iter()
        .map(|d| canonical_dir(d))
        .collect::<AppResult<Vec<String>>>()?;
    Ok(ClaudeRequest {
        extra_dirs,
        ..req.clone()
    })
}

/// 足すフォルダ（`validate_request` で正規化済み）は、このプロジェクトの実験コードのフォルダとして
/// 設定したものだけ。画面からの指定で、読める範囲をプロジェクトの外へ広げられないように。
pub fn check_extra_dirs_allowed(extra_dirs: &[String], code_dir: Option<&str>) -> AppResult<()> {
    if extra_dirs.is_empty() {
        return Ok(());
    }
    let allowed = code_dir
        .and_then(|d| std::fs::canonicalize(d).ok())
        .map(|p| p.to_string_lossy().into_owned());
    if extra_dirs.iter().all(|d| Some(d) == allowed.as_ref()) {
        Ok(())
    } else {
        Err(AppError::invalid(
            "実験コードのフォルダとして設定したフォルダだけを読ませられます。",
        ))
    }
}

/// 足すフォルダ：絶対パスで、いまあるフォルダだけ。シンボリックリンクはたどった先のパスにする。
fn canonical_dir(dir: &str) -> AppResult<String> {
    let not_dir = || {
        AppError::invalid(format!(
            "Claude に読ませるフォルダ「{dir}」が見つかりません。実験コードのフォルダを選び直してください"
        ))
    };
    let path = Path::new(dir);
    if !path.is_absolute() {
        return Err(not_dir());
    }
    std::fs::canonicalize(path)
        .ok()
        .filter(|p| p.is_dir())
        .map(|p| p.to_string_lossy().into_owned())
        .ok_or_else(not_dir)
}

/// claude CLI に渡す引数。道具と権限は種類によらず固定（読むだけ）。本文は `--` のあとに置き、
/// 「-」で始まる本文がオプションとして読まれないようにする。
///
/// 読める範囲はプロジェクトフォルダの中だけ（2026-11-30 に本物の CLI で確かめた）：
/// - `--allowedTools Read,...` は付けない。パスの指定が無い許可は、プロジェクトの外（/etc/hosts など）まで読めてしまう。
///   付けなければ、作業フォルダの中は読めて、外とプロジェクトの外を指すシンボリックリンクは `dontAsk` で拒否される
/// - `--setting-sources ""`：ユーザー・プロジェクトの設定ファイルを読まない。プロジェクトの `.claude/settings.json` の
///   許可（信頼済みのフォルダなら効く）で読める範囲を広げられないように。認証はそのまま使える
/// - `--add-dir <フォルダ>`：画面が足したフォルダ（`validate_request` で正規化した絶対パス）も読めるようにする。
///   1 つずつ付ける（`/` で始まるので、オプションとして読まれない）
pub fn build_args(req: &ClaudeRequest) -> Vec<String> {
    let mut args: Vec<String> = [
        "-p",
        "--output-format",
        "stream-json",
        "--verbose",
        "--include-partial-messages",
        "--safe-mode",
        "--setting-sources",
        "",
        "--tools",
        READ_ONLY_TOOLS,
        "--permission-mode",
        "dontAsk",
        "--append-system-prompt",
        GUARD_PROMPT,
    ]
    .iter()
    .map(|s| s.to_string())
    .collect();
    for dir in &req.extra_dirs {
        args.push("--add-dir".into());
        args.push(dir.clone());
    }
    match (req.mode, &req.resume_session_id) {
        (ClaudeMode::Ask, Some(id)) => {
            args.push("--resume".into());
            args.push(id.clone());
        }
        (ClaudeMode::Ask, None) => {}
        // 下書きは 1 回きり。ユーザーの会話の一覧を散らかさない
        (ClaudeMode::Summary | ClaudeMode::Config | ClaudeMode::RunNotes, _) => {
            args.push("--no-session-persistence".into())
        }
    }
    args.push("--".into());
    args.push(req.prompt.clone());
    args
}

fn truncate(s: &str, max: usize) -> String {
    if s.chars().count() <= max {
        return s.to_string();
    }
    let cut: String = s.chars().take(max).collect();
    format!("{cut}…")
}

/// プロジェクトの中のパスは相対にする（画面で読みやすく）。
fn relative(path: &str, root: &Path) -> String {
    let root = root.to_string_lossy();
    let root = root.trim_end_matches('/');
    path.strip_prefix(root)
        .and_then(|rest| rest.strip_prefix('/'))
        .unwrap_or(path)
        .to_string()
}

fn tool_detail(name: &str, input: &Value, root: &Path) -> String {
    let field = |key: &str| input.get(key).and_then(Value::as_str);
    let detail = match name {
        "Read" => field("file_path").map(|p| relative(p, root)),
        "Glob" | "Grep" => field("pattern").map(|pattern| match field("path") {
            Some(path) => format!("{pattern}（{}）", relative(path, root)),
            None => pattern.to_string(),
        }),
        _ => None,
    };
    truncate(&detail.unwrap_or_default(), MAX_DETAIL_CHARS)
}

/// stream-json の 1 行を出来事に直す。関係ない行・読めない行は無視する（空を返す）。
pub fn parse_line(line: &str, root: &Path) -> Vec<ClaudeEvent> {
    let Ok(value) = serde_json::from_str::<Value>(line.trim()) else {
        return Vec::new();
    };
    let str_at = |v: &Value, key: &str| v.get(key).and_then(Value::as_str).map(str::to_string);
    match value.get("type").and_then(Value::as_str) {
        Some("system") if value.get("subtype").and_then(Value::as_str) == Some("init") => {
            match str_at(&value, "session_id") {
                Some(session_id) => vec![ClaudeEvent::Started {
                    session_id,
                    model: str_at(&value, "model"),
                }],
                None => Vec::new(),
            }
        }
        Some("stream_event") => {
            let delta = value.pointer("/event/delta");
            let is_text_delta = value.pointer("/event/type").and_then(Value::as_str)
                == Some("content_block_delta")
                && delta.and_then(|d| d.get("type")).and_then(Value::as_str) == Some("text_delta");
            match delta.and_then(|d| d.get("text")).and_then(Value::as_str) {
                Some(text) if is_text_delta && !text.is_empty() => vec![ClaudeEvent::Text {
                    text: text.to_string(),
                }],
                _ => Vec::new(),
            }
        }
        Some("assistant") => value
            .pointer("/message/content")
            .and_then(Value::as_array)
            .map(|blocks| {
                blocks
                    .iter()
                    .filter(|b| b.get("type").and_then(Value::as_str) == Some("tool_use"))
                    .map(|b| {
                        let name = str_at(b, "name").unwrap_or_default();
                        let detail =
                            tool_detail(&name, b.get("input").unwrap_or(&Value::Null), root);
                        ClaudeEvent::Tool { name, detail }
                    })
                    .collect()
            })
            .unwrap_or_default(),
        Some("result") => {
            let text = str_at(&value, "result").unwrap_or_default();
            if value.get("is_error").and_then(Value::as_bool) == Some(true) {
                vec![ClaudeEvent::Failed {
                    message: failure_message(&text, None),
                }]
            } else {
                vec![ClaudeEvent::Done {
                    text,
                    session_id: str_at(&value, "session_id"),
                }]
            }
        }
        _ => Vec::new(),
    }
}

/// ログイン切れを示す CLI の言い回し。ファイル名などに "login" が入っているだけで誤判定しないよう、言い回しで見る。
const LOGIN_PHRASES: [&str; 5] = [
    "not logged in",
    "please run /login",
    "invalid api key",
    "oauth token has expired",
    "authentication_error",
];

/// 失敗の説明。ログインや利用上限のように直し方が決まっているものは、直し方を書く。
pub fn failure_message(detail: &str, exit_code: Option<i32>) -> String {
    let lower = detail.to_lowercase();
    let tail = truncate(detail.trim(), 300);
    if LOGIN_PHRASES.iter().any(|p| lower.contains(p)) {
        return format!(
            "Claude にログインしていません。ターミナルで claude を起動して /login でログインしてから、もう一度試してください。（{tail}）"
        );
    }
    if lower.contains("rate limit")
        || lower.contains("usage limit")
        || lower.contains("limit reached")
    {
        return format!(
            "サブスクの利用上限に達しました。時間をおいてから試してください。（{tail}）"
        );
    }
    match (tail.is_empty(), exit_code) {
        (true, Some(code)) => format!("Claude が途中で終了しました（終了コード {code}）。"),
        (true, None) => "Claude が途中で終了しました。".to_string(),
        (false, Some(code)) => format!("Claude が途中で終了しました（終了コード {code}）：{tail}"),
        (false, None) => format!("Claude がエラーを返しました：{tail}"),
    }
}

// ---- claude CLI の場所 ----

/// 起動に使う claude CLI。GUI アプリはログインシェルの PATH を引き継がないので、見つけたときの PATH も持つ。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ClaudeBinary {
    pub program: PathBuf,
    pub path_env: Option<String>,
}

const PROBE_CLAUDE: &str = "__ENOTE_CLAUDE__=";
const PROBE_PATH: &str = "__ENOTE_PATH__=";
const PROBE_SCRIPT: &str =
    "printf '\\n__ENOTE_CLAUDE__=%s\\n__ENOTE_PATH__=%s\\n' \"$(command -v claude)\" \"$PATH\"";
const PROBE_TIMEOUT: Duration = Duration::from_secs(6);
const PROBE_TAIL_BYTES: usize = 16_000;

/// ログインシェルで調べた結果（印の付いた行だけ読む。シェルの起動時の表示は無視する）。
pub fn parse_shell_probe(out: &str) -> (Option<PathBuf>, Option<String>) {
    let mut program = None;
    let mut path = None;
    for line in out.lines() {
        if let Some(p) = line.strip_prefix(PROBE_CLAUDE) {
            let p = p.trim();
            if p.starts_with('/') {
                program = Some(PathBuf::from(p));
            }
        } else if let Some(p) = line.strip_prefix(PROBE_PATH) {
            let p = p.trim();
            if !p.is_empty() {
                path = Some(p.to_string());
            }
        }
    }
    (program, path)
}

/// シェルの出力は、待っているあいだも別スレッドで読み切る（起動時の表示が多くてもパイプが詰まらないように）。
/// 残すのは末尾だけ（印の行は最後に出る）。
fn probe_login_shell() -> Option<(Option<PathBuf>, Option<String>)> {
    let shell = std::env::var("SHELL").unwrap_or_else(|_| "/bin/zsh".to_string());
    let mut child = Command::new(shell)
        .args(["-l", "-i", "-c", PROBE_SCRIPT])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .ok()?;
    let mut stdout = child.stdout.take()?;
    let reader = thread::spawn(move || {
        let mut tail = Vec::new();
        let mut chunk = [0u8; 4096];
        while let Ok(n) = stdout.read(&mut chunk) {
            if n == 0 {
                break;
            }
            tail.extend_from_slice(&chunk[..n]);
            keep_tail(&mut tail, PROBE_TAIL_BYTES);
        }
        String::from_utf8_lossy(&tail).into_owned()
    });
    let started = Instant::now();
    loop {
        match child.try_wait() {
            Ok(Some(_)) => break,
            Ok(None) if started.elapsed() < PROBE_TIMEOUT => {
                thread::sleep(Duration::from_millis(50))
            }
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                return None;
            }
        }
    }
    let out = reader.join().ok()?;
    Some(parse_shell_probe(&out))
}

fn fallback_candidates() -> Vec<PathBuf> {
    let mut list = Vec::new();
    if let Ok(home) = std::env::var("HOME") {
        list.push(PathBuf::from(&home).join(".local/bin/claude"));
        list.push(PathBuf::from(&home).join(".claude/local/claude"));
    }
    list.push(PathBuf::from("/opt/homebrew/bin/claude"));
    list.push(PathBuf::from("/usr/local/bin/claude"));
    list
}

/// claude CLI を探す。ログインシェル → よくある置き場所の順。見つからなければ None。
pub fn locate() -> Option<ClaudeBinary> {
    // 実機確認とテストの差し替え口。デバッグビルドのみ
    #[cfg(debug_assertions)]
    if let Ok(p) = std::env::var("ENOTE_CLAUDE_PATH") {
        return Some(ClaudeBinary {
            program: PathBuf::from(p),
            path_env: std::env::var("PATH").ok(),
        });
    }
    let (found, path_env) = probe_login_shell().unwrap_or((None, None));
    let program = found
        .filter(|p| p.is_file())
        .or_else(|| fallback_candidates().into_iter().find(|p| p.is_file()))?;
    Some(ClaudeBinary { program, path_env })
}

pub fn status_of(binary: Option<&ClaudeBinary>) -> ClaudeStatus {
    match binary {
        Some(b) => ClaudeStatus { available: true, path: Some(b.program.to_string_lossy().into_owned()), message: None },
        None => ClaudeStatus {
            available: false,
            path: None,
            message: Some(
                "claude CLI（Claude Code）が見つかりません。ターミナルで Claude Code をインストールし、claude を一度起動してログインしてから、もう一度開いてください。"
                    .to_string(),
            ),
        },
    }
}

// ---- 実行 ----

/// 止めた理由。終わりの「failed」の文面になる。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum StopReason {
    /// 人が「中止」を押した。
    Cancelled,
    /// 時間の上限を超えた。
    TimedOut,
    /// プロジェクトを閉じた・アプリを終了した。
    Closed,
}

impl StopReason {
    fn code(self) -> u8 {
        match self {
            Self::Cancelled => 1,
            Self::TimedOut => 2,
            Self::Closed => 3,
        }
    }

    fn from_code(code: u8) -> Option<Self> {
        match code {
            1 => Some(Self::Cancelled),
            2 => Some(Self::TimedOut),
            3 => Some(Self::Closed),
            _ => None,
        }
    }

    pub fn message(self) -> &'static str {
        match self {
            Self::Cancelled => "中止しました。",
            Self::TimedOut => {
                "時間がかかりすぎたので止めました（10 分）。頼む範囲を狭めて、もう一度試してください。"
            }
            Self::Closed => "プロジェクトを閉じたので止めました。",
        }
    }
}

/// 止めるための持ち手。どのスレッドからでも呼べる。ロックは kill の間だけ持つ（wait の間は持たない）。
#[derive(Clone)]
pub struct RunHandle {
    child: Arc<Mutex<Child>>,
    stop: Arc<AtomicU8>,
}

impl RunHandle {
    /// 止める。最初の理由だけ残す（中止のあとに閉じても「中止しました」）。
    pub fn stop(&self, reason: StopReason) {
        let _ = self
            .stop
            .compare_exchange(0, reason.code(), Ordering::SeqCst, Ordering::SeqCst);
        let mut child = self.child.lock().unwrap_or_else(|p| p.into_inner());
        let _ = child.kill();
    }

    pub fn cancel(&self) {
        self.stop(StopReason::Cancelled);
    }

    fn stopped(&self) -> Option<StopReason> {
        StopReason::from_code(self.stop.load(Ordering::SeqCst))
    }

    /// 終わっていれば Some(終了コード。シグナルで止まったなら None)。まだ動いていれば None。
    fn try_exit(&self) -> Option<Option<i32>> {
        let mut child = self.child.lock().unwrap_or_else(|p| p.into_inner());
        match child.try_wait() {
            Ok(Some(status)) => Some(status.code()),
            Ok(None) => None,
            Err(_) => Some(None),
        }
    }

    /// 終わるのを待つ。`grace` を過ぎても終わらなければ止める（出力を閉じたまま動き続ける子を残さない）。
    fn wait_exit(&self, grace: Duration) -> Option<i32> {
        let started = Instant::now();
        loop {
            if let Some(code) = self.try_exit() {
                return code;
            }
            if started.elapsed() >= grace {
                let mut child = self.child.lock().unwrap_or_else(|p| p.into_inner());
                let _ = child.kill();
                return child.wait().ok().and_then(|s| s.code());
            }
            thread::sleep(Duration::from_millis(20));
        }
    }
}

pub struct Started {
    pub run: RunHandle,
    pub stdout: ChildStdout,
    pub stderr: ChildStderr,
}

/// 起動する。cwd はプロジェクトフォルダ、標準入力は閉じる（開いたままだと CLI が入力を待つ）。
pub fn start(binary: &ClaudeBinary, cwd: &Path, args: &[String]) -> AppResult<Started> {
    let mut command = Command::new(&binary.program);
    command
        .args(args)
        .current_dir(cwd)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        // サブスクの枠で動かす。API キーが環境にあると、そちらで課金されてしまう
        .env_remove("ANTHROPIC_API_KEY")
        .env_remove("ANTHROPIC_AUTH_TOKEN");
    if let Some(path) = &binary.path_env {
        command.env("PATH", path);
    }
    let mut child = command.spawn().map_err(|e| {
        AppError::new(
            ErrorCode::Io,
            format!(
                "Claude を起動できませんでした（{}：{e}）",
                binary.program.display()
            ),
        )
    })?;
    let (Some(stdout), Some(stderr)) = (child.stdout.take(), child.stderr.take()) else {
        let _ = child.kill();
        let _ = child.wait();
        return Err(AppError::new(ErrorCode::Io, "Claude の出力を読めません"));
    };
    Ok(Started {
        run: RunHandle {
            child: Arc::new(Mutex::new(child)),
            stop: Arc::new(AtomicU8::new(0)),
        },
        stdout,
        stderr,
    })
}

fn keep_tail(buf: &mut Vec<u8>, max: usize) {
    if buf.len() > max {
        let cut = buf.len() - max;
        buf.drain(..cut);
    }
}

/// 1 行を読む（改行まで）。長すぎる行は先頭 `max` バイトだけ持ち、残りは読み捨てる（メモリを使い切らないように）。
/// 読み終わり（EOF）なら None。UTF-8 として読めない部分は置き換える（読むのを止めない）。
pub fn read_capped_line(reader: &mut impl BufRead, max: usize) -> Option<String> {
    let mut line = Vec::new();
    let mut seen_any = false;
    loop {
        let (consumed, done) = {
            let buf = match reader.fill_buf() {
                Ok(b) => b,
                Err(_) => return seen_any.then(|| String::from_utf8_lossy(&line).into_owned()),
            };
            if buf.is_empty() {
                return seen_any.then(|| String::from_utf8_lossy(&line).into_owned());
            }
            seen_any = true;
            let (part, consumed, done) = match buf.iter().position(|&b| b == b'\n') {
                Some(i) => (&buf[..i], i + 1, true),
                None => (buf, buf.len(), false),
            };
            let room = max.saturating_sub(line.len());
            line.extend_from_slice(&part[..part.len().min(room)]);
            (consumed, done)
        };
        reader.consume(consumed);
        if done {
            return Some(String::from_utf8_lossy(&line).into_owned());
        }
    }
}

/// 終わるまで出力を読み、出来事を `emit` に渡す。終わりの出来事（done / failed）は必ずちょうど 1 回送る。
/// 呼んだスレッドを止めるので、別スレッドで呼ぶこと。
pub fn finish(started: Started, root: &Path, mut emit: impl FnMut(ClaudeEvent)) {
    let Started {
        run,
        stdout,
        mut stderr,
    } = started;
    let stderr_reader = thread::spawn(move || {
        let mut tail = Vec::new();
        let mut chunk = [0u8; 4096];
        while let Ok(n) = stderr.read(&mut chunk) {
            if n == 0 {
                break;
            }
            tail.extend_from_slice(&chunk[..n]);
            keep_tail(&mut tail, STDERR_TAIL_BYTES);
        }
        String::from_utf8_lossy(&tail).into_owned()
    });

    let mut ended = false;
    let mut reader = BufReader::new(stdout);
    while let Some(line) = read_capped_line(&mut reader, MAX_LINE_BYTES) {
        for event in parse_line(&line, root) {
            if ended {
                continue;
            }
            ended = matches!(event, ClaudeEvent::Done { .. } | ClaudeEvent::Failed { .. });
            emit(event);
        }
    }
    // 出力が閉じたあと、終わるのを少しだけ待つ。終わらなければ止める
    let code = run.wait_exit(EXIT_GRACE);
    let stderr_tail = stderr_reader.join().unwrap_or_default();
    if ended {
        return;
    }
    let message = match run.stopped() {
        Some(reason) => reason.message().to_string(),
        None => failure_message(&stderr_tail, code),
    };
    emit(ClaudeEvent::Failed { message });
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn req(mode: ClaudeMode, resume: Option<&str>) -> ClaudeRequest {
        ClaudeRequest {
            run_id: "run-1".into(),
            mode,
            prompt: "-まとめて".into(),
            resume_session_id: resume.map(str::to_string),
            extra_dirs: Vec::new(),
        }
    }

    #[test]
    fn modes_use_the_screen_names() {
        let modes: Vec<ClaudeMode> =
            serde_json::from_value(json!(["ask", "summary", "config", "runNotes"])).unwrap();
        assert_eq!(
            modes,
            [
                ClaudeMode::Ask,
                ClaudeMode::Summary,
                ClaudeMode::Config,
                ClaudeMode::RunNotes
            ]
        );
        let req: ClaudeRequest = serde_json::from_value(json!({
            "runId": "r", "mode": "runNotes", "prompt": "p", "resumeSessionId": null
        }))
        .unwrap();
        assert!(req.extra_dirs.is_empty());
    }

    #[test]
    fn extra_dirs_become_one_add_dir_each_before_the_prompt() {
        let a = tempfile::tempdir().unwrap();
        let b = tempfile::tempdir().unwrap();
        let mut r = req(ClaudeMode::RunNotes, Some(SESSION));
        r.extra_dirs = vec![
            a.path().to_string_lossy().into_owned(),
            format!("{}/./", b.path().display()),
        ];
        let checked = validate_request(&r).unwrap();
        let canon = |p: &Path| {
            std::fs::canonicalize(p)
                .unwrap()
                .to_string_lossy()
                .into_owned()
        };
        assert_eq!(checked.extra_dirs, vec![canon(a.path()), canon(b.path())]);
        let args = build_args(&checked);
        let add: Vec<&[String]> = args.windows(2).filter(|w| w[0] == "--add-dir").collect();
        assert_eq!(add.len(), 2);
        assert_eq!(add[0][1], canon(a.path()));
        assert_eq!(add[1][1], canon(b.path()));
        let last_add = args.iter().rposition(|a| a == "--add-dir").unwrap();
        let dash = args.iter().position(|a| a == "--").unwrap();
        assert!(last_add < dash);
        assert_eq!(&args[args.len() - 2..], ["--", "-まとめて"]);
        // 実行の記録も 1 回きり。会話は続けない
        assert!(args.contains(&"--no-session-persistence".to_string()));
        assert!(!args.contains(&"--resume".to_string()));
        // 足すフォルダが無ければ --add-dir は付けない
        assert!(!build_args(&req(ClaudeMode::Ask, None)).contains(&"--add-dir".to_string()));
    }

    #[test]
    fn only_the_saved_code_folder_can_be_added() {
        let code = tempfile::tempdir().unwrap();
        let other = tempfile::tempdir().unwrap();
        let settings = tempfile::tempdir().unwrap();
        let file = settings.path().join(crate::project_settings::FILE_NAME);
        let checked = |dirs: Vec<String>| {
            let mut r = req(ClaudeMode::RunNotes, None);
            r.extra_dirs = dirs;
            validate_request(&r).unwrap().extra_dirs
        };
        let code_dir = code.path().to_string_lossy().into_owned();
        let saved = || crate::project_settings::get(&file, "/p/study").code_dir;
        let refused = |dirs: &[String], saved: Option<&str>| {
            let err = check_extra_dirs_allowed(dirs, saved).unwrap_err();
            assert_eq!(err.code, ErrorCode::InvalidInput);
            assert_eq!(
                err.message,
                "実験コードのフォルダとして設定したフォルダだけを読ませられます。"
            );
        };
        // 何も足さなければ、設定が無くてもよい
        assert!(check_extra_dirs_allowed(&[], None).is_ok());
        // 設定が無いうちは、どのフォルダも足せない
        refused(&checked(vec![code_dir.clone()]), saved().as_deref());

        crate::project_settings::set_code_dir(&file, "/p/study", Some(&code_dir)).unwrap();
        // 書き方が違っても、正規化して同じフォルダなら通す（macOS の /var → /private/var も）
        let same = checked(vec![format!("{code_dir}/./"), code_dir.clone()]);
        assert!(check_extra_dirs_allowed(&same, saved().as_deref()).is_ok());
        // 1 つでも違うフォルダがあれば拒む
        let mixed = checked(vec![
            code_dir.clone(),
            other.path().to_string_lossy().into_owned(),
        ]);
        refused(&mixed, saved().as_deref());
        refused(&checked(vec!["/".into()]), saved().as_deref());
        // 別のプロジェクトの設定では足せない
        let elsewhere = crate::project_settings::get(&file, "/p/other").code_dir;
        refused(&checked(vec![code_dir.clone()]), elsewhere.as_deref());
        // 設定したフォルダが消えていたら足せない
        drop(code);
        refused(std::slice::from_ref(&code_dir), saved().as_deref());
    }

    #[test]
    fn extra_dirs_must_be_existing_absolute_folders() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("f.txt");
        std::fs::write(&file, "x").unwrap();
        for bad in [
            "relative/dir".to_string(),
            "-rf".to_string(),
            String::new(),
            dir.path().join("missing").to_string_lossy().into_owned(),
            file.to_string_lossy().into_owned(),
        ] {
            let mut r = req(ClaudeMode::RunNotes, None);
            r.extra_dirs = vec![bad.clone()];
            let err = validate_request(&r).unwrap_err();
            assert_eq!(err.code, ErrorCode::InvalidInput, "{bad}");
        }
    }

    const SESSION: &str = "3fdff685-307a-405f-987c-851deeea9fa8";

    #[test]
    fn every_mode_gets_read_only_tools_and_the_guard() {
        for mode in [
            ClaudeMode::Ask,
            ClaudeMode::Summary,
            ClaudeMode::Config,
            ClaudeMode::RunNotes,
        ] {
            let mut r = req(mode, None);
            r.extra_dirs = vec!["/code".into()];
            let args = build_args(&r);
            let joined = args.join(" ");
            assert!(
                args.windows(2).any(|w| w == ["--tools", READ_ONLY_TOOLS]),
                "{mode:?}"
            );
            assert!(!args.contains(&"--allowedTools".to_string()));
            assert!(args.windows(2).any(|w| w == ["--setting-sources", ""]));
            assert!(
                args.windows(2)
                    .any(|w| w == ["--permission-mode", "dontAsk"])
            );
            assert!(
                args.windows(2)
                    .any(|w| w == ["--append-system-prompt", GUARD_PROMPT])
            );
            assert!(args.contains(&"--safe-mode".to_string()));
            for forbidden in ["Write", "Edit", "Bash", "bypassPermissions", "acceptEdits"] {
                assert!(
                    !joined.replace(GUARD_PROMPT, "").contains(forbidden),
                    "{forbidden} in {mode:?}"
                );
            }
        }
    }

    #[test]
    fn the_prompt_comes_last_after_a_double_dash() {
        let args = build_args(&req(ClaudeMode::Ask, None));
        assert_eq!(&args[args.len() - 2..], ["--", "-まとめて"]);
    }

    #[test]
    fn only_questions_continue_a_conversation() {
        let ask = build_args(&req(ClaudeMode::Ask, Some(SESSION)));
        assert!(ask.windows(2).any(|w| w == ["--resume", SESSION]));
        assert!(!ask.contains(&"--no-session-persistence".to_string()));
        let summary = build_args(&req(ClaudeMode::Summary, Some(SESSION)));
        assert!(!summary.contains(&"--resume".to_string()));
        assert!(summary.contains(&"--no-session-persistence".to_string()));
    }

    #[test]
    fn requests_are_checked() {
        assert!(validate_request(&req(ClaudeMode::Ask, Some(SESSION))).is_ok());
        let mut bad = req(ClaudeMode::Ask, None);
        bad.run_id = "a b".into();
        assert!(validate_request(&bad).is_err());
        let mut empty = req(ClaudeMode::Ask, None);
        empty.prompt = "  ".into();
        assert!(validate_request(&empty).is_err());
        assert!(validate_request(&req(ClaudeMode::Ask, Some("--dangerously"))).is_err());
        let mut long = req(ClaudeMode::Ask, None);
        long.prompt = "あ".repeat(MAX_PROMPT_CHARS + 1);
        assert!(validate_request(&long).is_err());
    }

    fn line(v: Value) -> String {
        v.to_string()
    }

    #[test]
    fn parses_the_session_start() {
        let events = parse_line(
            &line(
                json!({"type":"system","subtype":"init","session_id":SESSION,"model":"claude-opus-5-5","tools":["Read"]}),
            ),
            Path::new("/p"),
        );
        assert_eq!(
            events,
            vec![ClaudeEvent::Started {
                session_id: SESSION.into(),
                model: Some("claude-opus-5-5".into())
            }]
        );
    }

    #[test]
    fn parses_text_deltas_and_skips_thinking() {
        let root = Path::new("/p");
        let text = json!({"type":"stream_event","event":{"type":"content_block_delta","index":1,"delta":{"type":"text_delta","text":"中身は"}}});
        assert_eq!(
            parse_line(&line(text), root),
            vec![ClaudeEvent::Text {
                text: "中身は".into()
            }]
        );
        let thinking = json!({"type":"stream_event","event":{"type":"content_block_delta","index":0,"delta":{"type":"thinking_delta","thinking":"…"}}});
        assert!(parse_line(&line(thinking), root).is_empty());
        let json_delta = json!({"type":"stream_event","event":{"type":"content_block_delta","delta":{"type":"input_json_delta","partial_json":"{"}}});
        assert!(parse_line(&line(json_delta), root).is_empty());
    }

    #[test]
    fn parses_what_claude_read_relative_to_the_project() {
        let root = Path::new("/Users/me/study");
        let msg = json!({"type":"assistant","message":{"content":[
            {"type":"tool_use","name":"Read","input":{"file_path":"/Users/me/study/nodes/0002-x/runs/seed0/metrics.json"}},
            {"type":"tool_use","name":"Grep","input":{"pattern":"accuracy","path":"/Users/me/study/nodes"}},
            {"type":"text","text":"ignored"}
        ]}});
        assert_eq!(
            parse_line(&line(msg), root),
            vec![
                ClaudeEvent::Tool {
                    name: "Read".into(),
                    detail: "nodes/0002-x/runs/seed0/metrics.json".into()
                },
                ClaudeEvent::Tool {
                    name: "Grep".into(),
                    detail: "accuracy（nodes）".into()
                },
            ]
        );
    }

    #[test]
    fn parses_the_result_and_errors() {
        let root = Path::new("/p");
        let ok = json!({"type":"result","subtype":"success","is_error":false,"result":"答え","session_id":SESSION});
        assert_eq!(
            parse_line(&line(ok), root),
            vec![ClaudeEvent::Done {
                text: "答え".into(),
                session_id: Some(SESSION.into())
            }]
        );
        let err = json!({"type":"result","subtype":"success","is_error":true,"result":"Not logged in · Please run /login"});
        match parse_line(&line(err), root).as_slice() {
            [ClaudeEvent::Failed { message }] => {
                assert!(message.starts_with("Claude にログインしていません"))
            }
            other => panic!("{other:?}"),
        }
    }

    #[test]
    fn ignores_lines_it_does_not_know() {
        let root = Path::new("/p");
        assert!(parse_line("not json", root).is_empty());
        assert!(
            parse_line(
                &line(json!({"type":"rate_limit_event","rate_limit_info":{"status":"allowed"}})),
                root
            )
            .is_empty()
        );
        assert!(
            parse_line(&line(json!({"type":"user","message":{"content":[]}})), root).is_empty()
        );
    }

    #[test]
    fn explains_failures_with_how_to_fix() {
        assert!(failure_message("Invalid API key", Some(1)).contains("/login"));
        assert!(failure_message("Claude usage limit reached", Some(1)).contains("利用上限"));
        assert_eq!(
            failure_message("", Some(2)),
            "Claude が途中で終了しました（終了コード 2）。"
        );
        assert!(failure_message("boom", Some(1)).ends_with("：boom"));
        // ファイル名に login が入っているだけではログイン切れと言わない
        assert!(
            !failure_message("cannot read nodes/0001-login-form/config.yaml", Some(1))
                .contains("/login")
        );
        assert!(failure_message("Not logged in · Please run /login", Some(1)).contains("/login"));
    }

    #[test]
    fn reads_lines_without_stopping_on_bad_bytes_or_long_lines() {
        let mut input: &[u8] = b"ok\n\xff\xfebad\n0123456789\nlast";
        let mut lines = Vec::new();
        while let Some(line) = read_capped_line(&mut input, 4) {
            lines.push(line);
        }
        assert_eq!(lines, vec!["ok", "\u{fffd}\u{fffd}ba", "0123", "last"]);
    }

    #[test]
    fn the_first_stop_reason_wins() {
        assert_eq!(
            StopReason::from_code(StopReason::Closed.code()),
            Some(StopReason::Closed)
        );
        assert_eq!(StopReason::from_code(0), None);
        assert_eq!(StopReason::Cancelled.message(), "中止しました。");
    }

    #[test]
    fn reads_only_the_marked_lines_of_the_shell_probe() {
        let out = "Welcome to zsh!\n\n__ENOTE_CLAUDE__=/Users/me/.local/bin/claude\n__ENOTE_PATH__=/usr/bin:/bin\n";
        assert_eq!(
            parse_shell_probe(out),
            (
                Some(PathBuf::from("/Users/me/.local/bin/claude")),
                Some("/usr/bin:/bin".to_string())
            )
        );
        assert_eq!(
            parse_shell_probe("__ENOTE_CLAUDE__=\n__ENOTE_PATH__=\n"),
            (None, None)
        );
        assert_eq!(
            parse_shell_probe("__ENOTE_CLAUDE__=claude: aliased\n").0,
            None
        );
    }

    #[test]
    fn events_serialize_for_the_screen() {
        let started = serde_json::to_value(ClaudeEvent::Started {
            session_id: "s".into(),
            model: None,
        })
        .unwrap();
        assert_eq!(
            started,
            json!({"kind":"started","sessionId":"s","model":null})
        );
        let done = serde_json::to_value(ClaudeEvent::Done {
            text: "t".into(),
            session_id: None,
        })
        .unwrap();
        assert_eq!(done, json!({"kind":"done","text":"t","sessionId":null}));
    }
}
