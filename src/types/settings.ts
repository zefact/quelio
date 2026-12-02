import type { DangerousStatement } from "./query";

/**
 * アプリ全体の設定と、時間のかかる処理の状態。
 * CSVの取り込み設定・外部ツール・バックアップもここ
 */

/**
 * アプリが今使っているメモリ。
 *
 * 数えているのは、このアプリのプロセスと、その子孫
 * (Windowsの WebView2 や、接続に使う外部CLIを含む)。
 * macOSでは、画面の中身を描くWebKitのプロセスがアプリの子ではなく
 * OSの下にぶら下がるため、この合計には入らない
 */
export interface AppMemory {
  /** 合計 (バイト) */
  bytes: number;
  /** そのうち本体のぶん (バイト) */
  own: number;
  /** 数えたプロセスの数 (本体を含む) */
  processes: number;
}

/** 外部ツール(mysqldump等)のパス設定 (空文字=自動検出) */
export interface ToolSettings {
  mysqldump: string;
  mysql: string;
  pgDump: string;
  psql: string;
}

/** 外部ツールの検出結果 */
export interface ToolStatus {
  tool: string;
  path: string | null;
  version: string | null;
  fromSettings: boolean;
}

/** SQLダンプ出力・SQLファイル実行の進捗 */
export interface JobStatus {
  running: boolean;
  error: string | null;
  bytes: number;
  total: number | null;
  outPath: string | null;
  cancelled: boolean;
  /** 全体のどこまで進んだか (0〜1。分からなければ null) */
  progress: number | null;
  /** 今していること (例: 「m_item (3/12)」) */
  stage: string | null;
  /** 終わったときの補足 (飛ばした命令など) */
  notes: string[];
}

/** SQLダンプの出力・実行を、Quelio自身でするか外部ツールでするか */
export type DumpEngine = "native" | "tool";

/** ジョブ開始結果 */
export interface StartedJob {
  jobId: string;
  outPath: string | null;
}

/** SQLダンプに含める範囲 */
export type ExportMode = "full" | "schema" | "data";

/** テーブル構造ビューのコメント表示方法 */
export type StructureCommentMode = "comment" | "split";

/**
 * 結果グリッドのヘッダに出す名前。
 *
 * name=英語名 (DBのカラム名) / logical=日本語名 (コメントの論理名) / both=両方
 */
export type HeaderLabelMode = "name" | "logical" | "both";

/** カンマの位置 (leading=次の行の先頭 / trailing=その行の末尾) */
export type SqlCommaStyle = "leading" | "trailing";

/** 語の大文字小文字 (preserve=書いたまま) */
export type SqlWordCase = "upper" | "lower" | "preserve";

/** 字下げの1段ぶん */
export type SqlIndent = "2" | "4" | "tab";

/** AND・OR の位置 (before=行の先頭 / after=行の末尾) */
export type SqlLogicalNewline = "before" | "after";

/**
 * 字下げのスタイル。
 * standard=段ごとに字下げ / tabularLeft・tabularRight=キーワードの幅を揃える
 */
export type SqlIndentStyle = "standard" | "tabularLeft" | "tabularRight";

/** JOIN の ON の置き方 (same=JOINと同じ行 / newline=次の行に出して条件を下げる) */
export type SqlOnClause = "same" | "newline";

/** SQLエディタの「整形」ボタンの書式 */
export interface SqlFormatSettings {
  commaStyle: SqlCommaStyle;
  keywordCase: SqlWordCase;
  indent: SqlIndent;
  logicalNewline: SqlLogicalNewline;
  indentStyle: SqlIndentStyle;
  onClause: SqlOnClause;
}

/** 整形の既定 (今までの固定の書き方と同じ形になる) */
export function defaultSqlFormat(): SqlFormatSettings {
  return {
    commaStyle: "leading",
    keywordCase: "upper",
    indent: "2",
    logicalNewline: "before",
    indentStyle: "standard",
    onClause: "newline",
  };
}

