//! 開発用：実機（WKWebView）での結合確認。**デバッグビルドにしか入らない**。
//!
//! macOS では Tauri アプリを WebDriver で操作できないので、実機の WebView・実際の IPC・実際のファイル監視を
//! 通した確認はこの仕組みで行う。使い方は `scripts/probe/run.py` の冒頭。
//!
//! 環境変数 `ENOTE_PROBE_SCRIPT` に JS ファイルのパスを渡して起動すると、起動の数秒後にその JS を
//! メインウィンドウで実行する。JS からは `probe_report` で結果を 1 行ずつ標準出力に返せる。

use std::time::Duration;
use tauri::Manager;

const SCRIPT_ENV: &str = "ENOTE_PROBE_SCRIPT";
/// 画面の初期表示（最近開いたプロジェクトの自動オープン）が終わるのを待つ時間。
const START_DELAY: Duration = Duration::from_secs(3);

/// 確認スクリプトからの報告を標準出力に 1 行で出す。
#[tauri::command]
pub fn probe_report(line: String) {
    println!("[probe] {line}");
}

/// 指定した時間だけ待つ。
///
/// 画面側の `setTimeout` は、ウィンドウが見えていない（他のアプリの後ろ・ディスプレイが消えている）と
/// macOS / WebKit に間引かれて止まったようになる。確認スクリプトの待ちはこちらを使う。
#[tauri::command]
pub async fn probe_sleep(ms: u64) {
    let waited =
        tauri::async_runtime::spawn_blocking(move || std::thread::sleep(Duration::from_millis(ms)))
            .await;
    if let Err(e) = waited {
        eprintln!("[e-note] 確認スクリプトの待ちに失敗しました: {e}");
    }
}

/// ⌘Q を押したのと同じ経路（自前の「終了」メニュー項目）を通す。
#[tauri::command]
pub fn probe_request_quit(app: tauri::AppHandle) {
    crate::app_menu::request_quit(&app);
}

/// 赤ボタン・⌘W と同じ経路（ウィンドウの CloseRequested）を通す。
#[tauri::command]
pub fn probe_close_window(app: tauri::AppHandle) {
    match app.get_webview_window("main") {
        Some(window) => {
            if let Err(e) = window.close() {
                eprintln!("[e-note] ウィンドウを閉じる要求を出せませんでした: {e}");
            }
        }
        None => eprintln!("[e-note] 閉じるウィンドウがありません"),
    }
}

/// `ENOTE_PROBE_SCRIPT` があれば、少し待ってからメインウィンドウで実行する。無ければ何もしない。
pub fn start(app: &tauri::App) {
    let Ok(path) = std::env::var(SCRIPT_ENV) else {
        return;
    };
    let Some(window) = app.get_webview_window("main") else {
        eprintln!("[e-note] 確認スクリプトを実行するウィンドウがありません");
        return;
    };
    std::thread::spawn(move || {
        std::thread::sleep(START_DELAY);
        match std::fs::read_to_string(&path) {
            Ok(script) => {
                if let Err(e) = window.eval(script) {
                    eprintln!("[e-note] 確認スクリプトを実行できませんでした: {e}");
                }
            }
            Err(e) => eprintln!("[e-note] 確認スクリプト {path} を読めません: {e}"),
        }
    });
}
