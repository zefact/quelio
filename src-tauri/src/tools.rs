use std::collections::{HashMap, HashSet};
use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;

use serde::{Deserialize, Serialize};
use tauri::AppHandle;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::process::{Child, Command};
use tokio::sync::Mutex;

use crate::models::DbType;

/// 外部ツール(mysqldump等)のパス設定。空文字は「自動検出」を意味する
#[derive(Debug, Default, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ToolSettings {
    #[serde(default)]
    pub mysqldump: String,
    #[serde(default)]
    pub mysql: String,
    #[serde(default)]
    pub pg_dump: String,
    #[serde(default)]
    pub psql: String,
}

/// 1ツールの検出結果
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ToolStatus {
    pub tool: String,
    pub path: Option<String>,
    pub version: Option<String>,
    /// 設定で指定されたパスか (falseなら自動検出)
    pub from_settings: bool,
}

fn settings_path(app: &AppHandle) -> Result<PathBuf, String> {
    crate::json_store::config_path(app, "tools.json")
}

pub fn load_settings(app: &AppHandle) -> Result<ToolSettings, String> {
    let path = settings_path(app)?;
    Ok(crate::json_store::read(&path, "設定")?.unwrap_or_default())
}

pub fn save_settings(app: &AppHandle, settings: &ToolSettings) -> Result<(), String> {
    let path = settings_path(app)?;
    let text = serde_json::to_string_pretty(settings)
        .map_err(|e| format!("設定のシリアライズに失敗: {e}"))?;
    crate::json_store::write(&path, &text, "設定")
}

/// パスが通っていない場所にも入りがちなので、決まった場所も見に行く。
///
/// macOS は Homebrew / MacPorts / Postgres.app、
/// Linux はディストリビューションの標準的な置き場所。
/// Windows は場所がバージョン付きフォルダなので、下の関数で組み立てる
const FIXED_DIRS: &[&str] = &[
    // macOS
    "/opt/homebrew/bin",
    "/opt/homebrew/opt/mysql-client/bin",
    "/opt/homebrew/opt/libpq/bin",
    "/usr/local/opt/mysql-client/bin",
    "/usr/local/opt/libpq/bin",
    "/usr/local/mysql/bin",
    "/opt/local/bin",
    "/Applications/Postgres.app/Contents/Versions/latest/bin",
    // Linux / 共通
    "/usr/local/bin",
    "/usr/bin",
    "/usr/local/pgsql/bin",
    "/opt/mysql/bin",
    "/snap/bin",
    // Session Manager プラグインの公式インストーラーの置き場所 (macOS / Linux)
    "/usr/local/sessionmanagerplugin/bin",
];

/// Windows: `Program Files` の下の、バージョンごとに分かれたフォルダの bin。
///
/// 例) `C:\Program Files\PostgreSQL\16\bin`,
///     `C:\Program Files\MySQL\MySQL Server 8.0\bin`,
///     `C:\Program Files\Amazon\AWSCLIV2`
///
/// 環境変数が無いOS (macOS / Linux) では空になるので、
/// プラットフォームで分けずに同じコードのままにしている
fn program_files_dirs() -> Vec<PathBuf> {
    let mut out = Vec::new();
    let roots = ["ProgramFiles", "ProgramFiles(x86)", "ProgramW6432"];
    for root in roots.iter().filter_map(std::env::var_os) {
        let root = PathBuf::from(root);
        for vendor in ["PostgreSQL", "MySQL"] {
            // 中のフォルダは名前が版によって変わるので、あるものを全部見る
            let Ok(entries) = std::fs::read_dir(root.join(vendor)) else {
                continue;
            };
            for e in entries.flatten() {
                out.push(e.path().join("bin"));
            }
        }
        out.push(root.join("MariaDB").join("bin"));
        // AWS CLI v2 と Session Manager プラグインの既定のインストール先 (SSM 用)
        let amazon = root.join("Amazon");
        out.push(amazon.join("AWSCLIV2"));
        out.push(amazon.join("SessionManagerPlugin").join("bin"));
    }
    out
}

/// 自動検出で探す場所を、見に行く順に並べて返す。
///
/// まず PATH (利用者が自分で通した場所が最優先)、
/// 次に決まった場所、最後に Windows のインストール先
fn search_dirs() -> Vec<PathBuf> {
    let mut dirs: Vec<PathBuf> = std::env::var_os("PATH")
        .map(|p| std::env::split_paths(&p).collect())
        .unwrap_or_default();
    dirs.extend(FIXED_DIRS.iter().map(PathBuf::from));
    dirs.extend(program_files_dirs());
    dirs
}

