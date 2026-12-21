import { call } from "./commands";
import type {
  AppMemory,
  AppSettings,
  CellValue,
  CharsetInfo,
  ConnectionsExported,
  ConnectionsFileInfo,
  DatabaseOwners,
  ColumnChange,
  ConfigFile,
  ConnectInfo,
  ConnectionProfile,
  ConnectionStore,
  CsvCellPatch,
  CsvColumnFilter,
  CsvDiffOptions,
  CsvDiffOverview,
  CsvDiffPage,
  CsvExportResult,
  CsvFilterValues,
  CsvFindOptions,
  CsvFindResult,
  CsvFixedLayout,
  CsvFixedSpec,
  CsvFormatPatch,
  CsvFromQuery,
  CsvInfo,
  CsvLayoutFileEntry,
  CsvLayoutImported,
  CsvLayoutNode,
  CsvNameNode,
  CsvMatch,
  CsvOptions,
  CsvPage,
  CsvPasteResult,
  CsvPos,
  CsvPreview,
  CsvRect,
  CsvReplaceOne,
  CsvSort,
  CsvSummary,
  DangerousStatement,
  DbGrant,
  DbPrivilegeChoices,
  DbType,
  DbUserChange,
  DbUsersInfo,
  ErDiagramData,
  ErFileEntry,
  ErImported,
  ExportedLog,
  DumpEngine,
  ExportMode,
  ExportTable,
  FkInfo,
  FolderInfo,
  ForeignKeyChange,
  ImportCounts,
  RestorePreview,
  ImportMode,
  ImportResult,
  IndexChange,
  JobProgress,
  JobStatus,
  KvChange,
  KvCountResult,
  KvDeleteResult,
  KvKeyDetail,
  KvRunOutput,
  KvScanResult,
  KvSearchOptions,
  KvSearchResult,
  LayoutEntry,
  LogFormat,
  McpPendingApproval,
  McpStatus,
  NewTableSpec,
  ObjectSearchResult,
  ProcessAction,
  ProcessInfo,
  QueryLogEntry,
  RoutineInfo,
  RowCell,
  RowChange,
  RunOutput,
  SavedSqlImported,
  SavedSqlStore,
  SavedSqlSummary,
  SchemaEntry,
  SchemaTable,
  SessionSummary,
  ShapeReport,
  SqlHistoryEntry,
  StartedJob,
  TableDetail,
  TableInfo,
  TestDataColumn,
  TestDataResult,
  TestDataSpec,
  TestResult,
  ToolSettings,
  ToolStatus,
  TxnStatus,
} from "./types";
import type { ParamValue } from "./sqlParams";
import type { ExportFormat } from "./exportFormat";
import type { XlsxErSheet } from "./er/xlsxModel";

export function listConnections(): Promise<ConnectionStore> {
  return call("list_connections");
}

/**
 * SSH踏み台のホスト鍵を信頼して記録する (初回接続・鍵が変わったときの確認から呼ぶ)。
 * 記録しておくと、次からは鍵が変わったときだけ確認が出る。
 *
 * `replacing` は、鍵が変わったときに確認で見せた記録済みの値 (初回は null)。
 * 確認している間に記録が変わっていたら、上書きせずにエラーになる
 */
export function trustSshHost(
  host: string,
  port: number,
  fingerprint: string,
  replacing: string | null,
): Promise<void> {
  return call("trust_ssh_host", { host, port, fingerprint, replacing });
}

/**
 * AWS の MFA コードで一時的な認証情報を取る (MFA コードの入力ダイアログから呼ぶ)。
 *
 * `profile` は、接続のエラーに入っていた AWS プロファイルの名前。
 * 取れたら、同じプロファイルの SSM 接続は期限 (既定で12時間) までそれを使う
 */
export function awsMfaLogin(profile: string, code: string): Promise<void> {
  return call("aws_mfa_login", { profile, code });
}

/**
 * 保存済みのパスワード (または SSH のパスフレーズ) を1つだけ取り出す。
 *
 * 一覧では伏せたまま受け取っているので、画面で「表示」を押して確認したときだけ呼ぶ
 */
export function revealSavedSecret(
  id: string,
  kind: "password" | "passphrase",
): Promise<string> {
  return call("reveal_saved_secret", { id, kind });
}

/** フォルダを作る。parentId を渡すとそのフォルダの中に作る (一番上のフォルダのみ) */
export function createFolder(
  name: string,
  parentId?: string,
): Promise<FolderInfo> {
  return call("create_folder", { name, parentId: parentId ?? null });
}

export function deleteFolder(id: string): Promise<void> {
  return call("delete_folder", { id });
}

export function updateLayout(
  folders: FolderInfo[],
  order: LayoutEntry[],
  rootOrder?: string[],
): Promise<void> {
  return call("update_layout", { folders, order, rootOrder });
}

export function saveConnection(
  profile: ConnectionProfile,
): Promise<ConnectionProfile> {
  return call("save_connection", { profile });
}

export function deleteConnection(id: string): Promise<void> {
  return call("delete_connection", { id });
}

export function testConnection(
  profile: ConnectionProfile,
): Promise<TestResult> {
  return call("test_connection", { profile });
}

export function connectSession(
  sessionId: string,
  profile: ConnectionProfile,
): Promise<ConnectInfo> {
  return call("connect_session", { sessionId, profile });
}

export function listTables(
  sessionId: string,
  database: string,
): Promise<TableInfo[]> {
  return call("list_tables", { sessionId, database });
}

export function tableDetail(
  sessionId: string,
  database: string,
  schema: string | undefined,
  table: string,
): Promise<TableDetail> {
  return call("table_detail", { sessionId, database, schema, table });
}

/**
 * 実行せずに、値を入れた後のSQLを返す (パラメータ入力画面のプレビュー用)。
 * 実行時と同じ処理を使うので、見えている内容と実際に走る内容がずれない
 */
export function previewSql(
  sessionId: string,
  sql: string,
  dbType: DbType,
  params: Record<string, ParamValue>,
): Promise<string> {
  return call("preview_sql", { sessionId, sql, dbType, params });
}

/** 文字コード・照合順序の一覧 (データベース作成の選択肢) */
export function listCharsets(sessionId: string): Promise<CharsetInfo[]> {
  return call("list_charsets", { sessionId });
}

/** 実行せずに、データベースを作るSQLを返す (確認ダイアログに出す) */
export function previewCreateDatabase(
  dbType: DbType,
  name: string,
  encoding?: string,
  collation?: string,
  owner?: string,
): Promise<string> {
  return call("preview_create_database", {
    dbType,
    name,
    encoding: encoding ?? null,
    collation: collation ?? null,
    owner: owner ?? null,
  });
}

/** 実行せずに、データベースの所有者を付け替えるSQLを返す (確認に出す) */
export function previewChangeDatabaseOwner(
  dbType: DbType,
  name: string,
  owner: string,
): Promise<string> {
  return call("preview_change_database_owner", { dbType, name, owner });
}

/** 実行せずに、スキーマを作るSQLを返す (確認ダイアログに出す) */
export function previewCreateSchema(
  dbType: DbType,
  name: string,
): Promise<string> {
  return call("preview_create_schema", { dbType, name });
}

/**
 * 画面に出ている実行計画をそのままCSVへ保存する。
 * 通常のCSV出力と違い、SQLは流し直さない
 */
