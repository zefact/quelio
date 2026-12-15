/**
 * AWS SSM で繋ぐときの MFA コードの確認。
 *
 * バックエンドは、MFA が要るのに一時的な認証情報が無いと接続を止め、
 * エラーの1行目にしるしを入れて返す (aws_mfa.rs)。
 * ここではその1行を読み解き、コードの入力ダイアログを出す依頼を受け付ける。
 *
 * ダイアログはアプリに1つだけ置き (App)、
 * 接続・接続テスト・「接続が切れました」からの繋ぎ直しのどこからでも出せるようにする
 */

/** エラーの1行目に入るしるし (aws_mfa.rs の MFA_MARK と合わせる) */
const MFA_MARK = "AWS_MFA_REQUIRED";

export interface AwsMfaAsk {
  /** AWS プロファイルの名前 (空なら CLI の既定) */
  profile: string;
  /** 画面に出す本文 (しるしの行を除いたもの) */
  message: string;
}

/** MFA コードが要るエラーなら中身を取り出す。それ以外は null */
export function parseMfaAsk(error: string): AwsMfaAsk | null {
  const [head, ...rest] = error.split("\n");
  const parts = head.split("\t");
  if (parts[0] !== MFA_MARK || parts.length < 2) return null;
  return { profile: parts[1], message: rest.join("\n").trim() };
}

/** 画面に出すとき用に、しるしの行を取り除く */
export function stripMfaMark(error: string): string {
  return parseMfaAsk(error)?.message ?? error;
}

/** 入力ダイアログを出す依頼 (コードで認証できたら retry を呼ぶ) */
export interface AwsMfaRequest extends AwsMfaAsk {
  retry: () => void | Promise<void>;
}

let current: AwsMfaRequest | null = null;
const listeners = new Set<() => void>();

function notify() {
  for (const l of listeners) l();
}

/** ダイアログを出す (出しているものがあれば置き換える) */
export function askAwsMfa(req: AwsMfaRequest): void {
  current = req;
  notify();
}

/** ダイアログを閉じる */
export function closeAwsMfa(): void {
  current = null;
  notify();
}

export function subscribeAwsMfa(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function awsMfaSnapshot(): AwsMfaRequest | null {
  return current;
}
