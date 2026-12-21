use serde::{Deserialize, Serialize};

/// 対象DBの種別
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum DbType {
    Mysql,
    Postgresql,
    /// SQLite (ファイルベース。databaseフィールドにファイルパスを入れる)
    Sqlite,
    Valkey,
}

/// 接続をAI (MCPクライアント) へ公開する範囲。
///
/// 既定は「公開しない」。設定ファイルを手で書き換えられたり、
/// 将来値が増えたりしても、読めない値は必ず「公開しない」へ倒す
/// (開ける側へ倒れると、気づかないうちにDBが見えてしまう)
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum AiAccess {
    /// AIからは存在ごと見えない
    #[default]
    None,
    /// 参照のみ (更新系のSQLはサーバー側で拒否する)
    Read,
    /// 更新も可。ただし読み取り以外は毎回Quelioの画面で人が許可する
    Write,
}

impl AiAccess {
    /// 設定ファイルの文字列から読む (読めない値は「公開しない」)
    pub fn parse(s: &str) -> Self {
        match s {
            "read" => AiAccess::Read,
            "write" => AiAccess::Write,
            _ => AiAccess::None,
        }
    }

    /// 設定ファイル・画面へ渡す文字列
    pub fn as_str(self) -> &'static str {
        match self {
            AiAccess::None => "none",
            AiAccess::Read => "read",
            AiAccess::Write => "write",
        }
    }

    /// AIから見えるか
    pub fn is_exposed(self) -> bool {
        self != AiAccess::None
    }
}

impl Serialize for AiAccess {
    fn serialize<S: serde::Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        s.serialize_str(self.as_str())
    }
}

impl<'de> Deserialize<'de> for AiAccess {
    fn deserialize<D: serde::Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        // 未知の値でエラーにせず「公開しない」に落とす。
        // ここでエラーにすると、接続先ファイル全体が読めなくなってしまう
        let v = serde_json::Value::deserialize(d)?;
        Ok(v.as_str().map(AiAccess::parse).unwrap_or_default())
    }
}

/// SSH踏み台(トンネル)設定
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SshConfig {
    pub enabled: bool,
    pub host: String,
    #[serde(default = "default_ssh_port")]
    pub port: u16,
    pub user: String,
    /// 秘密鍵ファイルのパス (例: ~/.ssh/id_ed25519)
    pub key_path: String,
    /// 鍵のパスフレーズ(任意)
    #[serde(default)]
    pub passphrase: Option<String>,
}

fn default_ssh_port() -> u16 {
    22
}

/// 保存する接続プロファイル
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConnectionProfile {
    /// UUID。新規作成時は空文字で送られ、保存時に採番する
    #[serde(default)]
    pub id: String,
    pub name: String,
    pub db_type: DbType,
    pub host: String,
    pub port: u16,
    pub user: String,
    #[serde(default)]
    pub password: String,
    /// 接続先データベース名(任意)
    #[serde(default)]
    pub database: Option<String>,
    /// TLSで接続する (Valkey用。AWS ElastiCache等のin-transit暗号化)
    #[serde(default)]
    pub tls: bool,
    /// MySQL / PostgreSQL のTLSの使い方。
    /// "disable" | "require" | "verify-ca" | "verify-full"。
    /// 未設定(None)はドライバの既定 (使えれば使う・検証なし)
    #[serde(default)]
    pub ssl_mode: Option<String>,
    /// サーバー証明書の検証に使うCA証明書 (PEM) のパス
    #[serde(default)]
    pub ca_cert_path: Option<String>,
    /// クライアント証明書 (PEM) のパス
    #[serde(default)]
    pub client_cert_path: Option<String>,
    /// クライアント証明書の秘密鍵 (PEM) のパス
    #[serde(default)]
    pub client_key_path: Option<String>,
    /// 読み取り専用で接続する (更新系の操作を全て拒否する)
    #[serde(default)]
    pub read_only: bool,
    /// SSHトンネル設定(任意)
    #[serde(default)]
    pub ssh: Option<SshConfig>,
    /// 外部CLI経由の接続設定 (AWS SSM / Cloud SQL Auth Proxy)。
    /// SSHトンネルとは同時に使わない (画面でどちらか一方を選ぶ)
    #[serde(default)]
    pub proxy: Option<ProxyConfig>,
    /// 所属フォルダのID (Noneならルート直下)
    #[serde(default)]
    pub folder_id: Option<String>,
    /// アイコン色 (#rrggbb。NoneならDB種別ごとの既定色)
    #[serde(default)]
    pub color: Option<String>,
    /// 環境 ("prod" | "staging" | "dev"。Noneなら未設定)。
    ///
    /// 見た目の色を決めるだけでなく、"prod" では
    /// 定義の変更 (ALTER・RENAME) の確認を設定で外せなくする
    #[serde(default)]
    pub env: Option<String>,
    /// この接続をAI (MCPクライアント) へ公開する範囲。
    ///
    /// 既定は「公開しない」。AI連携を入れても、
    /// ここを開けていない接続はAIから一切見えない
    #[serde(default)]
    pub ai_access: AiAccess,
    /// ホームの先頭に固定するか (よく使う接続)
    #[serde(default)]
    pub pinned: bool,
    /// 最後に接続した時刻 (ISO8601)。ホームの「最近つないだ接続」の並びに使う
    #[serde(default)]
    pub last_used_at: Option<String>,
    /// 保存されたパスワード・パスフレーズを復号できなかった
    /// (マスターキーが変わった等)。画面に注意を出すための実行時の目印で、
    /// 保存時は常にfalseで書き出す
    #[serde(default)]
    pub password_locked: bool,
    /// パスワードが保存済みで、画面へは渡していない (伏せてある) 状態。
    ///
    /// パスワードはバックエンドだけで使うので、一覧では空にして渡す。
    /// この目印が付いたまま戻ってきたものは「変更していない」とみなし、
    /// 保存済みの値をこちらで補う。保存時は常にfalseで書き出す
    #[serde(default)]
    pub password_saved: bool,
    /// SSHのパスフレーズについて、password_saved と同じもの
    #[serde(default)]
    pub passphrase_saved: bool,
}