export function exportPlanCsv(
  columns: string[],
  rows: (string | null)[][],
): Promise<CsvExportResult> {
  return call("export_plan_csv", { columns, rows });
}

// ---------- AI連携 (MCPサーバー) ----------

/** AI連携の今の状態 (有効か・待ち受けているか・失敗の理由) */
export function mcpStatus(): Promise<McpStatus> {
  return call("mcp_status");
}

/** 設定に合わせて待受を張り直す (有効なら起動・無効なら停止)。状態を返す */
export function mcpApply(): Promise<McpStatus> {
  return call("mcp_apply");
}

/** 発行済みのトークンを返す (無ければ作る) */
export function mcpToken(): Promise<string> {
  return call("mcp_token");
}

/** トークンを作り直す (古いトークンは即座に使えなくなる) */
export function mcpRegenerateToken(): Promise<string> {
  return call("mcp_regenerate_token");
}

/** AIクライアントの設定に書くエンドポイント */
export function mcpEndpoint(): Promise<string> {
  return call("mcp_endpoint");
}

/** このアプリの実行ファイルの絶対パス (Claude Desktop の設定に書く) */
export function mcpExePath(): Promise<string> {
  return call("mcp_exe_path");
}

/** 待っている「更新の許可」の一覧 (画面を開き直したときの取り直し用) */
export function mcpPendingApprovals(): Promise<McpPendingApproval[]> {
  return call("mcp_pending_approvals");
}

/** 「更新の許可」に答える (許可 / 拒否) */
export function mcpApprovalRespond(
  requestId: string,
  allow: boolean,
): Promise<void> {
  return call("mcp_approval_respond", { requestId, allow });
}

/** 消してはいけないデータベースの名前 (画面で削除ボタンを出さないため) */
export function systemDatabases(dbType: DbType): Promise<string[]> {
  return call("system_databases", { dbType });
}

/** 設定フォルダのファイルが読める形かを確かめる */
export function checkConfigFiles(): Promise<ConfigFile[]> {
  return call("check_config_files");
}

/** 壊れた設定ファイルを退避する (退避先のパスを返す) */
export function quarantineConfigFile(name: string): Promise<string> {
  return call("quarantine_config_file", { name });
}

export function disconnectSession(sessionId: string): Promise<void> {
  return call("disconnect_session", { sessionId });
}

export function runQuery(
  sessionId: string,
  database: string | undefined,
  sql: string,
  offset: number,
  orderBy?: string,
  orderDir?: string,
  transaction?: boolean,
  explain?: "explain" | "analyze",
  /** SQL中の :name / @name に入れる値 (埋め込みはバックエンドで行う) */
  params?: Record<string, ParamValue>,
): Promise<RunOutput> {
  return call("run_query", {
    sessionId,
    database,
    sql,
    offset,
    orderBy,
    orderDir,
    transaction: transaction ?? false,
    explain: explain ?? null,
    params: params ?? null,
  });
}

/** 入力どおりのテーブルを作成する。実行したSQLを返す */
export function createTable(
  sessionId: string,
  database: string | undefined,
  table: NewTableSpec,
): Promise<string[]> {
  return call("create_table", { sessionId, database, table });
}

/** 実行せずに、テーブルを作るSQLを返す (確認ダイアログに出す) */
export function previewCreateTable(
  sessionId: string,
  database: string | undefined,
  table: NewTableSpec,
): Promise<string> {
  return call("preview_create_table", { sessionId, database, table });
}

/** テーブル名を変更する。実行したSQLを返す */
export function renameTable(
  sessionId: string,
  database: string | undefined,
  schema: string | undefined,
  table: string,
  newName: string,
): Promise<string[]> {
  return call("rename_table", {
    sessionId,
    database,
    schema,
    table,
    newName,
  });
}

/** テーブル (ビュー) を削除する。実行したSQLを返す */
export function dropTable(
  sessionId: string,
  database: string | undefined,
  schema: string | undefined,
  table: string,
  tableType: string,
): Promise<string[]> {
  return call("drop_table", {
    sessionId,
    database,
    schema,
    table,
    tableType,
  });
}

/** テーブルのコメント (日本語名) を設定する。空文字で削除 */
export function setTableComment(
  sessionId: string,
  database: string | undefined,
  schema: string | undefined,
  table: string,
  comment: string,
): Promise<string[]> {
  return call("set_table_comment", {
    sessionId,
    database,
    schema,
    table,
    comment,
  });
}

/** 画面で切り詰められたセルの全文を読み直す (主キーで行を特定する) */
export function fetchCell(
  sessionId: string,
  database: string | undefined,
  schema: string | undefined,
  table: string,
  column: string,
  key: RowCell[],
): Promise<CellValue> {
  return call("fetch_cell", {
    sessionId,
    database,
    schema,
    table,
    column,
    key,
  });
}

/** 外部キーの追加・削除を実行し、実行したSQLを返す */
export function applyForeignKeyDdl(
  sessionId: string,
  database: string | undefined,
  schema: string | undefined,
  table: string,
  change: ForeignKeyChange,
): Promise<string[]> {
  return call("apply_foreign_key_ddl", {
    sessionId,
    database,
    schema,
    table,
    change,
  });
}

/** 関数・プロシージャ・トリガの定義を取得する */
export function listRoutines(
  sessionId: string,
  database: string,
): Promise<RoutineInfo[]> {
  return call("list_routines", { sessionId, database });
}

/** 預けたCSVファイルの先頭だけ読んで、列と数行を返す */
export function previewCsv(
  path: string,
  options: CsvOptions,
): Promise<CsvPreview> {
  return call("preview_csv", { path, options });
}

/**
 * 取り込む前に、ファイル全体の列数を確かめる。
 *
 * プレビューは先頭だけなので、途中の行で列がずれていても分からない。
 * 押した直後にここを通して、行番号つきで知らせる
 *
 * @param jobId 進捗の取得・中止に使うID
 */
export function scanCsvShape(
  path: string,
  options: CsvOptions,
  jobId: string,
): Promise<ShapeReport> {
  return call("scan_csv_shape", { path, options, jobId });
}

/**
 * CSVをテーブルへ取り込む。
 *
 * @param mapping [CSVの何列目か, 取り込み先のカラム名] の並び
 * @param jobId 進捗の取得・中止に使うID
 */
export function importCsv(
  sessionId: string,
  database: string | undefined,
  schema: string | undefined,
  table: string,
  path: string,
  options: CsvOptions,
  mapping: [number, string][],
  mode: ImportMode,
  emptyAsNull: boolean,
  jobId: string,
  /** 画面で本番の確認を経たか (本番ではこれが無いと取り込まない) */
  confirmed: boolean,
): Promise<ImportResult> {
  return call("import_csv", {
    sessionId,
    database,
    schema,
    table,
    path,
    options,
    mapping,
    mode,
    emptyAsNull,
    jobId,
    confirmed,
  });
}

// ---------- テストデータ生成 ----------

/**
 * テーブルの列を見て、テストデータの作り方の案を返す。
 * 種類は論理名 (日本語コメント)・カラム名・型から推測する
 */
export function planTestData(
  sessionId: string,
  database: string | undefined,
  schema: string | undefined,
  table: string,
): Promise<TestDataColumn[]> {
  return call("plan_test_data", { sessionId, database, schema, table });
}

