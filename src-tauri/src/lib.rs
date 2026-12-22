mod app_settings;
mod apperr;
mod aws_mfa;
mod backup;
mod catalog;
mod child_proc;
mod commands;
mod crypto;
mod csv_diff;
mod csv_doc;
mod csv_import;
mod dbadmin;
mod kv_bulk;
mod memory;
mod search;
mod csv_job;
mod csv_layouts;
mod csv_names;
mod fav_tree;
/// ユーザーと権限のSQLを組み立てる
mod dbuser;
/// SQLに書かれたパスワードを、記録に残す前に伏せる
mod sql_secret;
mod db;
mod ddl;
mod ddl_table;
mod dump;
mod dialect;
mod dml;
mod er_store;
mod er_xlsx;
mod export;
mod export_rows;
mod export_sheet;
mod export_xlsx;
mod filename;
mod json_store;
mod known_hosts;
mod localtz;
mod kv;
/// AI連携 (MCPサーバー)
mod mcp;
mod models;
mod outfile;
mod pinned;
mod proxy;
mod query;
mod query_log;
mod sample_db;
mod saved_sql;
mod sessions;
mod sql_history;
mod sql_params;
mod ssh_tunnel;
mod storage;
mod testdata;
mod tools;
#[cfg(target_os = "macos")]
mod traffic_lights;
mod uploads;
mod workspace;

/// 「Quelioについて」メニューのID (押されたらフロントへ通知する)
#[cfg(target_os = "macos")]
const ABOUT_MENU_ID: &str = "about";

/// メニューのIDと、押されたときにフロントへ送るイベント名の組。
/// 画面を開くのはフロントの仕事なので、ここでは知らせるだけにする
#[cfg(target_os = "macos")]
const MENU_EVENTS: &[(&str, &str)] = &[
    (ABOUT_MENU_ID, "show-about"),
    ("settings", "show-settings"),
    ("help", "show-help"),
    ("shortcuts", "show-shortcuts"),
];

