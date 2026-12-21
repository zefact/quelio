use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};

/// アプリ全般の設定 (設定画面の「一般」タブ)
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSettings {
    /// カラムコメントを「論理名＋補足」に分解する際の区切り文字
    #[serde(default = "default_comment_delimiter")]
    pub comment_delimiter: String,
    /// テーブル構造ビューのコメント表示 ("comment" = そのまま / "split" = 論理名＋補足)
    #[serde(default = "default_structure_comment_mode")]
    pub structure_comment_mode: String,
    /// SQL結果・データタブのヘッダに出す名前
    /// ("name" = 英語名 / "logical" = 日本語名 / "both" = 両方)
    #[serde(default = "default_header_label_mode")]
    pub header_label_mode: String,
    /// SQL結果に行番号を表示するか
    #[serde(default = "default_true")]
    pub show_row_numbers: bool,
    /// SQL実行のタイムアウト (秒)。0で無制限
    #[serde(default = "default_query_timeout_secs")]
    pub query_timeout_secs: u64,
    /// 各種ファイル (キャプチャ・CSV・SQLダンプ等) の書き出し先フォルダ。
    /// 空文字ならOSのダウンロードフォルダを使う
    #[serde(default)]
    pub download_dir: String,
    /// 書き出し先フォルダの決め方。
    /// "last" = 保存ダイアログなどで最後に選んだフォルダを書き出し先にする /
    /// "fixed" = 書き出し先フォルダを変えない。
    ///
    /// 空文字は「まだ選んでいない」(この項目が無い古い設定)。
    /// そのときの扱いは画面側 (exportDir.ts) で決める
    /// (フォルダを決めてあった人は "fixed"、それ以外は "last")
    #[serde(default)]
    pub export_dir_mode: String,
    /// SQLエディタの入力補完を使うか
    #[serde(default = "default_true")]
    pub autocomplete_enabled: bool,
    /// 入力補完が自動で開くまでの待ち時間 (ミリ秒)。0なら自動では開かない
    #[serde(default = "default_autocomplete_delay_ms")]
    pub autocomplete_delay_ms: u64,
    /// ALTER・RENAME (定義の変更) も実行前に確認するか。
    ///
    /// マイグレーションSQLを流す使い方では毎回止まってしまうため、外せるようにする。
    /// DROP・TRUNCATE や WHERE の無い UPDATE / DELETE は、
    /// 戻せない・影響範囲が読めないので、この設定に関わらず常に確認する
    #[serde(default = "default_true")]
    pub confirm_alter: bool,
    /// 起動時に前回の書きかけSQL (SQLシートと名前) を復元するか。
    ///
    /// 既定は復元しない。接続タブは設定に関わらず毎回まっさらから始める
    /// (前回の接続先が入ったまま立ち上がると、意図しない環境へ繋いでしまうため)
    #[serde(default)]
    pub restore_sheets: bool,
    /// 画面下の状態バーにアプリ全体のメモリ使用量を出すか。
    ///
    /// 既定は出さない。出している間は数秒おきにOSのプロセス一覧を数えるため、
    /// わずかとはいえ常に負担がかかる。必要なときだけ入れてもらう
    #[serde(default)]
    pub show_memory: bool,
    /// SQLエディタの「整形」ボタンの書式
    #[serde(default)]
    pub sql_format: SqlFormatSettings,
    /// SQLエディタの実行ボタンが流す範囲
    /// ("here" = 選択かカーソルのある文 / "all" = 書いてあるSQL全部)。
    ///
    /// 実行ボタンの ▾ で選んだものを、全タブ共通で覚えておく
    #[serde(default = "default_run_scope")]
    pub run_scope: String,
    /// AI連携 (MCPサーバー) を動かすか。
    ///
    /// 既定は動かさない。入れても、公開する設定にした接続だけが見える
    #[serde(default)]
    pub mcp_enabled: bool,
    /// AI連携の待受ポート (127.0.0.1 のみ)
    #[serde(default = "default_mcp_port")]
    pub mcp_port: u16,
}