/** 書き出し先フォルダの決め方 (設定ファイルの値。空文字は未選択) */
export type ExportDirModeSetting = "last" | "fixed" | "";

/** SQLエディタの実行ボタンが流す範囲 */
export type RunScope = "here" | "all";

/** アプリ全般の設定 (一般タブ) */
export interface AppSettings {
  /** カラムコメントを論理名＋補足に分解する区切り文字 */
  commentDelimiter: string;
  /** テーブル構造ビューのコメント表示 (comment=そのまま / split=論理名＋補足) */
  structureCommentMode: StructureCommentMode;
  /** SQL結果・データタブのヘッダに出す名前 (英語名 / 日本語名 / 両方) */
  headerLabelMode: HeaderLabelMode;
  /** SQL結果に行番号を表示するか */
  showRowNumbers: boolean;
  /** SQL実行のタイムアウト (秒)。0で無制限 */
  queryTimeoutSecs: number;
  /** 各種ファイル (キャプチャ・CSV・SQLダンプ等) の書き出し先フォルダ。
   * 空文字ならOSのダウンロードフォルダ */
  downloadDir: string;
  /** 書き出し先フォルダの決め方 (last=最後に選んだフォルダ / fixed=決まったフォルダ)。
   * 空文字はこの項目が無い古い設定。読み方は exportDir.ts の exportDirMode */
  exportDirMode: ExportDirModeSetting;
  /** SQLエディタの入力補完を使うか */
  autocompleteEnabled: boolean;
  /** 入力補完が自動で開くまでの待ち時間 (ミリ秒)。0なら自動では開かない */
  autocompleteDelayMs: number;
  /** ALTER・RENAME (定義の変更) も実行前に確認するか */
  confirmAlter: boolean;
  /** 起動時に前回の書きかけSQL (SQLシートと名前) を復元するか */
  restoreSheets: boolean;
  /** 画面下の状態バーにアプリ全体のメモリ使用量を出すか (既定は出さない) */
  showMemory: boolean;
  /** SQLエディタの「整形」ボタンの書式 */
  sqlFormat: SqlFormatSettings;
  /**
   * SQLエディタの実行ボタンが流す範囲 (全タブ共通で覚えておく)。
   *
   * "here" … 選択があればそこ、無ければカーソルのある文だけ
   * "all"  … 書いてあるSQLを全部
   */
  runScope: RunScope;
  /** AI連携 (MCPサーバー) を動かすか (既定は動かさない) */
  mcpEnabled: boolean;
  /** AI連携の待受ポート (127.0.0.1 のみ) */
  mcpPort: number;
}

/**
 * AI連携 (MCPサーバー) の状態。
 *
 * enabled は設定の値、running は実際に待ち受けているか。
 * ポートが他のアプリと重なっていると「有効なのに動いていない」になる
 */
export interface McpStatus {
  enabled: boolean;
  running: boolean;
  /** 待受ポート (止まっているときは設定値) */
  port: number;
  /** 起動できなかった理由 (動いていれば null) */
  error: string | null;
}

/**
 * AIが実行しようとしている更新SQL (Quelioで許可を求めるもの)。
 *
 * 画面側の待ち行列の型は `aiApproval.ts` にあり、これはその1件ぶん
 */
export interface McpPendingApproval {
  requestId: string;
  connection: string;
  env: string | null;
  database: string;
  sql: string;
  dangerous: DangerousStatement[];
  remainingSecs: number;
}

