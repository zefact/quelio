//! プレースホルダ (:name) への値の埋め込み。
//!
//! 値は文字列として埋め込むが、
//! 判定 (文の分割・読み取り専用・危険なSQL) は埋め込む前に済ませる。
//! こうすると、値が「何が実行されるか」を左右できない

use super::*;

/// SQLに埋め込むパラメータの値。
///
/// 値をプレースホルダのまま渡す (バインド変数にする) のが理想だが、
/// PostgreSQLは列の型が分からないと値を送れず、sqlxはプリペアド時の
/// パラメータを必ずバイナリ形式で送るため、型未指定で送ることもできない。
/// そのため埋め込みは文字列のままにし、代わりに
/// **判定 (文の分割・読み取り専用・危険なSQL) はすべて埋め込む前に済ませる**。
/// こうすると、値が「何が実行されるか」を左右できなくなる
#[derive(Debug, Clone, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ParamValue {
    pub value: String,
    /// "auto" (推測) / "string" (常に囲む) / "number" ・ "raw" (そのまま)
    #[serde(default)]
    pub kind: String,
}

/// 文字列リテラルとして囲む。
///
/// `'` は重ねる。バックスラッシュがエスケープとして働く接続 (MySQLの既定) では
/// `\` も重ねる。重ねないと `'a\'` のように文字列が閉じず、
/// 後ろのSQLまで値の一部として読まれてしまう
fn quote_literal(d: Dialect, text: &str) -> String {
    let body = if d.backslash_escape {
        text.replace('\\', "\\\\")
    } else {
        text.to_string()
    };
    format!("'{}'", body.replace('\'', "''"))
}

/// `-12` `3.5` のような、そのまま数値として書ける形か
fn looks_number(t: &str) -> bool {
    let body = t.strip_prefix('-').unwrap_or(t);
    let mut parts = body.splitn(2, '.');
    let int = parts.next().unwrap_or("");
    if int.is_empty() || !int.bytes().all(|b| b.is_ascii_digit()) {
        return false;
    }
    match parts.next() {
        None => true,
        Some(frac) => !frac.is_empty() && frac.bytes().all(|b| b.is_ascii_digit()),
    }
}

/// 入力値をSQLリテラルにする
pub fn format_param(d: Dialect, v: &ParamValue) -> String {
    let t = v.value.trim();
    match v.kind.as_str() {
        "string" => quote_literal(d, t),
        "number" | "raw" => {
            if t.is_empty() {
                "NULL".to_string()
            } else {
                t.to_string()
            }
        }
        // "auto" とそれ以外 (未知の指定は安全側=文字列として扱う)
        _ => {
            if t.is_empty() {
                return "''".to_string();
            }
            if t.eq_ignore_ascii_case("null") {
                return "NULL".to_string();
            }
            if looks_number(t) {
                return t.to_string();
            }
            /*
             * 自分で 'ABC' と囲んだ値は、その中身を文字列として扱う。
             * そのまま通すと `'' OR 1=1 --'` のような値が条件として効いてしまう
             * (SQLの断片を入れたいときは kind に "raw" を選ぶ)
             */
            let chars: Vec<char> = t.chars().collect();
            if chars.len() >= 2 && chars[0] == '\'' && chars[chars.len() - 1] == '\'' {
                let inner: String = chars[1..chars.len() - 1].iter().collect();
                return quote_literal(d, &inner.replace("''", "'"));
            }
            quote_literal(d, t)
        }
    }
}

/// パラメータの値が、選んだ型として書ける形かを確かめる。
///
/// 「数値」と「そのまま」はクォートせずSQLへ入るので、
/// 値がSQLの意味を変えてしまわないよう、入れる前に見ておく
/// (「そのまま」はSQLの断片を入れるための指定なので中身は見ない。
///  文を増やせないことは、値を入れた後のSQLで別途確かめる)
pub fn check_params(
    values: &std::collections::HashMap<String, ParamValue>,
) -> Result<(), String> {
    for (name, v) in values {
        let t = v.value.trim();
        if t.is_empty() {
            continue;
        }
        if v.kind == "number" && !looks_number(t) {
            return Err(format!(
                "パラメータ :{name} は「数値」ですが、数値ではない値が入っています: {t}\n\
                 数値以外を入れるときは、型を「文字列」か「そのまま」にしてください"
            ));
        }
    }
    Ok(())
}

/// パラメータ名の1文字目に使える文字 (画面側の sqlParams.ts と揃える)。
/// 文字 (日本語を含む) と `_` だけ。`「` `、` `。` などの記号は名前にしない
fn name_start(c: char) -> bool {
    c.is_alphabetic() || c == '_'
}

/// パラメータ名の2文字目以降に使える文字 (文字・数字・`_`)
fn name_char(c: char) -> bool {
    c.is_alphanumeric() || c == '_'
}

/// コードの字句の中でパラメータを置き換える
fn fill_code(d: Dialect, code: &str, values: &std::collections::HashMap<String, ParamValue>) -> String {
    let chars: Vec<char> = code.chars().collect();
    let mut out = String::with_capacity(code.len());
    let mut i = 0;
    while i < chars.len() {
        let c = chars[i];
        if c == ':' || c == '@' {
            // PostgreSQLのキャスト (::type) とシステム変数 (@@var) は名前ではない
            if chars.get(i + 1) == Some(&c) {
                out.push(c);
                out.push(c);
                i += 2;
                continue;
            }
            let start = i + 1;
            if chars.get(start).copied().is_some_and(name_start) {
                let mut j = start + 1;
                while j < chars.len() && name_char(chars[j]) {
                    j += 1;
                }
                let name: String = chars[start..j].iter().collect();
                if let Some(v) = values.get(&name) {
                    out.push_str(&format_param(d, v));
                    i = j;
                    continue;
                }
            }
        }
        out.push(c);
        i += 1;
    }
    out
}

