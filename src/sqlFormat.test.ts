import { describe, expect, it } from "vitest";
import { formatSql, formatSqlPart } from "./sqlFormat";
import { defaultSqlFormat } from "./types";
import type { SqlFormatSettings } from "./types";

/** 既定から一部だけ変えた設定を作る */
function opts(patch: Partial<SqlFormatSettings> = {}): SqlFormatSettings {
  return { ...defaultSqlFormat(), ...patch };
}

const SAMPLE = "select a, b from t where a = 1 and b = 2";

describe("formatSql", () => {
  it("パラメータを含むSQLを整形できる", () => {
    /*
     * 指定を入れる前は、MySQL・SQLiteで `:name` が構文エラーになっていた。
     * パラメータ入りのSQLは整形できない、という状態だった
     */
    for (const db of ["mysql", "postgresql", "sqlite"] as const) {
      const out = formatSql("select * from t where a = :id and b = @nm", db);
      expect(out, db).toContain(":id");
      expect(out, db).toContain("@nm");
      // 名前が割られていないこと (`@ nm` になると壊れる)
      expect(out, db).not.toMatch(/[:@]\s+\w/);
    }
  });

  it("文字列の中のコロンはパラメータにしない", () => {
    const out = formatSql("select ':a' as memo, :a from t", "mysql");
    expect(out).toContain("':a'");
    expect(out).toContain(":a");
  });

  it("キーワードを大文字にして字下げする", () => {
    const out = formatSql("select a from t where b = 1", "mysql");
    expect(out.split("\n")[0]).toBe("SELECT");
    expect(out).toContain("FROM");
    expect(out).toContain("WHERE");
  });

  it("MySQLのREPLACE関数を文と取り違えない", () => {
    // REPLACE INTO と読まれると、関数なのに改行が入ってしまう
    const out = formatSql("select replace(a, 'x', 'y') from t", "mysql");
    // 関数の名前は書いたとおりのまま (整形器も関数の大小は変えない)
    expect(out).toContain("replace(");
    expect(out).not.toMatch(/replace\s*\n/i);
  });

  it("TRUNCATE関数の行も字下げする", () => {
    /*
     * TRUNCATE文と読まれると、その行から字下げが 0 に戻ってしまい、
     * 続く行までまとめて左へ寄る
     */
    const out = formatSql(
      "select a, TRUNCATE(x * 1.1, 0) as v, b from t",
      "mysql"
    );
    for (const line of out.split("\n")) {
      if (line.includes("TRUNCATE(") || line.trim().startsWith("b")) {
        expect(line, out).toMatch(/^\s+\S/);
      }
    }
    expect(out).toContain("TRUNCATE(");
  });

  it("文としてのTRUNCATEはそのまま整形する", () => {
    const out = formatSql("truncate table t", "mysql");
    expect(out).toContain("TRUNCATE TABLE");
  });

  it("INSERT関数・REPEAT関数も文と取り違えない", () => {
    const ins = formatSql("select a, INSERT(s, 1, 2, 'x') as v, b from t", "mysql");
    expect(ins).toContain("INSERT(");
    expect(ins.split("\n").filter((l) => l.includes("INSERT("))[0]).toMatch(
      /^\s+\S/
    );
    const rep = formatSql("select a, REPEAT('-', 3) as v, b from t", "mysql");
    expect(rep.split("\n").filter((l) => l.includes("REPEAT("))[0]).toMatch(
      /^\s+\S/
    );
  });

  it("整形できないSQLは例外にする", () => {
    // 閉じていない引用符など (呼び出し側でエラーを出す)
    expect(() => formatSql("select ''' from", "mysql")).toThrow();
  });
});

