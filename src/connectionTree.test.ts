import { describe, expect, it } from "vitest";
import {
  canDrop,
  connCount,
  folderPath,
  layoutToSave,
  moveItem,
  snapshotTree,
  type TreeLayout,
} from "./connectionTree";
import { emptyProfile } from "./types";
import type { ConnectionStore, FolderInfo } from "./types";

function folder(id: string, parentId?: string): FolderInfo {
  return { id, name: id.toUpperCase(), collapsed: false, parentId };
}

function conn(id: string, folderId?: string) {
  return { ...emptyProfile(), id, name: id, folderId };
}

/**
 * 見本の木
 *   A
 *   ├ B (中のフォルダ)
 *   │  └ b1
 *   └ a1
 *   C
 *   r1
 */
function store(): ConnectionStore {
  return {
    folders: [folder("a"), folder("b", "a"), folder("c")],
    connections: [conn("a1", "a"), conn("b1", "b"), conn("r1")],
    rootOrder: ["a", "c", "r1"],
  };
}

/** 比べやすいように Map を普通の形にする */
function plain(t: TreeLayout | null) {
  if (!t) return null;
  return {
    rootIds: t.rootIds,
    subFolders: Object.fromEntries(t.subFolders),
    conns: Object.fromEntries(t.conns),
  };
}

describe("snapshotTree", () => {
  it("中のフォルダは親の下に、一番上の階層には出さない", () => {
    expect(plain(snapshotTree(store()))).toEqual({
      rootIds: ["a", "c", "r1"],
      subFolders: { a: ["b"], c: [] },
      conns: { a: ["a1"], b: ["b1"], c: [] },
    });
  });

  it("3階層目や親の無いフォルダは一番上の階層として扱う", () => {
    const s: ConnectionStore = {
      folders: [folder("a"), folder("b", "a"), folder("x", "b"), folder("y", "zzz")],
      connections: [],
    };
    const t = snapshotTree(s);
    expect(t.rootIds).toEqual(["a", "x", "y"]);
    expect(t.subFolders.get("a")).toEqual(["b"]);
  });

  it("中の接続の数には中のフォルダの分も足す", () => {
    expect(connCount(snapshotTree(store()), "a")).toBe(2);
  });
});

describe("moveItem", () => {
  const t = () => snapshotTree(store());

  it("一番上のフォルダを別の一番上のフォルダの中へ入れられる", () => {
    const next = moveItem(t(), { type: "folder", id: "c" }, { type: "into-folder", id: "a" });
    expect(plain(next)).toMatchObject({
      rootIds: ["a", "r1"],
      subFolders: { a: ["b", "c"] },
    });
  });

  it("中のフォルダの前後へ落とすと、同じ親の中に並ぶ", () => {
    const next = moveItem(t(), { type: "folder", id: "c" }, { type: "before", id: "b" });
    expect(next?.subFolders.get("a")).toEqual(["c", "b"]);
  });

  it("3階層目になる置き方はできない", () => {
    // 中のフォルダの中へ
    expect(canDrop(t(), { type: "folder", id: "c" }, { type: "into-folder", id: "b" })).toBe(false);
    // 中にフォルダを持つフォルダを、どこかの中へ
    const s = store();
    s.folders.push(folder("d"));
    s.rootOrder = [...(s.rootOrder ?? []), "d"];
    const t2 = snapshotTree(s);
    expect(canDrop(t2, { type: "folder", id: "a" }, { type: "into-folder", id: "d" })).toBe(false);
    expect(canDrop(t2, { type: "folder", id: "a" }, { type: "after", id: "b" })).toBe(false);
    // 自分の中へ
    expect(canDrop(t2, { type: "folder", id: "a" }, { type: "into-folder", id: "a" })).toBe(false);
  });

  it("中のフォルダを一番上の階層へ出すと、中の接続も一緒に動く", () => {
    const next = moveItem(t(), { type: "folder", id: "b" }, { type: "after", id: "c" });
    expect(plain(next)).toEqual({
      rootIds: ["a", "c", "b", "r1"],
      subFolders: { a: [], c: [], b: [] },
      conns: { a: ["a1"], b: ["b1"], c: [] },
    });
  });

  it("フォルダの中の接続の前後にはフォルダを置けない", () => {
    expect(canDrop(t(), { type: "folder", id: "c" }, { type: "before", id: "a1" })).toBe(false);
  });

  it("接続は中のフォルダへも入れられる", () => {
    const next = moveItem(t(), { type: "conn", id: "r1" }, { type: "into-folder", id: "b" });
    expect(next?.conns.get("b")).toEqual(["b1", "r1"]);
    expect(next?.rootIds).toEqual(["a", "c"]);
  });

  it("接続を中のフォルダの前後へ落とすと、親のフォルダの接続の先頭に入る", () => {
    const next = moveItem(t(), { type: "conn", id: "r1" }, { type: "after", id: "b" });
    expect(next?.conns.get("a")).toEqual(["r1", "a1"]);
  });

  it("接続をフォルダの中の接続の前後へ並べ替えられる", () => {
    const next = moveItem(t(), { type: "conn", id: "r1" }, { type: "before", id: "b1" });
    expect(next?.conns.get("b")).toEqual(["r1", "b1"]);
  });

  it("一覧の末尾へ落とすと一番上の階層の最後に入る", () => {
    const next = moveItem(t(), { type: "conn", id: "b1" }, { type: "root-end" });
    expect(next?.rootIds).toEqual(["a", "c", "r1", "b1"]);
    expect(next?.conns.get("b")).toEqual([]);
  });
});

describe("layoutToSave", () => {
  it("親を書き込み、フォルダは一番上 → その中の順に並べる", () => {
    const s = store();
    const t = moveItem(snapshotTree(s), { type: "folder", id: "c" }, { type: "into-folder", id: "a" })!;
    const out = layoutToSave(s.folders, t);
    expect(out.folders.map((f) => [f.id, f.parentId])).toEqual([
      ["a", undefined],
      ["b", "a"],
      ["c", "a"],
    ]);
    expect(out.entries).toEqual([
      { id: "a1", folderId: "a" },
      { id: "b1", folderId: "b" },
      { id: "r1", folderId: undefined },
    ]);
    expect(out.rootOrder).toEqual(["a", "r1"]);
  });

  it("中のフォルダを外へ出すと親を外す", () => {
    const s = store();
    const t = moveItem(snapshotTree(s), { type: "folder", id: "b" }, { type: "root-end" })!;
    const b = layoutToSave(s.folders, t).folders.find((f) => f.id === "b");
    expect(b?.parentId).toBeUndefined();
  });

  it("保存し直しても同じ木に戻る", () => {
    const s = store();
    const out = layoutToSave(s.folders, snapshotTree(s));
    const again: ConnectionStore = {
      folders: out.folders,
      connections: out.entries.map((e) => conn(e.id, e.folderId)),
      rootOrder: out.rootOrder,
    };
    expect(plain(snapshotTree(again))).toEqual(plain(snapshotTree(s)));
  });
});

describe("folderPath", () => {
  it("中のフォルダは「親 / 子」で示す", () => {
    const { folders } = store();
    expect(folderPath(folders, "b")).toBe("A / B");
    expect(folderPath(folders, "a")).toBe("A");
    expect(folderPath(folders, undefined)).toBe("");
  });
});