/**
 * MySQLのユーザー変数のうち、SQLの中で値を入れているものの名前 (小文字)。
 *
 * `SET @x = …` / `SET @a = 1, @b = 2` / `@x := …` / `… INTO @a, @b` の形。
 * こうした `@名前` は変数として使っているので、パラメータとして置き換えない
 * (画面側の sqlParams.ts の `userVars` と同じ見分け方)。
 * MySQL以外では `@` はユーザー変数ではないので、空を返す
 */
pub fn assigned_user_vars(d: Dialect, sql: &str) -> std::collections::HashSet<String> {
    let mut out = std::collections::HashSet::new();
    // `#` のコメントと実行可能コメントがあるのはMySQLの方言だけ
    if !(d.hash_comment && d.exec_comment) {
        return out;
    }
    // 文字列・コメントは中身を伏せ、値の1字 (`0`) に置き換えて読む
    let mut code = String::new();
    for t in &lex(d, sql).toks {
        if t.semi {
            code.push(';');
        } else if t.hidden {
            let comment = t.raw.starts_with("--") || t.raw.starts_with('#') || t.raw.starts_with("/*");
            code.push_str(if comment || t.raw.is_empty() { " " } else { " 0 " });
        } else {
            code.push_str(&t.raw);
        }
    }
    let chars: Vec<char> = code.chars().collect();
    let n = chars.len();
    let next_non_space = |mut j: usize| {
        while j < n && chars[j].is_whitespace() {
            j += 1;
        }
        j
    };
    let mut head = String::new();
    let mut prev = String::new();
    let mut depth = 0usize;
    let mut in_into = false;
    let mut i = 0;
    while i < n {
        let c = chars[i];
        if c == '@' {
            if chars.get(i + 1) == Some(&'@') {
                i += 2;
                while i < n && name_char(chars[i]) {
                    i += 1;
                }
                prev = "lit".into();
                continue;
            }
            if chars.get(i + 1).copied().is_some_and(name_start) {
                let mut j = i + 2;
                while j < n && name_char(chars[j]) {
                    j += 1;
                }
                let name: String = chars[i + 1..j].iter().collect();
                let after = next_non_space(j);
                let walrus = chars.get(after) == Some(&':') && chars.get(after + 1) == Some(&'=');
                let into = in_into && (prev == "INTO" || prev == ",");
                let set = head == "SET"
                    && depth == 0
                    && (prev == "SET" || prev == ",")
                    && chars.get(after) == Some(&'=');
                if walrus || into || set {
                    out.insert(name.to_lowercase());
                }
                prev = "var".into();
                i = j;
                continue;
            }
        }
        if name_start(c) {
            let mut j = i + 1;
            while j < n && name_char(chars[j]) {
                j += 1;
            }
            let word: String = chars[i..j].iter().collect::<String>().to_uppercase();
            if head.is_empty() {
                head = word.clone();
            }
            in_into = word == "INTO";
            prev = word;
            i = j;
            continue;
        }
        if !c.is_whitespace() {
            match c {
                ';' => {
                    head.clear();
                    depth = 0;
                }
                '(' => depth += 1,
                ')' => depth = depth.saturating_sub(1),
                _ => {}
            }
            if c != ',' {
                in_into = false;
            }
            prev = c.to_string();
        }
        i += 1;
    }
    out
}

/// SQL中のパラメータ (`:name` / `@name`) を値に置き換える。
///
/// 文字列リテラルとコメントの中は置き換えない (字句解析は分割と同じもの)。
/// **判定を済ませた後に呼ぶこと** — 値が文の切れ目や
/// 読み取り専用の判定に影響しないのが、この順番の目的
pub fn substitute_params(
    d: Dialect,
    sql: &str,
    values: &std::collections::HashMap<String, ParamValue>,
) -> String {
    if values.is_empty() {
        return sql.to_string();
    }
    // SQLの中で値を入れている MySQL のユーザー変数は、パラメータではない
    let vars = assigned_user_vars(d, sql);
    let filtered;
    let values = if vars.is_empty() {
        values
    } else {
        filtered = without_user_vars(values, &vars);
        &filtered
    };
    let lexed = lex(d, sql);
    let mut out = String::with_capacity(sql.len());
    for t in &lexed.toks {
        if t.hidden {
            out.push_str(&t.raw);
        } else {
            out.push_str(&fill_code(d, &t.raw, values));
        }
    }
    out
}

/// 値を入れているユーザー変数の名前を、パラメータの値から除く
pub fn without_user_vars(
    values: &std::collections::HashMap<String, ParamValue>,
    vars: &std::collections::HashSet<String>,
) -> std::collections::HashMap<String, ParamValue> {
    values
        .iter()
        .filter(|(k, _)| !vars.contains(&k.to_lowercase()))
        .map(|(k, v)| (k.clone(), v.clone()))
        .collect()
}
