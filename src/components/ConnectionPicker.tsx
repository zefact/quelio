import { useEffect, useMemo, useRef, useState } from "react";
import {
  badgeStyle,
  COLOR_NAMES,
  CONNECTION_COLORS,
  dbBadgeLabel,
  profileColor,
} from "../colors";
import { usePopupPosition } from "../hooks/usePopupPosition";
import { useResizableWidth } from "../hooks/useResizableWidth";
import type {
  ConnectionProfile,
  ConnectionStore,
  FolderInfo,
  LayoutEntry,
  WorkTab,
} from "../types";
import { ConfirmDialog } from "./ConfirmDialog";
import { ConnectionForm } from "./ConnectionForm";
import { routeChip } from "../connectRoute";
import { envListLabel } from "../connectionEnvHint";
import { PickerHome } from "./PickerHome";
import { IconButton } from "./IconButton";
import { PaneSplitter } from "./SidePane";
import { useDismiss } from "../hooks/useDismiss";
import { imeBusy } from "../ime";
import { isProfileDirty } from "../connectionDirty";
import { emptyProfile } from "../types";
import {
  connCount,
  isTopFolder,
  moveItem,
  layoutToSave,
  parentOfFolder,
  resolveTree,
  snapshotTree,
  type DragItem,
  type DropTarget,
  type TreeLayout,
} from "../connectionTree";

interface Props {
  tab: WorkTab;
  store: ConnectionStore;
  /** フォルダを作る (parentId を渡すとその中に作る) */
  onCreateFolder: (parentId?: string) => Promise<FolderInfo | null>;
  /** お試し用のサンプルSQLite DBを作って開く */
  onOpenSample: () => void;
  /** ヘルプを開く (ホームの入口) */
  onOpenHelp: () => void;
  /** 編集画面からホームへ戻る (書きかけの確認はこのコンポーネントで出す) */
  onGoHome: () => void;
  /** 接続先を複製して、新しい接続として編集を始める */
  onDuplicate: (profile: ConnectionProfile) => void;
  /** 一覧の右クリックから接続先を削除する (確認はここで出す。失敗したら例外を投げること) */
  onDeleteConnection: (id: string) => void | Promise<void>;
  /** ホームでのピン留めの付け外し */
  onSetConnPinned: (id: string, pinned: boolean) => void;
  /** ホームの「最近接続した接続先」から外す (接続先そのものは残す) */
  onForgetRecent: (id: string) => void;
  /** フォルダを削除する (確認はこのコンポーネントで出す。失敗したら例外を投げること) */
  onDeleteFolder: (id: string) => void | Promise<void>;
  onLayout: (
    folders: FolderInfo[],
    order: LayoutEntry[],
    rootOrder: string[]
  ) => void;
  /** 接続のアイコン色を変更 (undefinedで既定色に戻す) */
  onSetConnColor: (id: string, color: string | undefined) => void;
  onChangeProfile: (profile: ConnectionProfile) => void;
  onSelectFavorite: (profile: ConnectionProfile) => void;
  onNewFavorite: () => void;
  onSave: () => void;
  /** 接続先を削除する (確認はConnectionForm側で出す。失敗したら例外を投げること) */
  onDelete: () => void | Promise<void>;
  onTest: () => void;
  onConnect: (profile: ConnectionProfile) => void;
}

interface MenuState {
  x: number;
  y: number;
  target:
    | { kind: "blank" }
    | { kind: "folder"; id: string }
    | { kind: "conn"; id: string };
}

