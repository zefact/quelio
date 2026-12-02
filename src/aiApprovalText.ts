/**
 * AIの許可ダイアログに出すSQLを、見落としのない形にする。
 *
 * 全文をそのまま出していても、次のような書き方では後半が目に入らない:
 * - 改行や空白を大量に挟んで、続きを枠の外 (スクロールの先) へ押しやる
 * - 幅の無い文字や、文字の並びを逆に見せる制御文字 (U+202E など) で、
 *   書かれている順と違う並びに見せる
 *
 * こうした部分は印に置き換えて出し、置き換えたことも知らせる。
 * コピーで渡すのは元のSQLのまま (印は表示だけ)
 */

/** 表示の1かたまり。`mark` は元の文字を置き換えた印 */
export interface SqlPiece {
  text: string;
  mark?: boolean;
}

export interface VisibleSql {
  pieces: SqlPiece[];
  /** 置き換えた箇所があるか */
  replaced: boolean;
  lines: number;
}

/** これより長く続く空白は縮めて出す */
const LONG_SPACES = 16;
/** これより多く続く空行は縮めて出す */
const LONG_BLANK_LINES = 2;

/**
 * 見えない・並びを変える文字。
 * - 幅の無い文字 (U+200B〜U+200D, U+2060, U+FEFF)
 * - 書く向きを変える制御 (U+200E/U+200F, U+202A〜U+202E, U+2066〜U+2069)
 * - そのほかの制御文字 (改行・タブを除く)
 */
// eslint-disable-next-line no-control-regex
const INVISIBLE = /[\u0000-\u0008\u000B-\u001F\u007F-\u009F\u00AD\u200B-\u200F\u2028-\u202E\u2060-\u206F\uFEFF]/;

function codePoint(c: string): string {
  return "U+" + (c.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, "0");
}

export function visibleSql(sql: string): VisibleSql {
  const pieces: SqlPiece[] = [];
  let replaced = false;
  let plain = "";
  const flush = () => {
    if (plain) pieces.push({ text: plain });
    plain = "";
  };
  const mark = (text: string) => {
    flush();
    pieces.push({ text, mark: true });
    replaced = true;
  };

  const text = sql.replace(/\r\n?/g, "\n");
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    // 空行が続く
    if (c === "\n") {
      let j = i;
      while (j < text.length && /[\n \t]/.test(text[j])) j++;
      const run = text.slice(i, j);
      const newlines = run.split("\n").length - 1;
      if (newlines > LONG_BLANK_LINES + 1) {
        plain += "\n";
        mark(`⋯ 空行 ${newlines - 1} 行を省いて表示 ⋯`);
        plain += "\n";
        i = j;
        continue;
      }
      plain += c;
      i++;
      continue;
    }
    // 空白が長く続く
    if (c === " " || c === "\t") {
      let j = i;
      while (j < text.length && (text[j] === " " || text[j] === "\t")) j++;
      if (j - i > LONG_SPACES) {
        plain += " ";
        mark(`⋯ 空白 ${j - i} 文字 ⋯`);
        plain += " ";
      } else {
        plain += text.slice(i, j);
      }
      i = j;
      continue;
    }
    if (INVISIBLE.test(c)) {
      mark(`⟨${codePoint(c)}⟩`);
      i++;
      continue;
    }
    plain += c;
    i++;
  }
  flush();
  return { pieces, replaced, lines: text.split("\n").length };
}
