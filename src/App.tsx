import { useEffect, useMemo, useReducer, useRef, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import "./App.css";
import {
  addSqlHistory,
  cancelQuery,
  checkDangerousSql,
  connectSession,
  createFolder,
  createSampleDatabase,
  deleteConnection,
  deleteFolder,
  disconnectSession,
  getAppSettings,
  getSqlParams,
  getTxnState,
  listConnections,
  listTables,
  mcpApprovalRespond,
  mcpPendingApprovals,
  openConsole,
  openCsvWindow,
  openDiff,
  openEr,
  openSchema,
  runQuery,
  saveConnection,
  saveSqlParams,
  schemaSnapshot,
  tableDetail,
  testConnection,
  trustSshHost,
  updateLayout,
} from "./api";
import { listen } from "@tauri-apps/api/event";
import { AboutDialog } from "./components/AboutDialog";
import { AiApprovalDialog } from "./components/AiApprovalDialog";
import { ConfirmDialog } from "./components/ConfirmDialog";
import { afterDangerCheck } from "./components/queryGuard";
import { ConnectionPicker } from "./components/ConnectionPicker";
import { QuickOpen } from "./components/QuickOpen";
import type { QuickAction } from "./quickActions";
import { ShortcutHelp } from "./components/ShortcutHelp";
import { HelpDialog } from "./components/help/HelpDialog";
import { MOD } from "./keyLabel";
import { KvSessionView } from "./components/KvSessionView";
import { SessionView } from "./components/SessionView";
import { TabBar } from "./components/TabBar";
import { SettingsModal } from "./components/SettingsModal";
import { SqlParamModal } from "./components/SqlParamModal";
import { DangerousSqlConfirm } from "./components/DangerousSqlConfirm";
import { UpdateBanner } from "./components/UpdateBanner";
import { setUpdateRiskCheck } from "./updater";
import type { UpdateRisk } from "./updater";
import { extractParams, guessParamColumn, isNumericType } from "./sqlParams";
import type { ParamKind, ParamValue } from "./sqlParams";
import { createReqSeq } from "./reqSeq";
import { handoffRun } from "./paramRequest";
import { runScope } from "./runTicket";
import type { RunTicket } from "./runTicket";
import type { ParamRequest } from "./paramRequest";
import { buildSchemaTips } from "./columnTips";
import * as aiApproval from "./aiApproval";
import type { AiApproval } from "./aiApproval";
import * as aiOpenSql from "./aiOpenSql";
import type { OpenSqlEvent } from "./aiOpenSql";
import { buildSchemaLabels } from "./columnLabels";
import { buildTableSelect, tableKey } from "./tableSql";
import { dropFilters, recallFilter, rememberFilter } from "./tableFilterStore";
import {
  dropTableViews,
  stashTableView,
  takeTableView,
} from "./tableViewCache";
import type {
  ConnectionProfile,
  ConnectionStore,
  DangerousStatement,
  EditorOptions,
  FolderInfo,
  LayoutEntry,
  QuerySheet,
  SchemaEntry,
  TableInfo,
  TableTab,
  WorkTab,
} from "./types";
import type { SheetPane, TableDataPane } from "./components/panes";
import {
  activeSheetOf,
  emptyProfile,
  emptySheet,
  emptyTab,
  emptyTableData,
  newSheetId,
  type TabEditorState,
  type TabKvState,
  type TabTableData,
} from "./types";
import { emitAppEvent, SAVE_SQL_EVENT } from "./appEvents";
import { tabsReducer } from "./tabsReducer";
import { TabActionsProvider, useStableActions } from "./components/tabActions";
import { parseHostAsk, stripHostMark, type SshHostAsk } from "./sshTrust";
import { askAwsMfa, parseMfaAsk, stripMfaMark } from "./awsMfa";
import { AwsMfaDialog } from "./components/AwsMfaDialog";
import {
  loadWorkspace,
  MAX_SHEETS,
  storeWorkspace,
  toSaved,
  toTab,
} from "./workspace";
import { imeBusy } from "./ime";

let tabSeq = 1;
function newTabKey(): string {
  return `tab-${tabSeq++}-${Math.random().toString(36).slice(2, 8)}`;
}

function App() {
  const [store, setStore] = useState<ConnectionStore>({
    folders: [],
    connections: [],
  });
  /*
   * タブの状態は reducer にまとめてある (遷移は tabsReducer.ts)。
   * 呼び出し側は今までどおり updateTab / patch* を使う
   */
  const [tabs, dispatch] = useReducer(tabsReducer, undefined, () => [
    emptyTab("tab-0"),
  ]);
  /*
   * 最新のタブ一覧。
   * 画面へ渡すハンドラを毎回作り直さずに済ませるため、
   * ハンドラの中からは state ではなくこちらを見る
   * (state を直接見ると、作った時点の内容に固定されてしまう)
   */
  const tabsRef = useRef(tabs);
  tabsRef.current = tabs;
  /** キーからタブを取り出す (常に最新の状態) */
  const tabOf = (key: string) => tabsRef.current.find((t) => t.key === key);
  const [activeKey, setActiveKey] = useState("tab-0");
  const [showSettings, setShowSettings] = useState(false);
  // macOSのメニュー「Quelioについて」から開く (Windowsは︙メニューから)
  const [showAbout, setShowAbout] = useState(false);
  /** 別ウィンドウを開けなかったときの表示 (握りつぶすと無反応に見えるため) */
  const [winError, setWinError] = useState<string | null>(null);
  /** 接続先のクイックオープン (⌘K) を出しているか */
  const [quickOpen, setQuickOpen] = useState(false);
  /** ショートカット一覧 (⌘/) を出しているか */
  const [showShortcuts, setShowShortcuts] = useState(false);
  /** ヘルプ (⌘K・ホーム・メニューバーから開く) を出しているか */
  const [showHelp, setShowHelp] = useState(false);
  /**
   * SSH踏み台のホスト鍵の確認 (初回接続・鍵が変わったとき)。
   * ホスト鍵を見せて確認してもらい、承諾されたら記録して接続し直す
   */
  const [sshTrust, setSshTrust] = useState<
    | (SshHostAsk & {
        key: string;
        profile: ConnectionProfile;
        /** 確認のあとに行うこと (接続 / 接続テスト) */
        then: "connect" | "test";
      })
    | null
  >(null);
  /** SQLパラメータ入力モーダルの状態 (実行を保留した内容) */
  /*
   * データタブの絞り込み条件に、取り返しのつかないSQLが混ざっていたときの確認待ち。
   *
   * 「条件」の欄に書いた文字列も、SQLエディタに書いたときと同じように扱う。
   * 経路によって守りが変わると、同じ文字列でも確認が出たり出なかったりする
   */
  const [dataDanger, setDataDanger] = useState<{
    key: string;
    stmts: DangerousStatement[];
    go: () => void;
  } | null>(null);
  const [paramReq, setParamReq] = useState<ParamRequest | null>(null);
  /** パラメータ型推測用のスキーマキャッシュ (セッション:DB → スキーマ) */
  const schemaCache = useRef(new Map<string, SchemaEntry[]>());
  /**
   * 取得ごとの通し番号 (「タブ:用途」ごとに数える)。
   *
   * 同じ場所へ続けて問い合わせると、先に投げたほうが後で返ることがある。
   * 投げたときの番号が最新でなくなっていたら、その結果は捨てる
   * (捨てないと、新しい内容を古い内容で上書きしてしまう)
   */
  const reqSeq = useRef(createReqSeq());

  /**
   * スキーマの控えを捨てる (定義を変えたあとに呼ぶ)。
   *
   * 残したままにすると、SQLパラメータの型推測と結果ヘッダのカラム説明が
   * 変更前の定義のままになる
   */
  const dropSchemaCache = (key: string) => {
    for (const k of [...schemaCache.current.keys()]) {
      if (k.startsWith(`${key}:`)) schemaCache.current.delete(k);
    }
  };

  /** 新しい番号を発行する */
  const startReq = (scope: string) => reqSeq.current.start(scope);

  /** 発行した番号がまだ最新か (古ければ結果を捨てる) */
  const isLatestReq = (scope: string, n: number) =>
    reqSeq.current.isLatest(scope, n);

  /**
   * このタブで待っている実行要求をすべて古くする。
   *
   * 入力画面の取り消し・確定と、タブを閉じたときに呼ぶ。
   * 「押した後に取り消した」要求が、後から画面を開き直さないようにする
   */
  const dropRuns = (key: string) => reqSeq.current.drop(runScope(key));

  /** 入力画面を閉じる (待っている要求もここで捨てる) */
  const closeParamReq = (key: string) => {
    dropRuns(key);
    setParamReq(null);
  };

  const reload = async () => {
    try {
      setStore(await listConnections());
    } catch {
      /* 起動直後の読込失敗は個別タブで表示されるため無視 */
    }
  };

  // ---------- フォルダ・並べ替え ----------

  const handleCreateFolder = async (
    parentId?: string,
  ): Promise<FolderInfo | null> => {
    try {
      const folder = await createFolder("新しいフォルダ", parentId);
      await reload();
      return folder;
    } catch {
      return null;
    }
  };

  /** フォルダ削除 (失敗は呼び出し元の確認ダイアログに出す) */
  const handleDeleteFolder = async (id: string) => {
    await deleteFolder(id);
    await reload();
  };

  /** 接続のアイコン色を変更 */
  const handleSetConnColor = async (id: string, color: string | undefined) => {
    const conn = store.connections.find((c) => c.id === id);
    if (!conn) return;
    try {
      await saveConnection({ ...conn, color });
      await reload();
    } catch {
      /* 無視 */
    }
  };

  /** ホームのピン留めを付け外しする */
  const handleSetConnPinned = async (id: string, pinned: boolean) => {
    const conn = store.connections.find((c) => c.id === id);
    if (!conn) return;
    try {
      await saveConnection({ ...conn, pinned });
      await reload();
    } catch {
      /* 無視 */
    }
  };

  /**
   * ホームの「最近つないだ接続」から外す。
   *
   * 接続先そのものは残し、最後に繋いだ時刻だけを消す
   * (時刻が無いものは「最近」に出さない作りになっている)
   */
  const handleForgetRecent = async (id: string) => {
    const conn = store.connections.find((c) => c.id === id);
    if (!conn) return;
    try {
      await saveConnection({ ...conn, lastUsedAt: undefined });
      await reload();
    } catch {
      /* 無視 */
    }
  };

  /**
   * 「最後に繋いだ時刻」を記録する (ホームの並びに使う)。
   *
   * 画面が持っているプロファイルは編集中かもしれないので、
   * 保存済みのほうを読んで時刻だけ足す
   */
  const touchConnection = async (id: string) => {
    if (!id) return;
    const conn = store.connections.find((c) => c.id === id);
    if (!conn) return;
    try {
      await saveConnection({ ...conn, lastUsedAt: new Date().toISOString() });
      await reload();
    } catch {
      /* 記録できなくても接続には影響しないので黙って諦める */
    }
  };

  /** フォルダ構成・並び順の変更を保存 (楽観的更新) */
  const handleLayout = async (
    folders: FolderInfo[],
    order: LayoutEntry[],
    rootOrder?: string[],
  ) => {
    setStore((s) => {
      const byId = new Map(s.connections.map((c) => [c.id, c]));
      const ordered: ConnectionProfile[] = [];
      for (const e of order) {
        const conn = byId.get(e.id);
        if (conn) {
          ordered.push({ ...conn, folderId: e.folderId });
          byId.delete(e.id);
        }
      }
      ordered.push(...byId.values());
      return {
        folders,
        connections: ordered,
        rootOrder: rootOrder ?? s.rootOrder,
      };
    });
    try {
      await updateLayout(folders, order, rootOrder);
    } catch {
      await reload();
    }
  };

  /** 前回の作業状態を復元し終えたか (終わるまで保存しない) */
  const restored = useRef(false);

  useEffect(() => {
    (async () => {
      let loaded: ConnectionStore;
      try {
        loaded = await listConnections();
      } catch {
        // 接続先を読めないまま復元すると、接続先なしの状態で
        // 上書き保存してしまうため、この起動では復元も保存もしない
        return;
      }
      setStore(loaded);
      /*
       * 前回の書きかけSQL (シート) を戻すかどうかは設定で決める (既定は戻さない)。
       * 接続タブは戻さないので、起動時はいつも接続先を選ぶところから始まる。
       * 戻さない設定でも、書きかけSQLを消さないよう読み込みだけは行い、
       * 自動保存を止めないようにする
       */
      const restoreSheets = await getAppSettings()
        .then((s) => s.restoreSheets)
        .catch(() => false);
      const saved = await loadWorkspace();
      // 読めなかった場合は、空の状態で上書きしないよう保存も止める。
      // 黙って止めると「保存されない」ことに気づけないので画面にも出す
      if (!saved.ok) {
        setWinError(
          "前回の書きかけSQLを読めませんでした。" +
            "書きかけのSQLを失わないよう、この起動では保存しません " +
            "(設定フォルダの workspace.json を消すと次回から保存します)",
        );
        return;
      }
      // 中身が壊れていると組み立てで落ちることがある。
      // そのまま抜けると自動保存が止まったままになるので、ここで受け止める
      let built: WorkTab | null;
      try {
        built = saved.data ? toTab(saved.data, newTabKey()) : null;
      } catch {
        setWinError(
          "前回の書きかけSQLが壊れていました。" +
            "書きかけのSQLを失わないよう、この起動では保存しません " +
            "(設定フォルダの workspace.json を消すと次回から保存します)",
        );
        return;
      }
      if (built && restoreSheets) {
        dispatch({ type: "replace", tabs: [built] });
        setActiveKey(built.key);
      }
      restored.current = true;
    })();
  }, []);

  /*
   * ウィンドウを閉じるときの確認。
   *
   * 切断するとサーバー側でトランザクションが巻き戻るため、
   * 未確定の変更が残っていたら一度止めて知らせる。
   *
   * この listener を付けた時点で、閉じる操作はアプリ側の責任になる
   * (Tauri は「止められなかったとき」に destroy を呼ぶだけ)。
   * そのため必ず自分で止めてから、閉じると決めたときに destroy を呼ぶ。
   * 途中で何かに失敗しても閉じられるよう、判定は try で包む
   */
  useEffect(() => {
    const win = getCurrentWindow();
    let unlisten: (() => void) | undefined;
    let disposed = false;
    void win
      .onCloseRequested(async (e) => {
        e.preventDefault();
        try {
          const names: string[] = [];
          let busy = false;
          for (const t of tabsRef.current) {
            if (!t.connected) continue;
            const risk = await closeRisk(t.key);
            if (risk) {
              names.push(t.profile.name || t.profile.host);
              busy ||= risk === "busy";
            }
          }
          if (names.length > 0) {
            setCloseWarn({ kind: "window", names, busy });
            return;
          }
        } catch {
          /* 読めなかった場合は止めない */
        }
        await closeWindow();
      })
      .then((f) => {
        if (disposed) f();
        else {
          unlisten = f;
          unlistenClose.current = f;
        }
      });
    return () => {
      disposed = true;
      unlisten?.();
      unlistenClose.current = null;
    };
    // 一度だけ登録する (中で見ているのは ref なので古くならない)
  }, []);

  // タブと書きかけSQLを自動保存する (変化が止まってから書く)
  const savedText = useRef("");
  useEffect(() => {
    if (!restored.current) return;
    const data = toSaved(tabs, activeKey);
    const text = JSON.stringify(data);
    if (text === savedText.current) return;
    const timer = window.setTimeout(() => {
      // 書けたことを確認してから「保存済み」とみなす
      storeWorkspace(data).then((ok) => {
        if (ok) savedText.current = text;
      });
    }, 800);
    return () => window.clearTimeout(timer);
  }, [tabs, activeKey]);

  /*
   * タブ操作のショートカット。
   * ⌘T 新しいタブ / ⌘W 閉じる / ⌘1〜9 切替 / ⌃Tab 次へ /
   * ⌘K 接続先を探して開く / ⌘/ ショートカット一覧 / ⌘S SQLをお気に入りへ
   */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      const mod = e.metaKey || e.ctrlKey;
      const key = e.key.toLowerCase();
      // ブラウザの保存ダイアログはモーダル表示中でも出させない
      // (日本語入力の変換中でも出てしまうので、ここは先に止める)
      if (mod && !e.altKey && !e.shiftKey && key === "s") e.preventDefault();
      // 変換中のキーはアプリの操作としては扱わない
      if (imeBusy(e)) return;
      // ⌘/ は開閉のトグルなので、出ている間も受け取る
      if (mod && e.key === "/" && showShortcuts) {
        e.preventDefault();
        setShowShortcuts(false);
        return;
      }
      // モーダル(転送・設定・確認など)が出ている間は、
      // 裏のタブを閉じたり切り替えたりしない
      if (document.querySelector(".modal-overlay")) return;
      if (mod && !e.shiftKey && key === "t") {
        e.preventDefault();
        addTab();
      } else if (mod && !e.altKey && !e.shiftKey && key === "w") {
        e.preventDefault();
        void requestCloseTab(activeKey);
      } else if (mod && !e.shiftKey && key === "k") {
        e.preventDefault();
        setQuickOpen(true);
      } else if (mod && e.key === "/") {
        e.preventDefault();
        setShowShortcuts((v) => !v);
      } else if (mod && !e.altKey && !e.shiftKey && e.key === ",") {
        // 設定 (macOS はメニューバーの「設定…」からも同じものが開く)
        e.preventDefault();
        setShowSettings(true);
      } else if (mod && !e.altKey && !e.shiftKey && key === "s") {
        // SQLエディタを開いていれば、お気に入りへの保存ダイアログを出す
        // (既定の動作は上で止めてある)
        emitAppEvent(SAVE_SQL_EVENT);
      } else if (mod && !e.shiftKey && /^[1-9]$/.test(e.key)) {
        const idx = Number(e.key) - 1;
        if (tabs[idx]) {
          e.preventDefault();
          setActiveKey(tabs[idx].key);
        }
      } else if (e.ctrlKey && e.key === "Tab" && tabs.length > 1) {
        e.preventDefault();
        const cur = tabs.findIndex((t) => t.key === activeKey);
        const next = e.shiftKey
          ? (cur - 1 + tabs.length) % tabs.length
          : (cur + 1) % tabs.length;
        setActiveKey(tabs[next].key);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // 中で呼ぶのは常に最新のタブなので、ハンドラは依存に入れない
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tabs, activeKey, showShortcuts]);

  // ネイティブメニュー (macOS のメニューバー) から開く画面
  useEffect(() => {
    const uns = [
      listen("show-about", () => setShowAbout(true)),
      listen("show-settings", () => setShowSettings(true)),
      listen("show-help", () => setShowHelp(true)),
      listen("show-shortcuts", () => setShowShortcuts(true)),
    ];
    return () => {
      for (const un of uns) un.then((f) => f()).catch(() => {});
    };
  }, []);

  /*
   * AIからの「更新してよいか」。
   *
   * イベントで受けるが、ウィンドウを開き直した直後などは取りこぼしうるので、
   * 最初に一度 mcp_pending_approvals で取り直す。
   * 出すのは1件ずつ (まとめて出すと、どれに答えたのか分からなくなる)
   */
  const [approvals, setApprovals] = useState<AiApproval[]>([]);
  useEffect(() => {
    const un = listen<AiApproval>("mcp-approval", (e) =>
      setApprovals((q) => aiApproval.add(q, e.payload)),
    );
    mcpPendingApprovals()
      .then((list) => setApprovals((q) => aiApproval.merge(q, list)))
      .catch(() => {
        /* 取り直せなくても、以降のイベントは受けられる */
      });
    return () => {
      un.then((f) => f()).catch(() => {});
    };
  }, []);

  /*
   * 残り時間を1秒ずつ減らす。
   *
   * 実際に拒否へ倒すのはRust側の時計 (こちらが止まっていても通らない)。
   * ここは「押せないダイアログを出したままにしない」ためだけ
   */
  useEffect(() => {
    if (approvals.length === 0) return;
    const id = window.setInterval(
      () => setApprovals((q) => aiApproval.tick(q)),
      1000,
    );
    return () => window.clearInterval(id);
  }, [approvals.length]);

  /*
   * 時間切れになったものを引っ込める。
   *
   * 減らすところ (setApprovals の更新関数) では判定しない。
   * 更新関数は React が2回呼ぶことがあり (開発時のStrictMode)、
   * その中で知らせると同じ通知が二重に出る
   */
  useEffect(() => {
    const done = aiApproval.expired(approvals);
    if (done.length === 0) return;
    setWinError("AIからの実行要求を、時間切れで拒否しました");
    setApprovals((q) =>
      done.reduce((acc, d) => aiApproval.remove(acc, d.requestId), q),
    );
  }, [approvals]);

  /** 許可・拒否を返す (返せなくても、こちらの行列からは外す) */
  const answerApproval = (requestId: string, allow: boolean) => {
    setApprovals((q) => aiApproval.remove(q, requestId));
    mcpApprovalRespond(requestId, allow).catch((e) =>
      setWinError(`AIへ返せませんでした: ${e}`),
    );
  };

  /** SQLエディタまわりの状態だけを部分更新する */
  const patchEditor = (key: string, patch: Partial<TabEditorState>) =>
    dispatch({ type: "patchEditor", key, patch });

  /** 実行設定 (トランザクション等) だけを更新する */
  const patchEditorOpts = (key: string, patch: Partial<EditorOptions>) =>
    dispatch({ type: "patchEditorOpts", key, patch });

  const updateTab = (key: string, patch: Partial<WorkTab>) =>
    dispatch({ type: "patchTab", key, patch });

  /** Valkey画面の状態だけを部分更新する */
  const patchKv = (key: string, patch: Partial<TabKvState>) =>
    dispatch({ type: "patchKv", key, patch });

  /** データタブの状態だけを部分更新する */
  const patchData = (key: string, patch: Partial<TabTableData>) =>
    dispatch({ type: "patchData", key, patch });

  /** 表示中のシートの中身 (書きかけのSQL・実行結果) を差し替える */
  const patchSheet = (key: string, patch: Partial<QuerySheet>) =>
    dispatch({ type: "patchSheet", key, patch });

  /**
   * 名指ししたシートの中身を差し替える。
   *
   * 実行を頼んだ時点のシートへ結果を返すために使う
   * (待っている間にシートを切り替えられても、別のシートを上書きしない)
   */
  const patchSheetOf = (
    key: string,
    sheetId: string,
    patch: Partial<QuerySheet>,
  ) => dispatch({ type: "patchSheet", key, sheetId, patch });

  /**
   * シートの並びを差し替える。
   * 実行中は結果の行き先が変わってしまうので、シート操作は受け付けない
   */
  const updateSheets = (
    key: string,
    fn: (e: TabEditorState) => Partial<TabEditorState> | null,
  ) => dispatch({ type: "editSheets", key, edit: fn });

  /** シートを切り替える (中身はシートが持っているので、開く先を変えるだけ) */
  const switchSheet = (key: string, id: string) => {
    updateSheets(key, (e) =>
      e.activeSheet === id || !e.sheets.some((s) => s.id === id)
        ? null
        : { activeSheet: id },
    );
  };

  /** シートを増やす (空のシートを開く) */
  const addSheet = (key: string) => {
    updateSheets(key, (e) => {
      // 保存できる枚数を超えないようにする (画面の「＋」も同じ上限で止める)
      if (e.sheets.length >= MAX_SHEETS) return null;
      const fresh = {
        ...emptySheet(newSheetId()),
        // 実行設定 (トランザクション等) は今のシートの設定を引き継ぐ
        editorOpts: { ...activeSheetOf(e).editorOpts },
      };
      return { sheets: [...e.sheets, fresh], activeSheet: fresh.id };
    });
  };

  /**
   * 組み立てたSQLをエディタへ送る (テーブルの右クリックなどから)。
   *
   * 書きかけを消さないよう、今のシートに何か書いてあれば新しいシートに入れる。
   * シートを増やせないとき (実行中・上限まで開いているとき) は、
   * 上書きせずに今のシートの末尾へ足す
   */
  const sendToEditor = (key: string, sql: string) => {
    const tab = tabOf(key);
    const editor = tab?.editor;
    const active = editor ? activeSheetOf(editor) : null;
    if (!editor || !active || active.sql.trim() === "") {
      patchSheet(key, { sql });
    } else if (!editor.running && editor.sheets.length < MAX_SHEETS) {
      updateSheets(key, (e) => {
        const fresh = {
          ...emptySheet(newSheetId()),
          sql,
          // 実行設定 (トランザクション等) は今のシートの設定を引き継ぐ
          editorOpts: { ...activeSheetOf(e).editorOpts },
        };
        return { sheets: [...e.sheets, fresh], activeSheet: fresh.id };
      });
    } else {
      patchSheet(key, { sql: `${active.sql.trimEnd()}\n\n${sql}` });
    }
    updateTab(key, { view: "query" });
  };

  /** シートを閉じる (最後の1枚は閉じない) */
  const closeSheet = (key: string, id: string) => {
    updateSheets(key, (e) => {
      if (e.sheets.length <= 1) return null;
      const at = e.sheets.findIndex((s) => s.id === id);
      if (at === -1) return null;
      const rest = e.sheets.filter((s) => s.id !== id);
      // 閉じたのが表示中でなければ、表示はそのまま
      if (id !== e.activeSheet) return { sheets: rest };
      return {
        sheets: rest,
        activeSheet: rest[Math.min(at, rest.length - 1)].id,
      };
    });
  };

  /** その1枚だけ残して閉じる */
  const closeOtherSheets = (key: string, id: string) => {
    updateSheets(key, (e) => {
      const keep = e.sheets.find((s) => s.id === id);
      if (!keep || e.sheets.length <= 1) return null;
      return { sheets: [keep], activeSheet: keep.id };
    });
  };

  /**
   * すべて閉じる。
   *
   * 1枚も無い状態は作れない (書く場所が無くなる) ので、
   * 実行設定だけ引き継いだ空のシートを1枚だけ残す
   */
  const closeAllSheets = (key: string) => {
    updateSheets(key, (e) => {
      const fresh = {
        ...emptySheet(newSheetId()),
        editorOpts: { ...activeSheetOf(e).editorOpts },
      };
      return { sheets: [fresh], activeSheet: fresh.id };
    });
  };

  /** シートに名前を付ける (空なら自動の見出しに戻る) */
  const renameSheet = (key: string, id: string, title: string) =>
    dispatch({
      type: "editSheets",
      key,
      edit: (e) => ({
        sheets: e.sheets.map((s) => (s.id === id ? { ...s, title } : s)),
      }),
    });

  const addTab = () => {
    const key = newTabKey();
    dispatch({ type: "add", tab: emptyTab(key) });
    setActiveKey(key);
  };

  /**
   * 閉じる前に確認するもの。
   * トランザクションが開いたままだと、切断した時点でサーバー側で
   * 巻き戻される (＝変更が消える) ので、その前に気づけるようにする
   */
  const [closeWarn, setCloseWarn] = useState<
    | { kind: "tab"; key: string; name: string; busy: boolean }
    | { kind: "window"; names: string[]; busy: boolean }
    | null
  >(null);
  /** 閉じる確認の解除 (閉じると決めたら、まずこれを外す) */
  const unlistenClose = useRef<(() => void) | null>(null);

  /**
   * ウィンドウを閉じる。
   *
   * onCloseRequested を付けている間は、閉じるのはアプリ側の仕事になる
   * (Tauri は「止められなかったとき」に destroy を呼ぶだけ)。
   * 先に listener を外しておけば、以降の close は素通しで閉じるので、
   * destroy が使えない場合でも閉じられなくなることはない
   */
  const closeWindow = async () => {
    unlistenClose.current?.();
    unlistenClose.current = null;
    const win = getCurrentWindow();
    try {
      await win.destroy();
    } catch {
      await win.close().catch(() => {});
    }
  };

  /**
   * 閉じる前に確かめたいことがあるか。
   *  - "txn": 未確定のトランザクションが開いている
   *  - "busy": SQLを実行中で、トランザクションの状態を読めない。
   *    BEGIN の後に重い SELECT を流している最中かもしれないので、
   *    「開いていない」とみなして黙って閉じない
   * 読めなければ null (閉じるのは止めない)
   */
  const closeRisk = async (key: string): Promise<"txn" | "busy" | null> => {
    try {
      const s = await getTxnState(key);
      if (s === "open" || s === "broken") return "txn";
      if (s === "busy") return "busy";
      return null;
    } catch {
      return null;
    }
  };

  /**
   * 更新して再起動する前に確かめること。
   * 未確定のトランザクションか実行中のSQLがある接続の名前を返す
   * (再起動で接続が切れ、確定していない変更は取り消されるため)
   */
  const updateRisk = async (): Promise<UpdateRisk> => {
    const names: string[] = [];
    let busy = false;
    for (const t of tabsRef.current) {
      if (!t.connected) continue;
      const risk = await closeRisk(t.key);
      if (risk) {
        names.push(t.profile.name || t.profile.host);
        busy ||= risk === "busy";
      }
    }
    return { names, busy };
  };

  // 更新の画面 (帯と設定) から呼べるように登録しておく (中で見るのは ref なので一度でよい)
  useEffect(() => {
    setUpdateRiskCheck(updateRisk);
    return () => setUpdateRiskCheck(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** タブを閉じる。未確定の変更が残っていれば先に確認する */
  const requestCloseTab = async (key: string) => {
    const tab = tabOf(key);
    const risk = tab?.connected ? await closeRisk(key) : null;
    if (tab && risk) {
      setCloseWarn({
        kind: "tab",
        key,
        name: tab.profile.name || tab.profile.host,
        busy: risk === "busy",
      });
      return;
    }
    await closeTab(key);
  };

  /**
   * 閉じたタブのキー。
   * 接続を待っている間にタブを閉じられたとき、繋がった後で切るのに使う
   * (キーはタブごとに使い捨てなので、同じキーのタブが戻ってくることはない)
   */
  const closedTabs = useRef(new Set<string>());

  /** タブを閉じる。最後の1枚を閉じたら新しい空タブを作る */
  const closeTab = async (key: string) => {
    const tab = tabOf(key);
    closedTabs.current.add(key);
    // 覚えていた絞り込み条件・見たテーブルの控えも、このタブのぶんは片付ける
    dropFilters(key);
    dropTableViews(key);
    /*
     * 待っている実行要求を捨てる。
     * 準備の途中でタブを閉じた場合に、閉じたタブの入力画面が
     * あとから出てこないようにする
     */
    dropRuns(key);
    setParamReq((now) => (now?.ticket.key === key ? null : now));
    if (tab?.connected) {
      try {
        await disconnectSession(key);
      } catch {
        /* 無視 */
      }
    }
    const list = tabsRef.current;
    const rest = list.filter((t) => t.key !== key);
    // 最後の1枚を閉じたときは、空のタブを1つ作って置き換える
    if (rest.length === 0) {
      const nk = newTabKey();
      dispatch({ type: "replace", tabs: [emptyTab(nk)] });
      setActiveKey(nk);
      return;
    }
    // 閉じたのが表示中のタブなら、隣のタブへ移る
    const idx = list.findIndex((t) => t.key === key);
    const neighbor = rest[Math.min(idx, rest.length - 1)];
    setActiveKey((cur) => (cur === key ? neighbor.key : cur));
    dispatch({ type: "close", key });
  };

  /**
   * お試し用のサンプルSQLite DBを開く。
   *
   * 何も繋いでいない状態だと、このアプリで何ができるのか分からないため、
   * すぐ触れるDBを1クリックで用意する。
   * 2回目からは同じファイル・同じ接続先を使い回す (中身を作り直さない)
   */
  const openSampleDb = async (key: string) => {
    updateTab(key, { busy: "connect", error: null });
    try {
      const path = await createSampleDatabase();
      const list = await listConnections();
      setStore(list);
      // すでに同じファイルの接続先があれば、それを使う (毎回増やさない)
      const found = list.connections.find(
        (c) => c.dbType === "sqlite" && c.database === path,
      );
      const profile =
        found ??
        (await saveConnection({
          ...emptyProfile(),
          name: "サンプル (SQLite)",
          dbType: "sqlite",
          database: path,
        }));
      if (!found) await reload();
      updateTab(key, { profile, busy: null });
      await requestConnect(key, profile);
    } catch (e) {
      updateTab(key, { error: String(e), busy: null });
    }
  };

  // ---------- 未接続タブ(接続選択)の操作 ----------

  const handleSave = async (key: string): Promise<ConnectionProfile | null> => {
    const tab = tabOf(key);
    if (!tab) return null;
    updateTab(key, { busy: "save", error: null });
    try {
      const saved = await saveConnection(tab.profile);
      updateTab(key, { profile: saved, busy: null });
      await reload();
      return saved;
    } catch (e) {
      updateTab(key, { error: String(e), busy: null });
      return null;
    }
  };

  /** 接続先の削除 (失敗は呼び出し元の確認ダイアログに出す) */
  const handleDelete = async (key: string) => {
    const tab = tabOf(key);
    if (!tab?.profile.id) return;
    await deleteConnection(tab.profile.id);
    // 消したあとは入力画面ではなくホームへ戻す
    updateTab(key, {
      profile: emptyProfile(),
      testResult: null,
      error: null,
      newConnForm: false,
    });
    await reload();
  };

  /**
   * 一覧の右クリックから接続先を削除する (失敗は呼び出し元の確認ダイアログに出す)。
   * 編集中のものを消したときは、入力画面ではなくホームへ戻す
   */
  const handleDeleteById = async (key: string, id: string) => {
    await deleteConnection(id);
    if (tabOf(key)?.profile.id === id) {
      updateTab(key, {
        profile: emptyProfile(),
        testResult: null,
        error: null,
        newConnForm: false,
      });
    }
    await reload();
  };

  const handleTest = async (key: string) => {
    const tab = tabOf(key);
    if (!tab) return;
    updateTab(key, { busy: "test", testResult: null, error: null });
    try {
      const result = await testConnection(tab.profile);
      // ホスト鍵が未記録・記録と違うときは、確認してもらってからやり直す
      const ask = parseHostAsk(result.message);
      if (ask) {
        setSshTrust({ ...ask, key, profile: tab.profile, then: "test" });
        updateTab(key, { busy: null, testResult: null });
        return;
      }
      // AWS の MFA コードが要るときは、聞いてからやり直す
      const mfa = parseMfaAsk(result.message);
      if (mfa) {
        askAwsMfa({ ...mfa, retry: () => handleTest(key) });
        updateTab(key, { busy: null, testResult: null });
        return;
      }
      updateTab(key, { testResult: result, busy: null });
    } catch (e) {
      updateTab(key, {
        error: stripMfaMark(stripHostMark(String(e))),
        busy: null,
      });
    }
  };

  /** 接続してこのタブをセッション画面に切り替える */
  /** 本番へ繋ぐ前の確認 (押した時点の接続先を覚えておく) */
  const [prodConfirm, setProdConfirm] = useState<{
    key: string;
    profile: ConnectionProfile;
  } | null>(null);

  /**
   * 接続する。環境が「本番」の接続先は一度確認してから繋ぐ。
   * (SSHホスト鍵の確認からのやり直しは、確認済みなので直接 handleConnect を呼ぶ)
   */
  const requestConnect = async (key: string, profile: ConnectionProfile) => {
    if (profile.env === "prod") {
      setProdConfirm({ key, profile });
      return;
    }
    await handleConnect(key, profile);
  };

  const handleConnect = async (key: string, profile: ConnectionProfile) => {
    updateTab(key, {
      busy: "connect",
      error: null,
      testResult: null,
      profile: structuredClone(profile),
    });
    try {
      /*
       * 接続では保存しない (保存は「保存」ボタンを押したときだけ)。
       * 読み取り専用に切り替えて一度だけ繋ぐ、といった使い方で
       * 設定が書き換わってしまわないようにする
       */
      const info = await connectSession(key, profile);
      /*
       * 接続を待っている間にタブを閉じられていたら、繋がった接続を切る。
       * 閉じたときはまだ「接続済み」ではないので切っておらず、
       * そのままだと DB の接続と SSH トンネルが残り続ける
       */
      if (closedTabs.current.has(key)) {
        await disconnectSession(key).catch(() => {});
        return;
      }
      const selectedDb = info.currentDb ?? null;
      updateTab(key, {
        connected: true,
        databases: info.databases,
        serverInfo: info.serverInfo ?? [],
        selectedDb,
        tables: [],
        selectedTable: null,
        loadingTables: profile.dbType !== "valkey" && selectedDb !== null,
        busy: null,
      });
      // ホームに「最近つないだ接続」として出せるよう、時刻を控えておく
      void touchConnection(profile.id);
      // Valkeyはテーブルの概念が無いため一覧取得しない
      if (selectedDb && profile.dbType !== "valkey") {
        await loadTables(key, selectedDb);
      }
    } catch (e) {
      // 閉じたタブのために、鍵の確認やエラーを出さない
      if (closedTabs.current.has(key)) return;
      // ホスト鍵が未記録・記録と違うときは、確認してもらってからやり直す
      const ask = parseHostAsk(String(e));
      if (ask) {
        setSshTrust({ ...ask, key, profile, then: "connect" });
        updateTab(key, { busy: null, error: null });
        return;
      }
      // AWS の MFA コードが要るときは、聞いてからやり直す
      const mfa = parseMfaAsk(String(e));
      if (mfa) {
        askAwsMfa({ ...mfa, retry: () => handleConnect(key, profile) });
        updateTab(key, { busy: null, error: null });
        return;
      }
      updateTab(key, { error: String(e), busy: null });
    }
  };

  /*
   * AIが書いたSQLを、エディタのシートへ置く (`open_in_editor`)。
   *
   * 実行はしない。人が読んで手直ししてから実行ボタンを押す流れにする。
   * イベントが来た時点ではその接続のタブが開いていないことがあるので、
   * 置けるようになるまで aiOpenSql に預けておく
   */
  const [openSqlQueue, setOpenSqlQueue] = useState<aiOpenSql.Queued[]>([]);
  useEffect(() => {
    const un = listen<OpenSqlEvent>("mcp-open-sql", (e) =>
      setOpenSqlQueue((q) => aiOpenSql.add(q, e.payload, Date.now())),
    );
    return () => {
      un.then((f) => f()).catch(() => {});
    };
  }, []);

  /** 置けなかったときの知らせ (理由は接続失敗か時間切れの2つだけ) */
  const OPEN_SQL_FAILED = "AIからのSQLを置けませんでした: 接続に失敗しました";

  /**
   * 預かっているSQLを、シートへ置く。
   *
   * 書きかけを消さないよう新しいシートに入れるが、
   * 上限まで開いているときは今のシートの末尾へ足す (捨てない)。
   *
   * AIがDBを指定してきたら、そのDBへ切り替えてから置く。
   * 選択中のDBが違うまま実行すると、別のDBへSQLが流れてしまう
   */
  const placeAiSql = (key: string, req: OpenSqlEvent) => {
    const tab = tabOf(key);
    const wanted = req.database;
    // 切り替えられるのは、そのタブで選べるDBだけ
    const canSwitch =
      !!wanted && !!tab && tab.selectedDb !== wanted && tab.databases.includes(wanted);
    const already = !!wanted && tab?.selectedDb === wanted;
    if (canSwitch) {
      // 画面からDBを選んだときと同じ経路を通す
      void loadTables(key, wanted);
    }
    const sql = aiOpenSql.withDatabaseNote(
      req.sql,
      wanted,
      canSwitch || already,
    );

    updateSheets(key, (e) => {
      const active = activeSheetOf(e);
      if (e.sheets.length >= MAX_SHEETS) {
        const merged =
          active.sql.trim() === "" ? sql : `${active.sql.trimEnd()}\n\n${sql}`;
        return {
          sheets: e.sheets.map((sh) =>
            sh.id === active.id ? { ...sh, sql: merged } : sh,
          ),
        };
      }
      const fresh = {
        ...emptySheet(newSheetId()),
        sql,
        title: req.title,
        // 実行設定 (トランザクション等) は今のシートの設定を引き継ぐ
        editorOpts: { ...active.editorOpts },
      };
      return { sheets: [...e.sheets, fresh], activeSheet: fresh.id };
    });
    updateTab(key, { view: "query" });
    setActiveKey(key);
  };

  /*
   * 置けるものを置き、まだ繋いでいない接続はここで開く。
   *
   * 繋ぐのは普段と同じ経路 (`requestConnect`) にする。
   * 本番の接続なら確認ダイアログが出るし、パスワードの復号もSSHも
   * 利用者側の手順のままになる
   */
  useEffect(() => {
    if (openSqlQueue.length === 0) return;
    /*
     * 本番の確認・SSHホスト鍵の確認で止まっている間も「接続の手続き中」。
     * ここを見ないと、確認を出したまま「繋がらなかった」と判断してしまう
     */
    const refs = tabs.map((t) => ({
      key: t.key,
      profileId: t.profile.id,
      connected: t.connected,
      running: t.editor.running,
      connecting:
        t.busy === "connect" ||
        prodConfirm?.key === t.key ||
        sshTrust?.key === t.key,
    }));
    const { ready, rest, dropped } = aiOpenSql.drain(
      openSqlQueue,
      refs,
      Date.now(),
    );
    ready.forEach(({ key, req }) => placeAiSql(key, req));
    // 黙って捨てると、AIには「置いた」と返っているので誰も気づけない
    if (dropped.length > 0) setWinError(OPEN_SQL_FAILED);

    let next = rest;
    let changed = ready.length > 0 || dropped.length > 0;
    for (const id of aiOpenSql.needsConnect(rest, refs)) {
      const profile = store.connections.find((c) => c.id === id);
      if (!profile) {
        // 消された接続。待っていても置けないので捨てる
        next = aiOpenSql.forget(next, id);
        setWinError(OPEN_SQL_FAILED);
        changed = true;
        continue;
      }
      // 試したことを要求に控える (失敗したら次の判定で捨てられる)
      next = aiOpenSql.markTried(next, id);
      changed = true;
      // 同じ接続のタブが手つかずで残っていれば、それを使う
      const idle = tabs.find(
        (t) => t.profile.id === id && !t.connected && t.busy !== "connect",
      );
      const key = idle?.key ?? newTabKey();
      if (!idle) {
        dispatch({
          type: "add",
          tab: { ...emptyTab(key), profile: structuredClone(profile) },
        });
      }
      setActiveKey(key);
      void requestConnect(key, profile);
    }
    // 変わったときだけ書き戻す (同じ行列を入れ直すと効果が回り続ける)
    if (changed) setOpenSqlQueue(next);
    // placeAiSql / requestConnect は毎回作り直されるため依存に入れない
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tabs, openSqlQueue, store, prodConfirm, sshTrust]);

  // ---------- 接続済みタブの操作 ----------

  const loadTables = async (key: string, database: string) => {
    // ValkeyはDB番号の切替のみ (キー一覧はKvSessionView側でSCANする)
    // 常に最新のタブを見る (作った直後のタブは state にまだ載っていない)
    const tab = tabOf(key);
    if (tab?.profile.dbType === "valkey") {
      updateTab(key, { selectedDb: database, error: null });
      return;
    }
    // DBを選び直したら、見たテーブルの控えは捨てる (次に開いたとき取り直す)
    dropTableViews(key);
    updateTab(key, {
      selectedDb: database,
      loadingTables: true,
      selectedTable: null,
      tableDetail: null,
      // カラム説明はDB単位のため作り直す
      columnTips: {},
      columnTipsDb: null,
      columnLabels: {},
      error: null,
    });
    try {
      const tables = await listTables(key, database);
      updateTab(key, { tables, loadingTables: false });
    } catch (e) {
      updateTab(key, { tables: [], loadingTables: false, error: String(e) });
    }
  };

  /**
   * テーブル一覧だけを取得し直す (再読み込みボタン)。
   * 選択中のテーブルや表示中の内容は、一覧に残っている限り維持する
   */
  const reloadTables = async (key: string) => {
    // 一覧を読み直すときは、見たテーブルの控えも捨てる (定義が変わっていることがある)
    dropTableViews(key);
    const tab = tabOf(key);
    if (!tab?.selectedDb || tab.profile.dbType === "valkey") return;
    // テーブルが増減している = 定義が変わっているので、控えは捨てる
    dropSchemaCache(key);
    try {
      const tables = await listTables(key, tab.selectedDb);
      const stillExists =
        tab.selectedTable !== null &&
        tables.some((t) => tableKey(t) === tab.selectedTable);
      updateTab(key, {
        tables,
        error: null,
        // カラム説明も作り直す (次にSQLを実行したときに読み直す)
        columnTips: {},
        columnTipsDb: null,
        columnLabels: {},
        // 消えたテーブルを選んだままにしない
        ...(stillExists
          ? {}
          : {
              selectedTable: null,
              tableDetail: null,
              tableData: emptyTableData(),
            }),
      });
    } catch (e) {
      updateTab(key, { error: String(e) });
    }
  };

  /** 選択中テーブルの定義を取得し直す (カラム変更後などに使う) */
  const reloadTableDetail = async (key: string) => {
    const tab = tabOf(key);
    const table = tab?.tables.find((t) => tableKey(t) === tab.selectedTable);
    if (!tab?.selectedDb || !table) return;
    // 定義が変わっているので、スキーマの控えとカラム説明を作り直す
    dropSchemaCache(key);
    updateTab(key, {
      loadingDetail: true,
      error: null,
      columnTips: {},
      columnTipsDb: null,
      columnLabels: {},
      // 入力補完のカラム一覧も取り直す (テーブル名が同じままでも中身が変わる)
      schemaRev: tab.schemaRev + 1,
    });
    const seq = startReq(`${key}:detail`);
    try {
      const detail = await tableDetail(
        key,
        tab.selectedDb,
        table.schema,
        table.name,
      );
      if (!isLatestReq(`${key}:detail`, seq)) return;
      updateTab(key, { tableDetail: detail, loadingDetail: false });
    } catch (e) {
      if (!isLatestReq(`${key}:detail`, seq)) return;
      updateTab(key, { loadingDetail: false, error: String(e) });
    }
  };

  /**
   * テーブル選択 → 構造を読み込む (データタブを開いていればデータも取得する)。
   *
   * 一度見たテーブルは取り直さない。表示中のテーブルを選び直したときはそのまま戻し、
   * 別のテーブルへ移るときは今の内容を控えに預けて、戻ってきたら控えから出す
   * (ページ・並べ替え・絞り込み・スクロール位置も元のまま)。
   * 最新にしたいときは、テーブル画面の「再読み込み」で取り直す
   */
  const handleSelectTable = async (key: string, t: TableInfo) => {
    // 常に最新のタブを見る (作った直後のタブは state にまだ載っていない)
    const tab = tabOf(key);
    if (!tab?.selectedDb) return;
    const db = tab.selectedDb;
    const next = tableKey(t);

    // 表示中のテーブルを選び直しただけ (SQLエディタから戻ってきたときなど)
    if (tab.selectedTable === next && (tab.tableDetail || tab.loadingDetail)) {
      updateTab(key, { view: "structure", error: null });
      if (
        tab.tableTab === "data" &&
        !tab.tableData.data &&
        !tab.tableData.loading
      ) {
        loadTableData(key, t, tab.tableData.where, 0);
      }
      return;
    }

    // 今のテーブルの内容を控えに預ける (取得中の定義は預けない)
    if (tab.selectedTable && tab.tableDetail && !tab.loadingDetail) {
      stashTableView(key, db, tab.selectedTable, {
        detail: tab.tableDetail,
        data: tab.tableData,
      });
    }
    // 前のテーブルの取得が後から届いても、こちらに出さない
    startReq(`${key}:data`);
    const detailSeq = startReq(`${key}:detail`);

    const cached = takeTableView(key, db, next);
    if (cached) {
      updateTab(key, {
        selectedTable: next,
        tableDetail: cached.detail,
        loadingDetail: false,
        tableData: cached.data,
        view: "structure",
        error: null,
      });
      // データタブを開いているのにデータを持っていなければ取る
      if (tab.tableTab === "data" && !cached.data.data) {
        loadTableData(key, t, cached.data.where, 0);
      }
      return;
    }
    /*
     * データは対象テーブルが変わるため破棄する。
     * 絞り込み条件だけは、そのテーブルに前へ入れたものを戻す
     * (別のテーブルを見てから帰ってきたときに入れ直さなくて済むように)
     */
    const where = recallFilter(key, tab.selectedDb, tableKey(t));
    updateTab(key, {
      selectedTable: tableKey(t),
      tableDetail: null,
      loadingDetail: true,
      tableData: { ...emptyTableData(), where },
      view: "structure",
      error: null,
    });
    if (tab.tableTab === "data") {
      loadTableData(key, t, where, 0);
    }
    try {
      const detail = await tableDetail(key, db, t.schema, t.name);
      // 待っているあいだに別のテーブルへ移っていたら出さない
      if (!isLatestReq(`${key}:detail`, detailSeq)) return;
      updateTab(key, { tableDetail: detail, loadingDetail: false });
    } catch (e) {
      if (!isLatestReq(`${key}:detail`, detailSeq)) return;
      updateTab(key, { loadingDetail: false, error: String(e) });
    }
  };

  /*
   * 復元待ちのタブが接続できたら、前回のDB・テーブルまで戻す。
   * 接続 → DB切替 → 一覧取得 と段階を踏むので、
   * タブの状態が進むたびにこの効果が呼ばれ、次の一手だけを進める
   */
  useEffect(() => {
    const tab = tabs.find((t) => t.restore && t.connected);
    if (!tab?.restore) return;
    const { profileId, db, table } = tab.restore;
    const giveUp = () => updateTab(tab.key, { restore: undefined });

    // 別の接続先につなぎ直した場合は復元しない
    if (tab.profile.id !== profileId) return giveUp();
    // 接続直後の一覧取得が終わるまで待つ (二重に取りに行かないため)
    if (tab.busy || tab.loadingTables) return;

    // 1. DBを戻す (消えていたら諦めてそのまま使う)
    if (db && tab.selectedDb !== db) {
      if (!tab.databases.includes(db)) return giveUp();
      loadTables(tab.key, db);
      return;
    }
    // 2. テーブルを戻す (消えていたら諦める)
    const target = table
      ? tab.tables.find((t) => tableKey(t) === table)
      : undefined;
    if (!target) return giveUp();
    // handleSelectTableは表示を「定義」側に戻すので、開いていた表示に直す
    const view = tab.view;
    handleSelectTable(tab.key, target);
    updateTab(tab.key, { restore: undefined, view });
    // 復元は一覧が届いたときだけ試す (選択の関数は毎回作り直される)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tabs]);

  // ---------- データタブ ----------

  /** 選択中のテーブル情報を取り出す */
  const currentTable = (key: string): TableInfo | null => {
    const tab = tabOf(key);
    if (!tab) return null;
    return tab.tables.find((t) => tableKey(t) === tab.selectedTable) ?? null;
  };

  /**
   * テーブルのデータを1ページぶん取得する (SQL実行と同じページング機構を使う)。
   *
   * 絞り込み条件は利用者が書いた文字列なので、実行の前に
   * SQLエディタと同じ「取り返しのつかないSQL」の判定を通す。
   * ページ送りや並べ替えでも同じ条件で流し直すため、判定は毎回行う
   */
  const loadTableData = async (
    key: string,
    table: TableInfo,
    where: string,
    offset: number,
    orderBy?: string,
    orderDir?: string,
  ) => {
    const tab = tabOf(key);
    if (!tab?.selectedDb) return;
    const sql = buildTableSelect(tab.profile.dbType, table, where);
    const run = () => runTableData(key, sql, where, offset, orderBy, orderDir);
    // 条件が空なら、SQLはこちらで組み立てたSELECTだけなので確かめる必要がない
    if (where.trim() === "") return run();
    /** 調べられなかったときは null (扱いは afterDangerCheck が決める) */
    let stmts: DangerousStatement[] | null = null;
    try {
      stmts = await checkDangerousSql(key, sql, tab.profile.dbType);
    } catch {
      /* 判定できなかった。本番では確認する側に倒す (エディタ側と同じ扱い) */
    }
    const step = afterDangerCheck(stmts, tab.profile.env === "prod", sql);
    if (step.kind === "confirm") {
      setDataDanger({ key, stmts: step.stmts, go: run });
      return;
    }
    return run();
  };

  /**
   * データタブの取得の本体 (確認を通ったあとに呼ぶ)。
   * `where` はこの取得に使った条件 (取れたら「適用済みの条件」として持つ)
   */
  const runTableData = async (
    key: string,
    sql: string,
    where: string,
    offset: number,
    orderBy?: string,
    orderDir?: string,
  ) => {
    const tab = tabOf(key);
    if (!tab?.selectedDb) return;
    const scope = `${key}:data`;
    const seq = startReq(scope);
    patchData(key, { loading: true, error: null });
    try {
      const out = await runQuery(
        key,
        tab.selectedDb,
        sql,
        offset,
        orderBy,
        orderDir,
      );
      // 後から投げたぶんが先に表示されているなら、この結果はもう古い
      if (!isLatestReq(scope, seq)) return;
      const first = out.statements[0];
      if (out.error || !first) {
        patchData(key, {
          loading: false,
          error: out.error ?? "データを取得できませんでした",
        });
        return;
      }
      patchData(key, {
        data: first.result,
        loading: false,
        error: null,
        fetchedAt: Date.now(),
        appliedWhere: where,
      });
    } catch (e) {
      if (!isLatestReq(scope, seq)) return;
      patchData(key, { loading: false, error: String(e) });
    }
  };

  /** 定義 / データ タブの切替 (データは初めて開いたときに取得する) */
  const handleChangeTableTab = (key: string, view: TableTab) => {
    const tab = tabOf(key);
    updateTab(key, { tableTab: view });
    if (view !== "data" || !tab) return;
    if (tab.tableData.data || tab.tableData.loading) return;
    const table = currentTable(key);
    if (table) loadTableData(key, table, tab.tableData.where, 0);
  };

  /** データタブの再取得 (offsetとソートの扱いを呼び出し元で指定する) */
  const reloadTableData = (
    key: string,
    offset: number | "keep",
    order?: { by: string | null; dir: "asc" | "desc" },
    /**
     * 使う絞り込み条件 (「絞り込む」のとき)。
     * 渡さなければ、表示中のデータを取った条件 (適用済み) で取り直す
     * (ページ送りや並べ替えで、入力途中の条件が黙って効かないように)
     */
    whereOverride?: string,
  ) => {
    const tab = tabOf(key);
    const table = currentTable(key);
    if (!tab || !table) return;
    const cur = tab.tableData.data;
    const by = order ? (order.by ?? undefined) : cur?.orderBy;
    const dir = order ? order.dir : cur?.orderDir;
    return loadTableData(
      key,
      table,
      whereOverride ?? tab.tableData.appliedWhere ?? tab.tableData.where,
      offset === "keep" ? (cur?.offset ?? 0) : offset,
      by,
      dir,
    );
  };

  /**
   * SQLを実行する (sqlOverrideは選択実行用、offsetはページング用、
   * transactionでBEGIN〜COMMIT/ROLLBACKに包む)。
   *
   * 宛先は必ず受付票から取る。この関数は useStableActions を通して
   * 常に最新の実装が呼ばれるので、ここで `activeTab` を見ると
   * 「押したあとに別の接続タブへ切り替えた」ときに宛先が変わってしまう
   */
  const handleRunQuery = async (
    ticket: RunTicket,
    offset = 0,
    sqlOverride?: string,
    transaction = false,
    explain?: "explain" | "analyze",
  ) => {
    const key = ticket.key;
    const tab = tabOf(key);
    const sheet = tab?.editor.sheets.find((x) => x.id === ticket.sheet);
    const sql = (sqlOverride ?? sheet?.sql ?? "").trim();
    if (!tab || !sql) return;
    /*
     * ここから先は「押した瞬間に取った受付票」で判断する。
     * 依頼が届いた時点と、パラメータの準備が揃った時点の2回見るので、
     * 押した後に取り消された要求は、どちらの段階でも落ちる。
     * 保存値は接続ごとに分ける (開発DBの値が本番接続の初期値に出ないように)
     */
    const step = await handoffRun(
      reqSeq.current,
      {
        ticket,
        scope: tab.profile.id,
        offset,
        sql,
        // 文字列やコメントの読み方は接続先で違う ($q$ … $q$ は PostgreSQL だけ)
        params: extractParams(sql, tab.profile.dbType),
        transaction,
        explain,
      },
      {
        saved: getSqlParams,
        inferKind: (p) => inferParamKind(key, ticket.db, sql, p),
      },
    );
    if (step.kind === "stale") return;
    if (step.kind === "params") {
      // 待っている間にタブが閉じていたら、画面は出さない
      if (tabOf(key)) setParamReq(step.request);
      return;
    }
    await execRunQuery(ticket, offset, sql, transaction, explain);
  };

  /**
   * パラメータの埋め込み型をスキーマから推測する。
   * SQL中の「カラム 演算子 :param」からカラム名を取り、
   * 接続中DBのカラム定義が数値型なら number、文字列型等なら string を返す
   */
  const inferParamKind = async (
    key: string,
    db: string | null,
    sql: string,
    name: string,
  ): Promise<ParamKind> => {
    if (!db) return "auto";
    const col = guessParamColumn(sql, name);
    if (!col) return "auto";
    const cacheKey = `${key}:${db}`;
    let entries = schemaCache.current.get(cacheKey);
    if (!entries) {
      entries = await schemaSnapshot(key, db).catch(() => [] as SchemaEntry[]);
      schemaCache.current.set(cacheKey, entries);
    }
    const lc = col.toLowerCase();
    const types = entries.flatMap((e) =>
      e.detail.columns
        .filter((c) => c.name.toLowerCase() === lc)
        .map((c) => c.colType),
    );
    if (types.length === 0) return "auto";
    return types.every(isNumericType) ? "number" : "string";
  };

  /** パラメータモーダルの実行確定: 値を保存して埋め込み実行する */
  const handleParamSubmit = async (values: Record<string, ParamValue>) => {
    const req = paramReq;
    if (!req) return;
    // 押した後に取り消し・確定された要求が、あとから画面を開き直さないようにする
    closeParamReq(req.ticket.key);
    saveSqlParams(req.scope, values).catch(() => {});
    /*
     * 値はプレースホルダのままバックエンドへ渡す。
     * 文の分割・読み取り専用・危険なSQLの判定を済ませてから埋め込むので、
     * 値が「何が実行されるか」を左右できない
     */
    await execRunQuery(
      req.ticket,
      req.offset,
      req.sql,
      req.transaction,
      req.explain,
      values,
    );
  };

  /**
   * 実際に流す。
   *
   * 接続・データベース・結果を返すシートは、すべて受付票のとおりにする
   * (待っている間に切り替えられていても、押したときの宛先へ返す)
   */
  const execRunQuery = async (
    ticket: RunTicket,
    offset: number,
    sql: string,
    transaction: boolean,
    explain?: "explain" | "analyze",
    /** :name に入れる値 (埋め込みはバックエンドで行う) */
    params?: Record<string, ParamValue>,
  ) => {
    const key = ticket.key;
    const tab = tabOf(key);
    if (!tab) return;
    // 実行履歴に記録する (失敗しても実行は続ける)
    addSqlHistory(sql).catch(() => {});
    // 前回の実行結果はクリアしてから実行する
    patchEditor(key, { running: true, startedAt: Date.now() });
    patchSheetOf(key, ticket.sheet, {
      queryError: null,
      queryResults: null,
      queryDb: ticket.db ?? null,
      queryExplain: explain ?? null,
    });
    try {
      const out = await runQuery(
        key,
        ticket.db ?? undefined,
        sql,
        offset,
        undefined,
        undefined,
        transaction,
        explain,
        params,
      );
      patchEditor(key, { running: false });
      patchSheetOf(key, ticket.sheet, {
        queryResults: out.statements.length > 0 ? out.statements : null,
        queryError: out.error ?? null,
      });
      // ヘッダのツールチップ用にカラム説明を用意しておく (失敗しても実行結果には影響しない)
      if (ticket.db) ensureColumnTips(key, ticket.db);
    } catch (e) {
      patchEditor(key, { running: false });
      patchSheetOf(key, ticket.sheet, {
        queryResults: null,
        queryError: String(e),
      });
    }
  };

  /**
   * SQL結果のヘッダに出すカラム説明 (論理名・補足) を読み込む。
   * DB全体のスキーマが要るため、SQLを実行した時点で1回だけ取得する
   */
  const ensureColumnTips = async (key: string, db: string) => {
    const tab = tabOf(key);
    if (!tab || tab.columnTipsDb === db) return;
    const cacheKey = `${key}:${db}`;
    let entries = schemaCache.current.get(cacheKey);
    if (!entries) {
      entries = await schemaSnapshot(key, db).catch(() => [] as SchemaEntry[]);
      schemaCache.current.set(cacheKey, entries);
    }
    const settings = await getAppSettings().catch(() => null);
    const delim = settings?.commentDelimiter ?? "（";
    updateTab(key, {
      columnTips: buildSchemaTips(entries, delim),
      columnLabels: buildSchemaLabels(entries, delim),
      columnTipsDb: db,
    });
  };

  /** 実行中のSQLをキャンセルする */
  const handleCancelQuery = (key: string) => {
    cancelQuery(key).catch(() => {});
  };

  /** 文単位の再実行 (ページ送り・サーバーサイドソート共通) */
  const rerunStatement = async (
    key: string,
    index: number,
    offset: number,
    orderBy: string | undefined,
    orderDir: string | undefined,
  ) => {
    const tab = tabOf(key);
    if (!tab) return;
    const sheet = activeSheetOf(tab.editor);
    const stmt = sheet.queryResults?.[index];
    if (!stmt) return;
    /*
     * 結果を出したときのDBへ流す。
     * 今選んでいるDBで流すと、実行した後に左でDBを選び直したとき、
     * 別のDBのデータが「同じ結果の続き」として出てしまう
     */
    const db =
      sheet.queryDb === undefined ? tab.selectedDb : sheet.queryDb;
    const scope = `${key}:editor`;
    const seq = startReq(scope);
    patchEditor(key, { running: true, startedAt: Date.now() });
    patchSheet(key, { queryError: null });
    try {
      const out = await runQuery(
        key,
        db ?? undefined,
        stmt.sql,
        offset,
        orderBy,
        orderDir,
      );
      // 後から投げたぶんが先に表示されているなら、この結果はもう古い
      if (!isLatestReq(scope, seq)) return;
      const fresh = out.statements[0];
      if (out.error || !fresh) {
        patchEditor(key, { running: false });
        patchSheet(key, { queryError: out.error ?? "実行に失敗しました" });
        return;
      }
      // 結果は今の内容に当てる (待っている間に他の文が入れ替わっていることがある)
      const shown = tabOf(key);
      patchEditor(key, { running: false });
      patchSheet(key, {
        queryResults: (
          (shown && activeSheetOf(shown.editor).queryResults) ??
          []
        ).map((st, i) =>
          i === index ? { sql: stmt.sql, result: fresh.result } : st,
        ),
      });
    } catch (e) {
      if (!isLatestReq(scope, seq)) return;
      patchEditor(key, { running: false });
      patchSheet(key, { queryError: String(e) });
    }
  };

  /** 結果タブ単位のページ送り (現在のソートを維持) */
  const handlePageQuery = (key: string, index: number, offset: number) => {
    const shown = tabOf(key);
    const stmt = shown && activeSheetOf(shown.editor).queryResults?.[index];
    return rerunStatement(
      key,
      index,
      offset,
      stmt?.result.orderBy,
      stmt?.result.orderDir,
    );
  };

  /** サーバーサイドソートの変更 (先頭ページから取得し直す) */
  const handleSortQuery = (
    key: string,
    index: number,
    orderBy: string | null,
    orderDir: "asc" | "desc",
  ) => {
    return rerunStatement(key, index, 0, orderBy ?? undefined, orderDir);
  };

  const activeTab = tabs.find((t) => t.key === activeKey) ?? tabs[0];
  const activeKeyNow = activeTab.key;

  /**
   * ⌘K から呼べる操作。
   *
   * ツールバーやメニューを探さずに名前で呼び出せるようにする。
   * 接続が要るものは、繋がっていない間は理由を出して押せなくする
   */
  const quickActions: QuickAction[] = [
    {
      id: "new-tab",
      label: "新しいタブ",
      hint: `${MOD}T`,
      keywords: "new tab connection",
      run: addTab,
    },
    {
      id: "close-tab",
      label: "このタブを閉じる",
      hint: `${MOD}W`,
      keywords: "close tab",
      run: () => void requestCloseTab(activeKeyNow),
    },
    {
      id: "er",
      label: "ER図を開く",
      keywords: "er diagram relation",
      run: () =>
        void openEr(
          activeTab.connected ? activeKeyNow : undefined,
          activeTab.connected ? (activeTab.selectedDb ?? undefined) : undefined,
        ).catch((e) => setWinError(`ER図を開けませんでした: ${e}`)),
    },
    {
      id: "schema",
      label: "スキーマを開く",
      keywords: "schema table column index スキーマ一覧 定義書",
      disabledReason: activeTab.selectedDb
        ? undefined
        : "データベースを選んでから使えます",
      run: () => {
        const db = activeTab.selectedDb;
        if (!db) return;
        void openSchema(activeKeyNow, db, activeTab.profile.name).catch((e) =>
          setWinError(`スキーマを開けませんでした: ${e}`),
        );
      },
    },
    {
      id: "diff",
      label: "スキーマ差分を開く",
      keywords: "diff schema compare alter",
      run: () =>
        void openDiff().catch((e) =>
          setWinError(`スキーマ差分を開けませんでした: ${e}`),
        ),
    },
    {
      id: "csv-editor",
      label: "CSVエディタを開く",
      keywords: "csv tsv editor compare diff 比較 編集",
      run: () =>
        void openCsvWindow().catch((e) =>
          setWinError(`CSVエディタを開けませんでした: ${e}`),
        ),
    },
    {
      id: "console",
      label: "コンソールを開く",
      keywords: "console log history",
      run: () =>
        void openConsole().catch((e) =>
          setWinError(`コンソールを開けませんでした: ${e}`),
        ),
    },
    {
      id: "reload-tables",
      label: "テーブル一覧を再読み込み",
      keywords: "reload refresh tables",
      disabledReason: activeTab.selectedDb
        ? undefined
        : "データベースを選んでから使えます",
      run: () => void reloadTables(activeKeyNow),
    },
    {
      id: "sample-db",
      label: "サンプルDBを開く",
      hint: "SQLite",
      keywords: "sample demo sqlite try",
      run: () => void openSampleDb(activeKeyNow),
    },
    {
      id: "settings",
      label: "設定を開く",
      hint: `${MOD},`,
      keywords: "settings preferences config",
      run: () => setShowSettings(true),
    },
    {
      id: "help",
      label: "ヘルプ",
      keywords: "help explain index collation shortcut 実行計画 インデックス 照合順序 使い方",
      run: () => setShowHelp(true),
    },
    {
      id: "shortcuts",
      label: "ショートカット一覧",
      hint: `${MOD}/`,
      keywords: "shortcut help key",
      run: () => setShowShortcuts(true),
    },
    {
      id: "about",
      label: "Quelioについて",
      keywords: "about version バージョン情報",
      run: () => setShowAbout(true),
    },
  ];

  /*
   * データタブ・シートの受け渡しはまとめてメモ化する。
   * 中の関数は tabsRef から最新のタブを見るので、
   * 作り直さなくても古い内容を掴むことはない。
   * これで、無関係な再描画 (SQL入力など) でグリッドが描き直されなくなる
   */
  const dataPane: TableDataPane = useMemo(
    () => ({
      ...activeTab.tableData,
      onChangeWhere: (where) => {
        patchData(activeKeyNow, { where });
        // 対象は tabsRef 経由で今の値を見る (この関数は作り直されないため)
        const cur = tabOf(activeKeyNow);
        rememberFilter(
          activeKeyNow,
          cur?.selectedDb ?? "",
          cur?.selectedTable ?? "",
          where,
        );
      },
      // 「絞り込む」は入力欄の条件で取る (それ以外は適用済みの条件で取り直す)
      onApplyWhere: (where) =>
        reloadTableData(
          activeKeyNow,
          0,
          undefined,
          where ?? tabOf(activeKeyNow)?.tableData.where ?? "",
        ),
      onReload: () => reloadTableData(activeKeyNow, "keep"),
      onPage: (offset) => reloadTableData(activeKeyNow, offset),
      onSort: (by, dir) => reloadTableData(activeKeyNow, 0, { by, dir }),
    }),
    // 中の関数は tabsRef 経由で最新を見るので、依存はこの2つでよい
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [activeKeyNow, activeTab.tableData],
  );

  const sheetPane: SheetPane = useMemo(
    () => ({
      sheets: activeTab.editor.sheets,
      activeId: activeTab.editor.activeSheet,
      onSelect: (id) => switchSheet(activeKeyNow, id),
      onAdd: () => addSheet(activeKeyNow),
      onClose: (id) => closeSheet(activeKeyNow, id),
      onCloseOthers: (id) => closeOtherSheets(activeKeyNow, id),
      onCloseAll: () => closeAllSheets(activeKeyNow),
      onRename: (id, title) => renameSheet(activeKeyNow, id, title),
    }),
    // 同上 (シートの操作も最新のタブに対して行う)
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [activeKeyNow, activeTab.editor.sheets, activeTab.editor.activeSheet],
  );

  /*
   * 表示中のタブに対する操作。
   * SessionViewへは props ではなく Context で渡す (数が多いため)。
   * 渡す関数の同一性は useStableActions で保つ
   * (毎回作り直すと、受け取り側の memo が効かなくなる)
   */
  const tabActions = useStableActions({
    onSelectDb: (db) => loadTables(activeTab.key, db),
    onOpenSettings: () => setShowSettings(true),
    onReloadTables: () => reloadTables(activeTab.key),
    onDatabasesChanged: (list) => {
      /*
       * 選んでいたDBが消えていたら、テーブル一覧まで一緒に片付ける
       * (無くなったDBを選んだまま操作させない)
       */
      const gone =
        activeTab.selectedDb !== null && !list.includes(activeTab.selectedDb);
      if (gone) dropTableViews(activeTab.key);
      updateTab(activeTab.key, {
        databases: list,
        ...(gone
          ? {
              selectedDb: null,
              tables: [],
              selectedTable: null,
              tableDetail: null,
              tableData: emptyTableData(),
              columnTips: {},
              columnTipsDb: null,
              columnLabels: {},
            }
          : {}),
      });
    },
    onReloadDetail: () => reloadTableDetail(activeTab.key),
    onSendToEditor: (sql) => sendToEditor(activeTab.key, sql),
    onSelectTable: (t) => handleSelectTable(activeTab.key, t),
    onToggleQuery: () =>
      updateTab(activeTab.key, {
        view: activeTab.view === "query" ? "structure" : "query",
      }),
    onChangeSql: (sql) => patchSheet(activeTab.key, { sql }),
    onChangeEditorOpts: (patch) => patchEditorOpts(activeTab.key, patch),
    onCancelQuery: () => handleCancelQuery(activeTab.key),
    /*
     * 受付票は「押した瞬間」に作る。
     * 実行の宛先はここで決まり、あとから表示中のタブが変わっても動かない
     */
    onAcceptRun: () => ({
      key: activeTab.key,
      token: startReq(runScope(activeTab.key)),
      db: activeTab.selectedDb,
      sheet: activeTab.editor.activeSheet,
      // 実行前の確認画面に出す「どこへ実行するのか」も、ここで写し取る
      connection:
        activeTab.profile.name ||
        `${activeTab.profile.host}:${activeTab.profile.port}`,
      dbType: activeTab.profile.dbType,
    }),
    onRunQuery: (offset, sqlOverride, transaction, explain, ticket) =>
      handleRunQuery(ticket, offset, sqlOverride, transaction, explain),
    onPageQuery: (index, offset) =>
      handlePageQuery(activeTab.key, index, offset),
    onSortQuery: (index, orderBy, orderDir) =>
      handleSortQuery(activeTab.key, index, orderBy, orderDir),
    onChangeTableTab: (v) => handleChangeTableTab(activeTab.key, v),
  });

  return (
    <div className="app">
      <TabBar
        tabs={tabs}
        activeKey={activeTab.key}
        onActivate={setActiveKey}
        onClose={(key) => void requestCloseTab(key)}
        onAdd={addTab}
        onOpenConsole={() =>
          openConsole().catch((e) =>
            setWinError(`コンソールを開けませんでした: ${e}`),
          )
        }
        onOpenDiff={() =>
          openDiff().catch((e) =>
            setWinError(`スキーマ差分を開けませんでした: ${e}`),
          )
        }
        onOpenCsv={() =>
          openCsvWindow().catch((e) =>
            setWinError(`CSVエディタを開けませんでした: ${e}`),
          )
        }
        onOpenEr={() =>
          // ER図は単独で開ける。接続中なら、その接続とDBを最初から選んでおく
          openEr(
            activeTab.connected ? activeTab.key : undefined,
            activeTab.connected
              ? (activeTab.selectedDb ?? undefined)
              : undefined,
          ).catch((e) => setWinError(`ER図を開けませんでした: ${e}`))
        }
        onOpenSettings={() => setShowSettings(true)}
        onOpenHelp={() => setShowHelp(true)}
        onOpenShortcuts={() => setShowShortcuts(true)}
        onReorder={(from, to) => dispatch({ type: "move", from, to })}
      />

      {winError && (
        <div className="result-banner ng app-error">
          <span className="dot" aria-hidden />
          <strong>エラー</strong>
          <span className="result-detail">{winError}</span>
          <span className="toolbar-spacer" />
          <button className="btn-ghost" onClick={() => setWinError(null)}>
            閉じる
          </button>
        </div>
      )}

      <UpdateBanner />

      {showAbout && <AboutDialog onClose={() => setShowAbout(false)} />}

      {/* AIからの更新要求。出すのは先頭の1件だけ */}
      {aiApproval.current(approvals) && (
        <AiApprovalDialog
          key={aiApproval.current(approvals)!.requestId}
          item={aiApproval.current(approvals)!}
          onDeny={() =>
            answerApproval(aiApproval.current(approvals)!.requestId, false)
          }
          onAllow={() =>
            answerApproval(aiApproval.current(approvals)!.requestId, true)
          }
        />
      )}

      {quickOpen && (
        <QuickOpen
          connections={store.connections}
          folders={store.folders}
          actions={quickActions}
          onOpen={(p) => {
            // 新しいタブで開く (今のタブの作業は残す)
            const key = newTabKey();
            const tab = emptyTab(key);
            tab.profile = structuredClone(p);
            dispatch({ type: "add", tab });
            setActiveKey(key);
            void requestConnect(key, p);
          }}
          onClose={() => setQuickOpen(false)}
        />
      )}

      {showShortcuts && (
        <ShortcutHelp onClose={() => setShowShortcuts(false)} />
      )}

      {showHelp && (
        <HelpDialog
          // 接続中ならそのDB向けの説明を、未接続なら選べるようにして出す
          dbType={activeTab.connected ? activeTab.profile.dbType : undefined}
          onClose={() => setShowHelp(false)}
        />
      )}

      {prodConfirm && (
        <ConfirmDialog
          title="本番環境へ接続します"
          target={prodConfirm.profile.name || prodConfirm.profile.host}
          confirmLabel="接続する"
          // 接続そのものは何も壊さないので赤にはしない (フォーカスは本番なので「キャンセル」)
          tone="primary"
          defaultFocus="cancel"
          onCancel={() => setProdConfirm(null)}
          onConfirm={async () => {
            const req = prodConfirm;
            setProdConfirm(null);
            await handleConnect(req.key, req.profile);
          }}
        >
          この接続先は環境が「本番」に設定されています。
          {prodConfirm.profile.readOnly
            ? "読み取り専用なので、変更する操作はすべて拒否されます。"
            : "更新も実行できる設定です。流すSQLを確かめてから接続してください。"}
        </ConfirmDialog>
      )}

      {closeWarn && (
        <ConfirmDialog
          title={
            closeWarn.busy
              ? "SQLの実行中です"
              : "未確定の変更が残っています"
          }
          target={
            closeWarn.kind === "tab"
              ? closeWarn.name
              : closeWarn.names.join(" / ")
          }
          confirmLabel={
            closeWarn.kind === "tab" ? "取り消して閉じる" : "取り消して終了"
          }
          onCancel={() => setCloseWarn(null)}
          onConfirm={async () => {
            const w = closeWarn;
            setCloseWarn(null);
            if (w.kind === "tab") {
              await closeTab(w.key);
              return;
            }
            await closeWindow();
          }}
        >
          {closeWarn.busy
            ? closeWarn.kind === "tab"
              ? "このタブではSQLを実行中です。"
              : "SQLを実行中か、トランザクションが開いたままの接続があります。"
            : closeWarn.kind === "tab"
              ? "このタブではトランザクションが開いたままです。"
              : "トランザクションが開いたままの接続があります。"}
          このまま閉じると接続が切れ、確定していない変更はサーバー側で
          取り消されます。
          {closeWarn.busy
            ? "残したい場合は、いったん中止して実行が終わるのを待ち、画面下の「確定」を押してください。"
            : "残したい場合は、いったん中止して画面下の「確定」を押してください。"}
        </ConfirmDialog>
      )}

      {/*
        * SSH踏み台のホスト鍵の確認。
        * 鍵が変わったときは、中間者の可能性もあるので赤い確認にし、
        * 記録済みと今回の値を並べて見せる
        */}
      {/* AWS の MFA コードの入力 (SSM で繋ぐとき。接続・テスト・繋ぎ直しから出る) */}
      <AwsMfaDialog />

      {sshTrust && (
        <ConfirmDialog
          title={
            sshTrust.kind === "changed"
              ? "SSH踏み台のホスト鍵が変わっています"
              : "SSH踏み台への初回接続です"
          }
          target={`${sshTrust.host}:${sshTrust.port}`}
          confirmLabel={
            sshTrust.kind === "changed"
              ? "新しい鍵を記録して接続する"
              : "信頼して接続する"
          }
          tone={sshTrust.kind === "changed" ? "danger" : "primary"}
          defaultFocus="cancel"
          onConfirm={async () => {
            await trustSshHost(
              sshTrust.host,
              sshTrust.port,
              sshTrust.fingerprint,
              sshTrust.stored,
            );
            const req = sshTrust;
            setSshTrust(null);
            if (req.then === "connect") {
              await handleConnect(req.key, req.profile);
            } else {
              await handleTest(req.key);
            }
          }}
          onCancel={() => setSshTrust(null)}
        >
          {sshTrust.kind === "changed" ? (
            <>
              <p>
                前回接続したときと、サーバーのホスト鍵が違います。
                中間者攻撃の可能性があるため、接続を止めています。
              </p>
              <pre className="mono confirm-sql">
                {`記録済み: ${sshTrust.stored}\n今回:     ${sshTrust.fingerprint}`}
              </pre>
              <p>
                サーバーの再構築などで鍵が変わったことを管理者に確かめ、
                「今回」の値が知らされている値と同じときだけ記録し直してください。
                心当たりが無いときは、キャンセルして管理者に相談してください。
              </p>
            </>
          ) : (
            <>
              <p>
                このサーバーのホスト鍵を初めて見ました。
                管理者から知らされている値と同じかどうかを確認してください。
              </p>
              <pre className="mono confirm-sql">{sshTrust.fingerprint}</pre>
              <p>
                違う値のときは、通信が第三者に中継されている可能性があります。
                一度記録すると、次からは鍵が変わった時点で接続を止めます。
              </p>
            </>
          )}
        </ConfirmDialog>
      )}

      {showSettings && (
        <SettingsModal
          onClose={() => setShowSettings(false)}
          onImported={() => reload()}
        />
      )}

      {/*
       * データタブの条件に危ないSQLが混ざっていたときの確認。
       * トランザクションは使わない経路なので transaction={false} で出す
       */}
      {dataDanger && (
        <DangerousSqlConfirm
          statements={dataDanger.stmts}
          connection={
            tabOf(dataDanger.key)?.profile.name ||
            tabOf(dataDanger.key)?.profile.host ||
            ""
          }
          database={tabOf(dataDanger.key)?.selectedDb ?? undefined}
          transaction={false}
          dbType={tabOf(dataDanger.key)?.profile.dbType ?? "mysql"}
          onCancel={() => {
            // 前の取得が残っていても「取得中」のまま止まって見えないようにする
            patchData(dataDanger.key, { loading: false });
            setDataDanger(null);
          }}
          onConfirm={() => {
            const go = dataDanger.go;
            setDataDanger(null);
            go();
          }}
        />
      )}

      {paramReq && (
        <SqlParamModal
          params={paramReq.params}
          initial={paramReq.initial}
          sql={paramReq.sql}
          sessionId={paramReq.ticket.key}
          dbType={tabOf(paramReq.ticket.key)?.profile.dbType ?? "mysql"}
          onCancel={() => closeParamReq(paramReq.ticket.key)}
          onSubmit={handleParamSubmit}
        />
      )}

      <div className="workspace">
        {activeTab.connected && activeTab.profile.dbType === "valkey" ? (
          <KvSessionView
            tab={activeTab}
            onSelectDb={(db) => loadTables(activeTab.key, db)}
            onChangeSql={(sql) => patchSheet(activeTab.key, { sql })}
            onSetConsole={(open) =>
              updateTab(activeTab.key, {
                view: open ? "query" : "structure",
              })
            }
            onKvOutput={(results, execError) =>
              patchKv(activeTab.key, { results, execError })
            }
            onKvBrowse={(browse) => patchKv(activeTab.key, { browse })}
          />
        ) : activeTab.connected ? (
          <TabActionsProvider value={tabActions}>
            <SessionView
              tab={activeTab}
              dataPane={dataPane}
              sheetPane={sheetPane}
            />
          </TabActionsProvider>
        ) : (
          <ConnectionPicker
            tab={activeTab}
            store={store}
            onOpenSample={() => void openSampleDb(activeTab.key)}
            onOpenHelp={() => setShowHelp(true)}
            onGoHome={() =>
              updateTab(activeTab.key, {
                profile: emptyProfile(),
                testResult: null,
                error: null,
                newConnForm: false,
              })
            }
            onSetConnPinned={(id, pinned) =>
              void handleSetConnPinned(id, pinned)
            }
            onForgetRecent={(id) => void handleForgetRecent(id)}
            onCreateFolder={handleCreateFolder}
            onDeleteFolder={handleDeleteFolder}
            onLayout={handleLayout}
            onSetConnColor={handleSetConnColor}
            onChangeProfile={(p) => updateTab(activeTab.key, { profile: p })}
            onSelectFavorite={(p) =>
              updateTab(activeTab.key, {
                profile: structuredClone(p),
                testResult: null,
                error: null,
                newConnForm: false,
              })
            }
            onNewFavorite={() =>
              updateTab(activeTab.key, {
                profile: emptyProfile(),
                testResult: null,
                error: null,
                // 入力画面を出していることもタブに覚えさせる (切り替えて戻っても続きから)
                newConnForm: true,
              })
            }
            onSave={() => handleSave(activeTab.key)}
            onDelete={() => handleDelete(activeTab.key)}
            onDuplicate={(p) =>
              updateTab(activeTab.key, {
                // 保存していない新しい接続先として開く。パスワードは持ち越さない
                profile: {
                  ...structuredClone(p),
                  id: "",
                  name: p.name ? `${p.name} のコピー` : "",
                  password: "",
                  passwordSaved: false,
                  passphraseSaved: false,
                  passwordLocked: false,
                  pinned: false,
                  lastUsedAt: undefined,
                  ssh: p.ssh ? { ...p.ssh, passphrase: "" } : p.ssh,
                },
                testResult: null,
                error: null,
                newConnForm: true,
              })
            }
            onDeleteConnection={(id) => handleDeleteById(activeTab.key, id)}
            onTest={() => handleTest(activeTab.key)}
            onConnect={(p) => requestConnect(activeTab.key, p)}
          />
        )}
      </div>
    </div>
  );
}

export default App;