/// 外部CLIを起動して行うポート転送の設定。
///
/// 踏み台へのSSHを禁じている環境向け。
/// AWS Systems Manager と Cloud SQL Auth Proxy に対応する
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProxyConfig {
    /// この経路を使うか
    #[serde(default)]
    pub enabled: bool,
    /// 経路の種類 ("ssm" | "cloudsql")
    #[serde(default)]
    pub kind: String,
    /// SSM: 接続先のインスタンスID (i-...)
    #[serde(default)]
    pub target: String,
    /// SSM: リージョン (空ならCLIの既定)
    #[serde(default)]
    pub region: String,
    /// SSM: 使うAWSプロファイル (空ならCLIの既定)
    #[serde(default)]
    pub profile: String,
    /// SSM: 繋ぐ前に MFA コードを聞く (MFA を通さないと拒否されるユーザー向け)。
    ///
    /// 切っていても、MFA のポリシーで拒否されたと分かればコードを聞く
    #[serde(default)]
    pub mfa: bool,
    /// SSM: MFA デバイスの ARN。空ならプロファイルの mfa_serial、
    /// それも無ければ自分の MFA デバイスの一覧から探す
    #[serde(default)]
    pub mfa_serial: String,
    /// Cloud SQL: インスタンス接続名 (プロジェクト:リージョン:インスタンス)
    #[serde(default)]
    pub instance: String,
    /// Cloud SQL: サービスアカウントキー (JSON) のパス。空なら既定の認証を使う
    #[serde(default)]
    pub credentials_path: String,
    /// Cloud SQL: IAM認証を使う
    #[serde(default)]
    pub auto_iam: bool,
    /// 使う実行ファイルのパス。空ならPATHと決まった場所から探す
    #[serde(default)]
    pub command_path: String,
}

/// 接続先を整理するフォルダ
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderInfo {
    pub id: String,
    pub name: String,
    /// 折りたたみ状態
    #[serde(default)]
    pub collapsed: bool,
    /// アイコン色 (#rrggbb。Noneなら既定のアンバー)
    #[serde(default)]
    pub color: Option<String>,
    /// 親フォルダのID (Noneなら一番上の階層)。
    /// フォルダは2階層までなので、親になれるのは一番上の階層のフォルダだけ
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub parent_id: Option<String>,
}

/// 保存される接続先一式 (フォルダ + 接続。配列順 = 表示順)
#[derive(Debug, Default, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConnectionStore {
    #[serde(default)]
    pub folders: Vec<FolderInfo>,
    #[serde(default)]
    pub connections: Vec<ConnectionProfile>,
    /// ルート階層の表示順 (フォルダIDとフォルダ未所属の接続IDが混在)。
    /// 空の場合は従来どおり「フォルダ → 接続」の順で表示する
    #[serde(default)]
    pub root_order: Vec<String>,
}

/// 並べ替え・フォルダ移動の保存用エントリ
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LayoutEntry {
    pub id: String,
    #[serde(default)]
    pub folder_id: Option<String>,
}

