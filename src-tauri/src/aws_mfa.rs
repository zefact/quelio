//! AWS SSM で繋ぐときの MFA (多要素認証)。
//!
//! 「MFA を通していないと何もできない」ポリシーが付いた IAM ユーザーでは、
//! 固定のアクセスキーのままだと `ssm:StartSession` が明示的に拒否される。
//! AWS CLI に MFA を任せると、CLI はコードをターミナルで聞いてくるが、
//! Quelio は CLI を裏で起動しているので入力する場所が無い。
//!
//! そこで MFA のやり取りはこちらで引き受ける。
//!  1. MFA が要るときは、接続を止めてエラーの1行目にしるしを入れて返す
//!  2. 画面がコードを聞き、`login` で `aws sts get-session-token` を1回実行する
//!     (コードは引数で渡すので対話は要らない)
//!  3. 返ってきた一時的な認証情報を期限まで覚えておき、
//!     `aws ssm start-session` に環境変数で渡す
//!
//! 一時的な認証情報はメモリにだけ置く (`~/.aws/credentials` には書かない)。
//! アプリを閉じれば消える

use std::collections::HashMap;
use std::process::Stdio;
use std::sync::{LazyLock, Mutex};
use std::time::Duration;

use chrono::{DateTime, Utc};
use tokio::process::Command;
use zeroize::Zeroizing;

use crate::models::ProxyConfig;
use crate::tools;

/// MFA が要ることを表すしるし (エラーの1行目に入れる)。
///
/// 画面はこの行を見て、MFA コードの入力ダイアログを出す。
/// 形式: `AWS_MFA_REQUIRED\tAWSプロファイル`
pub const MFA_MARK: &str = "AWS_MFA_REQUIRED";

/// 期限がこれより近い認証情報は使わない (繋いでいる途中で切れないように)
const EXPIRY_MARGIN: chrono::Duration = chrono::Duration::minutes(5);
/// CLI の1回の呼び出しを待つ時間
const CLI_TIMEOUT: Duration = Duration::from_secs(30);

/// `get-session-token` で受け取った一時的な認証情報
#[derive(Clone)]
pub struct TempCreds {
    pub access_key_id: Zeroizing<String>,
    pub secret_access_key: Zeroizing<String>,
    pub session_token: Zeroizing<String>,
    pub expires: DateTime<Utc>,
    /// プロファイルに書かれたリージョン。
    /// 一時的な認証情報で起動するときは `--profile` を外すので、
    /// プロファイルのリージョンが効かなくなる。その代わりに渡す
    pub region: String,
}

/// AWS プロファイルの名前ごとの一時的な認証情報
static CREDS: LazyLock<Mutex<HashMap<String, TempCreds>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

/// コードを聞いている接続の設定 (AWS プロファイルの名前ごと)。
///
/// 画面からはプロファイルの名前とコードだけを受け取り、
/// MFA デバイスや実行ファイルの場所はここに預けたものを使う
static PENDING: LazyLock<Mutex<HashMap<String, ProxyConfig>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

fn profile_key(cfg: &ProxyConfig) -> String {
    cfg.profile.trim().to_string()
}

/// 画面に出すプロファイル名 (空なら CLI の既定)
fn profile_label(name: &str) -> &str {
    if name.is_empty() {
        "既定"
    } else {
        name
    }
}

/// まだ使える一時的な認証情報 (無い・期限が近いなら None)
pub fn cached(cfg: &ProxyConfig) -> Option<TempCreds> {
    let map = CREDS.lock().unwrap_or_else(|e| e.into_inner());
    map.get(&profile_key(cfg))
        .filter(|c| usable(c.expires, Utc::now()))
        .cloned()
}

fn usable(expires: DateTime<Utc>, now: DateTime<Utc>) -> bool {
    expires - now > EXPIRY_MARGIN
}

/// MFA コードを聞くためのエラーを作る (設定は `login` のために預けておく)。
///
/// `detail` は、拒否されたときの CLI の出力 (何が起きたかの手がかり)
pub fn require(cfg: &ProxyConfig, detail: Option<&str>) -> String {
    let name = profile_key(cfg);
    PENDING
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .insert(name.clone(), cfg.clone());
    mfa_message(&name, detail)
}

