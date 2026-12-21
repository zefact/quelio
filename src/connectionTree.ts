/**
 * 接続先一覧の木 (フォルダ・接続の並びと親子) の組み立てと、並べ替えの計算。
 *
 * フォルダは2階層まで。一番上の階層のフォルダの中にだけフォルダを作れる。
 * フォルダの中は「中のフォルダ → 接続」の順に並べる
 * (一番上の階層だけは、フォルダと接続を混ぜて好きな順に並べられる)
 */
import type {
  ConnectionProfile,
  ConnectionStore,
  FolderInfo,
  LayoutEntry,
} from "./types";

/** 並びの写し。IDだけを持つので、動かす計算を純粋に書ける */
export interface TreeLayout {
  /** 一番上の階層 (一番上のフォルダと、どのフォルダにも入っていない接続が混在) */
  rootIds: string[];
  /** 一番上のフォルダ → 中のフォルダ */
  subFolders: Map<string, string[]>;
  /** フォルダ (どの階層でも) → 中の接続 */
  conns: Map<string, string[]>;
}

/** ドラッグしているもの */
export type DragItem = { type: "conn" | "folder"; id: string };

/** ドロップ先: 項目の前/後ろ、フォルダの中、一覧の末尾 */
export type DropTarget =
  | { type: "before"; id: string }
  | { type: "after"; id: string }
  | { type: "into-folder"; id: string }
  /** 置けない場所 (3階層目になる 等)。線は出さず、置けないことを示す */
  | { type: "denied"; id: string }
  | { type: "root-end" };

/**
 * そのフォルダの親として有効なID。
 * 親が無い・親自身がどこかの中にある・自分自身を指しているものは、一番上の階層として扱う
 * (保存時に Rust 側でも同じ規則で揃える)
 */
export function folderParent(
  folders: FolderInfo[],
  f: FolderInfo
): string | undefined {
  const pid = f.parentId;
  if (!pid || pid === f.id) return undefined;
  const p = folders.find((x) => x.id === pid);
  return p && !p.parentId ? pid : undefined;
}

/** 保存されている形から、今の並びを取り出す */
export function snapshotTree(store: ConnectionStore): TreeLayout {
  const { folders, connections } = store;
  const top = folders.filter((f) => !folderParent(folders, f));
  const subFolders = new Map<string, string[]>(top.map((f) => [f.id, []]));
  for (const f of folders) {
    const pid = folderParent(folders, f);
    if (pid) subFolders.get(pid)!.push(f.id);
  }
  const conns = new Map<string, string[]>(folders.map((f) => [f.id, []]));
  const rootConns: string[] = [];
  for (const c of connections) {
    const list = c.folderId ? conns.get(c.folderId) : undefined;
    if (list) list.push(c.id);
    else rootConns.push(c.id);
  }

  // 保存された順を優先し、そこに無いものは「フォルダ → 接続」の順で末尾に並べる
  const rootSet = new Set([...top.map((f) => f.id), ...rootConns]);
  const rootIds: string[] = [];
  for (const id of store.rootOrder ?? []) {
    if (rootSet.delete(id)) rootIds.push(id);
  }
  for (const f of top) if (rootSet.delete(f.id)) rootIds.push(f.id);
  for (const id of rootConns) if (rootSet.delete(id)) rootIds.push(id);
  return { rootIds, subFolders, conns };
}

/** 一番上のフォルダか */
export function isTopFolder(t: TreeLayout, id: string): boolean {
  return t.subFolders.has(id);
}

/** 中のフォルダなら、その親のID */
export function parentOfFolder(t: TreeLayout, id: string): string | undefined {
  for (const [pid, kids] of t.subFolders) if (kids.includes(id)) return pid;
  return undefined;
}

/** 接続が入っているフォルダのID (一番上の階層なら undefined) */
export function folderOfConn(t: TreeLayout, id: string): string | undefined {
  for (const [fid, kids] of t.conns) if (kids.includes(id)) return fid;
  return undefined;
}

/** そのフォルダの中の接続の数 (中のフォルダの分も足す) */
export function connCount(t: TreeLayout, folderId: string): number {
  const own = t.conns.get(folderId)?.length ?? 0;
  const subs = t.subFolders.get(folderId) ?? [];
  return own + subs.reduce((n, s) => n + (t.conns.get(s)?.length ?? 0), 0);
}

/** 並びから対象のIDを取り除いた写しを返す */
function without(t: TreeLayout, id: string): TreeLayout {
  const drop = (ids: string[]) => ids.filter((x) => x !== id);
  return {
    rootIds: drop(t.rootIds),
    subFolders: new Map(
      [...t.subFolders]
        .filter(([k]) => k !== id)
        .map(([k, v]) => [k, drop(v)])
    ),
    conns: new Map([...t.conns].map(([k, v]) => [k, drop(v)])),
  };
}

/** 一覧へ差し込む位置 (target が無ければ末尾) */
function insertAt(ids: string[], id: string, target?: string, after = false) {
  const i = target === undefined ? -1 : ids.indexOf(target);
  if (i < 0) ids.push(id);
  else ids.splice(after ? i + 1 : i, 0, id);
}

/**
 * フォルダを置けるか。
 * 中にフォルダを持つものは、どこかの中へは入れられない (3階層目になる)
 */