/**
 * テストデータを作ってテーブルへ入れる。
 *
 * 進捗の取得・中止はCSVと同じ仕組み (csvExportStatus / cancelCsvExport) を使う。
 *
 * @param nullRate NULLにする割合 (0〜100。NULL可の列だけが対象)
 * @param jobId 進捗の取得・中止に使うID
 */
export function generateTestData(
  sessionId: string,
  database: string | undefined,
  schema: string | undefined,
  table: string,
  rows: number,
  nullRate: number,
  columns: TestDataSpec[],
  jobId: string,
): Promise<TestDataResult> {
  return call("generate_test_data", {
    sessionId,
    database,
    schema,
    table,
    rows,
    nullRate,
    columns,
    jobId,
  });
}

// ---------- DB横断の検索 ----------

/**
 * テーブル名・カラム名・コメントから探す。
 *
 * MySQLはサーバー内の全データベースが対象。
 * PostgreSQLは指定したデータベースの全スキーマが対象 (他のDBは別接続が要るため範囲外)
 */
export function searchObjects(
  sessionId: string,
  database: string | undefined,
  keyword: string,
): Promise<ObjectSearchResult> {
  return call("search_objects", { sessionId, database, keyword });
}

// ---------- Valkey: 一括削除と値検索 ----------

/**
 * パターンに一致するキーを数える (消す前の確認用。消しはしない)。
 *
 * @param jobId 進捗の取得・中止に使うID
 */
export function kvCountKeys(
  sessionId: string,
  database: string,
  pattern: string,
  jobId: string,
): Promise<KvCountResult> {
  return call("kv_count_keys", { sessionId, database, pattern, jobId });
}

/**
 * パターンに一致するキーをまとめて消す。
 *
 * @param confirmedAll 全件が対象になると分かったうえで実行するか
 */
export function kvDeleteKeys(
  sessionId: string,
  database: string,
  pattern: string,
  confirmedAll: boolean,
  jobId: string,
): Promise<KvDeleteResult> {
  return call("kv_delete_keys", {
    sessionId,
    database,
    pattern,
    confirmedAll,
    jobId,
  });
}

/** 値の中から文字列を探す */
export function kvSearch(
  sessionId: string,
  database: string,
  pattern: string,
  options: KvSearchOptions,
  jobId: string,
): Promise<KvSearchResult> {
  return call("kv_search", {
    sessionId,
    database,
    pattern,
    options,
    jobId,
  });
}

// ---------- データベース / スキーマの管理 ----------

/** データベースを作る (作成後の一覧を返す) */
export function createDatabase(
  sessionId: string,
  name: string,
  encoding?: string,
  collation?: string,
  owner?: string,
): Promise<string[]> {
  return call("create_database", {
    sessionId,
    name,
    encoding,
    collation,
    owner,
  });
}

/** データベースの所有者の一覧と、所有者に選べるロール (PostgreSQLのみ) */
export function databaseOwners(sessionId: string): Promise<DatabaseOwners> {
  return call("database_owners", { sessionId });
}

/** データベースの所有者を付け替える (付け替えたあとの一覧を返す) */
export function changeDatabaseOwner(
  sessionId: string,
  name: string,
  owner: string,
): Promise<DatabaseOwners> {
  return call("change_database_owner", { sessionId, name, owner });
}

/** データベースを消す (削除後の一覧を返す) */
export function dropDatabase(
  sessionId: string,
  name: string,
): Promise<string[]> {
  return call("drop_database", { sessionId, name });
}

/** スキーマの一覧を取得する (PostgreSQLのみ) */
export function listSchemas(
  sessionId: string,
  database: string,
): Promise<string[]> {
  return call("list_schemas", { sessionId, database });
}

/**
 * スキーマを作る / 消す (処理後の一覧を返す)。
 *
 * @param drop trueなら削除、falseなら作成
 * @param cascade 削除時に中身ごと消すか
 */
export function changeSchema(
  sessionId: string,
  database: string,
  name: string,
  drop: boolean,
  cascade: boolean,
): Promise<string[]> {
  return call("change_schema", { sessionId, database, name, drop, cascade });
}

/**
 * サーバー側で動いている接続の一覧を取得する (読むだけ)。
 *
 * @param log コンソールに記録するか (数秒ごとの自動更新では記録しない)
 */
export function listProcesses(
  sessionId: string,
  database: string,
  log: boolean,
): Promise<ProcessInfo[]> {
  return call("list_processes", { sessionId, database, log });
}

/** DBのユーザー (PostgreSQLではロール) の一覧を返す */
export function listDbUsers(
  sessionId: string,
  database: string,
): Promise<DbUsersInfo> {
  return call("list_db_users", { sessionId, database });
}

/** 1人ぶんの権限を返す (key は listDbUsers が返したもの) */
export function dbUserGrants(
  sessionId: string,
  database: string,
  key: string,
): Promise<DbGrant[]> {
  return call("db_user_grants", { sessionId, database, key });
}

/** 他の接続のSQLを中止する / 接続を切る */
export function killProcess(
  sessionId: string,
  database: string,
  target: number,
  action: ProcessAction,
): Promise<void> {
  return call("kill_process", { sessionId, database, target, action });
}

/** テーブルの正確な行数を数える (一覧の概算行数との差を確かめる) */
/** 書いたSQLが全部で何件返すかを数える (ページングで先頭しか見えていないとき) */
export function countQueryRows(
  sessionId: string,
  database: string | null,
  sql: string,
): Promise<number> {
  return call("count_query_rows", { sessionId, database, sql });
}

export function countTableRows(
  sessionId: string,
  database: string | undefined,
  schema: string | undefined,
  table: string,
): Promise<number> {
  return call("count_table_rows", { sessionId, database, schema, table });
}

/** 保存したファイルの場所をOSのファイラで開く */
export function revealPath(path: string): Promise<void> {
  return call("reveal_path", { path });
}

/** テーブルの CREATE 文を取得する */
export function tableDdl(
  sessionId: string,
  database: string | undefined,
  schema: string | undefined,
  table: string,
): Promise<string> {
  return call("table_ddl", { sessionId, database, schema, table });
}

/** データを1行だけ追加・更新・削除する。実行したSQLを返す */
export function applyRowChange(
  sessionId: string,
  database: string | undefined,
  schema: string | undefined,
  table: string,
  change: RowChange,
  /** 画面で本番の確認を経たか (本番ではこれが無いと変更しない) */
  confirmed: boolean,
): Promise<string> {
  return call("apply_row_change", {
    sessionId,
    database,
    schema,
    table,
    change,
    confirmed,
  });
}

/** SQLエディタの補完に使うテーブル・カラムの一覧を返す */
export function schemaColumns(
  sessionId: string,
  database: string,
): Promise<SchemaTable[]> {
  return call("schema_columns", { sessionId, database });
}

/** カラムに使える型の一覧を返す (PostgreSQLはユーザー定義型も含む) */
export function listColumnTypes(
  sessionId: string,
  database: string,
): Promise<string[]> {
  return call("list_column_types", { sessionId, database });
}

/** 使える照合順序の一覧を返す (MySQL / PostgreSQLのみ。他は空配列) */
export function listCollations(
  sessionId: string,
  database: string,
): Promise<string[]> {
  return call("list_collations", { sessionId, database });
}

/** インデックスの追加・変更・削除を実行する。実行したSQLを返す */
export function applyIndexDdl(
  sessionId: string,
  database: string | undefined,
  schema: string | undefined,
  table: string,
  change: IndexChange,
): Promise<string[]> {
  return call("apply_index_ddl", {
    sessionId,
    database,
    schema,
    table,
    change,
  });
}