/// 接続確立時に返す情報
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConnectInfo {
    /// サーバー上のデータベース一覧
    pub databases: Vec<String>,
    /// 現在接続中のデータベース(あれば)
    pub current_db: Option<String>,
    /// サーバー情報 (バージョン・文字コード・照合順序など。ラベルと値の組)
    #[serde(default)]
    pub server_info: Vec<(String, String)>,
}

/// テーブル一覧の1件
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TableInfo {
    /// スキーマ名 (PostgreSQLのみ。MySQLはNone)
    pub schema: Option<String>,
    pub name: String,
    /// BASE TABLE / VIEW など
    pub table_type: String,
    /// 概算行数 (取得できない場合はNone)
    pub row_estimate: Option<i64>,
    /// テーブルコメント (無い・扱えないDBはNone)。
    /// 日本語名 (論理名) の取り出しに使う
    #[serde(default)]
    pub comment: Option<String>,
    /// PostgreSQL: このテーブル自身の分け方 (`RANGE (at)` など)。
    /// 分かれていなければ None
    #[serde(default)]
    pub partition_by: Option<String>,
    /// PostgreSQL: パーティションの子なら、親テーブル名と範囲の指定。
    /// (`"public"."sales"`, `FOR VALUES FROM (…) TO (…)`)
    #[serde(default)]
    pub partition_of: Option<(String, String)>,
}

/// カラム定義の1件
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ColumnInfo {
    pub name: String,
    /// 型 (例: varchar(100), int unsigned)
    pub col_type: String,
    pub nullable: bool,
    /// PRI / UNI / MUL など
    pub key: Option<String>,
    pub default: Option<String>,
    /// auto_increment / on update CURRENT_TIMESTAMP など
    pub extra: Option<String>,
    pub collation: Option<String>,
    pub comment: Option<String>,
}

/// インデックスの1件
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct IndexInfo {
    pub name: String,
    pub unique: bool,
    /// 対象カラム (PostgreSQLは定義式)
    pub columns: String,
    /// MySQLの接頭辞インデックスの長さ (columns の並びと対応。無ければNone)。
    /// columns 側は編集にそのまま使うため、長さはここへ分けて持つ
    #[serde(default)]
    pub sub_parts: Vec<Option<i64>>,
    pub index_type: Option<String>,
    pub cardinality: Option<i64>,
    /// 主キーやUNIQUE制約に紐づくインデックスか。
    /// これらはCREATE/DROP INDEXで作り直せないので画面から変更させない
    pub constrained: bool,
}

/// 外部キーの1件 (ER図のリレーション用)
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FkInfo {
    pub table: String,
    pub column: String,
    pub ref_table: String,
    pub ref_column: String,
}

/// テーブルに付いている外部キー1件 (定義の表示・編集用)
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ForeignKeyInfo {
    /// 制約名
    pub name: String,
    /// このテーブル側のカラム (複合キーは複数)
    pub columns: Vec<String>,
    /// 参照先のスキーマ (MySQL/SQLiteは空)
    pub ref_schema: String,
    pub ref_table: String,
    pub ref_columns: Vec<String>,
    /// ON DELETE の動作 (指定が無ければ空)
    pub on_delete: String,
    /// ON UPDATE の動作 (指定が無ければ空)
    pub on_update: String,
}

/// テーブル構造の詳細
#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TableDetail {
    pub columns: Vec<ColumnInfo>,
    pub indexes: Vec<IndexInfo>,
    /// このテーブルから出ている外部キー
    pub foreign_keys: Vec<ForeignKeyInfo>,
    /// テーブル情報 (ラベル, 値) の組
    pub info: Vec<(String, String)>,
}

/// SQL実行の結果
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QueryResult {
    pub columns: Vec<String>,
    /// 列の型名 (`columns` と同じ並び)。
    ///
    /// 画面では使っていないが、AI連携では「この列は日付か文字列か」で
    /// 次に書くSQLが変わるので返している
    pub column_types: Vec<String>,
    /// セル値 (Noneは NULL)
    pub rows: Vec<Vec<Option<String>>>,
    /// 長すぎて切り詰めたセルの位置。
    ///
    /// 値そのものにも「… (全N文字)」を付けたままにしてあるが、
    /// 画面側がその文言を読み戻して判定すると、文言を変えただけで壊れる。
    /// 位置と長さはここから取る
    pub clipped: Vec<crate::query::ClippedCell>,
    /// このページの先頭行のオフセット
    pub offset: usize,
    /// 次のページが存在するか
    pub has_more: bool,
    /// ページング可能なクエリだったか (LIMIT自動付与できたか)
    pub pageable: bool,
    /// サーバーサイドソート中のカラム名
    pub order_by: Option<String>,
    /// サーバーサイドソートの方向 (asc / desc)
    pub order_dir: Option<String>,
    /// 更新系クエリの影響行数
    pub rows_affected: Option<u64>,
    pub elapsed_ms: u64,
}

