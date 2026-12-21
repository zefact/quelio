/**
 * 接続先の設定と、つないだ結果。
 * 保存される内容 (接続情報・フォルダ・並び順) もここ
 */

/** 対応DB種別 (sqliteはファイルベースで、databaseにファイルパスを入れる) */
export type DbType = "mysql" | "postgresql" | "sqlite" | "valkey";

export interface SshConfig {
  enabled: boolean;
  host: string;
  port: number;
  user: string;
  keyPath: string;
  passphrase?: string;
}

/** MySQL / PostgreSQL のTLSの使い方 */
export type SslMode = "" | "disable" | "require" | "verify-ca" | "verify-full";

/** TLSの選択肢 (値 → 画面に出す説明) */
export const SSL_MODES: [SslMode, string][] = [
  ["", "既定 (使えれば使う。証明書は検証しない)"],
  ["disable", "使わない"],
  ["require", "必須 (検証なし)"],
  ["verify-ca", "必須 + CA証明書を検証"],
  ["verify-full", "必須 + CA証明書とホスト名を検証"],
];

/** 相手が本物かを確かめない設定か (画面で注意を出すのに使う) */
export function tlsUnverified(mode: SslMode | undefined): boolean {
  return mode === "" || mode === undefined || mode === "disable" || mode === "require";
}

/**
 * この接続をAI (MCPクライアント) へ公開する範囲。
 *
 * none = AIからは存在ごと見えない (既定) /
 * read = 参照のみ /
 * write = 更新も可。ただし読み取り以外は毎回Quelioの画面で許可する
 */
export type AiAccess = "none" | "read" | "write";

/** 公開レベルの表示名と説明 (画面の並び順もこのとおり) */
export const AI_ACCESS: [AiAccess, string, string][] = [
  ["none", "公開しない", "AIからは、この接続があること自体が見えません"],
  ["read", "読み取りのみ", "参照だけ。更新系のSQLはQuelioが拒否します"],
  [
    "write",
    "更新も許可",
    "更新系のSQLは、実行のたびにQuelioの画面で許可を求めます",
  ],
];

/** 接続先の環境。色の既定と、本番だけの安全側の扱いに使う */
export type ConnectionEnv = "prod" | "staging" | "dev";

/** 環境の表示名と既定色 (画面の並び順もこのとおり) */
export const ENVS: [ConnectionEnv, string, string][] = [
  ["prod", "本番", "#f87171"],
  ["staging", "ステージング", "#fbbf24"],
  ["dev", "開発", "#34d399"],
];

/** 環境の表示名 (未設定なら空) */
export function envLabel(env: ConnectionEnv | undefined): string {
  return ENVS.find(([e]) => e === env)?.[1] ?? "";
}

/** 環境の既定色 (未設定なら undefined) */
export function envColor(env: ConnectionEnv | undefined): string | undefined {
  return ENVS.find(([e]) => e === env)?.[2];
}

export interface ConnectionProfile {
  id: string;
  name: string;
  dbType: DbType;
  host: string;
  port: number;
  user: string;
  password: string;
  database?: string;
  /** TLSで接続する (Valkey用。AWS ElastiCache等のin-transit暗号化) */
  tls?: boolean;
  /**
   * MySQL / PostgreSQL のTLSの使い方。
   * 未設定はドライバの既定 (使えれば使う・証明書は検証しない)
   */
  sslMode?: SslMode;
  /** サーバー証明書の検証に使うCA証明書 (PEM) のパス */
  caCertPath?: string;
  /** クライアント証明書 (PEM) のパス */
  clientCertPath?: string;
  /** クライアント証明書の秘密鍵 (PEM) のパス */
  clientKeyPath?: string;
  /** 読み取り専用で接続する (更新系の操作をすべて拒否する) */
  readOnly?: boolean;
  ssh?: SshConfig;
  /** 外部CLI経由の接続 (AWS SSM / Cloud SQL Auth Proxy)。SSHとは排他 */
  proxy?: ProxyConfig;
  /** 所属フォルダID (未設定ならルート直下) */
  folderId?: string;
  /** アイコン色 (#rrggbb。未設定なら環境の色、それも無ければDB種別ごとの既定色) */
  color?: string;
  /** 環境 (未設定なら区別しない) */
  env?: ConnectionEnv;
  /**
   * AIへ公開する範囲。
   *
   * 省略可能にしない。省略できると、画面のどこかで持ち回りを忘れたときに
   * 保存で "none" へ戻ってしまい、「設定したのに消えた」になる
   * (保存ファイルに無い場合の補完は Rust 側が行うので、
   *  ここへ来る値には必ず入っている)
   */
  aiAccess: AiAccess;
  /** ホームの先頭に固定する (よく使う接続) */
  pinned?: boolean;
  /** 最後に接続した時刻 (ISO8601。一度も繋いでいなければ未設定) */
  lastUsedAt?: string;
  /**
   * 保存されたパスワード・パスフレーズを復号できなかった。
   * (マスターキーが変わった等) この場合は接続できないため、入力し直してもらう
   */
  passwordLocked?: boolean;
  /**
   * パスワードが保存済みで、画面には渡されていない (伏せてある)。
   *
   * 入力欄に触るまでは空のまま保ち、この目印を付けて返すと
   * バックエンドが保存済みの値を使う
   */
  passwordSaved?: boolean;
  /** SSHのパスフレーズについて、passwordSaved と同じもの */
  passphraseSaved?: boolean;
}