function FolderIcon({ open }: { open: boolean }) {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" aria-hidden>
      <path
        d={
          open
            ? "M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v1H5.5L3 16V7Zm0 9 2.2-6H22l-2.4 6.7A2 2 0 0 1 17.7 18H5a2 2 0 0 1-2-2Z"
            : "M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z"
        }
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** 未接続タブの中身: 保存済み接続の一覧(フォルダ+D&D対応) + 編集フォーム */
export function ConnectionPicker({
  tab,
  store,
  onCreateFolder,
  onOpenSample,
  onOpenHelp,
  onGoHome,
  onDuplicate,
  onDeleteConnection,
  onSetConnPinned,
  onForgetRecent,
  onDeleteFolder,
  onLayout,
  onSetConnColor,
  onChangeProfile,
  onSelectFavorite,
  onNewFavorite,
  onSave,
  onDelete,
  onTest,
  onConnect,
}: Props) {
  const { profile, testResult, error, busy } = tab;
  const [sideWidth, startResize, nudgeSide] = useResizableWidth(272, 200, 480);
  /**
   * 「新しい接続を作る」を押したか。
   *
   * 何も選んでいないときはホームを出すので、新規作成の画面はこれが立っているときだけ見せる。
   * タブの状態として持つので (onNewFavorite で立つ)、別のタブへ移って戻っても入力画面のまま
   */
  const newForm = !!tab.newConnForm;
  /**
   * ホームから接続し始めたか。
   *
   * 接続すると、そのタブに接続先の内容が入る。
   * そのままだと接続しているあいだ「接続の編集」が開いてしまい、
   * 一瞬だけ触れる画面になるので、接続し終わるまでホームのまま待たせる。
   * 失敗したときもホームに残し、理由をホームに出す
   * (いきなり編集画面へ飛ぶと、何が起きたのか分かりにくいため)
   */
  const [waitHome, setWaitHome] = useState(false);
  useEffect(() => {
    if (busy !== "connect" && !error) setWaitHome(false);
  }, [busy, error]);

  /** 何も選んでおらず、新規作成でもないならホームを出す */
  const showHome = (!profile.id && !newForm) || waitHome;

  /**
   * つなぐ。
   *
   * ホームから始めたときだけ、繋ぎ終わるまでホームを出したままにする
   * (編集画面の「接続」から呼ぶときは showHome が false なので立たない)
   */
  const connect = (p: ConnectionProfile) => {
    setWaitHome(showHome);
    onConnect(p);
  };

  /**
   * 書きかけ (保存していない変更) があるか。
   *
   * 比べる相手は、保存済みの同じ接続先 (新規作成なら空のフォーム)。
   * ホームを出している間は編集していないので、書きかけは無い
   */
  const savedProfile = useMemo(
    () =>
      profile.id
        ? (store.connections.find((c) => c.id === profile.id) ?? null)
        : newForm
          ? emptyProfile()
          : null,
    [profile.id, store.connections, newForm]
  );
  const dirty = !showHome && isProfileDirty(profile, savedProfile);
  /** 書きかけを捨てる確認を出しているときの、確認後にする操作 */
  const [leaving, setLeaving] = useState<(() => void) | null>(null);
  /**
   * フォームの中身を差し替える操作の前に通す。
   * 書きかけがあれば確認を出し、無ければそのまま進める
   */
  const guard = (fn: () => void) => {
    const go = () => {
      setWaitHome(false);
      fn();
    };
    if (dirty) setLeaving(() => go);
    else go();
  };
  /** 一覧の絞り込み (名前・ホスト・データベース名・ユーザー) */
  const [filter, setFilter] = useState("");
  /** 右クリックから削除しようとしている接続先 */
  const [deletingConn, setDeletingConn] = useState<ConnectionProfile | null>(
    null
  );

  const [menu, setMenu] = useState<MenuState | null>(null);
  // メニューが画面の外へはみ出さないように位置を補正する
  const [menuRef, menuStyle] = usePopupPosition<HTMLDivElement>(
    menu?.x ?? 0,
    menu?.y ?? 0
  );
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState("");
  const dragItem = useRef<DragItem | null>(null);
  /** ドラッグ中か (「一番下へ移動」エリアの案内を出すために使う) */
  const [dragging, setDragging] = useState(false);
  const [dropTarget, setDropTarget] = useState<DropTarget | null>(null);

  const { folders, connections } = store;
  /** 絞り込みに当たった接続先 (絞り込んでいないときは null で、ふだんの木を出す) */
  const filtered = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return null;
    return connections.filter((c) =>
      [c.name, c.host, c.database ?? "", c.user].some((v) =>
        v.toLowerCase().includes(q)
      )
    );
  }, [connections, filter]);
  /** 削除の確認中のフォルダ (中の接続がどうなるかを見せてから消す) */
  const [deletingFolder, setDeletingFolder] = useState<FolderInfo | null>(null);

  /** 今の並び (IDだけ)。動かす計算はこれを元に connectionTree で行う */
  const tree = useMemo(() => snapshotTree(store), [store]);
  const { rootItems, subFoldersOf, connsOf } = useMemo(
    () => resolveTree(store, tree),
    [store, tree]
  );

  // メニューは画面のどこかをクリックしたら閉じる
  useDismiss(!!menu, () => setMenu(null));

  // ---------- 並び順の保存 ----------

  /** 並びを保存する (フォルダの属性を変えたときは next に渡す) */
  const saveLayout = (t: TreeLayout, next: FolderInfo[] = folders) => {
    const out = layoutToSave(next, t);
    onLayout(out.folders, out.entries, out.rootOrder);
  };

  /** フォルダの属性 (開閉・名前・色) を変えつつ、並び順は維持して保存する */
  const updateFolders = (next: FolderInfo[]) => saveLayout(tree, next);

  /** すべてのフォルダを閉じる / 開く (中のフォルダも含む) */
  const setAllCollapsed = (collapsed: boolean) => {
    if (folders.every((f) => f.collapsed === collapsed)) return;
    updateFolders(folders.map((f) => ({ ...f, collapsed })));
  };

  const toggleFolder = (id: string) => {
    updateFolders(
      folders.map((f) => (f.id === id ? { ...f, collapsed: !f.collapsed } : f))
    );
  };

  const commitRename = () => {
    if (renamingId) {
      const name = renameText.trim() || "(無名)";
      updateFolders(folders.map((f) => (f.id === renamingId ? { ...f, name } : f)));
    }
    setRenamingId(null);
  };

  /** フォルダを作って、すぐ名前を打てるようにする (parentId があればその中に作る) */
  const startCreateFolder = async (parentId?: string) => {
    setMenu(null);
    const folder = await onCreateFolder(parentId);
    if (folder) {
      setRenamingId(folder.id);
      setRenameText(folder.name);
    }
  };

  /** メニュー対象のアイコン色を変更 */
  const applyColor = (color: string | undefined) => {
    if (!menu) return;
    if (menu.target.kind === "folder") {
      const id = menu.target.id;
      updateFolders(folders.map((f) => (f.id === id ? { ...f, color } : f)));
    } else if (menu.target.kind === "conn") {
      onSetConnColor(menu.target.id, color);
    }
    setMenu(null);
  };

  // ---------- D&D ----------

  /** WebKitではsetDataを呼ばないとドラッグが開始されない */
  const handleDragStart = (e: React.DragEvent, item: DragItem) => {
    dragItem.current = item;
    setDragging(true);
    e.dataTransfer.setData("text/plain", item.id);
    e.dataTransfer.effectAllowed = "move";
  };

  const handleDragEnd = () => {
    dragItem.current = null;
    setDragging(false);
    setDropTarget(null);
  };

  const handleDrop = (e: React.DragEvent, target: DropTarget | null) => {
    e.preventDefault();
    e.stopPropagation();
    const item = dragItem.current;
    dragItem.current = null;
    setDragging(false);
    setDropTarget(null);
    if (!item || !target) return;
    // 置けない場所 (3階層目になる 等) は何もしない
    const next = moveItem(tree, item, target);
    if (next) saveLayout(next);
  };

  const dragOver = (e: React.DragEvent, target: DropTarget | null) => {
    e.preventDefault();
    e.stopPropagation();
    // 置けない場所では「不可」のカーソルにする
    e.dataTransfer.dropEffect =
      target && target.type !== "denied" ? "move" : "none";
    setDropTarget((cur) =>
      JSON.stringify(cur) === JSON.stringify(target) ? cur : target
    );
  };

  /** 置けない場所なら denied に置き換える (線を出さず、置けないことを示す) */
  const orDenied = (target: DropTarget, id: string): DropTarget => {
    const item = dragItem.current;
    if (!item || item.id === id) return target;
    return moveItem(tree, item, target) ? target : { type: "denied", id };
  };

  /** 接続項目上のドロップ位置: 上半分なら前へ、下半分なら後ろへ挿入 */
  const connDropTarget = (e: React.DragEvent, id: string): DropTarget => {
    const r = e.currentTarget.getBoundingClientRect();
    const target: DropTarget =
      e.clientY > r.top + r.height / 2
        ? { type: "after", id }
        : { type: "before", id };
    return orDenied(target, id);
  };

  /**
   * フォルダ行のドロップ位置。
   * 中に入れられるときは 上端/下端=フォルダの前後、中央=フォルダの中。
   * 入れられないとき (中のフォルダへフォルダを 等) は 上半分/下半分=前後
   */
  const folderDropTarget = (e: React.DragEvent, id: string): DropTarget => {
    const r = e.currentTarget.getBoundingClientRect();
    const ratio = (e.clientY - r.top) / (r.height || 1);
    const item = dragItem.current;
    const into: DropTarget = { type: "into-folder", id };
    if (item && item.id !== id && moveItem(tree, item, into)) {
      if (ratio < 0.28) return orDenied({ type: "before", id }, id);
      if (ratio > 0.72) return orDenied({ type: "after", id }, id);
      return into;
    }
    return orDenied(
      ratio > 0.5 ? { type: "after", id } : { type: "before", id },
      id
    );
  };

  // ---------- 右クリックメニュー ----------

  const openMenu = (e: React.MouseEvent, target: MenuState["target"]) => {
    e.preventDefault();
    e.stopPropagation();
    setMenu({ x: e.clientX, y: e.clientY, target });
  };

  // ---------- 描画 ----------

  /** 右クリックした接続先 (接続先の上で開いたときだけ) */
  const menuConn =
    menu?.target.kind === "conn"
      ? connections.find(
          (x) => menu.target.kind === "conn" && x.id === menu.target.id
        )
      : undefined;

  const renderConnItem = (c: ConnectionProfile) => (
    <li key={c.id}>
      <button
        className={
          "connection-item has-tooltip tooltip-left" +
          (c.id === profile.id ? " selected" : "") +
          (dropTarget?.type === "before" && dropTarget.id === c.id
            ? " drop-before"
            : "") +
          (dropTarget?.type === "after" && dropTarget.id === c.id
            ? " drop-after"
            : "") +
          (dropTarget?.type === "denied" && dropTarget.id === c.id
            ? " drop-denied"
            : "")
        }
        // 絞り込み中は木の形が見えないので、並べ替えさせない
        draggable={!filtered}
        onDragStart={(e) => handleDragStart(e, { type: "conn", id: c.id })}
        onDragEnd={handleDragEnd}
        onDragOver={(e) => dragOver(e, connDropTarget(e, c.id))}
        onDrop={(e) => handleDrop(e, connDropTarget(e, c.id))}
        onClick={() => {
          // 編集中のものをもう一度押しても、書きかけを捨てて読み直さない
          if (c.id === profile.id && !showHome) return;
          guard(() => onSelectFavorite(c));
        }}
        onDoubleClick={() => guard(() => connect(c))}
        onContextMenu={(e) => openMenu(e, { kind: "conn", id: c.id })}
        data-tooltip="クリック: 編集 / ダブルクリック: 接続する"
      >
        <span className={`db-badge ${c.dbType}`} style={badgeStyle(profileColor(c))}>
          {dbBadgeLabel(c.dbType)}
        </span>
        <span className="connection-info">
          <span className="connection-name">
            {c.name || "(無名)"}
            {/* 未設定のままでは本番を本番として扱えないので、一覧でも示す */}
            {!c.env && (
              <span className="home-card-env unset">{envListLabel(c.env)}</span>
            )}
          </span>
          <span className="connection-host">
            {/* SQLiteはホスト:ポートを持たないのでファイルパスを出す */}
            {c.dbType === "sqlite" ? (
              (c.database ?? "(ファイル未設定)")
            ) : (
              <>
                {routeChip(c) && (
                  <span className="ssh-chip">{routeChip(c)}</span>
                )}
                {c.host}:{c.port}
              </>
            )}
          </span>
        </span>
      </button>
    </li>
  );

  const renderFolderItem = (f: FolderInfo) => {
    const subs = subFoldersOf(f.id);
    const children = connsOf(f.id);
    const top = isTopFolder(tree, f.id);
    return (
      <li
        key={f.id}
        /* 前後の線はフォルダ全体 (見出し＋中身) の外側に出す。
           見出しの下に出すと「フォルダの中に入る」ように見えてしまうため */
        className={
          "folder-group" +
          (dropTarget?.type === "before" && dropTarget.id === f.id
            ? " drop-before"
            : "") +
          (dropTarget?.type === "after" && dropTarget.id === f.id
            ? " drop-after"
            : "")
        }
      >
        <button
          className={
            "folder-item has-tooltip tooltip-left" +
            (dropTarget?.type === "into-folder" && dropTarget.id === f.id
              ? " drop-into"
              : "") +
            (dropTarget?.type === "denied" && dropTarget.id === f.id
              ? " drop-denied"
              : "")
          }
          draggable={renamingId !== f.id}
          onDragStart={(e) => handleDragStart(e, { type: "folder", id: f.id })}
          onDragEnd={handleDragEnd}
          onDragOver={(e) => dragOver(e, folderDropTarget(e, f.id))}
          onDrop={(e) => handleDrop(e, folderDropTarget(e, f.id))}
          onClick={() => toggleFolder(f.id)}
          onContextMenu={(e) => openMenu(e, { kind: "folder", id: f.id })}
          data-tooltip={
            top
              ? "クリック: 開閉 / ドラッグ: 並べ替え (中央へ落とすとフォルダに入ります。フォルダも入れられます)"
              : "クリック: 開閉 / ドラッグ: 並べ替え (中央へ落とすとフォルダに入ります)"
          }
        >
          <span className={"chevron" + (f.collapsed ? "" : " open")} aria-hidden>
            ▸
          </span>
          <span className="folder-icon" style={badgeStyle(f.color)}>
            <FolderIcon open={!f.collapsed} />
          </span>
          {renamingId === f.id ? (
            <input
              className="folder-rename mono"
              value={renameText}
              autoFocus
              // 作った直後の「新しいフォルダ」をそのまま打ち替えられるよう、全体を選んでおく
              onFocus={(e) => e.currentTarget.select()}
              onChange={(e) => setRenameText(e.target.value)}
              onBlur={commitRename}
              onKeyDown={(e) => {
                // 日本語入力の変換中のEnter/Escは拾わない (確定・取り消しの操作のため)
                if (imeBusy(e)) return;
                if (e.key === "Enter") commitRename();
                if (e.key === "Escape") setRenamingId(null);
              }}
              onClick={(e) => e.stopPropagation()}
            />
          ) : (
            <span className="folder-name">{f.name}</span>
          )}
          <span className="folder-count">{connCount(tree, f.id)}</span>
        </button>
        {!f.collapsed && subs.length + children.length > 0 && (
          <ul className="connection-list folder-children">
            {subs.map(renderFolderItem)}
            {children.map(renderConnItem)}
          </ul>
        )}
      </li>
    );
  };

  return (
    <div className="picker">
      {/* 保存済み接続一覧 */}
      <aside
        className="picker-side"
        style={{ width: sideWidth }}
        // ページ内検索の対象外 (この一覧には専用の絞り込みがある)
        data-find-skip
      >
        <div className="picker-side-head">
          <span className="picker-side-title">接続先</span>
          <span className="panel-count">{connections.length}</span>
          <span className="toolbar-spacer" />
          {/* 絞り込み中は木を出していないので、開閉しても見た目が変わらない */}
          {folders.length > 0 && !filtered && (
            <>
              <IconButton
                className="pane-icon-btn"
                tipLeft
                label="すべてのフォルダを開く"
                disabled={folders.every((f) => !f.collapsed)}
                onClick={() => setAllCollapsed(false)}
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden>
                  <path
                    d="m7 15 5 5 5-5M7 9l5-5 5 5"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </IconButton>
              <IconButton
                className="pane-icon-btn"
                tipLeft
                label="すべてのフォルダを閉じる"
                disabled={folders.every((f) => f.collapsed)}
                onClick={() => setAllCollapsed(true)}
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden>
                  <path
                    d="m7 20 5-5 5 5M7 4l5 5 5-5"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </IconButton>
            </>
          )}
          {/* 一番よく使う入口なので、＋だけにせず文字を添えて主ボタンの色にする */}
          <IconButton
            className="btn-primary picker-new-btn"
            tipLeft
            label="新しい接続先を作成"
            onClick={() => guard(onNewFavorite)}
          >
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" aria-hidden>
              <path
                d="M12 5v14M5 12h14"
                stroke="currentColor"
                strokeWidth="3"
                strokeLinecap="round"
              />
            </svg>
            新規
          </IconButton>
        </div>

        {/* 接続先が増えても探せるように、名前・ホストで絞り込む */}
        {connections.length > 0 && (
          <input
            className="filter-input picker-filter"
            placeholder="絞り込み (名前・ホスト・データベース)…"
            aria-label="接続先を絞り込む"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            onKeyDown={(e) => {
              if (imeBusy(e)) return;
              if (e.key === "Escape") setFilter("");
            }}
          />
        )}

        <div
          className="connection-tree"
          onContextMenu={(e) => openMenu(e, { kind: "blank" })}
          /* 項目の隙間に落ちたときの受け皿。どこに入るか示せないので線は出さない */
          onDragOver={(e) => {
            e.preventDefault();
            e.dataTransfer.dropEffect = "move";
            setDropTarget(null);
          }}
          onDrop={(e) => handleDrop(e, { type: "root-end" })}
        >
          <ul className="connection-list">
            {filtered
              ? filtered.map(renderConnItem)
              : rootItems.map((item) =>
                  item.kind === "conn"
                    ? renderConnItem(item.conn)
                    : renderFolderItem(item.folder)
                )}
            {filtered && filtered.length === 0 && (
              <li className="connection-empty">該当する接続先がありません。</li>
            )}
            {connections.length === 0 && folders.length === 0 && (
              /* 作り方やサンプルDBは右のホームに出しているので、ここは一言だけ */
              <li className="connection-empty">保存済みの接続先がありません。</li>
            )}
          </ul>
          {/* 一番下の受け皿。フォルダの外 (ルート階層の末尾) へ移動できる */}
          <div
            className={
              "root-drop-area" +
              (dragging ? " active" : "") +
              (dropTarget?.type === "root-end" ? " drop-into" : "")
            }
            onDragOver={(e) => dragOver(e, { type: "root-end" })}
            onDrop={(e) => handleDrop(e, { type: "root-end" })}
          >
            {dragging && (
              <span className="root-drop-hint">
                ここへドロップでフォルダの外 (一番下) へ移動
              </span>
            )}
          </div>
        </div>

      </aside>

      <PaneSplitter
        width={sideWidth}
        onStartResize={startResize}
        onNudge={nudgeSide}
        label="接続先の一覧の幅"
      />

      {/* 何も選んでいないときはホーム、選んだら編集フォーム */}
      <div className="picker-main">
        {showHome ? (
          <PickerHome
            connections={connections}
            onConnect={connect}
            onTogglePin={onSetConnPinned}
            onForget={onForgetRecent}
            onNew={() => guard(onNewFavorite)}
            onOpenSample={onOpenSample}
            onOpenHelp={onOpenHelp}
            connecting={busy === "connect"}
            connectingId={busy === "connect" ? profile.id : null}
            // ホームから接続して失敗したときの理由 (編集画面へは飛ばさない)
            error={waitHome && busy !== "connect" ? error : null}
            onEditFailed={() => setWaitHome(false)}
          />
        ) : (
          <>
        <header className="main-head">
          <button
            className="btn-ghost home-back"
            onClick={() => guard(onGoHome)}
          >
            ← ホーム
          </button>
          <h1>{profile.id ? "接続先の編集" : "新しい接続先"}</h1>
          {profile.id && <span className="profile-id mono">{profile.name}</span>}
          {dirty && (
            <span
              className="dirty-mark has-tooltip"
              data-tooltip="まだ保存していない変更があります"
            >
              ● 未保存
            </span>
          )}
        </header>

        <ConnectionForm
          profile={profile}
          onChange={onChangeProfile}
          onSave={onSave}
          onDelete={onDelete}
          onTest={onTest}
          onConnect={() => connect(profile)}
          testing={busy === "test"}
          saving={busy === "save"}
          connecting={busy === "connect"}
        />

        {testResult && (
          <div className={`result-banner ${testResult.success ? "ok" : "ng"}`}>
            <span className="dot" aria-hidden />
            <strong>{testResult.success ? "接続成功" : "接続失敗"}</strong>
            <span className="result-detail">
              {testResult.message}
              {testResult.serverVersion && (
                <span className="mono"> — {testResult.serverVersion}</span>
              )}
              <span className="elapsed">{testResult.elapsedMs}ms</span>
            </span>
          </div>
        )}
        {error && (
          <div className="result-banner ng">
            <span className="dot" aria-hidden />
            <strong>エラー</strong>
            <span className="result-detail">{error}</span>
          </div>
        )}
          </>
        )}
      </div>

      {/* 右クリックメニュー */}
      {menu && (
        <div
          className="context-menu"
          ref={menuRef}
          style={menuStyle}
          onMouseDown={(e) => e.stopPropagation()}
        >
          {/* 接続先: 開く (接続する) → 編集 → 複製 → 削除 の順に並べる */}
          {menuConn &&
            (() => {
              const c = menuConn;
              return (
                <>
                  <button
                    className="context-item"
                    onClick={() => {
                      setMenu(null);
                      guard(() => connect(c));
                    }}
                  >
                    接続する
                  </button>
                  <button
                    className="context-item"
                    onClick={() => {
                      setMenu(null);
                      if (c.id === profile.id && !showHome) return;
                      guard(() => onSelectFavorite(c));
                    }}
                  >
                    編集
                  </button>
                  <button
                    className="context-item has-tooltip"
                    data-tooltip="同じ設定で新しい接続先を作ります (パスワードは入れ直してください)"
                    onClick={() => {
                      setMenu(null);
                      guard(() => onDuplicate(c));
                    }}
                  >
                    複製
                  </button>
                  <div className="context-sep" />
                </>
              );
            })()}
          <button
            className="context-item"
            onClick={() => {
              setMenu(null);
              guard(onNewFavorite);
            }}
          >
            新しい接続先を作成
          </button>
          <button className="context-item" onClick={() => startCreateFolder()}>
            フォルダを作成
          </button>
          {/* フォルダは2階層まで。一番上のフォルダの中にだけ作れる */}
          {menu.target.kind === "folder" &&
            isTopFolder(tree, menu.target.id) &&
            (() => {
              const parentId = menu.target.id;
              return (
                <button
                  className="context-item"
                  onClick={() => startCreateFolder(parentId)}
                >
                  このフォルダの中にフォルダを作成
                </button>
              );
            })()}
          {menu.target.kind !== "blank" &&
            (() => {
              // 今の色に印を付ける (色が多いので、どれを選んでいるか見失わないように)
              const t = menu.target;
              const current =
                t.kind === "folder"
                  ? folders.find((f) => f.id === t.id)?.color
                  : menuConn?.color;
              return (
                <>
                  <div className="color-row">
                    {CONNECTION_COLORS.map((color) => (
                      <button
                        key={color}
                        className={
                          "color-swatch has-tooltip" +
                          (color === current ? " checked" : "")
                        }
                        style={{ background: color }}
                        data-tooltip={COLOR_NAMES[color] ?? color}
                        aria-label={`アイコンの色: ${COLOR_NAMES[color] ?? color}`}
                        aria-pressed={color === current}
                        onClick={() => applyColor(color)}
                      />
                    ))}
                  </div>
                  <button
                    className="context-item"
                    disabled={!current}
                    onClick={() => applyColor(undefined)}
                  >
                    色を既定に戻す
                  </button>
                </>
              );
            })()}
          {menu.target.kind === "folder" && (
            <>
              <button
                className="context-item"
                onClick={() => {
                  const f = folders.find(
                    (x) => menu.target.kind === "folder" && x.id === menu.target.id
                  );
                  if (f) {
                    setRenamingId(f.id);
                    setRenameText(f.name);
                  }
                  setMenu(null);
                }}
              >
                名前を変更
              </button>
              <button
                className="context-item danger"
                onClick={() => {
                  if (menu.target.kind === "folder") {
                    const id = menu.target.id;
                    setDeletingFolder(folders.find((f) => f.id === id) ?? null);
                  }
                  setMenu(null);
                }}
              >
                フォルダを削除
              </button>
            </>
          )}
          {menu.target.kind === "conn" && (
            <>
              <div className="context-sep" />
              <button
                className="context-item danger"
                onClick={() => {
                  setMenu(null);
                  if (menuConn) setDeletingConn(menuConn);
                }}
              >
                接続先を削除
              </button>
            </>
          )}
        </div>
      )}

      {leaving && (
        <ConfirmDialog
          title="保存していない変更があります"
          target={profile.name || `${profile.host}:${profile.port}`}
          confirmLabel="変更を破棄"
          onCancel={() => setLeaving(null)}
          onConfirm={() => {
            const go = leaving;
            setLeaving(null);
            go();
          }}
        >
          編集中の接続先の変更は、まだ保存されていません。
          このまま移ると、変更は失われます。残すときは、キャンセルして「保存」を押してください。
        </ConfirmDialog>
      )}

      {deletingConn && (
        <ConfirmDialog
          title="接続先を削除します"
          target={deletingConn.name || `${deletingConn.host}:${deletingConn.port}`}
          confirmLabel="削除する"
          onCancel={() => setDeletingConn(null)}
          onConfirm={async () => {
            await onDeleteConnection(deletingConn.id);
            setDeletingConn(null);
          }}
        >
          ホスト・ユーザー・パスワード・SSHの設定がまとめて消えます。
          取り消しはできません。 (設定 &gt; バックアップ
          で書き出しておくと復元できます)
        </ConfirmDialog>
      )}

      {deletingFolder && (
        <ConfirmDialog
          title="フォルダを削除します"
          confirmLabel="削除する"
          target={deletingFolder.name}
          onCancel={() => setDeletingFolder(null)}
          onConfirm={async () => {
            await onDeleteFolder(deletingFolder.id);
            setDeletingFolder(null);
          }}
        >
          {(() => {
            const id = deletingFolder.id;
            const n = tree.conns.get(id)?.length ?? 0;
            const subs = tree.subFolders.get(id)?.length ?? 0;
            const parent = parentOfFolder(tree, id);
            const parentName = folders.find((f) => f.id === parent)?.name;
            // 中身は消さずに、ひとつ上の階層へ出す
            const dest = parentName
              ? `親のフォルダ「${parentName}」`
              : "一覧の一番下 (フォルダの外)";
            const parts = [
              subs > 0 ? `中のフォルダ ${subs} 件` : "",
              n > 0 ? `接続 ${n} 件` : "",
            ].filter(Boolean);
            return parts.length > 0
              ? `${parts.join("と")}は削除されず、${dest}へ移動します。`
              : "このフォルダには何も入っていません。";
          })()}
        </ConfirmDialog>
      )}
    </div>
  );
}