describe("整形の設定", () => {
  it("設定を渡さないときは、既定を渡したときと同じ形になる", () => {
    expect(formatSql(SAMPLE, "mysql")).toBe(
      formatSql(SAMPLE, "mysql", defaultSqlFormat())
    );
  });

  it("カンマの位置を行末にできる", () => {
    const out = formatSql(SAMPLE, "mysql", opts({ commaStyle: "trailing" }));
    expect(out).toContain("  a,\n");
    expect(out).not.toContain(", b");
  });

  it("キーワードを小文字・そのままにできる", () => {
    expect(formatSql(SAMPLE, "mysql", opts({ keywordCase: "lower" }))).toContain(
      "select"
    );
    expect(
      formatSql("SeLeCt a from t", "mysql", opts({ keywordCase: "preserve" }))
    ).toContain("SeLeCt");
  });

  it("字下げを4つ空け・タブにできる", () => {
    expect(formatSql(SAMPLE, "mysql", opts({ indent: "4" }))).toContain("\n    a");
    expect(formatSql(SAMPLE, "mysql", opts({ indent: "tab" }))).toContain("\n\ta");
  });

  it("AND・OR を行末に置ける", () => {
    const before = formatSql(SAMPLE, "mysql", opts({ logicalNewline: "before" }));
    const after = formatSql(SAMPLE, "mysql", opts({ logicalNewline: "after" }));
    expect(before).toContain("\n  AND b = 2");
    expect(after).toContain("a = 1 AND\n");
  });

  it("キーワードの幅をそろえる字下げにできる", () => {
    const left = formatSql(SAMPLE, "mysql", opts({ indentStyle: "tabularLeft" }));
    // 「SELECT」と値が同じ行に並ぶ
    expect(left.split("\n")[0]).toMatch(/^SELECT\s+a$/);
    const right = formatSql(SAMPLE, "mysql", opts({ indentStyle: "tabularRight" }));
    expect(right.split("\n")[0]).toMatch(/^\s+SELECT a$/);
  });

  it("ONを次の行に出して、条件を一段下げられる", () => {
    const sql =
      "select * from m_users a inner join m_shop b on a.user_id = b.user_id";
    const same = formatSql(sql, "mysql", opts({ onClause: "same" }));
    expect(same).toContain("INNER JOIN m_shop b ON a.user_id = b.user_id");

    const out = formatSql(sql, "mysql", opts({ onClause: "newline" }));
    expect(out).toContain(
      ["  INNER JOIN m_shop b", "  ON", "    a.user_id = b.user_id"].join("\n")
    );
  });

  it("結合条件の続き (AND) も一緒に一段下げる", () => {
    const out = formatSql(
      "select * from a inner join b on a.id = b.id and a.k = b.k where a.x = 1 and a.y = 2",
      "mysql",
      opts({ onClause: "newline" })
    );
    expect(out).toContain(["  ON", "    a.id = b.id", "    AND a.k = b.k"].join("\n"));
    // WHERE の AND は下げない (結合条件ではないため)
    expect(out).toContain(["WHERE", "  a.x = 1", "  AND a.y = 2"].join("\n"));
  });

  it("USING の JOIN はそのまま (ONが無いため)", () => {
    const out = formatSql(
      "select * from a join b using (id)",
      "mysql",
      opts({ onClause: "newline" })
    );
    expect(out).toContain("JOIN b USING (id)");
  });

  it("字下げの設定に合わせて条件を下げる", () => {
    const sql = "select * from a join b on a.id = b.id";
    expect(formatSql(sql, "mysql", opts({ onClause: "newline", indent: "4" })))
      .toContain(["    ON", "        a.id = b.id"].join("\n"));
    expect(formatSql(sql, "mysql", opts({ onClause: "newline", indent: "tab" })))
      .toContain(["\tON", "\t\ta.id = b.id"].join("\n"));
  });

  it("知らない値が入っていても既定で整形する", () => {
    const broken = {
      commaStyle: "sideways",
      keywordCase: "shout",
      indent: "9",
      logicalNewline: "middle",
      indentStyle: "diagonal",
      onClause: "sideways",
    } as unknown as SqlFormatSettings;
    expect(formatSql(SAMPLE, "mysql", broken)).toBe(formatSql(SAMPLE, "mysql"));
  });
});

describe("コメントを含むSQLの整形", () => {
  /*
   * コメントに挟まれたカンマは、整形器が単独の行に出す。
   * そのカンマを次の列へ移したあと、空行が残っていた
   */
  it("コメントの次の行が空かない", () => {
    const out = formatSql(
      ["select a", "  , b", "  -- , c", "  -- , d", "", "  , e", "from t"].join(
        "\n"
      ),
      "mysql"
    );
    expect(out).toContain(
      ["  , b", "  -- , c", "  -- , d", "  , e"].join("\n")
    );
    expect(out).not.toMatch(/\n\s*\n/);
  });

  it("コメント行にカンマを付けない (付くとSQLが壊れる)", () => {
    const out = formatSql("select a, /* 略 */ b, c from t", "mysql");
    for (const line of out.split("\n")) {
      expect(line.trim(), out).not.toMatch(/^,\s*(--|#|\/\*)/);
    }
  });

  it("副問い合わせを閉じた行のONも次の行へ出す", () => {
    const out = formatSql(
      "select * from a inner join (select x from u group by x) tod on tod.x = a.x",
      "mysql",
      opts({ onClause: "newline" })
    );
    expect(out).toContain(["  ) tod", "  ON", "    tod.x = a.x"].join("\n"));
  });
});

describe("選んだ部分だけの整形", () => {
  const o = opts({ commaStyle: "trailing", keywordCase: "upper", indent: "2" });

  it("条件の並びだけを選んでも整形できる", () => {
    expect(formatSqlPart("a.id=b.id and b.flag=1", "WHERE ", "mysql", o)).toBe(
      "a.id = b.id\nAND b.flag = 1"
    );
  });

  it("2行目以降に、選択が始まる行の字下げを付ける", () => {
    const out = formatSqlPart("where a=1 and b=2", "    ", "mysql", o);
    expect(out).toBe(["WHERE", "      a = 1", "      AND b = 2"].join("\n"));
  });

  it("行をまるごと選んだときは、前後の空白と改行をそのまま残す", () => {
    const out = formatSqlPart("    where a=1\n", "", "mysql", o);
    expect(out).toBe(["    WHERE", "      a = 1", ""].join("\n"));
  });

  it("前の行の終わりから選んだときは、選択の最後の行の字下げを使う", () => {
    const out = formatSqlPart("\n\twhere a=1", "select *", "mysql", o);
    expect(out).toBe(["", "\tWHERE", "\t  a = 1"].join("\n"));
  });

  it("空白しか選んでいなければ何もしない", () => {
    expect(formatSqlPart("  \n ", "", "mysql", o)).toBeNull();
  });

  it("整形できない選び方は例外にする", () => {
    expect(() => formatSqlPart("where s = 'abc", "", "mysql", o)).toThrow();
  });
});
