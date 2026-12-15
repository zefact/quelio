/**
 * AWS の MFA コードの入力ダイアログ (SSM で繋ぐとき)。
 *
 * アプリに1つだけ置き、awsMfa.ts の依頼を受けて出す。
 * 入れたコードで一時的な認証情報を取れたら閉じて、依頼元の操作 (接続など) をやり直す。
 * 取れなかったときは、閉じずにその理由を出す (コードの打ち間違い・期限切れが多いため)
 */
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { awsMfaLogin } from "../api";
import {
  awsMfaSnapshot,
  closeAwsMfa,
  subscribeAwsMfa,
  type AwsMfaRequest,
} from "../awsMfa";
import { imeBusy } from "../ime";
import { ModalFrame } from "./ModalFrame";

export function AwsMfaDialog() {
  const req = useSyncExternalStore(subscribeAwsMfa, awsMfaSnapshot);
  if (!req) return null;
  // 依頼が変わったら入力も作り直す (前のコードやエラーを残さない)
  return <MfaForm key={`${req.profile}\n${req.message}`} req={req} />;
}

function MfaForm({ req }: { req: AwsMfaRequest }) {
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  // 枠 (ModalFrame) がフォーカスした後に、コードの欄へ移す
  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const ready = /^\d{6}$/.test(code);

  const submit = async () => {
    if (!ready || busy) return;
    setError(null);
    setBusy(true);
    try {
      await awsMfaLogin(req.profile, code);
    } catch (e) {
      setError(String(e));
      setBusy(false);
      // 打ち直しやすいように、コードを選んでおく
      inputRef.current?.select();
      return;
    }
    closeAwsMfa();
    await req.retry();
  };

  return (
    <ModalFrame
      title="AWS の MFA コード"
      target={req.profile || "既定のプロファイル"}
      onClose={closeAwsMfa}
      closable={!busy}
      closeOnBackdrop={false}
      className="folder-modal"
      footer={
        <>
          <button className="btn-secondary" onClick={closeAwsMfa} disabled={busy}>
            キャンセル
          </button>
          <button
            className="btn-primary"
            disabled={!ready || busy}
            onClick={() => void submit()}
          >
            {busy ? (
              <>
                <span className="spinner" /> 確認しています…
              </>
            ) : (
              "認証して接続する"
            )}
          </button>
        </>
      }
    >
      <div className="folder-body">
        <label className="save-sql-label">
          認証アプリに出ている6桁の数字
          <input
            ref={inputRef}
            className="save-sql-input mono aws-mfa-code"
            value={code}
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            placeholder="123456"
            disabled={busy}
            // 数字以外 (空白やハイフン) は取り除く
            onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
            onKeyDown={(e) => {
              if (imeBusy(e)) return;
              if (e.key === "Enter") void submit();
            }}
          />
          <span className="save-sql-note">
            認証できたら、期限 (通常12時間) まではこのプロファイルで聞き直しません
          </span>
        </label>
        {req.message && <pre className="aws-mfa-detail">{req.message}</pre>}
        {error && (
          <div className="result-banner ng">
            <span className="dot" aria-hidden />
            <span className="result-detail">{error}</span>
          </div>
        )}
      </div>
    </ModalFrame>
  );
}