/// スキーマスナップショットの1テーブル分
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SchemaEntry {
    pub table: TableInfo,
    pub detail: TableDetail,
}

/// 開いているセッションの概要 (差分ビューアの選択肢用)
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionSummary {
    pub session_id: String,
    /// 接続プロファイルのID (ER図の保存キーなど、再起動をまたぐ紐付けに使う)
    pub profile_id: String,
    pub name: String,
    pub db_type: DbType,
    pub databases: Vec<String>,
    pub current_db: Option<String>,
}

/// 1文ぶんの実行結果
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StatementResult {
    /// 実行した文 (タブ表示用)
    pub sql: String,
    pub result: QueryResult,
}

/// 複数文実行の全体結果。エラー時も途中までの結果を返す
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RunOutput {
    pub statements: Vec<StatementResult>,
    /// 途中でエラーになった場合のメッセージ
    pub error: Option<String>,
    /// エラーになった文のインデックス (0始まり)
    pub failed_index: Option<usize>,
}

/// SQL実行結果のCSV出力結果
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CsvExportResult {
    /// 保存したファイルのフルパス (キャンセル時は空)
    pub path: String,
    /// 書き出した行数 (ヘッダ行は含まない)
    pub rows: usize,
    /// 途中でキャンセルされたか (この場合ファイルは残さない)
    pub cancelled: bool,
}

/// 接続テストの結果
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TestResult {
    pub success: bool,
    pub message: String,
    pub server_version: Option<String>,
    pub elapsed_ms: u64,
}

/// エクスポート対象のテーブル (PostgreSQLはスキーマで修飾する)。
/// 名前を文字列で連結せずに持つことで、外部コマンドへ渡すときに
/// スキーマとテーブルを取り違えたり、区切りの `.` を誤解釈したりしない
#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportTable {
    #[serde(default)]
    pub schema: Option<String>,
    pub name: String,
}

impl ConnectionStore {
    /**
     * フォルダの親子を2階層に収める。
     *
     * 親が見つからない・親自身がどこかの中にある・自分自身を指している
     * (取り込んだファイルや、古い版との行き来で起こりうる) ものは、一番上の階層へ出す。
     * 一番上の階層のフォルダはそれ以上動かないので、1回見るだけで収まる
     */
    pub fn normalize_folders(&mut self) {
        let top: std::collections::HashSet<String> = self
            .folders
            .iter()
            .filter(|f| f.parent_id.is_none())
            .map(|f| f.id.clone())
            .collect();
        for f in &mut self.folders {
            let valid = f
                .parent_id
                .as_ref()
                .is_some_and(|p| *p != f.id && top.contains(p));
            if !valid {
                f.parent_id = None;
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn folder(id: &str, parent: Option<&str>) -> FolderInfo {
        FolderInfo {
            id: id.into(),
            name: id.into(),
            collapsed: false,
            color: None,
            parent_id: parent.map(String::from),
        }
    }

    fn parents(store: &ConnectionStore) -> Vec<Option<&str>> {
        store.folders.iter().map(|f| f.parent_id.as_deref()).collect()
    }

    #[test]
    fn フォルダの親子は2階層に収める() {
        let mut store = ConnectionStore {
            folders: vec![
                folder("a", None),
                folder("b", Some("a")),
                // 3階層目になるものは一番上へ
                folder("c", Some("b")),
                // 親が無い・自分自身を指す
                folder("d", Some("zzz")),
                folder("e", Some("e")),
            ],
            ..Default::default()
        };
        store.normalize_folders();
        assert_eq!(parents(&store), vec![None, Some("a"), None, None, None]);
    }

    #[test]
    fn 親を持たない古い保存ファイルも読める() {
        let store: ConnectionStore =
            serde_json::from_str(r#"{"folders":[{"id":"a","name":"A","collapsed":true}]}"#)
                .unwrap();
        assert_eq!(store.folders[0].parent_id, None);
        // 親が無ければ保存ファイルにも書かない (古い版で開いても困らない)
        let text = serde_json::to_string(&store.folders[0]).unwrap();
        assert!(!text.contains("parentId"), "{text}");
    }
}
