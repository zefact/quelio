import { useState } from "react";
import type { Notify } from "../notify";
import { open } from "@tauri-apps/plugin-dialog";
import { useAppSettings } from "../hooks/useAppSettings";
import { ColorMode, getColorMode, setColorMode } from "../theme";
import { SettingRow } from "./SettingRow";
import { imeBusy } from "../ime";
import { exportDirMode } from "../exportDir";

interface Props {
  notify: Notify;
}

const COLOR_MODES: [ColorMode, string][] = [
  ["light", "ライト"],
  ["dark", "ダーク"],
  ["system", "システム"],
];

/** 区切り文字に対応する閉じ括弧 (例の表示用) */
function closing(delim: string): string {
  return { "（": "）", "(": ")", "【": "】", "[": "]" }[delim] ?? "";
}

/** 設定 > 一般 (外観・SQL結果・テーブル構造・書き出し先) */
export function SettingsGeneral({ notify }: Props) {
  const [mode, setMode] = useState<ColorMode>(getColorMode());
  const { app, setApp, saveApp } = useAppSettings(notify);

  const handleColorMode = (m: ColorMode) => {
    setMode(m);
    setColorMode(m); // 即時反映・保存
  };

  const delim = app.commentDelimiter;

  /** 書き出し先フォルダの決め方 (この項目が無い古い設定も読み替える) */
  const dirMode = exportDirMode(app);

  /** 書き出し先フォルダをOSのフォルダ選択ダイアログで変更する */
  const handlePickDownloadDir = async () => {
    try {
      const dir = await open({
        directory: true,
        multiple: false,
        defaultPath: app.downloadDir || undefined,
        title: "書き出し先フォルダを選択",
      });
      if (typeof dir === "string" && dir) {
        // 決め方も書いておく (フォルダの有無で古い設定の読み方が変わらないように)
        saveApp({ ...app, downloadDir: dir, exportDirMode: dirMode });
      }
    } catch (e) {
      notify(String(e), "error");
    }
  };

  return (
    <>
      <section className="set-section">
        <h3 className="set-section-title">外観</h3>
        <SettingRow
          title="カラーモード"
          desc="アプリ全体の配色。「システム」はOSの外観設定に合わせます。"
        >
          <div className="segmented">
            {COLOR_MODES.map(([m, label]) => (
              <button
                key={m}
                className={"segment" + (mode === m ? " active" : "")}
                onClick={() => handleColorMode(m)}
              >
                {label}
              </button>
            ))}
          </div>
        </SettingRow>
        <SettingRow
          title="メモリ使用量を表示"
          desc="画面下の状態バーに、このアプリが使っているメモリを出します。大きなCSVや結果を開いたときに、どれだけ抱えているかをその場で見られます。出している間は3秒ごとにOSのプロセス一覧を数えるため、わずかに負担がかかります (必要なときだけどうぞ)。"
        >
          <label className="switch">
            <input
              type="checkbox"
              checked={app.showMemory}
              onChange={(e) => saveApp({ ...app, showMemory: e.target.checked })}
            />
            <span className="track" aria-hidden />
          </label>
        </SettingRow>
      </section>

      <section className="set-section">
        <h3 className="set-section-title">起動時</h3>
        <SettingRow
          title="前回の書きかけSQLを復元する"
          desc="SQLエディタのシート (SQLと、付けた名前) を起動時に戻します。接続先のタブは戻さないので、いつも接続先を選ぶところから始まります。名前もSQLも空のシートは保存しません。"
        >
          <label className="switch">
            <input
              type="checkbox"
              checked={app.restoreSheets}
              onChange={(e) =>
                saveApp({ ...app, restoreSheets: e.target.checked })
              }
            />
            <span className="track" aria-hidden />
          </label>
        </SettingRow>
      </section>

      <section className="set-section">
        <h3 className="set-section-title">SQL結果</h3>
        <SettingRow
          title="ヘッダに出す名前"
          desc="SQL実行結果とデータタブの列見出しに出す名前です。日本語名はカラムコメントの先頭 (区切り文字の前) で、コメントの無いカラムは英語名のままになります。結果の上の「列名」からも切り替えられます。コピー・CSV/Excelへの書き出し・CSVエディタ連携の見出しも、ここで選んだ名前になります (「両方」のときは英語名)。"
        >
          <div className="segmented">
            {(
              [
                ["name", "英語名"],
                ["logical", "日本語名"],
                ["both", "両方"],
              ] as const
            ).map(([m, label]) => (
              <button
                key={m}
                className={"segment" + (app.headerLabelMode === m ? " active" : "")}
                onClick={() => saveApp({ ...app, headerLabelMode: m })}
              >
                {label}
              </button>
            ))}
          </div>
        </SettingRow>
        <SettingRow
          title="行番号を表示"
          desc="SQL実行結果の左端に「行」の列 (取得結果の通し番号) を表示します。"
        >
          <label className="switch">
            <input
              type="checkbox"
              checked={app.showRowNumbers}
              onChange={(e) =>
                saveApp({ ...app, showRowNumbers: e.target.checked })
              }
            />
            <span className="track" aria-hidden />
          </label>
        </SettingRow>
      </section>

      {/* 結果の見た目とは別の話なので、「SQL結果」から分けて見出しを付ける */}
      <section className="set-section">
        <h3 className="set-section-title">安全とタイムアウト</h3>
        <SettingRow
          title="定義の変更も確認する"
          desc="SQLエディタで流す ALTER・RENAME と、構造タブ・テーブル一覧での定義の変更 (カラム・インデックス・外部キー・テーブル名) の前に確認を出します。マイグレーション用のSQLをまとめて流すときは外してください。DROP・TRUNCATE や WHERE の無い UPDATE / DELETE は、この設定に関わらず必ず確認します。環境を「本番」にした接続では、外していても確認します。"
        >
          <label className="switch">
            <input
              type="checkbox"
              checked={app.confirmAlter}
              onChange={(e) =>
                saveApp({ ...app, confirmAlter: e.target.checked })
              }
            />
            <span className="track" aria-hidden />
          </label>
        </SettingRow>
        <SettingRow
          title="SQL実行のタイムアウト"
          desc="SELECT など読み取りだけのSQLが、この秒数を超えたらエラーで打ち切ります (サーバー側の実行も止めます)。INSERT・UPDATE・ALTER などは、途中でやめると反映されたか分からなくなるため、終わるまで待ちます。0にすると無制限です。次の実行から適用されます。"
        >
          <div className="timeout-field">
            <input
              className="delim-input mono"
              type="number"
              min={0}
              max={86400}
              value={app.queryTimeoutSecs}
              onChange={(e) => {
                const n = Number.parseInt(e.target.value, 10);
                setApp({
                  ...app,
                  queryTimeoutSecs: Number.isNaN(n)
                    ? 0
                    : Math.min(Math.max(n, 0), 86400),
                });
              }}
              onBlur={() => saveApp({ ...app })}
              onKeyDown={(e) => {
                // 日本語入力の変換中のEnter/Escは拾わない (確定・取り消しの操作のため)
                if (imeBusy(e)) return;
                if (e.key === "Enter") saveApp({ ...app });
              }}
            />
            <span>秒</span>
          </div>
        </SettingRow>
      </section>

      <section className="set-section">
        <h3 className="set-section-title">テーブル構造</h3>
        <SettingRow
          title="コメントの表示方法"
          desc="「日本語名と補足」ではカラム一覧が日本語名/補足の2列に分かれ、テーブル名の横にもテーブルコメントの日本語名を表示します。"
        >
          <div className="segmented">
            {(
              [
                ["comment", "コメント表示"],
                ["split", "日本語名と補足"],
              ] as const
            ).map(([m, label]) => (
              <button
                key={m}
                className={
                  "segment" + (app.structureCommentMode === m ? " active" : "")
                }
                onClick={() => saveApp({ ...app, structureCommentMode: m })}
              >
                {label}
              </button>
            ))}
          </div>
        </SettingRow>
        <SettingRow
          title="日本語名と補足の区切り文字"
          desc={
            <>
              例: 会社CD{delim || "␣"}YYMMXX{closing(delim)} → 日本語名「会社CD」/
              補足「YYMMXX」。スキーマ一覧・CSVの書き出しでも使われます。
              括弧の場合は末尾の閉じ括弧も自動で取り除きます。空欄にすると分解しません。
            </>
          }
        >
          <input
            className="delim-input mono"
            value={delim}
            maxLength={4}
            onChange={(e) =>
              setApp({ ...app, commentDelimiter: e.target.value })
            }
            onBlur={() => saveApp({ ...app, commentDelimiter: delim })}
            onKeyDown={(e) => {
              // 日本語入力の変換中のEnter/Escは拾わない (確定・取り消しの操作のため)
              if (imeBusy(e)) return;
              if (e.key === "Enter") saveApp({ ...app, commentDelimiter: delim });
            }}
          />
        </SettingRow>
      </section>

      <section className="set-section">
        <h3 className="set-section-title">書き出し先</h3>
        <SettingRow
          stack
          title="書き出し先フォルダ"
          desc="データ・SQL結果のCSV / Excel、キャプチャPNG、スキーマ一覧、ER図、コンソールの書き出しはこのフォルダに書き出します。SQLダンプ・バックアップなど書き出し先を選ぶものも、このフォルダから選び始めます。未設定の場合はOSのダウンロードフォルダです。"
        >
          <div className="download-dir-field">
            <span
              className="download-dir-path mono"
              title={app.downloadDir || "ダウンロードフォルダ (既定)"}
            >
              {app.downloadDir || "ダウンロードフォルダ (既定)"}
            </span>
            <button className="btn-secondary" onClick={handlePickDownloadDir}>
              変更…
            </button>
            {app.downloadDir && (
              <button
                className="btn-ghost"
                onClick={() =>
                  saveApp({ ...app, downloadDir: "", exportDirMode: dirMode })
                }
              >
                既定に戻す
              </button>
            )}
          </div>
        </SettingRow>
        <SettingRow
          title="書き出し先の決め方"
          desc="「最後に使ったフォルダ」は、SQLダンプやバックアップで別のフォルダを選ぶと、そこを次からの書き出し先フォルダにします。「決まったフォルダ」は、選んだ場所はその回だけで、書き出し先フォルダは変えません。"
        >
          <div className="segmented">
            {(
              [
                ["last", "最後に使ったフォルダ"],
                ["fixed", "決まったフォルダ"],
              ] as const
            ).map(([m, label]) => (
              <button
                key={m}
                className={"segment" + (dirMode === m ? " active" : "")}
                onClick={() => saveApp({ ...app, exportDirMode: m })}
              >
                {label}
              </button>
            ))}
          </div>
        </SettingRow>
      </section>
    </>
  );
}
