// 12/23：同步到使用者私人庫的 holdings.json 內容（我的持股＋三本實單）。格式說明見 HANDOFF.md §9h。
import { positions, stopOf, type AiEtf } from "./aiEtf";
import { turnAcctStopNow } from "./turnRealAcct";
import { brokerOf, type Holding } from "./score";
import type { PendingDone } from "./holdPending";

export const SYNC_FILE = "holdings.json";
export interface SyncBooks { real?: AiEtf; dual?: AiEtf; turn?: AiEtf }

/** 一本實單的匯出內容（「複製三本實單給週檢視」與同步共用）。隱藏的成交仍計入持股，一起匯出 */
export const packBook = (e: AiEtf, turnBook: boolean) => ({
  budget: e.budget, cashReserve: e.cashReserve, flows: e.flows?.map((f) => ({ date: f.date, amount: f.amount })),
  trades: e.trades.map((t) => [t.date, t.code, t.name, t.side, t.shares, t.price, t.benchPrice]),
  dividends: e.dividends, stops: e.stops,
  // 12/12 使用者：stops 只有手動設定或移動停損拉高過的；effStops＝每檔目前持股 App 實際用的停損價
  effStops: Object.fromEntries(positions(e.trades).filter((p) => p.shares > 0).map((p) => [p.code, turnBook ? turnAcctStopNow(p.avgCost, e.stops, p.code) : stopOf(p, e.stops).stop])),
  nav: e.nav.slice(-60),
});

/** 同步用：每筆成交、存提款多附固定 id，方便比對修改與刪除 */
const syncBook = (e: AiEtf | undefined, turnBook: boolean) => (e ? {
  ...packBook(e, turnBook),
  flows: e.flows?.map((f) => ({ id: f.id, date: f.date, amount: f.amount })) ?? [],
  trades: e.trades.map((t) => ({ id: t.id, date: t.date, code: t.code, name: t.name, side: t.side, shares: t.shares, price: t.price, benchPrice: Number.isFinite(t.benchPrice) ? t.benchPrice : null, ...(t.adj ? { adj: true } : {}), ...(t.hidden ? { hidden: true } : {}) })),
} : null);

export const syncPayload = (hs: Holding[], b: SyncBooks, now = Date.now(), done: PendingDone[] = []) => ({
  version: 1,
  updatedAt: new Date(now).toISOString(),
  holdings: hs.map((h) => ({ id: h.id, broker: brokerOf(h), code: h.code, name: h.name, market: h.market, shares: h.shares, cost: h.cost, since: h.since ?? null, peak: h.peak ?? null, ...(h.costUnknown ? { costUnknown: true } : {}), ...(h.buyDate ? { buyDate: h.buyDate } : {}) })),
  books: { real: syncBook(b.real, false), dual: syncBook(b.dual, false), turn: syncBook(b.turn, true) },
  pendingDone: done.slice(-100), // 12/24：研究對話寫的待確認變更處理結果（最近 100 筆），看到後就能把那幾筆從待確認檔清掉
});

/** 使用者有沒有改過：只看持股、成交（含 0050 對照價，12/28：校正後要補傳一次）、存提款、起始資金與保留現金。最高價、停損價、淨值每天自動會變，不算修改（免得天天上傳） */
export function syncKey(hs: Holding[], b: SyncBooks, done: PendingDone[] = []): string {
  const bk = (e?: AiEtf) => e && [e.budget, e.cashReserve ?? 0, e.flows?.map((f) => [f.id, f.date, f.amount]) ?? [], e.trades.map((t) => [t.id, t.date, t.code, t.side, t.shares, t.price, !!t.hidden, t.benchPrice]), e.dividends?.map((d) => d.id) ?? []];
  const s = JSON.stringify([hs.map((h) => [h.id, brokerOf(h), h.code, h.market, h.shares, h.cost, ...(h.costUnknown ? [1] : []), ...(h.buyDate ? ["b" + h.buyDate] : [])]), bk(b.real), bk(b.dual), bk(b.turn), ...(done.length ? [done.map((d) => [d.id, d.result])] : [])]);
  let a = 5381, c = 52711;
  for (let i = 0; i < s.length; i++) { const x = s.charCodeAt(i); a = Math.imul(a, 33) ^ x; c = Math.imul(c, 31) + x | 0; }
  return `${s.length}-${(a >>> 0).toString(36)}-${(c >>> 0).toString(36)}`;
}

/** 失敗原因（原生端只回代碼）。retry＝等一下可能會好，會自動重試；其他要使用者處理 */
export function syncError(code: string): { text: string; retry: boolean } {
  switch (code) {
    case "unset": return { text: "還沒填金鑰或庫名", retry: false };
    case "public": return { text: "這個庫是公開的，已停止上傳。請到 GitHub 把它改成 Private", retry: false };
    case "401": return { text: "金鑰不對或已過期，請重新產生後貼上", retry: false };
    case "403": return { text: "金鑰沒有權限讀這個庫", retry: false };
    case "404": return { text: "找不到這個庫：請確認庫名，且金鑰有選到這個庫", retry: false };
    case "301": case "307": case "308": return { text: "這個庫改過名字，請填新的庫名", retry: false };
    case "no_write": return { text: "金鑰不能寫入：請把 Contents 權限改成 Read and write", retry: false };
    case "bad_data": return { text: "資料整理失敗，沒有上傳", retry: false };
    case "old_app": return { text: "這一版 App 還不能同步，請先更新", retry: false };
    case "net": return { text: "連不上 GitHub，稍後自動重試", retry: true };
    case "429": return { text: "GitHub 暫時限制次數，稍後自動重試", retry: true };
    default: return { text: `GitHub 回應 ${code}，稍後自動重試`, retry: true };
  }
}
/** 第 n 次失敗後等多久再試：1、5、15、60 分鐘 */
export const syncBackoff = (n: number) => [1, 5, 15, 60][Math.min(Math.max(n, 1), 4) - 1] * 60_000;
