/** アイコン色のプリセットとスタイル生成ヘルパー */
import type { CSSProperties } from "react";
import type { ConnectionProfile, DbType } from "./types";
import { envColor } from "./types";

/** DB種別バッジの短い表示名 */
export function dbBadgeLabel(dbType: DbType): string {
  switch (dbType) {
    case "mysql":
      return "My";
    case "postgresql":
      return "Pg";
    case "sqlite":
      return "SQ";
    case "valkey":
      return "Vk";
  }
}

/**
 * 色の選択肢 (接続・フォルダ・ER図で共通)。
 *
 * 色相順に12色。明るさをそろえてあるので、
 * ダーク・ライトのどちらでも同じように見分けられる。
 * 今まで選べた8色はそのまま残してある (保存済みの色が外れないように)
 */
export const PRESET_COLORS: string[] = [
  "#f87171", // 赤
  "#fb923c", // オレンジ
  "#fbbf24", // 黄
  "#a3e635", // 黄緑
  "#34d399", // 緑
  "#2dd4bf", // 青緑
  "#22d3ee", // シアン
  "#60a5fa", // 青
  "#6366f1", // 藍
  "#a78bfa", // 紫
  "#f472b6", // ピンク
  "#94a3b8", // 灰
];

/**
 * 接続先・フォルダのアイコンで選べる色。
 *
 * PRESET_COLORS (明るめ) の下に、同じ色相の並びで濃いめの12色を足した24色。
 * メニューでは6列に並べるので、明るい色と濃い色が縦にそろう。
 * ER図の色はメニューの並びが違うので、PRESET_COLORS のまま増やさない
 */
export const CONNECTION_COLORS: string[] = [
  ...PRESET_COLORS,
  "#dc2626", // 濃い赤
  "#ea580c", // 濃いオレンジ
  "#ca8a04", // からし色
  "#65a30d", // 濃い黄緑
  "#059669", // 濃い緑
  "#0d9488", // 濃い青緑
  "#0891b2", // 濃いシアン
  "#2563eb", // 濃い青
  "#4f46e5", // 濃い藍
  "#7c3aed", // 濃い紫
  "#db2777", // 濃いピンク
  "#64748b", // 濃い灰
];

/** 色見本の名前 (色コードだけでは何色か読み上げられないため) */
export const COLOR_NAMES: Record<string, string> = {
  "#f87171": "赤",
  "#fb923c": "オレンジ",
  "#fbbf24": "黄",
  "#a3e635": "黄緑",
  "#34d399": "緑",
  "#2dd4bf": "青緑",
  "#22d3ee": "シアン",
  "#60a5fa": "青",
  "#6366f1": "藍",
  "#a78bfa": "紫",
  "#f472b6": "ピンク",
  "#94a3b8": "灰",
  "#dc2626": "濃い赤",
  "#ea580c": "濃いオレンジ",
  "#ca8a04": "からし色",
  "#65a30d": "濃い黄緑",
  "#059669": "濃い緑",
  "#0d9488": "濃い青緑",
  "#0891b2": "濃いシアン",
  "#2563eb": "濃い青",
  "#4f46e5": "濃い藍",
  "#7c3aed": "濃い紫",
  "#db2777": "濃いピンク",
  "#64748b": "濃い灰",
};

function hexToRgba(hex: string, alpha: number): string {
  const m = hex.match(/^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i);
  if (!m) return hex;
  const [r, g, b] = [m[1], m[2], m[3]].map((v) => parseInt(v, 16));
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/** バッジ(db-badge / folder-icon)用のカスタム色スタイル */
export function badgeStyle(
  color: string | undefined
): CSSProperties | undefined {
  if (!color) return undefined;
  return {
    color,
    background: hexToRgba(color, 0.14),
    borderColor: hexToRgba(color, 0.35),
  };
}

/**
 * その接続に使う色。
 *
 * 手で選んだ色があればそれを、無ければ環境の色を使う。
 * どちらも無ければ undefined (DB種別ごとの既定色になる)
 */
export function profileColor(
  profile: Pick<ConnectionProfile, "color" | "env">
): string | undefined {
  return profile.color || envColor(profile.env);
}

/** タブの色ドット用スタイル */
export function dotStyle(
  color: string | undefined
): CSSProperties | undefined {
  if (!color) return undefined;
  return {
    background: color,
    boxShadow: `0 0 6px ${hexToRgba(color, 0.6)}`,
  };
}