/// 子プロセスに渡す PATH (自動検出で探す場所をすべて足したもの)。
///
/// Dock や Finder から起動したアプリの PATH は `/usr/bin:/bin:…` だけになる。
/// aws は自分で `session-manager-plugin` を PATH から探して起動するので、
/// aws の場所をこちらで見つけるだけでは足りず、探す場所も渡す必要がある
pub fn child_path() -> Option<OsString> {
    join_dirs(search_dirs())
}

/// フォルダを重複なく並べて PATH の形にする (先にあるものを優先)
fn join_dirs(dirs: Vec<PathBuf>) -> Option<OsString> {
    let mut seen = HashSet::new();
    let dirs: Vec<PathBuf> = dirs
        .into_iter()
        // 区切り文字を含むフォルダは PATH に書けない (1つあると全体が失敗する)
        .filter(|d| std::env::join_paths([d]).is_ok())
        .filter(|d| seen.insert(d.clone()))
        .collect();
    std::env::join_paths(dirs).ok()
}

/// 設定パス優先でツールの実体を探す。
/// 接続経路のCLI (aws / cloud-sql-proxy) を探すのにも使う
pub fn find_tool(configured: &str, name: &str) -> (Option<PathBuf>, bool) {
    let c = configured.trim();
    if !c.is_empty() {
        let p = PathBuf::from(c);
        return (p.is_file().then_some(p), true);
    }
    for dir in search_dirs() {
        // Windowsは実行ファイルに .exe が付く
        for file in [name.to_string(), format!("{name}.exe")] {
            let p = Path::new(&dir).join(file);
            if p.is_file() {
                return (Some(p), false);
            }
        }
    }
    (None, false)
}

/// クライアントの系統を確かめる (聞けなければMySQLとして扱う)
async fn detect_flavor(path: &Path) -> MysqlFlavor {
    match tool_version(path).await {
        Some(v) => mysql_flavor(&v),
        None => MysqlFlavor::Mysql,
    }
}

async fn tool_version(path: &Path) -> Option<String> {
    let out = Command::new(path).arg("--version").output().await.ok()?;
    let text = String::from_utf8_lossy(&out.stdout);
    text.lines().next().map(|l| l.trim().to_string())
}

/// 4ツールすべての検出状況を返す (設定画面用)
pub async fn detect_tools(app: &AppHandle) -> Result<Vec<ToolStatus>, String> {
    let settings = load_settings(app)?;
    let mut out = Vec::new();
    for (name, configured) in [
        ("mysqldump", &settings.mysqldump),
        ("mysql", &settings.mysql),
        ("pg_dump", &settings.pg_dump),
        ("psql", &settings.psql),
    ] {
        let (path, from_settings) = find_tool(configured, name);
        let version = match &path {
            Some(p) => tool_version(p).await,
            None => None,
        };
        out.push(ToolStatus {
            tool: name.to_string(),
            path: path.map(|p| p.to_string_lossy().to_string()),
            version,
            from_settings,
        });
    }
    Ok(out)
}

/// ツールのパスを解決する (見つからなければ設定を促すエラー)
fn require_tool(app: &AppHandle, name: &str) -> Result<PathBuf, String> {
    let settings = load_settings(app)?;
    let configured = match name {
        "mysqldump" => &settings.mysqldump,
        "mysql" => &settings.mysql,
        "pg_dump" => &settings.pg_dump,
        "psql" => &settings.psql,
        _ => return Err(format!("不明なツール: {name}")),
    };
    let (path, _) = find_tool(configured, name);
    path.ok_or_else(|| {
        format!(
            concat!(
                "{name} が見つかりません。",
                "設定画面でパスを指定するか、インストールしてください\n",
                "macOS: brew install mysql-client libpq\n",
                "Linux: パッケージ管理から mysql-client / postgresql-client\n",
                "Windows: MySQL / PostgreSQL のインストーラ",
                " (Program Files の下は自動で探します)"
            ),
            name = name
        )
    })
}

// ---------- ジョブ管理 ----------

pub struct Job {
    pub kind: String,
    pub done: bool,
    pub error: Option<String>,
    /// 処理済みバイト数 (インポート時に更新。エクスポートは出力ファイルサイズを見る)
    pub bytes: Arc<AtomicU64>,
    pub total: Option<u64>,
    pub out_path: Option<PathBuf>,
    child: Option<Arc<Mutex<Child>>>,
    pub cancelled: bool,
    /**
     * Quelio自身が書き出し・流し込みをしているときの進み具合と止め方。
     *
     * 外部ツールのときは None (進み具合はファイルの大きさで見る)
     */
    pub native: Option<Arc<crate::dump::Progress>>,
}