fn mfa_message(name: &str, detail: Option<&str>) -> String {
    let mut msg = format!(
        "{MFA_MARK}\t{name}\nAWS の MFA コードが必要です (プロファイル: {})",
        profile_label(name)
    );
    if let Some(d) = detail.map(str::trim).filter(|d| !d.is_empty()) {
        msg.push('\n');
        msg.push_str(d);
    }
    msg
}

/// SSM の失敗が「MFA を通していないので拒否された」ものに見えるか。
///
/// 拒否したポリシーの名前や理由に MFA が出てくるときだけそう見なす
/// (権限が無いだけの拒否で、毎回コードを聞かないように)。
/// 見分けられないときは、接続設定の「MFA を使う」で先に聞かせる
pub fn looks_like_mfa_denied(output: &str) -> bool {
    let lower = output.to_ascii_lowercase();
    let denied = lower.contains("accessdenied") || lower.contains("unauthorizedoperation");
    denied
        && lower.contains("explicit deny")
        && (lower.contains("mfa") || lower.contains("multifactor"))
}

/// 6桁の数字か
fn valid_code(code: &str) -> bool {
    code.len() == 6 && code.bytes().all(|b| b.is_ascii_digit())
}

/// 入れてもらった MFA コードで一時的な認証情報を取り、覚えておく
pub async fn login(profile: &str, code: &str) -> Result<(), String> {
    let name = profile.trim().to_string();
    let code = code.trim();
    if !valid_code(code) {
        return Err("MFA コードは6桁の数字で入力してください".into());
    }
    let cfg = PENDING
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .get(&name)
        .cloned()
        .ok_or_else(|| "MFA の確認がやり直しになりました。もう一度接続してください".to_string())?;

    let program = tools::find_tool("", "aws").0.ok_or_else(|| {
        format!(
            "aws が見つかりません。インストールしてください\n{}",
            crate::proxy::SSM_INSTALL_HINT
        )
    })?;
    let serial = mfa_serial(&program, &cfg).await?;

    let mut args = vec![
        "sts".to_string(),
        "get-session-token".into(),
        "--serial-number".into(),
        serial,
        "--token-code".into(),
        code.to_string(),
        "--output".into(),
        "json".into(),
    ];
    push_profile_region(&mut args, &cfg);
    let out = run(&program, &args)
        .await
        .map_err(|e| format!("MFA コードで認証できませんでした\n{e}"))?;
    let mut creds = parse_session_token(&out)?;
    creds.region = match cfg.region.trim() {
        "" => configured(&program, &cfg, "region").await.unwrap_or_default(),
        r => r.to_string(),
    };

    CREDS
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .insert(name.clone(), creds);
    PENDING.lock().unwrap_or_else(|e| e.into_inner()).remove(&name);
    Ok(())
}

/// 使う MFA デバイス。
///
/// 接続設定 → プロファイルの `mfa_serial` → 自分の MFA デバイスの一覧、の順に探す。
/// MFA 必須のポリシーでも、自分の MFA デバイスの一覧は MFA 無しで読めるのが普通
async fn mfa_serial(program: &std::path::Path, cfg: &ProxyConfig) -> Result<String, String> {
    let set = cfg.mfa_serial.trim();
    if !set.is_empty() {
        return Ok(set.to_string());
    }
    if let Some(s) = configured(program, cfg, "mfa_serial").await {
        return Ok(s);
    }
    let mut args = vec![
        "iam".to_string(),
        "list-mfa-devices".into(),
        "--output".into(),
        "json".into(),
    ];
    push_profile_region(&mut args, cfg);
    let found = run(program, &args)
        .await
        .ok()
        .and_then(|out| first_mfa_device(&out));
    found.ok_or_else(|| {
        "コードで認証する MFA デバイス (認証アプリなど) が見つかりませんでした。\n\
         セキュリティキー・パスキーは AWS CLI では使えません。\n\
         接続設定の「MFA デバイス」に ARN (arn:aws:iam::…:mfa/…) を入力してください"
            .to_string()
    })
}