/** カラム変更のSQLを組み立てて返す (実行はしない) */
export function previewColumnDdl(
  sessionId: string,
  schema: string | undefined,
  table: string,
  change: ColumnChange,
): Promise<string[]> {
  return call("preview_column_ddl", { sessionId, schema, table, change });
}

/**
 * インデックスを作るSQLを組み立てて返す (実行はしない)。
 *
 * 画面で「このインデックスを作るSQL」を見せるのに使う
 */
export function previewIndexDdl(
  sessionId: string,
  schema: string | undefined,
  table: string,
  change: IndexChange,
): Promise<string[]> {
  return call("preview_index_ddl", { sessionId, schema, table, change });
}

/** カラム変更を実行する (実行したSQLを返す) */
export function applyColumnDdl(
  sessionId: string,
  database: string | undefined,
  schema: string | undefined,
  table: string,
  change: ColumnChange,
): Promise<string[]> {
  return call("apply_column_ddl", {
    sessionId,
    database,
    schema,
    table,
    change,
  });
}

export function exportSchemaCsv(
  sessionId: string,
  database: string,
): Promise<string[]> {
  return call("export_schema_csv", { sessionId, database });
}

/**
 * SQL実行結果 (1文ぶん) を全件ファイルへ書き出す。
 * 画面のページング (1000行) とは無関係に、そのSQLの全行が対象
 */
export function exportQueryRows(
  sessionId: string,
  database: string | undefined,
  sql: string,
  jobId: string,
  format: ExportFormat,
  orderBy?: string,
  orderDir?: string,
  /** 見出しに使う名前 (画面で日本語名を出しているとき)。未指定ならカラム名のまま */
  headers?: string[],
): Promise<CsvExportResult> {
  return call("export_query_rows", {
    sessionId,
    database,
    sql,
    jobId,
    format,
    orderBy,
    orderDir,
    headers: headers ?? null,
  });
}

// ---------- CSVエディタ (別ウィンドウ) ----------

/** CSVファイルを開く。encodingを渡すと自動判定せずにその文字コードで読む */
export function csvOpen(path: string, encoding?: string): Promise<CsvInfo> {
  return call("csv_open", { path, encoding });
}

/** 空のCSVを作る */
export function csvNew(name: string): Promise<CsvInfo> {
  return call("csv_new", { name });
}

/** 表 (クエリ結果など) をCSVタブとして開く */
/**
 * SQLの結果を全件CSVタブとして開く。
 *
 * 画面は1000行ずつしか持っていないので、全件はRust側で流し直す
 * (CSV出力と同じ道を通るので、ページングのLIMITは付かない)
 */
export function csvFromQuery(
  sessionId: string,
  database: string | null,
  sql: string,
  name: string,
  jobId: string,
  orderBy?: string,
  orderDir?: string,
  /** 見出しに使う名前 (画面で日本語名を出しているとき)。未指定ならカラム名のまま */
  headers?: string[],
): Promise<CsvFromQuery> {
  return call("csv_from_query", {
    sessionId,
    database,
    sql,
    name,
    jobId,
    orderBy: orderBy ?? null,
    orderDir: orderDir ?? null,
    headers: headers ?? null,
  });
}

export function csvFromRows(
  name: string,
  columns: string[],
  rows: (string | null)[][],
): Promise<CsvInfo> {
  return call("csv_from_rows", { name, columns, rows });
}

/** 固定長のファイルを開く */
export function csvOpenFixed(
  path: string,
  spec: CsvFixedSpec,
  encoding?: string,
): Promise<CsvInfo> {
  return call("csv_open_fixed", { path, spec, encoding: encoding ?? null });
}

/**
 * 開いてあるタブの読み方を変える (固定長 ⇄ 区切り文字、桁の変更)。
 *
 * 行の切れ方そのものが変わるのでファイルから読み直す。
 * spec に null を渡すと区切り文字として読み直す
 */
export function csvSetFixed(
  docId: string,
  spec: CsvFixedSpec | null,
): Promise<CsvInfo> {
  return call("csv_set_fixed", { docId, spec });
}

/**
 * 固定長のヘッダ・トレーラのレコードを書き換える。
 *
 * 項目の数は変えられないので、レコードを丸ごと渡す
 */
export function csvSetEdge(
  docId: string,
  trailer: boolean,
  cells: string[],
): Promise<CsvInfo> {
  return call("csv_set_edge", { docId, trailer, cells });
}

/** 残してある列名のお気に入り (保存した順) */
export function csvNameSets(): Promise<CsvNameNode[]> {
  return call("csv_name_sets", {});
}

/** 開いているファイルの今の列名に名前を付けて残す (同じ名前は上書き) */
export function csvSaveNameSet(docId: string, name: string): Promise<CsvNameNode[]> {
  return call("csv_save_name_set", { docId, name });
}

/** 列名のお気に入りを消す */
export function csvDeleteNameSet(name: string): Promise<CsvNameNode[]> {
  return call("csv_delete_name_set", { name });
}

/** 列名のお気に入りの並べ替え・フォルダ分けの結果を残す */
export function csvSaveNameTree(nodes: CsvNameNode[]): Promise<CsvNameNode[]> {
  return call("csv_save_name_tree", { nodes });
}

/** 選んだ列名のお気に入りだけをファイルへ書き出す (書き出した件数を返す) */
export function csvExportNameSubset(
  path: string,
  names: string[],
  folders: string[],
): Promise<number> {
  return call("csv_export_name_subset", { path, names, folders });
}

/** 列名のお気に入りのファイルの中身と、取り込むときの名前を調べる */
export function csvInspectNameFile(path: string): Promise<CsvLayoutFileEntry[]> {
  return call("csv_inspect_name_file", { path });
}

/** ファイルから選んだ列名のお気に入りを取り込む (今あるものは上書きしない) */
export function csvImportNamesAsNew(
  path: string,
  names: string[],
): Promise<CsvLayoutImported[]> {
  return call("csv_import_names_as_new", { path, names });
}

/** 見出しの無いファイルに列名をまとめて付ける (ファイルには書かない) */
export function csvSetLabels(docId: string, names: string[]): Promise<CsvInfo> {
  return call("csv_set_labels", { docId, names });
}

/** 残してある固定長のレイアウト (フォルダ分けと並び順のまま) */
export function csvLayouts(): Promise<CsvLayoutNode[]> {
  return call("csv_layouts", {});
}

/** 桁の並びに名前を付けて残す */
export function csvSaveLayout(
  name: string,
  layout: CsvFixedLayout,
): Promise<CsvLayoutNode[]> {
  return call("csv_save_layout", { name, layout });
}

/** 残してあるレイアウトを消す */
export function csvDeleteLayout(name: string): Promise<CsvLayoutNode[]> {
  return call("csv_delete_layout", { name });
}

/** 並べ替えやフォルダ分けの結果を、そのまま入れ替えて残す */
export function csvSaveLayoutTree(
  nodes: CsvLayoutNode[],
): Promise<CsvLayoutNode[]> {
  return call("csv_save_layout_tree", { nodes });
}

/** 固定長のお気に入りのうち、選んだものだけをJSONファイルへ書き出す (件数を返す) */
export function csvExportLayoutSubset(
  path: string,
  names: string[],
  folders: string[],
): Promise<number> {
  return call("csv_export_layout_subset", { path, names, folders });
}

