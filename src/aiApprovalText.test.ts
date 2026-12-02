import { describe, expect, it } from "vitest";
import { visibleSql } from "./aiApprovalText";

const shown = (sql: string) =>
  visibleSql(sql)
    .pieces.map((p) => p.text)
    .join("");

describe("visibleSql", () => {
  it("普通のSQLはそのまま出す", () => {
    const sql = "UPDATE users\nSET name = 'a'\n\nWHERE id = 1";
    const v = visibleSql(sql);
    expect(v.replaced).toBe(false);
    expect(shown(sql)).toBe(sql);
    expect(v.lines).toBe(4);
  });

  it("大量の空行で後ろを押しやったものは縮めて、続きが見えるようにする", () => {
    const sql = "SELECT 1;" + "\n".repeat(300) + "DROP TABLE users";
    const v = visibleSql(sql);
    expect(v.replaced).toBe(true);
    expect(shown(sql)).toContain("DROP TABLE users");
    expect(shown(sql).split("\n").length).toBeLessThan(6);
  });

  it("長い空白も縮める", () => {
    const sql = "UPDATE t SET a = 1" + " ".repeat(500) + "WHERE 1 = 1";
    const v = visibleSql(sql);
    expect(v.replaced).toBe(true);
    expect(shown(sql).length).toBeLessThan(80);
  });

  it("見えない文字と向きを変える文字は印にする", () => {
    for (const c of ["\u202E", "\u200B", "\u2066", "\uFEFF", "\u0007"]) {
      const v = visibleSql(`DELETE FROM t${c} WHERE id = 1`);
      expect(v.replaced).toBe(true);
      expect(shown(`x${c}y`)).not.toContain(c);
    }
  });

  it("日本語や絵文字は印にしない", () => {
    const sql = "UPDATE t SET memo = '日本語 😀' WHERE id = 1";
    expect(visibleSql(sql).replaced).toBe(false);
  });
});