function folderMove(
  t: TreeLayout,
  id: string,
  target: DropTarget
): TreeLayout | null {
  const hasSubs = (t.subFolders.get(id)?.length ?? 0) > 0;
  /** 一番上のフォルダとして置く (中のフォルダだったなら、中身ごと一番上になる) */
  const toRoot = (anchor?: string, after = false) => {
    const next = without(t, id);
    next.subFolders.set(id, t.subFolders.get(id) ?? []);
    insertAt(next.rootIds, id, anchor, after);
    return next;
  };
  /** parent の中のフォルダとして置く */
  const toSub = (parent: string, anchor?: string, after = false) => {
    if (hasSubs || parent === id || !isTopFolder(t, parent)) return null;
    const next = without(t, id);
    const kids = next.subFolders.get(parent)!;
    insertAt(kids, id, anchor, after);
    return next;
  };

  switch (target.type) {
    case "denied":
      return null;
    case "root-end":
      return toRoot();
    case "into-folder":
      return toSub(target.id);
    case "before":
    case "after": {
      if (target.id === id) return null;
      const after = target.type === "after";
      if (t.rootIds.includes(target.id)) return toRoot(target.id, after);
      const parent = parentOfFolder(t, target.id);
      if (parent) return toSub(parent, target.id, after);
      // フォルダの中の接続の前後: 置く場所がはっきりしないので置かない
      return null;
    }
  }
}

/** 接続を動かした後の並び */
function connMove(
  t: TreeLayout,
  id: string,
  target: DropTarget
): TreeLayout | null {
  const next = without(t, id);
  switch (target.type) {
    case "denied":
      return null;
    case "root-end":
      next.rootIds.push(id);
      return next;
    case "into-folder":
      next.conns.get(target.id)?.push(id);
      return next.conns.has(target.id) ? next : null;
    case "before":
    case "after": {
      if (target.id === id) return null;
      const after = target.type === "after";
      if (t.rootIds.includes(target.id)) {
        insertAt(next.rootIds, id, target.id, after);
        return next;
      }
      // 中のフォルダの前後: 親のフォルダの中へ。
      // フォルダの中は「中のフォルダ → 接続」の順なので、接続の先頭に置く
      const parent = parentOfFolder(t, target.id);
      if (parent) {
        next.conns.get(parent)!.unshift(id);
        return next;
      }
      const folder = folderOfConn(t, target.id);
      if (!folder) return null;
      insertAt(next.conns.get(folder)!, id, target.id, after);
      return next;
    }
  }
}

/** 動かした後の並び。置けないときは null */
export function moveItem(
  t: TreeLayout,
  item: DragItem,
  target: DropTarget
): TreeLayout | null {
  return item.type === "folder"
    ? folderMove(t, item.id, target)
    : connMove(t, item.id, target);
}

/** 置けるか (ドラッグ中の表示に使う) */
export function canDrop(
  t: TreeLayout,
  item: DragItem,
  target: DropTarget
): boolean {
  return moveItem(t, item, target) !== null;
}

/**
 * 並びを、保存する形 (フォルダ一覧・接続の並び・一番上の階層の順) にする。
 * フォルダの配列は「一番上のフォルダ → その中のフォルダ」の順に並べ、親を書き込む
 */
export function layoutToSave(
  folders: FolderInfo[],
  t: TreeLayout
): { folders: FolderInfo[]; entries: LayoutEntry[]; rootOrder: string[] } {
  const byId = new Map(folders.map((f) => [f.id, f]));
  const nextFolders: FolderInfo[] = [];
  const entries: LayoutEntry[] = [];
  const done = new Set<string>();

  const putFolder = (id: string, parentId: string | undefined) => {
    const f = byId.get(id);
    if (!f || done.has(id)) return;
    done.add(id);
    nextFolders.push({ ...f, parentId });
    for (const cid of t.conns.get(id) ?? []) entries.push({ id: cid, folderId: id });
  };

  for (const id of t.rootIds) {
    if (t.subFolders.has(id)) {
      putFolder(id, undefined);
      for (const sub of t.subFolders.get(id) ?? []) putFolder(sub, id);
    } else {
      entries.push({ id, folderId: undefined });
    }
  }
  // 並びに載っていないフォルダも失わない (一番上の階層として残す)
  for (const f of folders) {
    if (!done.has(f.id)) putFolder(f.id, undefined);
  }
  return { folders: nextFolders, entries, rootOrder: t.rootIds };
}

/** 一番上の階層に並ぶもの */
export type RootItem =
  | { kind: "folder"; folder: FolderInfo }
  | { kind: "conn"; conn: ConnectionProfile };

/** 描画用に、IDの並びを実物に戻す */
export function resolveTree(store: ConnectionStore, t: TreeLayout) {
  const folderById = new Map(store.folders.map((f) => [f.id, f]));
  const connById = new Map(store.connections.map((c) => [c.id, c]));
  const rootItems: RootItem[] = [];
  for (const id of t.rootIds) {
    const f = folderById.get(id);
    if (f) rootItems.push({ kind: "folder", folder: f });
    else {
      const c = connById.get(id);
      if (c) rootItems.push({ kind: "conn", conn: c });
    }
  }
  const subFoldersOf = (id: string) =>
    (t.subFolders.get(id) ?? [])
      .map((x) => folderById.get(x))
      .filter((f): f is FolderInfo => !!f);
  const connsOf = (id: string) =>
    (t.conns.get(id) ?? [])
      .map((x) => connById.get(x))
      .filter((c): c is ConnectionProfile => !!c);
  return { rootItems, subFoldersOf, connsOf };
}

/** 接続の入っているフォルダの道筋 (「親 / 子」。一番上の階層なら空) */
export function folderPath(folders: FolderInfo[], id: string | undefined): string {
  const f = folders.find((x) => x.id === id);
  if (!f) return "";
  const pid = folderParent(folders, f);
  const parent = pid ? folders.find((x) => x.id === pid) : undefined;
  return parent ? `${parent.name} / ${f.name}` : f.name;
}
