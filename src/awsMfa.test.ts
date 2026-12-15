import { describe, expect, it, vi } from "vitest";
import {
  askAwsMfa,
  awsMfaSnapshot,
  closeAwsMfa,
  parseMfaAsk,
  stripMfaMark,
  subscribeAwsMfa,
} from "./awsMfa";

describe("AWS の MFA が要るエラーの読み取り", () => {
  const error =
    "AWS_MFA_REQUIRED\tpretz-pr\nAWS の MFA コードが必要です (プロファイル: pretz-pr)\n拒否されました";

  it("しるしの行からプロファイル名を、残りから本文を取り出す", () => {
    expect(parseMfaAsk(error)).toEqual({
      profile: "pretz-pr",
      message: "AWS の MFA コードが必要です (プロファイル: pretz-pr)\n拒否されました",
    });
  });

  it("プロファイル未指定 (CLI の既定) は空の名前で受け取る", () => {
    expect(parseMfaAsk("AWS_MFA_REQUIRED\t\n本文")?.profile).toBe("");
  });

  it("ほかのエラーは対象にしない", () => {
    expect(parseMfaAsk("接続できません")).toBeNull();
    expect(parseMfaAsk("SSH_HOST_UNKNOWN\th\t22\tSHA256:x\n本文")).toBeNull();
    // 本文の途中にしるしの語があっても、1行目でなければ違う
    expect(parseMfaAsk("失敗\nAWS_MFA_REQUIRED\tx")).toBeNull();
  });

  it("画面に出すときはしるしの行を取り除く", () => {
    expect(stripMfaMark(error)).toBe(
      "AWS の MFA コードが必要です (プロファイル: pretz-pr)\n拒否されました"
    );
    expect(stripMfaMark("接続できません")).toBe("接続できません");
  });
});

describe("MFA コードの入力ダイアログの依頼", () => {
  it("依頼すると知らせ、閉じると消える", () => {
    const listener = vi.fn();
    const off = subscribeAwsMfa(listener);
    const retry = vi.fn();
    askAwsMfa({ profile: "p", message: "m", retry });
    expect(awsMfaSnapshot()?.profile).toBe("p");
    closeAwsMfa();
    expect(awsMfaSnapshot()).toBeNull();
    expect(listener).toHaveBeenCalledTimes(2);
    off();
    askAwsMfa({ profile: "q", message: "", retry });
    expect(listener).toHaveBeenCalledTimes(2);
    closeAwsMfa();
    expect(retry).not.toHaveBeenCalled();
  });
});
