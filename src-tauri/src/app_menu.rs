//! アプリのメニューと終了の段取り。
//!
//! 入力は止まってから少し待って自動保存するので、⌘Q で即座に終了すると直前の入力が保存されない。
//! そこで「終了」を自前のメニュー項目にして、画面側に保存を済ませる時間を渡す：
//!
//! 1. ⌘Q → `quit-requested` を画面に送る
//! 2. 画面は保留中の保存を済ませ、`quit_app` を呼ぶ（未保存が残れば利用者に確認し、やめるなら `cancel_quit`）
//! 3. 画面が応答しないときのために、返事を待っている間にもう一度 ⌘Q が来たらそのまま終了する
//!
//! 赤ボタン・⌘W は画面側の `onCloseRequested` が受け、同じく保存を済ませてから `quit_app` を呼ぶ。

use std::sync::atomic::{AtomicBool, Ordering};
use tauri::menu::{Menu, MenuEvent, MenuItem, PredefinedMenuItem, Submenu};
use tauri::{AppHandle, Emitter, Manager, Runtime};

pub const QUIT_REQUESTED_EVENT: &str = "quit-requested";
const QUIT_MENU_ID: &str = "quit";
const APP_NAME: &str = "e-Note";

/// 画面に終了の確認を頼んで、返事を待っているか。
#[derive(Default)]
pub struct QuitState {
    pending: AtomicBool,
}

impl QuitState {
    /// 待ち状態にする。すでに待っていたら true。
    fn begin(&self) -> bool {
        self.pending.swap(true, Ordering::SeqCst)
    }

    pub fn cancel(&self) {
        self.pending.store(false, Ordering::SeqCst);
    }
}

pub fn build<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<Menu<R>> {
    let quit = MenuItem::with_id(
        app,
        QUIT_MENU_ID,
        format!("{APP_NAME} を終了"),
        true,
        Some("CmdOrCtrl+Q"),
    )?;
    let app_menu = Submenu::with_items(
        app,
        APP_NAME,
        true,
        &[
            &PredefinedMenuItem::about(app, Some(&format!("{APP_NAME} について")), None)?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::services(app, Some("サービス"))?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::hide(app, Some(&format!("{APP_NAME} を隠す")))?,
            &PredefinedMenuItem::hide_others(app, Some("ほかを隠す"))?,
            &PredefinedMenuItem::show_all(app, Some("すべてを表示"))?,
            &PredefinedMenuItem::separator(app)?,
            &quit,
        ],
    )?;
    // 編集メニューが無いと、テキスト欄で ⌘C / ⌘V / ⌘Z が効かない
    let edit_menu = Submenu::with_items(
        app,
        "編集",
        true,
        &[
            &PredefinedMenuItem::undo(app, Some("取り消す"))?,
            &PredefinedMenuItem::redo(app, Some("やり直す"))?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::cut(app, Some("カット"))?,
            &PredefinedMenuItem::copy(app, Some("コピー"))?,
            &PredefinedMenuItem::paste(app, Some("ペースト"))?,
            &PredefinedMenuItem::select_all(app, Some("すべてを選択"))?,
        ],
    )?;
    let window_menu = Submenu::with_items(
        app,
        "ウインドウ",
        true,
        &[
            &PredefinedMenuItem::minimize(app, Some("しまう"))?,
            &PredefinedMenuItem::maximize(app, Some("拡大／縮小"))?,
            &PredefinedMenuItem::fullscreen(app, Some("フルスクリーンにする"))?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::close_window(app, Some("閉じる"))?,
        ],
    )?;
    Menu::with_items(app, &[&app_menu, &edit_menu, &window_menu])
}

pub fn on_menu_event<R: Runtime>(app: &AppHandle<R>, event: MenuEvent) {
    if event.id() == QUIT_MENU_ID {
        request_quit(app);
    }
}

/// 画面に保存を済ませてもらってから終了する。頼めないとき・返事待ちの間の 2 回目は、そのまま終了する。
pub(crate) fn request_quit<R: Runtime>(app: &AppHandle<R>) {
    let already_waiting = app.state::<QuitState>().begin();
    let asked = !already_waiting
        && app.get_webview_window("main").is_some()
        && app.emit(QUIT_REQUESTED_EVENT, ()).is_ok();
    if !asked {
        app.exit(0);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn second_request_while_waiting_is_reported() {
        let state = QuitState::default();
        assert!(!state.begin());
        assert!(state.begin());
    }

    #[test]
    fn cancel_lets_the_next_request_ask_again() {
        let state = QuitState::default();
        state.begin();
        state.cancel();
        assert!(!state.begin());
    }
}