/// `aws configure get <key>` の値 (無ければ None)
async fn configured(program: &std::path::Path, cfg: &ProxyConfig, key: &str) -> Option<String> {
    let mut args = vec!["configure".to_string(), "get".into(), key.to_string()];
    let profile = cfg.profile.trim();
    if !profile.is_empty() {
        args.push("--profile".into());
        args.push(profile.to_string());
    }
    let out = run(program, &args).await.ok()?;
    let v = out.trim();
    (!v.is_empty()).then(|| v.to_string())
}

fn push_profile_region(args: &mut Vec<String>, cfg: &ProxyConfig) {
    let profile = cfg.profile.trim();
    if !profile.is_empty() {
        args.push("--profile".into());
        args.push(profile.to_string());
    }
    let region = cfg.region.trim();
    if !region.is_empty() {
        args.push("--region".into());
        args.push(region.to_string());
    }
}

/// CLI を1回動かして標準出力を返す (失敗したら標準エラーを返す)
async fn run(program: &std::path::Path, args: &[String]) -> Result<String, String> {
    let mut cmd = Command::new(program);
    // プロファイルの credential_process などが使うコマンドも見つかるようにする
    if let Some(path) = tools::child_path() {
        cmd.env("PATH", path);
    }
    let child = cmd
        .args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true)
        .output();
    let out = tokio::time::timeout(CLI_TIMEOUT, child)
        .await
        .map_err(|_| "AWS CLI の応答がありません (30秒待ちました)".to_string())?
        .map_err(|e| format!("AWS CLI を起動できません ({}): {e}", program.display()))?;
    if out.status.success() {
        Ok(String::from_utf8_lossy(&out.stdout).into_owned())
    } else {
        let err = String::from_utf8_lossy(&out.stderr).trim().to_string();
        Err(if err.is_empty() {
            format!("AWS CLI が失敗しました ({})", out.status)
        } else {
            err
        })
    }
}

/// `get-session-token` の出力を読む
fn parse_session_token(out: &str) -> Result<TempCreds, String> {
    let bad = || "AWS CLI の応答を読めませんでした (get-session-token)".to_string();
    let v: serde_json::Value = serde_json::from_str(out).map_err(|_| bad())?;
    let c = v.get("Credentials").ok_or_else(bad)?;
    let s = |k: &str| c.get(k).and_then(|x| x.as_str()).map(str::to_string).ok_or_else(bad);
    let expires = DateTime::parse_from_rfc3339(&s("Expiration")?)
        .map_err(|_| bad())?
        .with_timezone(&Utc);
    Ok(TempCreds {
        access_key_id: Zeroizing::new(s("AccessKeyId")?),
        secret_access_key: Zeroizing::new(s("SecretAccessKey")?),
        session_token: Zeroizing::new(s("SessionToken")?),
        expires,
        region: String::new(),
    })
}

