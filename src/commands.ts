/**
 * バックエンドのコマンド一覧 (名前と戻り値の型)。
 *
 * これまでは呼ぶたびに `invoke("名前")` と書き、戻り値の型もその場で
 * 決めていたため、Rust側の名前や戻り値が変わってもTypeScriptは気づけなかった。
 * 一覧をここ1か所に置き、呼び出しは必ず call() を通す。
 *
 * Rust側 (lib.rs の invoke_handler) との突き合わせは
 * commands.test.ts が行う (増減・改名はテストで落ちる)
 */
import { invoke } from "@tauri-apps/api/core";
import { watchSession } from "./connLost";
import type {
  AppMemory,
  AppSettings,
  CellValue,
  CharsetInfo,
  DatabaseOwners,
  ConfigFile,
  ConnectInfo,
  ConnectionProfile,
  ConnectionStore,
  CsvDiffOverview,
  CsvDiffPage,
  CsvExportResult,
  CsvFilterValues,
  CsvFindResult,
  CsvFromQuery,
  CsvLayoutFileEntry,
  CsvLayoutImported,
  CsvLayoutNode,
  CsvNameNode,
  CsvInfo,
  CsvPage,
  CsvPreview,
  CsvSummary,
  CsvPasteResult,
  CsvPos,
  CsvReplaceOne,
  DangerousStatement,
  ErDiagramData,
  ErFileEntry,
  ErImported,
  ExportedLog,
  FkInfo,
  FolderInfo,
  ImportCounts,
  ConnectionsExported,
  ConnectionsFileInfo,
  RestorePreview,
  ImportResult,
  JobProgress,
  JobStatus,
  KvCountResult,
  KvDeleteResult,
  KvKeyDetail,
  KvRunOutput,
  KvScanResult,
  KvSearchResult,
  ObjectSearchResult,
  DbGrant,
  DbPrivilegeChoices,
  DbUsersInfo,
  ProcessInfo,
  McpPendingApproval,
  McpStatus,
  QueryLogEntry,
  RoutineInfo,
  RunOutput,
  SavedSqlImported,
  SavedSqlStore,
  SavedSqlSummary,
  SchemaEntry,
  SchemaTable,
  ShapeReport,
  SessionSummary,
  SqlHistoryEntry,
  StartedJob,
  TableDetail,
  TableInfo,
  TestResult,
  TestDataColumn,
  TestDataResult,
  ToolSettings,
  ToolStatus,
} from "./types";