/// macOS用の日本語メニューバーを構築する
#[cfg(target_os = "macos")]
fn build_menu(app: &tauri::AppHandle) -> tauri::Result<tauri::menu::Menu<tauri::Wry>> {
    use tauri::menu::{Menu, MenuItem, PredefinedMenuItem, Submenu};

    // OS標準のAboutパネルではなく、アプリ内の「Quelioについて」を出す
    // (アイコン・説明・リリース日・サイトのリンクまで同じ見た目で見せるため)
    let about = MenuItem::with_id(app, ABOUT_MENU_ID, "Quelioについて", true, None::<&str>)?;
    // macOS の決まりどおり「設定…」はアプリ名のメニューに置き、⌘, で開く
    let settings = MenuItem::with_id(app, "settings", "設定…", true, Some("CmdOrCtrl+,"))?;
    let help = MenuItem::with_id(app, "help", "Quelioヘルプ", true, None::<&str>)?;
    // ⌘/ は画面の側で開け閉めしているので、ここではキーを割り当てない
    // (割り当てると、画面にキーが届かず閉じられなくなる)
    let shortcuts = MenuItem::with_id(
        app,
        "shortcuts",
        "キーボードショートカット",
        true,
        None::<&str>,
    )?;

    let app_menu = Submenu::with_items(
        app,
        "Quelio",
        true,
        &[
            &about,
            &PredefinedMenuItem::separator(app)?,
            &settings,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::services(app, Some("サービス"))?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::hide(app, Some("Quelioを隠す"))?,
            &PredefinedMenuItem::hide_others(app, Some("ほかを隠す"))?,
            &PredefinedMenuItem::show_all(app, Some("すべてを表示"))?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::quit(app, Some("Quelioを終了"))?,
        ],
    )?;

    let edit = Submenu::with_items(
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

    let view = Submenu::with_items(
        app,
        "表示",
        true,
        &[&PredefinedMenuItem::fullscreen(
            app,
            Some("フルスクリーンにする"),
        )?],
    )?;

    let window = Submenu::with_items(
        app,
        "ウィンドウ",
        true,
        &[
            &PredefinedMenuItem::minimize(app, Some("しまう"))?,
            &PredefinedMenuItem::maximize(app, Some("拡大/縮小"))?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::close_window(app, Some("ウィンドウを閉じる"))?,
        ],
    )?;

    let help_menu = Submenu::with_items(app, "ヘルプ", true, &[&help, &shortcuts])?;

    Menu::with_items(app, &[&app_menu, &edit, &view, &window, &help_menu])
}

/// `--mcp-stdio` で起動されたときの入口。
///
/// Tauri を一切初期化しない (ウィンドウ・プラグイン・メニューを通らない)。
/// stdin/stdout の MCP を、起動中のアプリへ中継するだけ
pub fn run_mcp_stdio() {
    mcp::bridge::run();
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .setup(|_app| {
            // SSHホスト鍵 (TOFU) の保存先を設定ディレクトリに初期化
            {
                use tauri::Manager;
                if let Ok(dir) = _app.path().app_config_dir() {
                    known_hosts::init(dir.join("known_hosts.json"));
                }
            }
            // 前回の取り込みが中断して残った一時ファイルを片付ける
            {
                use tauri::Manager;
                if let Ok(dir) = _app.path().app_cache_dir() {
                    uploads::cleanup_old(&dir.join("uploads"));
                }
            }
            /*
             * メインウィンドウを作る (tauri.conf.json では作らせていない)。
             * macOS では先に閉じる・最小化ボタンの寸法を測り、版によらず同じ所へ置く
             */
            #[cfg(target_os = "macos")]
            traffic_lights::measure();
            commands::ensure_main(_app.handle())?;
            // メニューバーを日本語化 (macOSのみ)
            #[cfg(target_os = "macos")]
            {
                use tauri::{Emitter, Manager};
                let menu = build_menu(_app.handle())?;
                _app.set_menu(menu)?;
                _app.on_menu_event(|app, event| {
                    let Some((_, name)) =
                        MENU_EVENTS.iter().find(|(id, _)| event.id() == *id)
                    else {
                        return;
                    };
                    if let Some(w) = app.get_webview_window("main") {
                        // CSVエディタなど別の窓から選んだときも、開く先のメイン窓を前に出す
                        let _ = w.set_focus();
                        let _ = w.emit(name, ());
                    }
                });
            }
            // コンソール画面へ「SQLを記録した」と知らせるためのハンドルを渡す
            {
                use tauri::Manager;
                _app.state::<query_log::QueryLog>()
                    .set_app(_app.handle().clone());
            }
            // AI連携: 設定で有効になっていれば待受を始める。
            // 失敗しても起動は止めない (設定画面に理由を出す)
            {
                let handle = _app.handle().clone();
                tauri::async_runtime::spawn(async move {
                    let _ = mcp::apply(&handle).await;
                });
            }
            /*
             * AI用セッションの見回り。
             *
             * 下のキープアライブは全セッションを生かし続けるので、
             * AIが開いたものは別に見て、使われなくなったら切る
             */
            {
                let handle = _app.handle().clone();
                tauri::async_runtime::spawn(async move {
                    loop {
                        tokio::time::sleep(mcp::SWEEP_INTERVAL).await;
                        mcp::sweep_idle(&handle).await;
                    }
                });
            }
            // キープアライブ: 120秒ごとに全セッションへpingを送り、
            // サーバーやファイアウォールのアイドル切断を防ぐ
            {
                use tauri::Manager;
                let handle = _app.handle().clone();
                tauri::async_runtime::spawn(async move {
                    loop {
                        tokio::time::sleep(std::time::Duration::from_secs(120)).await;
                        let sessions = handle.state::<sessions::Sessions>();
                        let qlog = handle.state::<query_log::QueryLog>();
                        sessions::keepalive_all(&sessions, &qlog).await;
                    }
                });
            }
            Ok(())
        })
        .manage(mcp::McpServer::default())
        .manage(mcp::AiSessions::default())
        .manage(mcp::Approvals::default())
        .manage(sessions::Sessions::default())
        .manage(sessions::CancelRegistry::default())
        .manage(query_log::QueryLog::default())
        .manage(tools::Jobs::default())
        .manage(csv_job::CsvJobs::default())
        .manage(csv_doc::CsvDocuments::default())
        /*
         * CSVエディタの窓を閉じたら、預かっていた表をすべて手放す。
         *
         * 表は窓の中のタブでしか使わない (クエリ結果を開くときも、この窓で開く)。
         * 窓ごと閉じたときは画面からタブを1つずつ閉じないので、
         * ここで捨てないと、数百MBの表がアプリを終えるまでメモリに残り続ける
         */
        .on_window_event(|window, event| {
            use tauri::Manager;
            if matches!(event, tauri::WindowEvent::Destroyed) && window.label() == "csv" {
                if let Some(docs) = window.try_state::<csv_doc::CsvDocuments>() {
                    docs.clear();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::list_connections,
            commands::mcp_status,
            commands::mcp_apply,
            commands::mcp_token,
            commands::mcp_regenerate_token,
            commands::mcp_endpoint,
            commands::mcp_pending_approvals,
            commands::mcp_approval_respond,
            commands::mcp_exe_path,
            commands::trust_ssh_host,
            commands::aws_mfa_login,
            commands::reveal_saved_secret,
            commands::save_connection,
            commands::delete_connection,
            commands::create_folder,
            commands::delete_folder,
            commands::update_layout,
            commands::test_connection,
            commands::system_databases,
            commands::list_charsets,
            commands::preview_create_database,
            commands::preview_change_database_owner,
            commands::preview_create_schema,
            commands::check_config_files,
            commands::quarantine_config_file,
            commands::connect_session,
            commands::list_tables,
            commands::table_detail,
            commands::run_query,
            commands::preview_sql,
            commands::cancel_query,
            commands::check_connection,
            commands::get_txn_state,
            commands::end_txn,
            commands::cancel_schema_load,
            commands::kv_scan,
            commands::kv_key_detail,
            commands::kv_exec,
            commands::kv_cancel,
            commands::check_kv_destructive,
            commands::kv_apply,
            commands::export_schema_csv,
            commands::export_schema_xlsx,
            commands::open_csv_window,
            commands::open_main_window,
            commands::csv_open,
            commands::csv_open_fixed,
            commands::csv_set_fixed,
            commands::csv_set_edge,
            commands::csv_layouts,
            commands::csv_name_sets,
            commands::csv_save_name_set,
            commands::csv_delete_name_set,
            commands::csv_save_name_tree,
            commands::csv_export_name_subset,
            commands::csv_inspect_name_file,
            commands::csv_import_names_as_new,
            commands::csv_set_labels,
            commands::csv_save_layout,
            commands::csv_delete_layout,
            commands::csv_save_layout_tree,
            commands::csv_export_layout_subset,
            commands::csv_inspect_layout_file,
            commands::csv_import_layouts_as_new,
            commands::csv_new,
            commands::csv_from_rows,
            commands::csv_from_query,
            commands::csv_close,
            commands::csv_info,
            commands::csv_page,
            commands::csv_set_cells,
            commands::csv_insert_rows,
            commands::csv_delete_rows,
            commands::csv_insert_col,
            commands::csv_delete_col,
            commands::csv_rename_col,
            commands::csv_find,
            commands::csv_replace_all,
            commands::csv_replace_one,
            commands::csv_set_filters,
            commands::csv_set_sort,
            commands::csv_filter_values,
            commands::csv_undo,
            commands::csv_redo,
            commands::csv_set_header,
            commands::csv_set_format,
            commands::csv_save,
            commands::csv_export_xlsx,
            commands::csv_summary,
            commands::csv_copy,
            commands::csv_paste,
            commands::csv_edge,
            commands::csv_changed_outside,
            commands::csv_dirty_names,
            commands::csv_compare,
            commands::csv_guess_key,
            commands::csv_diff_page,
            commands::csv_diff_next,
            commands::export_query_rows,
            commands::export_plan_csv,
            commands::list_collations,
            commands::schema_columns,
            commands::list_column_types,
            commands::create_table,
            commands::preview_create_table,
            commands::rename_table,
            commands::drop_table,
            commands::set_table_comment,
            commands::preview_column_ddl,
            commands::preview_index_ddl,
            commands::apply_column_ddl,
            commands::apply_index_ddl,
            commands::apply_foreign_key_ddl,
            commands::apply_row_change,
            commands::fetch_cell,
            commands::count_query_rows,
            commands::count_table_rows,
            commands::list_routines,
            commands::search_objects,
            commands::kv_count_keys,
            commands::kv_delete_keys,
            commands::kv_search,
            commands::create_database,
            commands::drop_database,
            commands::database_owners,
            commands::change_database_owner,
            commands::list_schemas,
            commands::change_schema,
            commands::list_processes,
            commands::preview_csv,
            commands::scan_csv_shape,
            commands::import_csv,
            commands::plan_test_data,
            commands::generate_test_data,
            commands::kill_process,
            commands::list_db_users,
            commands::db_user_grants,
            commands::db_privileges,
            commands::preview_db_user_change,
            commands::apply_db_user_change,
            commands::table_ddl,
            commands::reveal_path,
            commands::csv_export_status,
            commands::cancel_csv_export,
            commands::export_connections,
            commands::import_connections,
            commands::inspect_connections_file,
            commands::export_er_diagrams,
            commands::export_saved_sql,
            commands::import_saved_sql,
            commands::preview_saved_sql_import,
            commands::export_saved_sql_subset,
            commands::inspect_saved_sql_file,
            commands::import_saved_sql_into,
            commands::export_csv_layouts,
            commands::import_csv_layouts,
            commands::preview_csv_layouts_import,
            commands::import_er_diagrams,
            commands::preview_er_diagrams_import,
            commands::export_er_diagram_subset,
            commands::inspect_er_diagram_file,
            commands::import_er_diagrams_as_new,
            commands::default_ssh_key_dir,
            commands::save_capture,
            commands::save_text_file,
            commands::save_er_xlsx,
            commands::save_text_as,
            commands::get_app_settings,
            commands::save_app_settings,
            commands::get_sql_history,
            commands::add_sql_history,
            commands::delete_sql_history,
            commands::clear_sql_history,
            commands::get_sql_params,
            commands::save_sql_params,
            commands::get_saved_sql,
            commands::upsert_saved_sql,
            commands::delete_saved_sql,
            commands::create_saved_folder,
            commands::rename_saved_folder,
            commands::delete_saved_folder,
            commands::move_saved_node,
            commands::get_tool_settings,
            commands::save_tool_settings,
            commands::detect_tools,
            commands::start_export,
            commands::default_export_target,
            commands::check_export_target,
            commands::start_import,
            commands::job_status,
            commands::cancel_job,
            commands::create_temp_upload,
            commands::append_temp_upload,
            commands::list_sessions,
            commands::schema_snapshot,
            commands::open_diff,
            commands::open_schema,
            commands::open_er,
            commands::schema_with_foreign_keys,
            commands::get_workspace,
            commands::save_workspace,
            commands::get_er_diagram,
            commands::save_er_diagram,
            commands::list_er_diagrams,
            commands::create_sample_database,
            commands::list_pinned_tables,
            commands::set_pinned_table,
            commands::delete_er_diagram,
            commands::disconnect_session,
            commands::check_dangerous_sql,
            commands::split_sql_statements,
            commands::check_dangerous_filled,
            commands::get_query_log,
            commands::clear_query_log,
            commands::export_query_log,
            commands::open_console,
            commands::app_memory,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