/// SQLの整形の書き方。
///
/// 値は画面側 (sql-formatter) がそのまま使う文字列なので、
/// ここでは中身を判定せず、読めない値は既定へ戻すだけにしている
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SqlFormatSettings {
    /// カンマの位置 ("leading" = 次の行の先頭 / "trailing" = その行の末尾)
    #[serde(default = "default_comma_style")]
    pub comma_style: String,
    /// キーワードの大文字小文字 ("upper" / "lower" / "preserve")
    #[serde(default = "default_upper")]
    pub keyword_case: String,
    /// 字下げの1段ぶん ("2" / "4" / "tab")
    #[serde(default = "default_indent")]
    pub indent: String,
    /// AND・OR の位置 ("before" = 行の先頭 / "after" = 行の末尾)
    #[serde(default = "default_before")]
    pub logical_newline: String,
    /// 字下げのスタイル ("standard" / "tabularLeft" / "tabularRight")
    #[serde(default = "default_indent_style")]
    pub indent_style: String,
    /// JOIN の ON の置き方 ("same" = JOINと同じ行 / "newline" = 次の行)
    #[serde(default = "default_on_clause")]
    pub on_clause: String,
}

fn default_comma_style() -> String {
    "leading".to_string()
}

fn default_upper() -> String {
    "upper".to_string()
}

fn default_indent() -> String {
    "2".to_string()
}

fn default_before() -> String {
    "before".to_string()
}

fn default_indent_style() -> String {
    "standard".to_string()
}

fn default_on_clause() -> String {
    "newline".to_string()
}

impl Default for SqlFormatSettings {
    fn default() -> Self {
        Self {
            comma_style: default_comma_style(),
            keyword_case: default_upper(),
            indent: default_indent(),
            logical_newline: default_before(),
            indent_style: default_indent_style(),
            on_clause: default_on_clause(),
        }
    }
}

fn default_autocomplete_delay_ms() -> u64 {
    100
}

fn default_query_timeout_secs() -> u64 {
    crate::query::DEFAULT_QUERY_TIMEOUT_SECS
}

fn default_true() -> bool {
    true
}

fn default_comment_delimiter() -> String {
    "（".to_string()
}

fn default_structure_comment_mode() -> String {
    "comment".to_string()
}

fn default_header_label_mode() -> String {
    "name".to_string()
}

fn default_run_scope() -> String {
    "here".to_string()
}

/// AI連携の既定ポート。
/// 他のアプリと重なりにくい、登録の無い範囲から選んである
fn default_mcp_port() -> u16 {
    41777
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            comment_delimiter: default_comment_delimiter(),
            structure_comment_mode: default_structure_comment_mode(),
            header_label_mode: default_header_label_mode(),
            show_row_numbers: true,
            query_timeout_secs: default_query_timeout_secs(),
            download_dir: String::new(),
            export_dir_mode: String::new(),
            autocomplete_enabled: true,
            autocomplete_delay_ms: default_autocomplete_delay_ms(),
            confirm_alter: true,
            restore_sheets: false,
            show_memory: false,
            sql_format: SqlFormatSettings::default(),
            run_scope: default_run_scope(),
            mcp_enabled: false,
            mcp_port: default_mcp_port(),
        }
    }
}

/// 各種ファイルの保存先フォルダを返す。
/// 設定があればそのフォルダ (無ければ作成)、空ならOSのダウンロードフォルダ
pub fn download_dir(app: &AppHandle) -> Result<std::path::PathBuf, String> {
    let settings = load(app)?;
    let dir = settings.download_dir.trim();
    if !dir.is_empty() {
        let p = std::path::PathBuf::from(dir);
        std::fs::create_dir_all(&p)
            .map_err(|e| format!("保存先フォルダを作成できません ({}): {e}", p.display()))?;
        return Ok(p);
    }
    app.path()
        .download_dir()
        .or_else(|_| app.path().home_dir())
        .map_err(|e| format!("保存先フォルダを取得できません: {e}"))
}

fn settings_path(app: &AppHandle) -> Result<std::path::PathBuf, String> {
    crate::json_store::config_path(app, "app_settings.json")
}