/** 固定長のお気に入りのファイルの中身と、取り込むときの名前を調べる */
export function csvInspectLayoutFile(
  path: string,
): Promise<CsvLayoutFileEntry[]> {
  return call("csv_inspect_layout_file", { path });
}

/** ファイルから選んだ固定長のお気に入りを取り込む (今あるものは上書きしない) */
export function csvImportLayoutsAsNew(
  path: string,
  names: string[],
): Promise<CsvLayoutImported[]> {
  return call("csv_import_layouts_as_new", { path, names });
}

/** タブを閉じる (未保存の確認は呼ぶ側で済ませておくこと) */
export function csvClose(docId: string): Promise<void> {
  return call("csv_close", { docId });
}

/** 今の状態を取り直す */
export function csvInfo(docId: string): Promise<CsvInfo> {
  return call("csv_info", { docId });
}

/** 1ページぶんの行を取る */
export function csvPage(
  docId: string,
  offset: number,
  limit: number,
): Promise<CsvPage> {
  return call("csv_page", { docId, offset, limit });
}

/** セルを書き換える (まとめて渡すと1回の取り消しで戻る) */
export function csvSetCells(
  docId: string,
  cells: CsvCellPatch[],
): Promise<CsvInfo> {
  return call("csv_set_cells", { docId, cells });
}

/** 空の行を足す */
export function csvInsertRows(
  docId: string,
  at: number,
  count: number,
): Promise<CsvInfo> {
  return call("csv_insert_rows", { docId, at, count });
}

/** 行を消す */
export function csvDeleteRows(
  docId: string,
  at: number,
  count: number,
): Promise<CsvInfo> {
  return call("csv_delete_rows", { docId, at, count });
}

/** 空の列を足す */
export function csvInsertCol(
  docId: string,
  at: number,
  name: string,
  count = 1,
): Promise<CsvInfo> {
  return call("csv_insert_col", { docId, at, name, count });
}

/** 列を `at` から `count` 本消す (まとめて消しても取り消しは1回) */
export function csvDeleteCol(
  docId: string,
  at: number,
  count = 1,
): Promise<CsvInfo> {
  return call("csv_delete_col", { docId, at, count });
}

/** 列の名前を変える */
export function csvRenameCol(
  docId: string,
  at: number,
  name: string,
): Promise<CsvInfo> {
  return call("csv_rename_col", { docId, at, name });
}

/**
 * 次 (backward なら前) の一致を探す。
 *
 * 全行はRust側にあるので、探すのもRust側で行う。
 * from は今いるセル (そこは飛ばして隣から見る)
 */
export function csvFind(
  docId: string,
  query: string,
  options: CsvFindOptions,
  from: CsvMatch | null,
  backward: boolean,
): Promise<CsvFindResult> {
  return call("csv_find", { docId, query, options, from, backward });
}

/** 見つかったものをまとめて置き換える (取り消しは1回で戻る) */
export function csvReplaceAll(
  docId: string,
  query: string,
  replacement: string,
  options: CsvFindOptions,
): Promise<CsvInfo> {
  return call("csv_replace_all", { docId, query, replacement, options });
}

/**
 * 今いるセル1つだけを置き換える。
 *
 * そのセルが引っかからなければ何もしない (`done` が false)
 */
export function csvReplaceOne(
  docId: string,
  query: string,
  replacement: string,
  options: CsvFindOptions,
  at: CsvMatch,
): Promise<CsvReplaceOne> {
  return call("csv_replace_one", { docId, query, replacement, options, at });
}

/**
 * 列ごとの絞り込みを入れ替える。
 *
 * 空の一覧を渡すと絞り込みをやめる
 */
export function csvSetFilters(
  docId: string,
  filters: CsvColumnFilter[],
): Promise<CsvInfo> {
  return call("csv_set_filters", { docId, filters });
}

/**
 * 並べ替えを入れ替える (null で元の並びに戻す)。
 *
 * ファイルの中身は動かさず、見せる順だけを変える
 */
export function csvSetSort(
  docId: string,
  sort: CsvSort | null,
): Promise<CsvInfo> {
  return call("csv_set_sort", { docId, sort });
}

/** その列に入っている値の一覧 (他の列の絞り込みを掛けたあとで数える) */
export function csvFilterValues(
  docId: string,
  col: number,
): Promise<CsvFilterValues> {
  return call("csv_filter_values", { docId, col });
}

/** 直前の操作を取り消す */
export function csvUndo(docId: string): Promise<CsvInfo> {
  return call("csv_undo", { docId });
}

/** 取り消したものをやり直す */
export function csvRedo(docId: string): Promise<CsvInfo> {
  return call("csv_redo", { docId });
}

/** 1行目をヘッダとして扱うかを切り替える */
export function csvSetHeader(docId: string, on: boolean): Promise<CsvInfo> {
  return call("csv_set_header", { docId, on });
}

/** 保存する形 (文字コード・BOM・改行・区切り・引用符) を変える */
export function csvSetFormat(
  docId: string,
  patch: CsvFormatPatch,
): Promise<CsvInfo> {
  return call("csv_set_format", { docId, ...patch });
}

/** 保存する。pathを渡すと別名保存 */
export function csvSave(docId: string, path?: string): Promise<CsvInfo> {
  return call("csv_save", { docId, path });
}

/**
 * 開いているCSVを Excel (.xlsx) として書き出す。
 *
 * 前ゼロや桁の大きなIDは文字のまま置くので、Excelで開いても崩れない
 */
export function csvExportXlsx(docId: string, path: string): Promise<null> {
  return call("csv_export_xlsx", { docId, path });
}

/**
 * 選んでいる範囲の要約 (セル数・入っているセル数・合計)。
 *
 * 画面に出ていない行を選んでいても数えられるよう、集計はRust側でやる。
 * 四角は複数渡せる (⌘+クリックで離れた所も選べるため)
 */
export function csvSummary(
  docId: string,
  rects: CsvRect[],
): Promise<CsvSummary> {
  return call("csv_summary", { docId, rects });
}

/**
 * 選んでいる範囲を、クリップボードへ渡すタブ区切りテキストにして返す。
 *
 * 画面に出ていない行を選んでいてもコピーできるよう、文字はRust側で組み立てる
 */
export function csvCopy(docId: string, rects: CsvRect[]): Promise<string> {
  return call("csv_copy", { docId, rects });
}

/**
 * クリップボードのタブ区切りテキストを、指定のセルを左上として貼り付ける。
 *
 * 下に足りなければ行が増える。右にはみ出したぶんは入らない
 */
export function csvPaste(
  docId: string,
  row: number,
  col: number,
  text: string,
): Promise<CsvPasteResult> {
  return call("csv_paste", { docId, row, col, text });
}

/**
 * 続いているデータの端まで飛んだ先を返す (Ctrl+矢印)。
 *
 * dRow / dCol は進む向き (-1 / 0 / 1)。縦と横は同時に動かさない
 */
export function csvEdge(
  docId: string,
  row: number,
  col: number,
  dRow: number,
  dCol: number,
): Promise<CsvPos> {
  return call("csv_edge", { docId, row, col, dRow, dCol });
}

/** 開いたあとに外部でファイルが書き換えられていないか */
export function csvChangedOutside(docId: string): Promise<boolean> {
  return call("csv_changed_outside", { docId });
}

