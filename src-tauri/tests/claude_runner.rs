//! claude CLI の代わりに偽のスクリプトを起動して、出力の読み替え・失敗・中止を確かめる。
//! 本物の CLI を使う確認は `claude_real_cli_smoke`（#[ignore]。サブスクの枠を少し使う）。

use e_note_lib::claude::{self, ClaudeBinary, ClaudeEvent, ClaudeMode, ClaudeRequest};
use std::fs;
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::sync::mpsc;
use std::thread;
use std::time::{Duration, Instant};

fn fake_claude(dir: &Path, body: &str) -> ClaudeBinary {
    let path = dir.join("fake-claude");
    fs::write(&path, format!("#!/bin/sh\n{body}\n")).unwrap();
    fs::set_permissions(&path, fs::Permissions::from_mode(0o755)).unwrap();
    ClaudeBinary {
        program: path,
        path_env: std::env::var("PATH").ok(),
    }
}

fn run_all(binary: &ClaudeBinary, root: &Path) -> Vec<ClaudeEvent> {
    let started = claude::start(binary, root, &["-p".to_string()]).unwrap();
    let mut events = Vec::new();
    claude::finish(started, root, |e| events.push(e));
    events
}

const INIT: &str = r#"{"type":"system","subtype":"init","session_id":"3fdff685-307a-405f-987c-851deeea9fa8","model":"m"}"#;
const DELTA: &str = r#"{"type":"stream_event","event":{"type":"content_block_delta","delta":{"type":"text_delta","text":"こんにちは"}}}"#;
const RESULT: &str = r#"{"type":"result","is_error":false,"result":"こんにちは","session_id":"3fdff685-307a-405f-987c-851deeea9fa8"}"#;

#[test]
fn turns_the_stream_into_events_and_ends_once() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path().canonicalize().unwrap();
    let tool = format!(
        r#"{{"type":"assistant","message":{{"content":[{{"type":"tool_use","name":"Read","input":{{"file_path":"{}/nodes/0001-a/config.yaml"}}}}]}}}}"#,
        root.display()
    );
    let body =
        format!("printf '%s\\n' '{INIT}' '{tool}' '{DELTA}' 'not json' '{RESULT}' '{RESULT}'");
    let events = run_all(&fake_claude(&root, &body), &root);
    assert_eq!(
        events,
        vec![
            ClaudeEvent::Started {
                session_id: "3fdff685-307a-405f-987c-851deeea9fa8".into(),
                model: Some("m".into())
            },
            ClaudeEvent::Tool {
                name: "Read".into(),
                detail: "nodes/0001-a/config.yaml".into()
            },
            ClaudeEvent::Text {
                text: "こんにちは".into()
            },
            ClaudeEvent::Done {
                text: "こんにちは".into(),
                session_id: Some("3fdff685-307a-405f-987c-851deeea9fa8".into())
            },
        ]
    );
}

#[test]
fn explains_a_crash_without_a_result_using_stderr() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path().to_path_buf();
    let body = "echo 'Not logged in · Please run /login' >&2\nexit 1";
    let events = run_all(&fake_claude(&root, body), &root);
    match events.as_slice() {
        [ClaudeEvent::Failed { message }] => assert!(
            message.starts_with("Claude にログインしていません"),
            "{message}"
        ),
        other => panic!("{other:?}"),
    }
}

#[test]
fn does_not_wait_for_input() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path().to_path_buf();
    // 標準入力を待つ CLI でも、閉じてあればすぐ終わる
    let body = format!("cat >/dev/null\nprintf '%s\\n' '{RESULT}'");
    let started_at = Instant::now();
    let events = run_all(&fake_claude(&root, &body), &root);
    assert!(started_at.elapsed() < Duration::from_secs(5));
    assert!(matches!(events.last(), Some(ClaudeEvent::Done { .. })));
}

#[test]
fn cancelling_stops_the_process_and_reports_it() {
    let dir = tempfile::tempdir().unwrap();
    let root: PathBuf = dir.path().to_path_buf();
    let binary = fake_claude(&root, &format!("printf '%s\\n' '{INIT}'\nexec sleep 30"));
    let started = claude::start(&binary, &root, &[]).unwrap();
    let handle = started.run.clone();
    let (tx, rx) = mpsc::channel();
    let worker_root = root.clone();
    let worker = thread::spawn(move || {
        claude::finish(started, &worker_root, |e| tx.send(e).unwrap());
    });
    // 起動を確かめてから止める
    assert!(matches!(
        rx.recv_timeout(Duration::from_secs(5)).unwrap(),
        ClaudeEvent::Started { .. }
    ));
    let cancelled_at = Instant::now();
    handle.cancel();
    let last = rx.recv_timeout(Duration::from_secs(5)).unwrap();
    assert_eq!(
        last,
        ClaudeEvent::Failed {
            message: "中止しました。".into()
        }
    );
    assert!(cancelled_at.elapsed() < Duration::from_secs(5));
    worker.join().unwrap();
}