pub fn load(app: &AppHandle) -> Result<AppSettings, String> {
    let path = settings_path(app)?;
    Ok(crate::json_store::read(&path, "設定")?.unwrap_or_default())
}

pub fn save(app: &AppHandle, settings: &AppSettings) -> Result<(), String> {
    // AI連携のポートは、待受を開くときにも見ているが、保存の時点でも弾く。
    // 片方だけの確認は、将来どちらかが外れたときに静かに穴になる
    crate::mcp::check_port(settings.mcp_port)?;
    let path = settings_path(app)?;
    let text = serde_json::to_string_pretty(settings)
        .map_err(|e| format!("設定のシリアライズに失敗: {e}"))?;
    crate::json_store::write(&path, &text, "設定")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn メモリ表示の既定は出さない() {
        assert!(!AppSettings::default().show_memory);
    }

    #[test]
    fn ai連携の既定は動かさない() {
        let s = AppSettings::default();
        assert!(!s.mcp_enabled);
        assert_eq!(s.mcp_port, 41777);
    }

    #[test]
    fn ai連携の項目が無い古い設定ファイルを読むと動かさないになる() {
        let json = r#"{"commentDelimiter":"（","showRowNumbers":true}"#;
        let s: AppSettings = serde_json::from_str(json).expect("読めること");
        assert!(!s.mcp_enabled);
        assert_eq!(s.mcp_port, 41777);
    }

    #[test]
    fn 実行範囲が無い古い設定ファイルを読むと部分実行になる() {
        assert_eq!(AppSettings::default().run_scope, "here");
        let json = r#"{"commentDelimiter":"（","showRowNumbers":true}"#;
        let s: AppSettings = serde_json::from_str(json).expect("読めること");
        assert_eq!(s.run_scope, "here");
    }

    #[test]
    fn ヘッダに出す名前の既定は英語名() {
        assert_eq!(AppSettings::default().header_label_mode, "name");
    }

    #[test]
    fn ヘッダに出す名前が無い古い設定ファイルを読むと英語名になる() {
        let json = r#"{"commentDelimiter":"（","showRowNumbers":true}"#;
        let s: AppSettings = serde_json::from_str(json).expect("読めること");
        assert_eq!(s.header_label_mode, "name");
    }

    #[test]
    fn この項目が無い古い設定ファイルを読むと出さないになる() {
        // 0.8.2 より前に書かれた設定ファイル (show_memory が無い)
        let json = r#"{"commentDelimiter":"（","showRowNumbers":true}"#;
        let s: AppSettings = serde_json::from_str(json).expect("読めること");
        assert!(!s.show_memory);
        // ほかの項目が既定へ落ちていないことも見ておく
        assert!(s.show_row_numbers);
        assert_eq!(s.query_timeout_secs, 300);
    }

    #[test]
    fn 書き出し先の決め方が無い古い設定ファイルを読むと空になりフォルダは残る() {
        let json = r#"{"commentDelimiter":"（","downloadDir":"/tmp/out"}"#;
        let s: AppSettings = serde_json::from_str(json).expect("読めること");
        assert_eq!(s.export_dir_mode, "");
        assert_eq!(s.download_dir, "/tmp/out");
    }

    #[test]
    fn 書き出し先の決め方は保存して読み直しても残る() {
        let s = AppSettings {
            export_dir_mode: "fixed".into(),
            ..Default::default()
        };
        let text = serde_json::to_string(&s).expect("書けること");
        assert!(text.contains("\"exportDirMode\":\"fixed\""));
        let back: AppSettings = serde_json::from_str(&text).expect("読めること");
        assert_eq!(back.export_dir_mode, "fixed");
    }

    #[test]
    fn 出す設定は保存して読み直しても残る() {
        let s = AppSettings {
            show_memory: true,
            ..Default::default()
        };
        let text = serde_json::to_string(&s).expect("書けること");
        let back: AppSettings = serde_json::from_str(&text).expect("読めること");
        assert!(back.show_memory);
    }
}