/** 保存していないファイルの名前 (ウィンドウを閉じる前の確認に使う) */
export function csvDirtyNames(): Promise<string[]> {
  return call("csv_dirty_names", {});
}

/** 2つのCSVを突き合わせる (結果はバックエンドが預かる) */
export function csvCompare(
  leftId: string,
  rightId: string,
  options: CsvDiffOptions,
): Promise<CsvDiffOverview> {
  return call("csv_compare", { leftId, rightId, options });
}

/** 突き合わせに使えそうな列を推測する */
export function csvGuessKey(
  leftId: string,
  rightId: string,
): Promise<string[]> {
  return call("csv_guess_key", { leftId, rightId });
}

/** 直近の比較結果から、見えている範囲だけを取る */
export function csvDiffPage(
  offset: number,
  limit: number,
): Promise<CsvDiffPage> {
  return call("csv_diff_page", { offset, limit });
}

/** 次 (前) の差分がある行を探す。無ければ null */
export function csvDiffNext(
  from: number,
  backward: boolean,
): Promise<number | null> {
  return call("csv_diff_next", { from, backward });
}

/** CSV出力の進捗 (書き出し済み行数) を取得する。終了済みはnull */
export function csvExportStatus(jobId: string): Promise<JobProgress | null> {
  return call("csv_export_status", { jobId });
}

/** CSV出力をキャンセルする */
export function cancelCsvExport(jobId: string): Promise<void> {
  return call("cancel_csv_export", { jobId });
}

// ---------- 設定 > エクスポート/インポート ----------

/**
 * 接続一覧をJSONファイルへ書き出す。
 *
 * `secretPassword` を渡すと、パスワード・パスフレーズもそれで暗号化して入れる
 * (渡さなければ入れない)
 */
export function exportConnections(
  path: string,
  secretPassword?: string,
): Promise<ConnectionsExported> {
  return call("export_connections", {
    path,
    secretPassword: secretPassword ?? null,
  });
}

/** 接続一覧のファイルの中身を確かめる (パスワードが入っているか) */
export function inspectConnectionsFile(
  path: string,
): Promise<ConnectionsFileInfo> {
  return call("inspect_connections_file", { path });
}

/**
 * JSONファイルから接続一覧を取り込む。
 *
 * ファイルにパスワードが入っていて `secretPassword` を渡すと、それも取り込む
 */
export function importConnections(
  path: string,
  secretPassword?: string,
): Promise<ImportCounts> {
  return call("import_connections", {
    path,
    secretPassword: secretPassword ?? null,
  });
}

/** 全ER図をJSONファイルへ書き出す (件数を返す) */
export function exportErDiagrams(path: string): Promise<number> {
  return call("export_er_diagrams", { path });
}

/** JSONファイルからER図を取り込む (同名は上書き) */
export function importErDiagrams(path: string): Promise<ImportCounts> {
  return call("import_er_diagrams", { path });
}

/** ER図のファイルを取り込んだら何件増えて、どれが上書きされるかを調べる (書き込まない) */
export function previewErDiagramsImport(path: string): Promise<RestorePreview> {
  return call("preview_er_diagrams_import", { path });
}

/** 選んだER図だけをJSONファイルへ書き出す (件数を返す) */
export function exportErDiagramSubset(
  path: string,
  names: string[]
): Promise<number> {
  return call("export_er_diagram_subset", { path, names });
}

/** ER図のファイルの中身と、取り込むときの名前を調べる */
export function inspectErDiagramFile(path: string): Promise<ErFileEntry[]> {
  return call("inspect_er_diagram_file", { path });
}

/** ファイルから選んだER図を取り込む (今ある図は上書きせず、同じ名前は番号を付ける) */
export function importErDiagramsAsNew(
  path: string,
  names: string[]
): Promise<ErImported[]> {
  return call("import_er_diagrams_as_new", { path, names });
}

/** SQLのお気に入りをJSONファイルへ書き出す (件数を返す) */
export function exportSavedSql(path: string): Promise<number> {
  return call("export_saved_sql", { path });
}

/** JSONファイルからSQLのお気に入りを取り込む (同じIDは上書き) */
export function importSavedSql(path: string): Promise<ImportCounts> {
  return call("import_saved_sql", { path });
}

/** SQLのお気に入りのファイルを取り込んだら何件増えて、どれが上書きされるかを調べる (書き込まない) */
export function previewSavedSqlImport(path: string): Promise<RestorePreview> {
  return call("preview_saved_sql_import", { path });
}

/**
 * SQLのお気に入りのうち、選んだものだけを書き出す (件数を返す)。
 * `folders` は中身の無いフォルダを残したいときに渡す
 * (項目の入っているフォルダは、選ばなくても付く)
 */
export function exportSavedSqlSubset(
  path: string,
  ids: string[],
  folders: string[],
): Promise<number> {
  return call("export_saved_sql_subset", { path, ids, folders });
}

/** 取り込む前に、ファイルの中のお気に入りの数を調べる */
export function inspectSavedSqlFile(path: string): Promise<SavedSqlSummary> {
  return call("inspect_saved_sql_file", { path });
}

/**
 * ファイルのお気に入りを、新しいフォルダを作ってその中へ取り込む。
 * 今あるお気に入りは変えない (同じ名前のフォルダがあれば番号を付ける)
 */
export function importSavedSqlInto(
  path: string,
  folder: string,
): Promise<SavedSqlImported> {
  return call("import_saved_sql_into", { path, folder });
}

/** 固定長のお気に入りをJSONファイルへ書き出す (件数を返す) */
export function exportCsvLayouts(path: string): Promise<number> {
  return call("export_csv_layouts", { path });
}

/** JSONファイルから固定長のお気に入りを取り込む (同じ名前は上書き) */
export function importCsvLayouts(path: string): Promise<ImportCounts> {
  return call("import_csv_layouts", { path });
}

/** 固定長のお気に入りのファイルを取り込んだら何件増えて、どれが上書きされるかを調べる (書き込まない) */
export function previewCsvLayoutsImport(path: string): Promise<RestorePreview> {
  return call("preview_csv_layouts_import", { path });
}

/** 範囲ごとに選べる権限の名前 (画面の選択肢を作るのに使う) */
export function dbPrivileges(sessionId: string): Promise<DbPrivilegeChoices> {
  return call("db_privileges", { sessionId });
}

/** 実行せずに、変更で流すことになるSQLを返す (確認の画面に出す) */
export function previewDbUserChange(
  sessionId: string,
  change: DbUserChange,
): Promise<string[]> {
  return call("preview_db_user_change", { sessionId, change });
}

/** ユーザー (ロール) への変更を実行する */
export function applyDbUserChange(
  sessionId: string,
  database: string,
  change: DbUserChange,
): Promise<void> {
  return call("apply_db_user_change", { sessionId, database, change });
}

/** SSH秘密鍵の参照ダイアログの初期フォルダ (~/.ssh または ホーム) を返す */
export function defaultSshKeyDir(): Promise<string> {
  return call("default_ssh_key_dir");
}

/** 実行結果キャプチャ(PNG)をDownloadsに保存し、保存先パスを返す */
export function saveCapture(
  fileName: string,
  dataBase64: string,
): Promise<string> {
  return call("save_capture", { fileName, dataBase64 });
}