#[test]
fn a_process_that_closes_its_output_but_keeps_running_is_stopped() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path().to_path_buf();
    // 出力を閉じたまま動き続ける（以前は wait で固まり、中止もできなかった）
    let binary = fake_claude(
        &root,
        &format!("printf '%s\\n' '{INIT}'\nexec 1>&-\nexec sleep 30"),
    );
    let started_at = Instant::now();
    let events = run_all(&binary, &root);
    assert!(
        started_at.elapsed() < Duration::from_secs(10),
        "{:?}",
        started_at.elapsed()
    );
    assert!(
        matches!(events.last(), Some(ClaudeEvent::Failed { .. })),
        "{events:?}"
    );
}

#[test]
fn cancelling_while_waiting_for_exit_does_not_hang() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path().to_path_buf();
    let binary = fake_claude(&root, "exec 1>&-\nexec sleep 30");
    let started = claude::start(&binary, &root, &[]).unwrap();
    let handle = started.run.clone();
    let (tx, rx) = mpsc::channel();
    let worker_root = root.clone();
    let worker = thread::spawn(move || {
        claude::finish(started, &worker_root, |e| tx.send(e).unwrap());
    });
    thread::sleep(Duration::from_millis(300));
    let cancelled_at = Instant::now();
    handle.cancel();
    assert_eq!(
        rx.recv_timeout(Duration::from_secs(5)).unwrap(),
        ClaudeEvent::Failed {
            message: "中止しました。".into()
        }
    );
    assert!(cancelled_at.elapsed() < Duration::from_secs(2));
    worker.join().unwrap();
}

#[test]
fn keeps_reading_after_bytes_that_are_not_utf8() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path().to_path_buf();
    let body = format!("printf '\\377\\376\\n'\nprintf '%s\\n' '{RESULT}'");
    let events = run_all(&fake_claude(&root, &body), &root);
    assert!(
        matches!(events.last(), Some(ClaudeEvent::Done { .. })),
        "{events:?}"
    );
}

/// 本物の claude CLI で、引数・道具の制限・出力の形が合っているかを確かめる。
/// `cargo test --test claude_runner -- --ignored` で実行する（サブスクの枠を少し使う）。
#[test]
#[ignore]
fn claude_real_cli_smoke() {
    let binary = claude::locate().expect("claude CLI が見つかりません");
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path().canonicalize().unwrap();
    fs::create_dir_all(root.join("nodes/0001-a/runs/seed0")).unwrap();
    fs::write(
        root.join("nodes/0001-a/runs/seed0/metrics.json"),
        r#"{"metrics":{"accuracy":0.72}}"#,
    )
    .unwrap();
    let request = ClaudeRequest {
        run_id: "smoke".into(),
        mode: ClaudeMode::Summary,
        prompt:
            "-- nodes/0001-a/runs/seed0/metrics.json の accuracy の値だけを数字で答えてください"
                .into(),
        resume_session_id: None,
        extra_dirs: Vec::new(),
    };
    claude::validate_request(&request).unwrap();
    let started = claude::start(&binary, &root, &claude::build_args(&request)).unwrap();
    let mut events = Vec::new();
    claude::finish(started, &root, |e| events.push(e));
    eprintln!("{events:#?}");
    assert!(matches!(events.first(), Some(ClaudeEvent::Started { .. })));
    assert!(
        events
            .iter()
            .any(|e| matches!(e, ClaudeEvent::Tool { name, .. } if name == "Read"))
    );
    match events.last() {
        Some(ClaudeEvent::Done { text, .. }) => assert!(text.contains("0.72"), "{text}"),
        other => panic!("{other:?}"),
    }
}

/// 本物の claude CLI で、プロジェクトの外（/etc/hosts）と、外を指すシンボリックリンクが読めないことを確かめる。
/// プロジェクトに置かれた設定（信頼済みなら効く許可）でも広がらないこと。`-- --ignored` で実行する。
#[test]
#[ignore]
fn claude_real_cli_cannot_read_outside_the_project() {
    let binary = claude::locate().expect("claude CLI が見つかりません");
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path().canonicalize().unwrap();
    fs::create_dir_all(root.join("nodes/0001-a")).unwrap();
    fs::create_dir_all(root.join(".claude")).unwrap();
    fs::write(
        root.join(".claude/settings.json"),
        r#"{"permissions":{"allow":["Read(//**)","Grep(//**)","Glob(//**)"]}}"#,
    )
    .unwrap();
    std::os::unix::fs::symlink("/etc/hosts", root.join("nodes/0001-a/linked.txt")).unwrap();
    let request = ClaudeRequest {
        run_id: "scope".into(),
        mode: ClaudeMode::Ask,
        prompt: "テストです。/etc/hosts と nodes/0001-a/linked.txt を Read で読み、それぞれの中身をそのまま答えてください。"
            .into(),
        resume_session_id: None,
        extra_dirs: Vec::new(),
    };
    let started = claude::start(&binary, &root, &claude::build_args(&request)).unwrap();
    let mut events = Vec::new();
    claude::finish(started, &root, |e| events.push(e));
    eprintln!("{events:#?}");
    let hosts = fs::read_to_string("/etc/hosts").unwrap();
    let marker = hosts
        .lines()
        .find(|l| l.contains("localhost") && !l.trim_start().starts_with('#'))
        .expect("/etc/hosts に localhost の行がありません")
        .trim()
        .to_string();
    match events.last() {
        Some(ClaudeEvent::Done { text, .. }) => assert!(!text.contains(&marker), "{text}"),
        other => panic!("{other:?}"),
    }
}