/** コマンド名 → 戻り値の型 */
export interface CommandResults {
  add_sql_history: void;
  clear_sql_history: SqlHistoryEntry[];
  create_sample_database: string;
  create_saved_folder: SavedSqlStore;
  delete_saved_folder: SavedSqlStore;
  delete_sql_history: SqlHistoryEntry[];
  move_saved_node: SavedSqlStore;
  mcp_apply: McpStatus;
  mcp_approval_respond: void;
  mcp_endpoint: string;
  mcp_exe_path: string;
  mcp_pending_approvals: McpPendingApproval[];
  mcp_regenerate_token: string;
  mcp_status: McpStatus;
  mcp_token: string;
  rename_saved_folder: SavedSqlStore;
  append_temp_upload: void;
  apply_column_ddl: string[];
  apply_foreign_key_ddl: string[];
  apply_index_ddl: string[];
  apply_row_change: string;
  aws_mfa_login: void;
  cancel_csv_export: void;
  cancel_job: void;
  cancel_query: void;
  check_connection: void;
  cancel_schema_load: void;
  change_database_owner: DatabaseOwners;
  change_schema: string[];
  check_config_files: ConfigFile[];
  check_dangerous_filled: DangerousStatement[];
  check_dangerous_sql: DangerousStatement[];
  check_kv_destructive: string[];
  clear_query_log: void;
  connect_session: ConnectInfo;
  count_query_rows: number;
  count_table_rows: number;
  create_database: string[];
  create_folder: FolderInfo;
  create_table: string[];
  create_temp_upload: string;
  csv_export_status: JobProgress | null;
  database_owners: DatabaseOwners;
  default_ssh_key_dir: string;
  delete_connection: void;
  delete_er_diagram: void;
  delete_folder: void;
  delete_saved_sql: SavedSqlStore;
  detect_tools: ToolStatus[];
  disconnect_session: void;
  drop_database: string[];
  drop_table: string[];
  end_txn: string;
  export_connections: ConnectionsExported;
  export_er_diagrams: number;
  export_er_diagram_subset: number;
  export_saved_sql: number;
  export_saved_sql_subset: number;
  export_csv_layouts: number;
  export_plan_csv: CsvExportResult;
  csv_open: CsvInfo;
  csv_open_fixed: CsvInfo;
  csv_set_fixed: CsvInfo;
  csv_set_edge: CsvInfo;
  csv_layouts: CsvLayoutNode[];
  csv_name_sets: CsvNameNode[];
  csv_save_name_set: CsvNameNode[];
  csv_delete_name_set: CsvNameNode[];
  csv_save_name_tree: CsvNameNode[];
  csv_export_name_subset: number;
  csv_inspect_name_file: CsvLayoutFileEntry[];
  csv_import_names_as_new: CsvLayoutImported[];
  csv_set_labels: CsvInfo;
  csv_save_layout: CsvLayoutNode[];
  csv_delete_layout: CsvLayoutNode[];
  csv_save_layout_tree: CsvLayoutNode[];
  csv_export_layout_subset: number;
  csv_inspect_layout_file: CsvLayoutFileEntry[];
  csv_import_layouts_as_new: CsvLayoutImported[];
  csv_new: CsvInfo;
  csv_from_query: CsvFromQuery;
  csv_from_rows: CsvInfo;
  csv_close: void;
  csv_info: CsvInfo;
  csv_page: CsvPage;
  csv_set_cells: CsvInfo;
  csv_insert_rows: CsvInfo;
  csv_delete_rows: CsvInfo;
  csv_insert_col: CsvInfo;
  csv_delete_col: CsvInfo;
  csv_rename_col: CsvInfo;
  csv_find: CsvFindResult;
  csv_replace_all: CsvInfo;
  csv_replace_one: CsvReplaceOne;
  csv_set_filters: CsvInfo;
  csv_set_sort: CsvInfo;
  csv_filter_values: CsvFilterValues;
  csv_undo: CsvInfo;
  csv_redo: CsvInfo;
  csv_set_header: CsvInfo;
  csv_set_format: CsvInfo;
  csv_save: CsvInfo;
  csv_export_xlsx: null;
  csv_summary: CsvSummary;
  csv_copy: string;
  csv_paste: CsvPasteResult;
  csv_edge: CsvPos;
  csv_changed_outside: boolean;
  csv_dirty_names: string[];
  csv_compare: CsvDiffOverview;
  csv_guess_key: string[];
  csv_diff_page: CsvDiffPage;
  csv_diff_next: number | null;
  export_query_rows: CsvExportResult;
  export_query_log: ExportedLog;
  export_schema_csv: string[];
  export_schema_xlsx: string;
  fetch_cell: CellValue;
  generate_test_data: TestDataResult;
  app_memory: AppMemory;
  get_app_settings: AppSettings;
  get_er_diagram: ErDiagramData | null;
  get_query_log: QueryLogEntry[];
  get_saved_sql: SavedSqlStore;
  get_sql_history: SqlHistoryEntry[];
  get_sql_params: Record<string, { value: string; kind: string }>;
  get_tool_settings: ToolSettings;
  get_txn_state: string;
  get_workspace: unknown | null;
  import_connections: ImportCounts;
  inspect_connections_file: ConnectionsFileInfo;
  import_csv: ImportResult;
  import_er_diagrams: ImportCounts;
  preview_er_diagrams_import: RestorePreview;
  import_er_diagrams_as_new: ErImported[];
  inspect_er_diagram_file: ErFileEntry[];
  import_saved_sql: ImportCounts;
  preview_saved_sql_import: RestorePreview;
  import_saved_sql_into: SavedSqlImported;
  inspect_saved_sql_file: SavedSqlSummary;
  import_csv_layouts: ImportCounts;
  preview_csv_layouts_import: RestorePreview;
  job_status: JobStatus;
  kill_process: void;
  kv_apply: void;
  kv_count_keys: KvCountResult;
  kv_delete_keys: KvDeleteResult;
  kv_exec: KvRunOutput;
  kv_cancel: void;
  kv_key_detail: KvKeyDetail;
  kv_scan: KvScanResult;
  kv_search: KvSearchResult;
  list_charsets: CharsetInfo[];
  list_collations: string[];
  list_column_types: string[];
  list_connections: ConnectionStore;
  list_er_diagrams: string[];
  list_pinned_tables: string[];
  list_processes: ProcessInfo[];
  list_db_users: DbUsersInfo;
  db_user_grants: DbGrant[];
  db_privileges: DbPrivilegeChoices;
  preview_db_user_change: string[];
  apply_db_user_change: void;
  list_routines: RoutineInfo[];
  list_schemas: string[];
  list_sessions: SessionSummary[];
  list_tables: TableInfo[];
  open_console: void;
  open_csv_window: void;
  open_main_window: void;
  open_diff: void;
  open_er: void;
  open_schema: void;
  plan_test_data: TestDataColumn[];
  preview_column_ddl: string[];
  preview_index_ddl: string[];
  preview_change_database_owner: string;
  preview_create_database: string;
  preview_create_schema: string;
  preview_create_table: string;
  preview_csv: CsvPreview;
  preview_sql: string;
  quarantine_config_file: string;
  rename_table: string[];
  reveal_path: void;
  reveal_saved_secret: string;
  run_query: RunOutput;
  save_app_settings: void;
  save_capture: string;
  save_text_file: string;
  save_text_as: void;
  save_connection: ConnectionProfile;
  save_er_diagram: void;
  save_er_xlsx: string;
  save_sql_params: void;
  save_tool_settings: void;
  save_workspace: void;
  scan_csv_shape: ShapeReport;
  schema_columns: SchemaTable[];
  schema_snapshot: SchemaEntry[];
  schema_with_foreign_keys: { entries: SchemaEntry[]; foreignKeys: FkInfo[] };
  search_objects: ObjectSearchResult;
  set_pinned_table: string[];
  set_table_comment: string[];
  split_sql_statements: string[];
  start_export: StartedJob;
  default_export_target: { dir: string; db: string };
  check_export_target: { path: string; exists: boolean };
  start_import: StartedJob;
  system_databases: string[];
  table_ddl: string;
  table_detail: TableDetail;
  test_connection: TestResult;
  trust_ssh_host: void;
  update_layout: void;
  upsert_saved_sql: SavedSqlStore;
}