/// ジョブID → 状態 (Tauriのmanaged state)。
/// 完了監視タスクから更新できるようArcで共有する
#[derive(Default, Clone)]
pub struct Jobs(pub Arc<Mutex<HashMap<String, Job>>>);

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct JobStatus {
    pub running: bool,
    pub error: Option<String>,
    pub bytes: u64,
    pub total: Option<u64>,
    pub out_path: Option<String>,
    pub cancelled: bool,
    /// 全体のどこまで進んだか (0〜1。分からなければ None)
    pub progress: Option<f64>,
    /// 今していること (例: 「m_item (3/12)」)
    pub stage: Option<String>,
    /// 終わったときの補足 (無視した命令など)
    pub notes: Vec<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StartedJob {
    pub job_id: String,
    pub out_path: Option<String>,
}

/// 接続エンドポイント情報 (sessions側で組み立てる)
pub struct Endpoint {
    pub db_type: DbType,
    pub host: String,
    pub port: u16,
    pub user: String,
    pub password: String,
    /// 読み取り専用の接続か (インポートを止めるために見る)
    pub read_only: bool,
    /// TLSの使い方。画面で選んだ設定を外部ツールにも同じように渡す
    /// (渡さないとツールの既定 = 証明書を検証しない接続に落ちる)
    pub tls: crate::db::TlsConfig,
    /// SQLコンソールに出す接続名
    pub label: String,
    /// SQLite: データベースファイルの場所 (ほかの接続では空)
    pub sqlite_path: String,
}

/// MySQL系クライアントの系統。TLSの指定方法が違う
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum MysqlFlavor {
    /// `--ssl-mode=…` を受け付ける (MySQL 5.6以降)
    Mysql,
    /// `--ssl-mode` が無い。`--ssl` と `--ssl-verify-server-cert` を使う
    Mariadb,
}

/// `--version` の出力から系統を見分ける
pub fn mysql_flavor(version_line: &str) -> MysqlFlavor {
    if version_line.to_lowercase().contains("mariadb") {
        MysqlFlavor::Mariadb
    } else {
        MysqlFlavor::Mysql
    }
}

/// mysqldump / mysql に渡すTLSの引数。
///
/// 「既定」のときは何も渡さない。利用者の my.cnf に書いた指定を
/// こちらで上書きしてしまわないようにするため
pub fn mysql_tls_args(flavor: MysqlFlavor, tls: &crate::db::TlsConfig) -> Vec<String> {
    use crate::db::SslMode;
    let mut out: Vec<String> = Vec::new();
    match (tls.effective_mode(), flavor) {
        (SslMode::Default, _) => return out,
        (SslMode::Disable, MysqlFlavor::Mysql) => out.push("--ssl-mode=DISABLED".into()),
        (SslMode::Disable, MysqlFlavor::Mariadb) => out.push("--skip-ssl".into()),
        (SslMode::Require, MysqlFlavor::Mysql) => out.push("--ssl-mode=REQUIRED".into()),
        (SslMode::VerifyCa, MysqlFlavor::Mysql) => out.push("--ssl-mode=VERIFY_CA".into()),
        (SslMode::VerifyFull, MysqlFlavor::Mysql) => {
            out.push("--ssl-mode=VERIFY_IDENTITY".into())
        }
        // MariaDBは段階指定が無い。TLSを必須にしたうえで、
        // CA証明書の指定と「ホスト名を確かめる」指定を足す
        (SslMode::Require | SslMode::VerifyCa | SslMode::VerifyFull, MysqlFlavor::Mariadb) => {
            out.push("--ssl".into());
        }
    }
    if tls.effective_mode() == SslMode::VerifyFull && flavor == MysqlFlavor::Mariadb {
        out.push("--ssl-verify-server-cert".into());
    }
    // 証明書のファイルはどちらの系統でも同じ書き方
    if tls.effective_mode() != SslMode::Disable {
        if let Some(ca) = &tls.ca {
            out.push(format!("--ssl-ca={ca}"));
        }
        if let (Some(cert), Some(key)) = (&tls.client_cert, &tls.client_key) {
            out.push(format!("--ssl-cert={cert}"));
            out.push(format!("--ssl-key={key}"));
        }
    }
    out
}

/// pg_dump / psql に渡すTLSの環境変数。
///
/// `-d` に接続文字列を渡す方法もあるが、DB名と紛れるので環境変数にする
/// (パスワードを PGPASSWORD で渡しているのと同じやり方)
/**
 * pg_dump / psql の `-d` に渡すDB名。
 *
 * libpq は `-d` の値に `=` が入っていたり `postgresql://` で始まったりすると、
 * それをDB名ではなく接続文字列として読み、`-h` / `-p` / `-U` より優先する。
 * `host=別のホスト dbname=x` という名前のDBを書き出すと、
 * パスワード (PGPASSWORD) を別のホストへ送ってしまいうる。
 * いつも `dbname='…'` の接続文字列にして、名前としてだけ読ませる
 */
fn pg_dbname_arg(database: &str) -> String {
    // 接続文字列の値の中では \ と ' をバックスラッシュで逃がす
    let escaped = database.replace('\\', "\\\\").replace('\'', "\\'");
    format!("dbname='{escaped}'")
}

pub fn pg_tls_env(tls: &crate::db::TlsConfig) -> Vec<(&'static str, String)> {
    use crate::db::SslMode;
    let mut out: Vec<(&'static str, String)> = Vec::new();
    let mode = match tls.effective_mode() {
        // 既定は libpq の設定 (PGSSLMODE等) をそのまま使う
        SslMode::Default => return out,
        SslMode::Disable => "disable",
        SslMode::Require => "require",
        SslMode::VerifyCa => "verify-ca",
        SslMode::VerifyFull => "verify-full",
    };
    out.push(("PGSSLMODE", mode.to_string()));
    if tls.effective_mode() == SslMode::Disable {
        return out;
    }
    if let Some(ca) = &tls.ca {
        out.push(("PGSSLROOTCERT", ca.clone()));
    }
    if let (Some(cert), Some(key)) = (&tls.client_cert, &tls.client_key) {
        out.push(("PGSSLCERT", cert.clone()));
        out.push(("PGSSLKEY", key.clone()));
    }
    out
}

/// エクスポート/インポートの共通スポーン処理。
/// 終了待ちのタスクを起動し、stderrの末尾をエラーとして記録する。
async fn spawn_watched(
    jobs: Jobs,
    job_id: String,
    mut child: Child,
    feeder: Option<tokio::task::JoinHandle<Result<(), String>>>,
    // 書き出しのとき: 終わったら .partial を本来の名前に置き換える先
    out_path: Option<PathBuf>,
) {
    let stderr = child.stderr.take();
    let child = Arc::new(Mutex::new(child));
    {
        let mut map = jobs.0.lock().await;
        if let Some(j) = map.get_mut(&job_id) {
            j.child = Some(child.clone());
        }
    }
    tokio::spawn(async move {
        // stderrを読み切る (パスワード警告などのノイズは後で除外)
        let mut err_text = String::new();
        if let Some(mut e) = stderr {
            let mut buf = Vec::new();
            let _ = e.read_to_end(&mut buf).await;
            err_text = String::from_utf8_lossy(&buf).to_string();
        }
        // stdin供給タスクの失敗も拾う
        let feed_err = match feeder {
            Some(h) => h.await.ok().and_then(|r| r.err()),
            None => None,
        };
        let status = child.lock().await.wait().await;

        let mut map = jobs.0.lock().await;
        if let Some(j) = map.get_mut(&job_id) {
            j.done = true;
            // 終わったプロセスのハンドルは持ち続けない
            j.child = None;
            if j.cancelled {
                j.error = Some("キャンセルされました".to_string());
                if let Some(p) = &out_path {
                    crate::dump::target::discard(p);
                }
                return;
            }
            let significant: Vec<&str> = err_text
                .lines()
                .filter(|l| {
                    let l = l.trim();
                    !l.is_empty() && !l.contains("Using a password") && !l.contains("[Warning]")
                })
                .collect();
            match status {
                Ok(s) if s.success() => {
                    if let Some(fe) = feed_err {
                        j.error = Some(fe);
                    }
                }
                Ok(s) => {
                    let detail = if significant.is_empty() {
                        format!("終了コード {}", s.code().unwrap_or(-1))
                    } else {
                        significant.join("\n")
                    };
                    j.error = Some(detail);
                }
                Err(e) => j.error = Some(format!("プロセスの実行に失敗: {e}")),
            }
            // 書き出しは、うまくいったときだけ本来の名前にする
            // (途中までのファイルを、完全なバックアップと取り違えないように消す)
            if let Some(p) = &out_path {
                if j.error.is_none() {
                    if let Err(e) = crate::dump::target::commit(p) {
                        j.error = Some(e);
                    }
                } else {
                    crate::dump::target::discard(p);
                }
            }
        }
    });
}

/// 終わったジョブを片付ける (新しいジョブを始めるときに呼ぶ)。
/// 実行中のジョブは残す。完了したジョブの結果は画面側が保持している
fn drop_finished(map: &mut HashMap<String, Job>) {
    let finished: Vec<String> = map
        .iter()
        .filter(|(_, j)| j.done)
        .map(|(id, _)| id.clone())
        .collect();
    for id in finished {
        map.remove(&id);
    }
}

fn new_job(kind: &str, total: Option<u64>, out_path: Option<PathBuf>) -> (String, Job) {
    let id = uuid::Uuid::new_v4().to_string();
    let job = Job {
        kind: kind.to_string(),
        done: false,
        error: None,
        bytes: Arc::new(AtomicU64::new(0)),
        total,
        out_path,
        child: None,
        cancelled: false,
        native: None,
    };
    (id, job)
}

/// Quelio自身で動かすジョブを登録する (終わったジョブはここで片付ける)
pub(crate) async fn register_native(
    jobs: &Jobs,
    kind: &str,
    total: Option<u64>,
    out_path: Option<PathBuf>,
    progress: Arc<crate::dump::Progress>,
) -> String {
    let (id, mut job) = new_job(kind, total, out_path);
    job.native = Some(progress);
    let mut map = jobs.0.lock().await;
    drop_finished(&mut map);
    map.insert(id.clone(), job);
    id
}

/// Quelio自身で動かしたジョブの終わりを記録する
pub(crate) async fn finish_native(jobs: &Jobs, job_id: &str, result: Result<(), String>) {
    let mut map = jobs.0.lock().await;
    if let Some(j) = map.get_mut(job_id) {
        j.done = true;
        j.error = match result {
            Ok(()) => None,
            Err(_) if j.cancelled => Some("キャンセルされました".to_string()),
            Err(e) => Some(e),
        };
    }
}

/// 選択テーブルをSQLファイルへエクスポートする
pub async fn start_export(
    app: &AppHandle,
    jobs: &Jobs,
    ep: Endpoint,
    database: String,
    tables: Vec<crate::models::ExportTable>,
    mode: String, // full | schema | data
    out_path: Option<String>,
) -> Result<StartedJob, String> {
    // 使えない接続は、空のファイルを残さないよう先に断る
    if matches!(ep.db_type, DbType::Valkey | DbType::Sqlite) {
        return Err("この接続ではSQLダンプの出力・実行は使えません".into());
    }
    // 画面で指定が無ければ、設定の「保存先フォルダ」に DB名_日時.sql で置く
    let out_path = crate::dump::target::resolve(app, &ep, &database, out_path.as_deref())?;
    // 途中は隣の .partial に書き、終わってから置き換える (古いバックアップを壊さない)
    // ダンプはDBの中身そのものなので、所有者だけが読める権限で作る
    let out_file = crate::outfile::create(&crate::dump::target::partial_path(&out_path))
        .map_err(|e| format!("出力ファイルを作成できません: {e}"))?;
    let mut cmd = match ep.db_type {
        DbType::Valkey | DbType::Sqlite => unreachable!(),
        DbType::Mysql => {
            let tool = require_tool(app, "mysqldump")?;
            // TLSの書き方が系統で違うので、先にどちらのクライアントか確かめる
            let flavor = detect_flavor(&tool).await;
            let mut c = Command::new(&tool);
            for a in mysql_tls_args(flavor, &ep.tls) {
                c.arg(a);
            }
            c.arg("-h")
                .arg(&ep.host)
                .arg("-P")
                .arg(ep.port.to_string())
                .arg("-u")
                .arg(&ep.user)
                .arg("--single-transaction")
                .arg("--no-tablespaces");
            match mode.as_str() {
                "schema" => {
                    c.arg("--no-data").arg("--triggers").arg("--routines");
                }
                "data" => {
                    c.arg("--no-create-info").arg("--skip-triggers");
                }
                _ => {
                    c.arg("--triggers").arg("--routines");
                }
            }
            // ここから先はオプションではなく名前として渡す
            // (`-` で始まるDB名・テーブル名をオプションと誤解させない)
            c.arg("--");
            c.arg(&database);
            for t in &tables {
                c.arg(&t.name);
            }
            c.env("MYSQL_PWD", &ep.password);
            c
        }
        DbType::Postgresql => {
            let tool = require_tool(app, "pg_dump")?;
            let mut c = Command::new(tool);
            for (k, v) in pg_tls_env(&ep.tls) {
                c.env(k, v);
            }
            c.arg("-h")
                .arg(&ep.host)
                .arg("-p")
                .arg(ep.port.to_string())
                .arg("-U")
                .arg(&ep.user)
                .arg("-d")
                .arg(pg_dbname_arg(&database))
                .arg("--no-password");
            match mode.as_str() {
                "schema" => {
                    c.arg("--schema-only");
                }
                "data" => {
                    c.arg("--data-only");
                }
                _ => {}
            }
            for t in &tables {
                // -t はワイルドカードのパターンなので、名前として扱わせる
                c.arg("-t")
                    .arg(crate::filename::pg_table_pattern(t.schema.as_deref(), &t.name));
            }
            c.env("PGPASSWORD", &ep.password);
            c
        }
    };

    let child = cmd
        .stdout(std::process::Stdio::from(out_file))
        .stderr(std::process::Stdio::piped())
        .stdin(std::process::Stdio::null())
        .kill_on_drop(true)
        .spawn()
        .map_err(|e| format!("プロセスを起動できません: {e}"))?;

    let (job_id, job) = new_job("export", None, Some(out_path.clone()));
    {
        let mut map = jobs.0.lock().await;
        drop_finished(&mut map);
        map.insert(job_id.clone(), job);
    }
    spawn_watched(jobs.clone(), job_id.clone(), child, None, Some(out_path.clone())).await;

    Ok(StartedJob {
        job_id,
        out_path: Some(out_path.to_string_lossy().to_string()),
    })
}

/// SQLファイルを実行(インポート)する
pub async fn start_import(
    app: &AppHandle,
    jobs: &Jobs,
    ep: Endpoint,
    database: String,
    file_path: String,
) -> Result<StartedJob, String> {
    // D&Dで受け取った一時ファイルなら、取り込みが終わった時点で消す
    // (ユーザーが自分で選んだファイルは消さない)
    let temp_file = crate::uploads::dir(app)
        .ok()
        .is_some_and(|d| crate::uploads::is_inside(&d, std::path::Path::new(&file_path)));
    // 途中で失敗したときも一時ファイルを残さないためのヘルパー
    let fail = |msg: String| -> String {
        if temp_file {
            let _ = std::fs::remove_file(&file_path);
        }
        msg
    };

    if ep.read_only {
        return Err(fail(
            "この接続は読み取り専用です。SQLファイルの取り込みはできません。".to_string(),
        ));
    }
    let total = std::fs::metadata(&file_path)
        .map_err(|e| fail(format!("ファイルを読み込めません: {e}")))?
        .len();

    if matches!(ep.db_type, DbType::Valkey | DbType::Sqlite) {
        return Err(fail(
            "この接続ではSQLダンプの出力・実行は使えません".to_string(),
        ));
    }
    /*
     * psql / mysql は、ファイルの中の `\!` などの命令を手元のPCで実行する。
     * 受け取ったダンプに仕込まれていても動かないよう、流す前に読んで確かめる
     * (大きなファイルでも画面が止まらないよう、別のスレッドで読む)
     */
    let flavor = if ep.db_type == DbType::Mysql {
        crate::dump::split::Flavor::Mysql
    } else {
        crate::dump::split::Flavor::Pg
    };
    let check_path = file_path.clone();
    tokio::task::spawn_blocking(move || crate::dump::client_guard::check_file(&check_path, flavor))
        .await
        .map_err(|e| fail(format!("ファイルを確かめられませんでした: {e}")))?
        .map_err(&fail)?;
    let mut cmd = match ep.db_type {
        DbType::Valkey | DbType::Sqlite => unreachable!(),
        DbType::Mysql => {
            let tool = require_tool(app, "mysql").map_err(&fail)?;
            let flavor = detect_flavor(&tool).await;
            let mut c = Command::new(&tool);
            for a in mysql_tls_args(flavor, &ep.tls) {
                c.arg(a);
            }
            c.arg("-h")
                .arg(&ep.host)
                .arg("-P")
                .arg(ep.port.to_string())
                .arg("-u")
                .arg(&ep.user)
                .arg("--")
                .arg(&database);
            c.env("MYSQL_PWD", &ep.password);
            c
        }
        DbType::Postgresql => {
            let tool = require_tool(app, "psql").map_err(&fail)?;
            let mut c = Command::new(tool);
            for (k, v) in pg_tls_env(&ep.tls) {
                c.env(k, v);
            }
            c.arg("-h")
                .arg(&ep.host)
                .arg("-p")
                .arg(ep.port.to_string())
                .arg("-U")
                .arg(&ep.user)
                .arg("-d")
                .arg(pg_dbname_arg(&database))
                .arg("--no-password")
                .arg("-v")
                .arg("ON_ERROR_STOP=1")
                .arg("-q");
            c.env("PGPASSWORD", &ep.password);
            c
        }
    };

    let mut child = cmd
        .stdin(std::process::Stdio::piped())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::piped())
        .kill_on_drop(true)
        .spawn()
        .map_err(|e| fail(format!("プロセスを起動できません: {e}")))?;

    let mut stdin = child
        .stdin
        .take()
        .ok_or_else(|| fail("標準入力を取得できません".to_string()))?;

    let (job_id, job) = new_job("import", Some(total), None);
    let bytes = job.bytes.clone();
    {
        let mut map = jobs.0.lock().await;
        drop_finished(&mut map);
        map.insert(job_id.clone(), job);
    }

    // ファイルをチャンクで流し込みつつ進捗を更新する
    let feeder = tokio::spawn(async move {
        let path = file_path.clone();
        let result = async move {
            let mut f = tokio::fs::File::open(&file_path)
                .await
                .map_err(|e| format!("ファイルを開けません: {e}"))?;
            let mut buf = vec![0u8; 256 * 1024];
            loop {
                let n = f
                    .read(&mut buf)
                    .await
                    .map_err(|e| format!("ファイルの読み込みに失敗: {e}"))?;
                if n == 0 {
                    break;
                }
                if stdin.write_all(&buf[..n]).await.is_err() {
                    // プロセス側が終了した (エラーはstderr側で報告される)
                    return Ok(());
                }
                bytes.fetch_add(n as u64, Ordering::Relaxed);
            }
            let _ = stdin.shutdown().await;
            Ok(())
        }
        .await;
        if temp_file {
            let _ = tokio::fs::remove_file(&path).await;
        }
        result
    });

    spawn_watched(jobs.clone(), job_id.clone(), child, Some(feeder), None).await;
    Ok(StartedJob {
        job_id,
        out_path: None,
    })
}

pub async fn job_status(jobs: &Jobs, job_id: &str) -> Result<JobStatus, String> {
    // 必要な値を写し取ってからロックを手放す
    // (ファイルサイズの取得は同期処理なので、ロックを持ったまま行わない)
    let (kind, done, error, counted, total, out_path, cancelled, native) = {
        let map = jobs.0.lock().await;
        let j = map.get(job_id).ok_or("ジョブが見つかりません")?;
        (
            j.kind.clone(),
            j.done,
            j.error.clone(),
            j.bytes.load(Ordering::Relaxed),
            j.total,
            j.out_path.clone(),
            j.cancelled,
            j.native.clone(),
        )
    };
    if let Some(p) = native {
        return Ok(JobStatus {
            running: !done,
            error,
            bytes: p.bytes(),
            total,
            out_path: out_path.as_ref().map(|p| p.to_string_lossy().to_string()),
            cancelled,
            progress: p.fraction(),
            stage: p.stage(),
            notes: p.notes(),
        });
    }
    let bytes = if kind == "export" {
        // 書いている途中は .partial のほう、終わったら本来の名前のほうを見る
        out_path
            .as_ref()
            .and_then(|p| {
                std::fs::metadata(crate::dump::target::partial_path(p))
                    .or_else(|_| std::fs::metadata(p))
                    .ok()
            })
            .map(|m| m.len())
            .unwrap_or(0)
    } else {
        counted
    };
    Ok(JobStatus {
        running: !done,
        error,
        bytes,
        total,
        out_path: out_path.as_ref().map(|p| p.to_string_lossy().to_string()),
        cancelled,
        progress: total.filter(|t| *t > 0).map(|t| (bytes as f64 / t as f64).min(1.0)),
        stage: None,
        notes: Vec::new(),
    })
}

pub async fn cancel_job(jobs: &Jobs, job_id: &str) -> Result<(), String> {
    let child = {
        let mut map = jobs.0.lock().await;
        let j = map.get_mut(job_id).ok_or("ジョブが見つかりません")?;
        if j.done {
            return Ok(());
        }
        j.cancelled = true;
        if let Some(p) = &j.native {
            p.stop();
        }
        j.child.clone()
    };
    if let Some(c) = child {
        let _ = c.lock().await.kill().await;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    #[test]
    fn pgのdb名は接続文字列として読ませない() {
        assert_eq!(super::pg_dbname_arg("app"), "dbname='app'");
        // 名前の中の = や URI は、名前の一部のまま
        assert_eq!(
            super::pg_dbname_arg("host=evil.example dbname=x"),
            "dbname='host=evil.example dbname=x'"
        );
        assert_eq!(
            super::pg_dbname_arg("postgresql://evil/x"),
            "dbname='postgresql://evil/x'"
        );
        // 引用符とバックスラッシュは逃がす (値の外へ出られない)
        assert_eq!(super::pg_dbname_arg(r"a'b\c"), r"dbname='a\'b\\c'");
    }

    use super::*;
    use crate::db::{SslMode, TlsConfig};

    #[test]
    fn 子プロセスのpathは元の順を優先し_重複を除く() {
        let dirs = ["/usr/bin", "/bin", "/opt/homebrew/bin", "/usr/bin"];
        let joined = join_dirs(dirs.iter().map(PathBuf::from).collect()).unwrap();
        let got: Vec<PathBuf> = std::env::split_paths(&joined).collect();
        assert_eq!(
            got,
            ["/usr/bin", "/bin", "/opt/homebrew/bin"].map(PathBuf::from)
        );
    }

    #[test]
    fn 子プロセスのpathには決まった場所も入る() {
        // aws が session-manager-plugin を見つけられるようにするため
        let joined = child_path().unwrap();
        let got: Vec<PathBuf> = std::env::split_paths(&joined).collect();
        for d in ["/opt/homebrew/bin", "/usr/local/bin"] {
            assert!(got.contains(&PathBuf::from(d)), "{d} が無い: {got:?}");
        }
    }

    fn tls(mode: SslMode) -> TlsConfig {
        TlsConfig {
            mode,
            ca: None,
            client_cert: None,
            client_key: None,
            via_tunnel: false,
        }
    }

    #[test]
    fn クライアントの系統を見分ける() {
        assert_eq!(
            mysql_flavor("mysqldump  Ver 8.0.36 for macos14 on arm64 (MySQL Community Server)"),
            MysqlFlavor::Mysql
        );
        assert_eq!(
            mysql_flavor("mysqldump from 11.4.2-MariaDB, client 10.19"),
            MysqlFlavor::Mariadb
        );
        // 読めない出力はMySQL扱い (今までと同じ動き)
        assert_eq!(mysql_flavor(""), MysqlFlavor::Mysql);
    }

    #[test]
    fn 既定では何も渡さない() {
        // 利用者の my.cnf / PGSSLMODE の指定を上書きしない
        assert!(mysql_tls_args(MysqlFlavor::Mysql, &tls(SslMode::Default)).is_empty());
        assert!(mysql_tls_args(MysqlFlavor::Mariadb, &tls(SslMode::Default)).is_empty());
        assert!(pg_tls_env(&tls(SslMode::Default)).is_empty());
    }

    #[test]
    fn mysqlのtls指定() {
        let a = |m| mysql_tls_args(MysqlFlavor::Mysql, &tls(m));
        assert_eq!(a(SslMode::Disable), ["--ssl-mode=DISABLED"]);
        assert_eq!(a(SslMode::Require), ["--ssl-mode=REQUIRED"]);
        assert_eq!(a(SslMode::VerifyCa), ["--ssl-mode=VERIFY_CA"]);
        assert_eq!(a(SslMode::VerifyFull), ["--ssl-mode=VERIFY_IDENTITY"]);
    }

    #[test]
    fn mariadbには別の書き方で渡す() {
        // MariaDBのクライアントには --ssl-mode が無い
        let a = |m| mysql_tls_args(MysqlFlavor::Mariadb, &tls(m));
        assert_eq!(a(SslMode::Disable), ["--skip-ssl"]);
        assert_eq!(a(SslMode::Require), ["--ssl"]);
        assert_eq!(a(SslMode::VerifyCa), ["--ssl"]);
        assert_eq!(a(SslMode::VerifyFull), ["--ssl", "--ssl-verify-server-cert"]);
        for args in [a(SslMode::Require), a(SslMode::VerifyFull)] {
            assert!(!args.iter().any(|x| x.starts_with("--ssl-mode")));
        }
    }

    #[test]
    fn 証明書のパスも渡す() {
        let mut t = tls(SslMode::VerifyFull);
        t.ca = Some("/etc/ca.pem".into());
        t.client_cert = Some("/etc/c.pem".into());
        t.client_key = Some("/etc/k.pem".into());
        let args = mysql_tls_args(MysqlFlavor::Mysql, &t);
        assert!(args.contains(&"--ssl-ca=/etc/ca.pem".to_string()));
        assert!(args.contains(&"--ssl-cert=/etc/c.pem".to_string()));
        assert!(args.contains(&"--ssl-key=/etc/k.pem".to_string()));

        let env = pg_tls_env(&t);
        assert!(env.contains(&("PGSSLMODE", "verify-full".to_string())));
        assert!(env.contains(&("PGSSLROOTCERT", "/etc/ca.pem".to_string())));
        assert!(env.contains(&("PGSSLCERT", "/etc/c.pem".to_string())));
        assert!(env.contains(&("PGSSLKEY", "/etc/k.pem".to_string())));
    }

    #[test]
    fn 片方だけのクライアント証明書は渡さない() {
        // アプリ本体は片方だけならエラーにする。ツールへは黙って落とす
        let mut t = tls(SslMode::Require);
        t.client_cert = Some("/etc/c.pem".into());
        let args = mysql_tls_args(MysqlFlavor::Mysql, &t);
        assert!(!args.iter().any(|x| x.starts_with("--ssl-cert")));
        assert!(!pg_tls_env(&t).iter().any(|(k, _)| *k == "PGSSLCERT"));
    }

    #[test]
    fn 使わない設定なら証明書は渡さない() {
        let mut t = tls(SslMode::Disable);
        t.ca = Some("/etc/ca.pem".into());
        assert_eq!(mysql_tls_args(MysqlFlavor::Mysql, &t), ["--ssl-mode=DISABLED"]);
        assert_eq!(pg_tls_env(&t), [("PGSSLMODE", "disable".to_string())]);
    }

    #[test]
    fn トンネル経由ではホスト名の検証まで求めない() {
        // 接続先が127.0.0.1になるため、アプリ本体と同じくCA検証までに落とす
        let mut t = tls(SslMode::VerifyFull);
        t.via_tunnel = true;
        assert_eq!(
            mysql_tls_args(MysqlFlavor::Mysql, &t),
            ["--ssl-mode=VERIFY_CA"]
        );
        assert_eq!(pg_tls_env(&t), [("PGSSLMODE", "verify-ca".to_string())]);
    }
}