export interface FolderInfo {
  id: string;
  name: string;
  collapsed: boolean;
  /** アイコン色 (#rrggbb。未設定なら既定のアンバー) */
  color?: string;
  /**
   * 親フォルダのID (未設定なら一番上の階層)。
   * フォルダは2階層までなので、親になれるのは一番上の階層のフォルダだけ
   */
  parentId?: string;
}

/** 保存される接続先一式 (配列順 = 表示順) */
export interface ConnectionStore {
  folders: FolderInfo[];
  connections: ConnectionProfile[];
  /** ルート階層の表示順 (フォルダIDとフォルダ未所属の接続IDが混在)。
   *  未設定なら「フォルダ → 接続」の順で表示する */
  rootOrder?: string[];
}

/** 並べ替え保存用エントリ */
export interface LayoutEntry {
  id: string;
  folderId?: string;
}

export interface ConnectInfo {
  databases: string[];
  currentDb?: string;
  /** サーバー情報 (ラベルと値の組) */
  serverInfo: [string, string][];
}

export const DEFAULT_PORTS: Record<DbType, number> = {
  mysql: 3306,
  postgresql: 5432,
  // SQLiteはファイルを直接開くためポートを使わない
  sqlite: 0,
  valkey: 6379,
};

export function emptyProfile(): ConnectionProfile {
  return {
    id: "",
    name: "",
    dbType: "mysql",
    host: "localhost",
    port: DEFAULT_PORTS.mysql,
    user: "",
    password: "",
    database: "",
    tls: false,
    ssh: emptySsh(),
    // 新しい接続はAIへ公開しない (開けるのは利用者が選んだときだけ)
    aiAccess: "none",
  };
}

/** 外部CLIを起動して行うポート転送の設定 */
export interface ProxyConfig {
  enabled: boolean;
  /** 経路の種類 */
  kind: "ssm" | "cloudsql";
  /** SSM: 接続先のインスタンスID (i-...) */
  target: string;
  /** SSM: リージョン (空ならCLIの既定) */
  region: string;
  /** SSM: 使うAWSプロファイル (空ならCLIの既定) */
  profile: string;
  /**
   * SSM: 繋ぐ前に MFA コードを聞く。
   * 切っていても、MFA のポリシーで拒否されたと分かればコードを聞く
   */
  mfa: boolean;
  /** SSM: MFA デバイスの ARN (空ならプロファイルの mfa_serial か、自分のデバイスの一覧から探す) */
  mfaSerial: string;
  /** Cloud SQL: インスタンス接続名 (プロジェクト:リージョン:インスタンス) */
  instance: string;
  /** Cloud SQL: サービスアカウントキー (JSON) のパス */
  credentialsPath: string;
  /** Cloud SQL: IAM認証を使う */
  autoIam: boolean;
  /** 使う実行ファイルのパス (空ならPATHと決まった場所から探す) */
  commandPath: string;
}

export function emptyProxy(): ProxyConfig {
  return {
    enabled: false,
    kind: "ssm",
    target: "",
    region: "",
    profile: "",
    mfa: false,
    mfaSerial: "",
    instance: "",
    credentialsPath: "",
    autoIam: false,
    commandPath: "",
  };
}

export function emptySsh(): SshConfig {
  return {
    enabled: false,
    host: "",
    port: 22,
    user: "",
    keyPath: "",
    passphrase: "",
  };
}

export interface TestResult {
  success: boolean;
  message: string;
  serverVersion?: string;
  elapsedMs: number;
}

/** 開いているセッションの概要 (差分ビューア用) */
export interface SessionSummary {
  sessionId: string;
  /** 接続プロファイルのID (ER図の保存キーなどに使う) */
  profileId: string;
  name: string;
  dbType: DbType;
  databases: string[];
  currentDb?: string;
}