/// `iam list-mfa-devices` の出力から、コードで認証する MFA デバイスを1つ取り出す。
///
/// セキュリティキー・パスキー (`…:u2f/…`) は、6桁のコードを出さないので
/// `get-session-token` に使えない。認証アプリなど (`…:mfa/…`) だけを選ぶ
fn first_mfa_device(out: &str) -> Option<String> {
    let v: serde_json::Value = serde_json::from_str(out).ok()?;
    v.get("MFADevices")?
        .as_array()?
        .iter()
        .filter_map(|d| d.get("SerialNumber")?.as_str())
        .find(|s| s.contains(":mfa/"))
        .map(str::to_string)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn mfaのポリシーで拒否されたときだけmfaが要ると見なす() {
        let ours = "aws: [ERROR]: An error occurred (AccessDeniedException) when calling the \
            StartSession operation: User: arn:aws:iam::1:user/u is not authorized to perform: \
            ssm:StartSession on resource: arn:aws:ec2:… with an explicit deny in an \
            identity-based policy: arn:aws:iam::1:policy/Allow_self-mgmt_MFA_devices";
        assert!(looks_like_mfa_denied(ours));
        // 権限が無いだけ (明示的な拒否ではない)
        assert!(!looks_like_mfa_denied(
            "An error occurred (AccessDeniedException) … because no identity-based policy allows the ssm:StartSession action"
        ));
        // 明示的な拒否でも、MFA と関係が無いもの
        assert!(!looks_like_mfa_denied(
            "An error occurred (AccessDeniedException) … with an explicit deny in a service control policy"
        ));
        // 接続先が無いなど、拒否ではないもの
        assert!(!looks_like_mfa_denied("TargetNotConnected: i-0 is not connected (MFA)"));
    }

    #[test]
    fn しるしの行にプロファイル名を入れ_本文を続ける() {
        let msg = mfa_message("pretz-pr", Some("  拒否されました  "));
        let mut lines = msg.lines();
        assert_eq!(lines.next(), Some("AWS_MFA_REQUIRED\tpretz-pr"));
        assert_eq!(
            lines.next(),
            Some("AWS の MFA コードが必要です (プロファイル: pretz-pr)")
        );
        assert_eq!(lines.next(), Some("拒否されました"));
        // プロファイル未指定は空のまま渡し、本文では「既定」と書く
        let msg = mfa_message("", None);
        assert!(msg.starts_with("AWS_MFA_REQUIRED\t\n"));
        assert!(msg.ends_with("(プロファイル: 既定)"));
    }

    #[test]
    fn コードは6桁の数字だけ受け付ける() {
        assert!(valid_code("012345"));
        assert!(!valid_code("12345"));
        assert!(!valid_code("1234567"));
        assert!(!valid_code("12a456"));
        assert!(!valid_code("１２３４５６"));
    }

    #[test]
    fn get_session_tokenの出力を読む() {
        let out = r#"{"Credentials":{"AccessKeyId":"ASIAEXAMPLE","SecretAccessKey":"sec",
            "SessionToken":"tok","Expiration":"2026-12-14T12:00:00+00:00"}}"#;
        let c = parse_session_token(out).unwrap();
        assert_eq!(c.access_key_id.as_str(), "ASIAEXAMPLE");
        assert_eq!(c.secret_access_key.as_str(), "sec");
        assert_eq!(c.session_token.as_str(), "tok");
        assert_eq!(c.expires.to_rfc3339(), "2026-12-14T12:00:00+00:00");
        assert!(parse_session_token("{}").is_err());
        assert!(parse_session_token("not json").is_err());
    }

    #[test]
    fn mfaデバイスの一覧からコードで認証するものを選ぶ() {
        let out = r#"{"MFADevices":[{"UserName":"u","SerialNumber":"arn:aws:iam::1:mfa/u"}]}"#;
        assert_eq!(first_mfa_device(out).as_deref(), Some("arn:aws:iam::1:mfa/u"));
        // セキュリティキーが先に並んでいても、認証アプリの方を選ぶ
        let out = r#"{"MFADevices":[{"SerialNumber":"arn:aws:iam::1:u2f/u/key"},
            {"SerialNumber":"arn:aws:iam::1:mfa/phone"}]}"#;
        assert_eq!(first_mfa_device(out).as_deref(), Some("arn:aws:iam::1:mfa/phone"));
        // セキュリティキーしか無ければ見つからない扱い
        let out = r#"{"MFADevices":[{"SerialNumber":"arn:aws:iam::1:u2f/u/key"}]}"#;
        assert_eq!(first_mfa_device(out), None);
        assert_eq!(first_mfa_device(r#"{"MFADevices":[]}"#), None);
    }

    #[test]
    fn 期限の近い認証情報は使わない() {
        let now = Utc::now();
        assert!(usable(now + chrono::Duration::hours(1), now));
        assert!(!usable(now + chrono::Duration::minutes(4), now));
        assert!(!usable(now - chrono::Duration::minutes(1), now));
    }
}