/**
 * 実行時にも名前の一覧が要る (Rust側との突き合わせに使う) ので、
 * 型とは別に並べておく。
 * 下の _sameNames が、この2つのずれをコンパイル時に見つける
 */
export const COMMAND_NAMES = [
  "add_sql_history",
  "app_memory",
  "append_temp_upload",
  "apply_column_ddl",
  "apply_db_user_change",
  "apply_foreign_key_ddl",
  "apply_index_ddl",
  "apply_row_change",
  "aws_mfa_login",
  "cancel_csv_export",
  "cancel_job",
  "cancel_query",
  "check_connection",
  "cancel_schema_load",
  "change_database_owner",
  "change_schema",
  "check_config_files",
  "check_dangerous_filled",
  "check_dangerous_sql",
  "check_export_target",
  "check_kv_destructive",
  "clear_query_log",
  "clear_sql_history",
  "connect_session",
  "count_query_rows",
  "count_table_rows",
  "create_database",
  "create_folder",
  "create_sample_database",
  "create_saved_folder",
  "create_table",
  "create_temp_upload",
  "csv_changed_outside",
  "csv_close",
  "csv_compare",
  "csv_copy",
  "csv_delete_col",
  "csv_delete_layout",
  "csv_delete_name_set",
  "csv_delete_rows",
  "csv_diff_next",
  "csv_diff_page",
  "csv_dirty_names",
  "csv_edge",
  "csv_export_layout_subset",
  "csv_export_name_subset",
  "csv_export_status",
  "csv_export_xlsx",
  "csv_filter_values",
  "csv_find",
  "csv_from_query",
  "csv_from_rows",
  "csv_guess_key",
  "csv_import_layouts_as_new",
  "csv_import_names_as_new",
  "csv_info",
  "csv_insert_col",
  "csv_insert_rows",
  "csv_inspect_layout_file",
  "csv_inspect_name_file",
  "csv_layouts",
  "csv_name_sets",
  "csv_new",
  "csv_open",
  "csv_open_fixed",
  "csv_page",
  "csv_paste",
  "csv_redo",
  "csv_rename_col",
  "csv_replace_all",
  "csv_replace_one",
  "csv_save",
  "csv_save_layout",
  "csv_save_layout_tree",
  "csv_save_name_set",
  "csv_save_name_tree",
  "csv_set_cells",
  "csv_set_edge",
  "csv_set_filters",
  "csv_set_fixed",
  "csv_set_format",
  "csv_set_header",
  "csv_set_labels",
  "csv_set_sort",
  "csv_summary",
  "csv_undo",
  "database_owners",
  "db_privileges",
  "db_user_grants",
  "default_export_target",
  "default_ssh_key_dir",
  "delete_connection",
  "delete_er_diagram",
  "delete_folder",
  "delete_saved_folder",
  "delete_saved_sql",
  "delete_sql_history",
  "detect_tools",
  "disconnect_session",
  "drop_database",
  "drop_table",
  "end_txn",
  "export_connections",
  "export_csv_layouts",
  "export_er_diagram_subset",
  "export_er_diagrams",
  "export_plan_csv",
  "export_query_log",
  "export_query_rows",
  "export_saved_sql",
  "export_saved_sql_subset",
  "export_schema_csv",
  "export_schema_xlsx",
  "fetch_cell",
  "generate_test_data",
  "get_app_settings",
  "get_er_diagram",
  "get_query_log",
  "get_saved_sql",
  "get_sql_history",
  "get_sql_params",
  "get_tool_settings",
  "get_txn_state",
  "get_workspace",
  "import_connections",
  "import_csv",
  "import_csv_layouts",
  "import_er_diagrams",
  "import_er_diagrams_as_new",
  "import_saved_sql",
  "import_saved_sql_into",
  "inspect_connections_file",
  "inspect_er_diagram_file",
  "inspect_saved_sql_file",
  "job_status",
  "kill_process",
  "kv_apply",
  "kv_count_keys",
  "kv_delete_keys",
  "kv_exec",
  "kv_cancel",
  "kv_key_detail",
  "kv_scan",
  "kv_search",
  "list_charsets",
  "list_collations",
  "list_column_types",
  "list_connections",
  "list_db_users",
  "list_er_diagrams",
  "list_pinned_tables",
  "list_processes",
  "list_routines",
  "list_schemas",
  "list_sessions",
  "list_tables",
  "mcp_apply",
  "mcp_approval_respond",
  "mcp_endpoint",
  "mcp_exe_path",
  "mcp_pending_approvals",
  "mcp_regenerate_token",
  "mcp_status",
  "mcp_token",
  "move_saved_node",
  "open_console",
  "open_csv_window",
  "open_diff",
  "open_er",
  "open_main_window",
  "open_schema",
  "plan_test_data",
  "preview_change_database_owner",
  "preview_column_ddl",
  "preview_create_database",
  "preview_create_schema",
  "preview_create_table",
  "preview_csv",
  "preview_csv_layouts_import",
  "preview_db_user_change",
  "preview_er_diagrams_import",
  "preview_index_ddl",
  "preview_saved_sql_import",
  "preview_sql",
  "quarantine_config_file",
  "rename_saved_folder",
  "rename_table",
  "reveal_path",
  "reveal_saved_secret",
  "run_query",
  "save_app_settings",
  "save_capture",
  "save_connection",
  "save_er_diagram",
  "save_er_xlsx",
  "save_sql_params",
  "save_text_as",
  "save_text_file",
  "save_tool_settings",
  "save_workspace",
  "scan_csv_shape",
  "schema_columns",
  "schema_snapshot",
  "schema_with_foreign_keys",
  "search_objects",
  "set_pinned_table",
  "set_table_comment",
  "split_sql_statements",
  "start_export",
  "start_import",
  "system_databases",
  "table_ddl",
  "table_detail",
  "test_connection",
  "trust_ssh_host",
  "update_layout",
  "upsert_saved_sql",
] as const;

/** 上の2つが完全に一致していなければ、ここで型エラーになる */
type Missing = Exclude<keyof CommandResults, (typeof COMMAND_NAMES)[number]>;
type Extra = Exclude<(typeof COMMAND_NAMES)[number], keyof CommandResults>;
type Never<T extends never> = T;
export type _sameNames = Never<Missing | Extra>;

/**
 * バックエンドのコマンドを呼ぶ。
 *
 * 名前は上の一覧にあるものだけ、戻り値の型もそこから決まる。
 * 引数は画面ごとに形が違うので、この層 (api.ts) の関数で型を付ける
 */
export function call<K extends keyof CommandResults>(
  name: K,
  args?: Record<string, unknown>,
): Promise<CommandResults[K]> {
  // 接続が切れた種類の失敗なら、タブに切断の印を付ける (成功すれば消す)
  return watchSession(name, args, invoke<CommandResults[K]>(name, args));
}