/** 設定のバックアップ/復元の取り込み結果 */
export interface ImportCounts {
  added: number;
  updated: number;
  /** パスワード・パスフレーズを取り込んだ接続先の数 (接続一覧のときだけ。ほかは0) */
  secrets: number;
  /**
   * ファイルにあったAIへの公開を取り込まず、このPCの設定のままにした接続先の数
   * (接続一覧のときだけ。ほかは0)
   */
  aiKeptLocal: number;
  /**
   * ファイルにあった外部コマンド (SSM / Cloud SQL Proxy) の場所を取り込まなかった
   * 接続先の数 (接続一覧のときだけ。ほかは0)
   */
  commandPathsDropped: number;
  /**
   * 接続先 (ホスト・ポート・ユーザー・トンネル) がファイルで変わったため、
   * このPCに保存してあったパスワード・パスフレーズを引き継がなかった接続先の数
   * (接続一覧のときだけ。ほかは0)
   */
  secretsDropped: number;
}

/** 接続一覧を書き出した結果 (バックエンドの ConnectionsExported と対) */
export interface ConnectionsExported {
  count: number;
  /** パスワード・パスフレーズを入れた接続先の数 */
  secrets: number;
  /** 保存されたパスワードを復号できず、入れられなかった接続先の数 */
  locked: number;
}

/** 接続一覧のバックアップファイルの中身 (取り込む前に確かめる) */
export interface ConnectionsFileInfo {
  connections: number;
  /** パスワード・パスフレーズが (暗号化して) 入っているか */
  hasSecrets: boolean;
  /** 取り込んだら何件増えて、どれが上書きされるか */
  preview: RestorePreview;
}

/**
 * 復元する前に見せる見込み (バックエンドの RestorePreview と対)。
 * 書き込まずに、取り込みと同じ判定で数えたもの
 */
export interface RestorePreview {
  added: number;
  updated: number;
  /** 上書きされるものの、今の名前 */
  updatedNames: string[];
}

/** 設定フォルダのファイル1件の状態 (バックエンドの ConfigFile と対) */
export interface ConfigFile {
  /** ファイル名 (退避のときに指定する) */
  name: string;
  /** 画面に出す名前 */
  label: string;
  /** 実際のパス */
  path: string;
  exists: boolean;
  /** 読めない理由 (読めるなら null) */
  error: string | null;
}

/** CSV取り込みの読み取り設定 */
export interface CsvOptions {
  /** "," / "\t" など。未指定なら中身から推測する */
  delimiter?: string;
  /** "utf-8" / "shift_jis"。未指定なら中身から推測する */
  encoding?: string;
  /** 1行目を見出しとして扱うか */
  hasHeader: boolean;
}

/** 取り込み方法 */
export type ImportMode = "append" | "skip" | "replace";

/** CSVの先頭だけ読んだ内容 */
export interface CsvPreview {
  /** 列の見出し (見出し行が無ければ「1列目」のような仮の名前) */
  columns: string[];
  /** 先頭の数行 */
  rows: string[][];
  /** 実際に使った区切り文字 */
  delimiter: string;
  /** 実際に使った文字コード */
  encoding: string;
  /** 読み取り中に見つかった問題 */
  warning: string | null;
  /** 取り込める行の総数 (数え切れなかったときは null) */
  totalRows: number | null;
}

/** 列数が見出しと違う行1件 */
export interface ShapeMismatch {
  /** ファイル上の行番号 (エディタで見た番号) */
  lineNo: number;
  /** その行の列数 */
  width: number;
}

/**
 * 取り込む前にファイル全体を読み流して調べた「形」。
 *
 * プレビューは先頭20行しか見ないので、途中で列がずれている行は見つからない
 */
export interface ShapeReport {
  /** 見出し (または1行目) の列数 */
  headerWidth: number;
  /** 列数が違う行 (先頭の何件かだけ) */
  mismatches: ShapeMismatch[];
  /** 列数が違う行の総数 */
  mismatchCount: number;
  /** 数えたデータ行数 */
  rows: number;
  /** 上限に達して途中で打ち切ったか */
  truncated: boolean;
  /** 中止されたか (調べ切っていない) */
  cancelled: boolean;
  elapsedMs: number;
}

/** 取り込みの結果 */
export interface ImportResult {
  rows: number;
  /** 中止したか (中止した場合は何も入っていない) */
  cancelled: boolean;
}
