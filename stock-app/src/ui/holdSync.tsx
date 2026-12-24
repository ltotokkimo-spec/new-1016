// 設定頁：持股自動同步到私人庫（12/23 使用者同意）。預設關閉。12/24：同一個庫的待確認變更會讀回來，使用者按「套用」才改。
import { useEffect, useState } from "preact/hooks";
import { checkPending, clearSyncKey, saveSyncConfig, setSyncOn, syncNow, testSync, useStore } from "../store";
import { syncInfo, type SyncInfo } from "../lib/holdSync";

const at = (t?: number) => (t ? new Date(t + 8 * 3600_000).toISOString().slice(5, 16).replace("T", " ").replace("-", "/") : "");

export function HoldSyncCard() {
  const st = useStore((s) => s.holdSync);
  const [info, setInfo] = useState<SyncInfo | undefined>();
  const [tok, setTok] = useState(""), [repo, setRepo] = useState(""), [msg, setMsg] = useState(""), [busy, setBusy] = useState("");
  useEffect(() => { void syncInfo().then((x) => { setInfo(x); if (x?.repo) setRepo(x.repo); }); }, []);
  const ready = !!info?.tokenSet && !!info.repo;
  const run = async (k: string, f: () => Promise<string>) => { setBusy(k); setMsg(""); try { setMsg(await f()); } finally { setBusy(""); } };
  const save = () => run("save", async () => {
    const t = tok.trim(), r = repo.trim().replace(/^https:\/\/github\.com\//, "").replace(/(\.git)?\/?$/, "");
    if (t && !/^[A-Za-z0-9_]{20,255}$/.test(t)) return "金鑰格式不對：應該是 github_pat_ 開頭的一長串，前後不要有空白";
    if (!/^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/.test(r)) return "庫名格式不對：要填「帳號/庫名」";
    const x = await saveSyncConfig({ ...(t ? { token: t } : {}), repo: r });
    setTok("");
    if (!x) return "這一版 App 還不能同步，請先更新";
    setInfo(x); setRepo(x.repo);
    return x.tokenSet ? "已儲存，按「測試連線」確認" : "庫名已儲存，還差金鑰";
  });
  return (
    <div class="card stack" data-testid="sync-card">
      <label class="row" style={{ justifyContent: "space-between", gap: "10px", cursor: "pointer" }}>
        <span style={{ fontSize: "14.5px" }}>持股自動同步到我的 GitHub 私人庫</span>
        <input type="checkbox" checked={!!st?.on} onChange={(e) => void setSyncOn((e.target as HTMLInputElement).checked)} data-testid="sync-toggle" style={{ width: "22px", height: "22px" }} />
      </label>
      <div class="muted" style={{ fontSize: "12.5px", lineHeight: 1.6 }}>
        打開後，「我的持股」和三本實單有新增、修改或刪除時，會自動上傳到你的私人庫（檔名 holdings.json）；沒有變動就不傳。每次都會先確認庫是私人的，不是就停止。庫裡如果有「待確認的持股變更」，會列出來讓你逐筆確認，按「套用」才會改手機的持股。
      </div>
      {st?.on && <>
        <label class="field">私人庫（帳號/庫名）<input value={repo} onInput={(e) => setRepo((e.target as HTMLInputElement).value)} placeholder="例如 myname/my-private-repo" autocomplete="off" autocapitalize="off" data-testid="sync-repo" /></label>
        <label class="field">GitHub 金鑰<input type="password" value={tok} onInput={(e) => setTok((e.target as HTMLInputElement).value)} placeholder={info?.tokenSet ? "已儲存（要換才重新貼上）" : "貼上 github_pat_ 開頭的金鑰"} autocomplete="off" data-testid="sync-token" /></label>
        <details style={{ fontSize: "12.5px", lineHeight: 1.7 }}>
          <summary style={{ cursor: "pointer" }}>金鑰怎麼產生？</summary>
          <div class="muted">GitHub → Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token。Repository access 選「Only select repositories」，只勾這一個私人庫；Permissions 只開 Contents：Read and write；設一個到期日。金鑰只貼在這裡，不要貼到任何對話。手機遺失時，到同一頁把它刪除即可失效。</div>
        </details>
        <div class="row" style={{ gap: "8px", flexWrap: "wrap" }}>
          <button class="btn" onClick={save} disabled={!!busy || (!tok.trim() && !repo.trim())} data-testid="sync-save">儲存</button>
          <button class="btn secondary" onClick={() => run("test", testSync)} disabled={!!busy || !ready} data-testid="sync-test">{busy === "test" ? "測試中…" : "測試連線"}</button>
          <button class="btn secondary" onClick={() => run("now", async () => [await syncNow(true), await checkPending(true)].filter(Boolean).join("。"))} disabled={!!busy || !ready} data-testid="sync-now">{busy === "now" ? "上傳中…" : "立即同步"}</button>
          {info?.tokenSet && <button class="btn secondary" onClick={() => run("clear", async () => { setInfo(await clearSyncKey()); setTok(""); return "已清除金鑰，不會再上傳"; })} disabled={!!busy} data-testid="sync-clear">清除金鑰</button>}
        </div>
        {msg && <div class="notice" data-testid="sync-msg">{msg}</div>}
        <div class="muted" style={{ fontSize: "12.5px", lineHeight: 1.6 }} data-testid="sync-status">
          {st.okAt ? `上次成功：${at(st.okAt)}` : "還沒有成功上傳過"}{st.err ? `；上次失敗（${at(st.errAt)}）：${st.err}` : ""}
          <br />GitHub 會保留每次上傳的舊版本，在 App 刪掉的持股，庫的歷史紀錄裡仍看得到。
        </div>
      </>}
    </div>
  );
}
