//! e-Note のバックエンド。設計は docs/architecture.md 3 章。
//!
//! Tauri に依存しない部分（frontmatter / sections / scan / reconcile / ops）は
//! `&Path` を受け取る普通の関数で、単体テストと `examples/dump_snapshot.rs` から直接使える。

pub mod claude;
pub mod error;
pub mod fm_edit;
pub mod frontmatter;
pub mod fsutil;
pub mod layout;
pub mod model;
pub mod ops;
mod ops_create;
mod ops_delete;
pub mod project_settings;
pub mod recent;
pub mod reconcile;
pub mod scan;
pub mod sections;
pub mod templates;
pub mod yaml_value;

mod app_menu;
mod claude_commands;
mod commands;
#[cfg(debug_assertions)]
mod probe;
mod state;
mod watcher;

/// コマンドの一覧。デバッグビルドだけ、実機確認用のコマンドを後ろに足せる。
macro_rules! invoke_handler {
    ($($extra:path),* $(,)?) => {
        tauri::generate_handler![
            commands::pick_project_folder,
            commands::open_project,
            commands::get_snapshot,
            commands::close_project,
            commands::list_recent_projects,
            commands::forget_recent_project,
            commands::create_node,
            commands::save_section,
            commands::update_node_meta,
            commands::save_config,
            commands::save_summary,
            commands::save_run_notes,
            commands::delete_node,
            commands::generate_experiments_md,
            commands::export_markdown,
            commands::read_figure,
            commands::reveal_in_finder,
            commands::get_project_settings,
            commands::pick_code_dir,
            commands::clear_code_dir,
            commands::quit_app,
            commands::cancel_quit,
            claude_commands::claude_status,
            claude_commands::claude_start,
            claude_commands::claude_cancel,
            $($extra),*
        ]
    };
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .manage(state::AppState::default())
        .manage(claude_commands::ClaudeState::default())
        .manage(app_menu::QuitState::default())
        .menu(app_menu::build)
        .on_menu_event(app_menu::on_menu_event);
    #[cfg(debug_assertions)]
    let builder = builder
        .invoke_handler(invoke_handler![
            probe::probe_report,
            probe::probe_sleep,
            probe::probe_request_quit,
            probe::probe_close_window,
        ])
        .setup(|app| {
            probe::start(app);
            Ok(())
        });
    #[cfg(not(debug_assertions))]
    let builder = builder.invoke_handler(invoke_handler![]);
    let app = match builder.build(tauri::generate_context!()) {
        Ok(app) => app,
        Err(e) => {
            eprintln!("[e-note] アプリを起動できませんでした: {e}");
            std::process::exit(1);
        }
    };
    app.run(|handle, event| {
        // どの経路で終了しても、動いている Claude は止める（子プロセスを残さない）
        if let tauri::RunEvent::Exit = event {
            use tauri::Manager;
            handle
                .state::<claude_commands::ClaudeState>()
                .stop_current(claude::StopReason::Closed);
        }
    });
}