/** ER図をExcelの図形として保存先フォルダへ書き出し、保存先パスを返す */
export function saveErXlsx(fileName: string, sheet: XlsxErSheet): Promise<string> {
  return call("save_er_xlsx", { fileName, sheet });
}

/** テキストファイルを保存先フォルダへ書き出し、保存先パスを返す */
export function saveTextFile(fileName: string, text: string): Promise<string> {
  return call("save_text_file", { fileName, text });
}

/** 選んだ場所へテキストを書き出す (保存ダイアログで決めたパスを渡す) */
export function saveTextAs(path: string, text: string): Promise<void> {
  return call("save_text_as", { path, text });
}

export function listSessions(): Promise<SessionSummary[]> {
  return call("list_sessions");
}

export function schemaSnapshot(
  sessionId: string,
  database: string,
): Promise<SchemaEntry[]> {
  return call("schema_snapshot", { sessionId, database });
}

export function openDiff(): Promise<void> {
  return call("open_diff");
}

/**
 * CSVエディタのウィンドウを開く。
 *
 * path を渡すとそのファイルを、docId を渡すと
 * 既に読み込んである表 (クエリ結果など) をタブにして開く
 */
export function openCsvWindow(opts?: {
  path?: string;
  docId?: string;
}): Promise<void> {
  return call("open_csv_window", {
    path: opts?.path ?? null,
    docId: opts?.docId ?? null,
  });
}

/**
 * DBの画面 (メインウィンドウ) を前に出す。
 *
 * 閉じられていたら建て直すので、CSVエディタから必ず戻れる
 */
export function openMainWindow(): Promise<void> {
  return call("open_main_window");
}

export function openSchema(
  sessionId: string,
  database: string,
  name?: string,
): Promise<void> {
  return call("open_schema", { sessionId, database, name: name ?? null });
}

/** ER図ウィンドウを開く */
export function openEr(sessionId?: string, database?: string): Promise<void> {
  return call("open_er", { sessionId, database });
}

/** ER図用: スキーマと外部キーをまとめて取得する */
export function schemaWithForeignKeys(
  sessionId: string,
  database: string,
): Promise<{ entries: SchemaEntry[]; foreignKeys: FkInfo[] }> {
  return call("schema_with_foreign_keys", { sessionId, database });
}

/** 前回の作業状態 (タブ・書きかけSQL) を取得する (無ければnull) */
export function getWorkspace(): Promise<unknown | null> {
  return call("get_workspace");
}

/** 作業状態を保存する (全上書き) */
export function saveWorkspace(data: unknown): Promise<void> {
  return call("save_workspace", { data });
}

/** 保存済みER図を取得する (無ければnull) */
export function getErDiagram(key: string): Promise<ErDiagramData | null> {
  return call("get_er_diagram", { key });
}

/** ER図を保存する (キーごとに上書き) */
export function saveErDiagram(key: string, data: ErDiagramData): Promise<void> {
  return call("save_er_diagram", { key, data });
}

/**
 * テーブル定義書をExcelで書き出し、保存したパスを受け取る。
 * tables を省くとDB全体を出力する
 */
export function exportSchemaXlsx(
  sessionId: string,
  database: string,
  connection: string,
  tables?: string[],
): Promise<string> {
  return call("export_schema_xlsx", {
    sessionId,
    database,
    connection,
    tables: tables ?? null,
  });
}

/** お試し用のサンプルSQLite DBを用意して、ファイルのパスを受け取る */
export function createSampleDatabase(): Promise<string> {
  return call("create_sample_database");
}

/** ピン留めしているテーブルの一覧 (接続・DBごと) */
export function listPinnedTables(
  profileId: string,
  database: string,
): Promise<string[]> {
  return call("list_pinned_tables", { profileId, database });
}

/** テーブルのピンを付け外しして、そのあとの一覧を受け取る */
export function setPinnedTable(
  profileId: string,
  database: string,
  table: string,
  pinned: boolean,
): Promise<string[]> {
  return call("set_pinned_table", { profileId, database, table, pinned });
}

/** 保存済みER図の名前一覧を取得する */
export function listErDiagrams(): Promise<string[]> {
  return call("list_er_diagrams");
}

/** 保存済みER図を削除する */
export function deleteErDiagram(key: string): Promise<void> {
  return call("delete_er_diagram", { key });
}

export function openConsole(): Promise<void> {
  return call("open_console");
}

/**
 * 実行前に確認したいSQL (DROP・TRUNCATE・WHERE無しのUPDATE/DELETE等) を調べる。
 * 実際の実行はしない。
 *
 * 文の区切り方はサーバーの設定で変わるため、判定にはセッションが実際に
 * 使っている方言を用いる (dbType は未接続時のフォールバック)
 */
export function checkDangerousSql(
  sessionId: string,
  sql: string,
  dbType: DbType,
): Promise<DangerousStatement[]> {
  return call("check_dangerous_sql", { sessionId, sql, dbType });
}

/**
 * パラメータの値を入れた後のSQLが、確認の要る内容になっていないかを見る。
 *
 * 「そのまま」「数値」の値は囲まずに埋め込まれるので、
 * 値を入れて初めて危険になる場合がある (例: 条件に 1=1)
 */
export function checkDangerousFilled(
  sessionId: string,
  sql: string,
  dbType: DbType,
  params: Record<string, ParamValue>,
): Promise<DangerousStatement[]> {
  return call("check_dangerous_filled", { sessionId, sql, dbType, params });
}

export function getQueryLog(afterSeq: number): Promise<QueryLogEntry[]> {
  return call("get_query_log", { afterSeq });
}

export function clearQueryLog(): Promise<void> {
  return call("clear_query_log");
}

/**
 * SQLログをファイルへ書き出す (保存先のフルパスを返す)。
 *
 * @param filter 画面の絞り込みと同じ条件 (空なら全件)
 */
export function exportQueryLog(
  filter: string,
  format: LogFormat,
): Promise<ExportedLog> {
  return call("export_query_log", { filter, format });
}

// ---------- 外部ツール (エクスポート/インポート) ----------

export function getToolSettings(): Promise<ToolSettings> {
  return call("get_tool_settings");
}

export function saveToolSettings(settings: ToolSettings): Promise<void> {
  return call("save_tool_settings", { settings });
}

export function detectTools(): Promise<ToolStatus[]> {
  return call("detect_tools");
}

export function startExport(
  sessionId: string,
  database: string,
  tables: ExportTable[],
  mode: ExportMode,
  engine: DumpEngine,
  /** 保存先 (省略すると設定の保存先フォルダに DB名_日時.sql) */
  outPath?: string | null,
): Promise<StartedJob> {
  return call("start_export", {
    sessionId,
    database,
    tables,
    mode,
    engine,
    outPath: outPath ?? null,
  });
}

/** SQLダンプの既定の保存先フォルダと、ファイル名の {db} に入れる名前 */
export function defaultExportTarget(
  sessionId: string,
  database: string,
): Promise<{ dir: string; db: string }> {
  return call("default_export_target", { sessionId, database });
}

/** 書き出す前に保存先を確かめる (拡張子を補ったパスと、同じ名前のファイルがあるか) */
export function checkExportTarget(path: string): Promise<{ path: string; exists: boolean }> {
  return call("check_export_target", { path });
}

export function startImport(
  sessionId: string,
  database: string,
  filePath: string,
  engine: DumpEngine,
): Promise<StartedJob> {
  return call("start_import", { sessionId, database, filePath, engine });
}

export function jobStatus(jobId: string): Promise<JobStatus> {
  return call("job_status", { jobId });
}

/** スキーマの読み込み (専用接続) を中止する */
export function cancelSchemaLoad(sessionId: string): Promise<void> {
  return call("cancel_schema_load", { sessionId });
}

/**
 * SQLを文単位に分けて返す。
 * 区切り方は接続の方言で決まるので、画面では分けずにここへ聞く
 */
export function splitSqlStatements(
  sessionId: string,
  sql: string,
  dbType: DbType,
): Promise<string[]> {
  return call("split_sql_statements", { sessionId, sql, dbType });
}

/** 実行中のSQLをキャンセルする */
export function cancelQuery(sessionId: string): Promise<void> {
  return call("cancel_query", { sessionId });
}

/** 接続が生きているか確かめ、切れていれば張り直す (「接続し直す」ボタン) */
export function checkConnection(sessionId: string): Promise<void> {
  return call("check_connection", { sessionId });
}

/**
 * 今のトランザクションの状態を読む。
 * 実行中は "busy" が返る (待たせないため。実行が終わったら読み直す)
 */
export function getTxnState(sessionId: string): Promise<TxnStatus> {
  return call("get_txn_state", { sessionId }) as Promise<TxnStatus>;
}

/** 開いているトランザクションを確定 / 取り消しする。閉じたあとの状態を返す */
export function endTxn(sessionId: string, commit: boolean): Promise<TxnStatus> {
  return call("end_txn", { sessionId, commit }) as Promise<TxnStatus>;
}

// ---------- Valkey (KVモード) ----------

/** キー一覧をSCANで1ページぶん取得する */
export function kvScan(
  sessionId: string,
  database: string,
  pattern: string,
  cursor: string,
): Promise<KvScanResult> {
  return call("kv_scan", { sessionId, database, pattern, cursor });
}

/** キーの詳細 (型・TTL・値プレビュー) を取得する */
export function kvKeyDetail(
  sessionId: string,
  database: string,
  key: string,
): Promise<KvKeyDetail> {
  return call("kv_key_detail", { sessionId, database, key });
}

/** Valkey: キーの値を変更する (追加・削除・改名・TTL変更・新規作成) */
export function kvApply(
  sessionId: string,
  database: string,
  change: KvChange,
): Promise<void> {
  return call("kv_apply", { sessionId, database, change });
}

/** コマンド (複数行) を逐次実行する */
export function kvExec(
  sessionId: string,
  database: string,
  commands: string[],
  confirmed = false,
): Promise<KvRunOutput> {
  return call("kv_exec", { sessionId, database, commands, confirmed });
}

/** Valkey: 実行中のコマンドを中止する (応答を待たずに接続を張り直す) */
export function kvCancel(sessionId: string): Promise<void> {
  return call("kv_cancel", { sessionId });
}

/**
 * 実行前に確認したいValkeyコマンド (FLUSHALL・CONFIG SET等) を1つ返す。
 * 無ければnull
 */
export function checkKvDestructive(
  sessionId: string,
  commands: string[],
): Promise<string[]> {
  return call("check_kv_destructive", { sessionId, commands });
}

export function cancelJob(jobId: string): Promise<void> {
  return call("cancel_job", { jobId });
}

/** D&Dファイル転送用の一時ファイルを作成する */
export function createTempUpload(fileName: string): Promise<string> {
  return call("create_temp_upload", { fileName });
}

/** 一時ファイルへチャンクを追記する */
export function appendTempUpload(
  path: string,
  dataBase64: string,
): Promise<void> {
  return call("append_temp_upload", { path, dataBase64 });
}

/** アプリ全般の設定を取得する */
export function getAppSettings(): Promise<AppSettings> {
  return call("get_app_settings");
}

/** アプリ全体が今使っているメモリ */
export function appMemory(): Promise<AppMemory> {
  return call("app_memory");
}

/** 設定が保存されたことを同じウィンドウ内の画面へ伝えるイベント名 */
export const APP_SETTINGS_EVENT = "quelio-app-settings-changed";

/** アプリ全般の設定を保存する */
export async function saveAppSettings(settings: AppSettings): Promise<void> {
  await call("save_app_settings", { settings });
  // 設定はモーダルで変えるため、開いたままの画面へ変更を知らせる
  window.dispatchEvent(new CustomEvent(APP_SETTINGS_EVENT));
}

/** SQL実行履歴を取得する (新しい順・最大100件) */
export function getSqlHistory(): Promise<SqlHistoryEntry[]> {
  return call("get_sql_history");
}

/**
 * 実行したSQLを履歴に残す。パスワードはRust側で伏せてから残す。
 * `valkey` はValkeyのコマンドか (AUTH などの伏せ方がSQLと違う)
 */
export function addSqlHistory(sql: string, valkey = false): Promise<void> {
  return call("add_sql_history", { sql, valkey });
}

/** 履歴を1件消す。残りの全件を返す */
export function deleteSqlHistory(sql: string): Promise<SqlHistoryEntry[]> {
  return call("delete_sql_history", { sql });
}

/** 履歴をすべて消す (空の一覧が返る) */
export function clearSqlHistory(): Promise<SqlHistoryEntry[]> {
  return call("clear_sql_history");
}

/** 保存済みのSQLパラメータ値を取得する (パラメータ名 → 直近の値と埋め込み方) */
export function getSqlParams(
  scope: string,
): Promise<Record<string, { value: string; kind: string }>> {
  return call("get_sql_params", { scope });
}

/** SQLパラメータ値を保存する (接続ごと。同名は上書き) */
export function saveSqlParams(
  scope: string,
  entries: Record<string, { value: string; kind: string }>,
): Promise<void> {
  return call("save_sql_params", { scope, entries });
}

/** 保存SQLの一覧を取得する */
export function getSavedSql(): Promise<SavedSqlStore> {
  return call("get_saved_sql");
}

/** 保存SQLを追加/更新する (idがnullなら新規)。更新後の全件を返す */
export function upsertSavedSql(
  id: string | null,
  name: string,
  folder: string,
  sql: string,
): Promise<SavedSqlStore> {
  return call("upsert_saved_sql", { id, name, folder, sql });
}

/** 保存SQLを削除する。削除後の全体を返す */
export function deleteSavedSql(id: string): Promise<SavedSqlStore> {
  return call("delete_saved_sql", { id });
}

/** お気に入りのフォルダを作る (空のままでも残る) */
export function createSavedFolder(path: string): Promise<SavedSqlStore> {
  return call("create_saved_folder", { path });
}

/** フォルダの名前を変える (中身のパスも付け替わる) */
export function renameSavedFolder(
  path: string,
  name: string,
): Promise<SavedSqlStore> {
  return call("rename_saved_folder", { path, name });
}

/** フォルダを中身ごと削除する */
export function deleteSavedFolder(path: string): Promise<SavedSqlStore> {
  return call("delete_saved_folder", { path });
}

/**
 * フォルダ・項目を移す (ドラッグでの並べ替え)。
 *
 * @param node "f:<フォルダのパス>" か "i:<項目のID>"
 * @param parent 移動先のフォルダ ("" = ルート)
 * @param before この要素の直前へ入れる (null なら末尾)
 */
export function moveSavedNode(
  node: string,
  parent: string,
  before: string | null,
): Promise<SavedSqlStore> {
  return call("move_saved_node", { node, parent, before });
}
