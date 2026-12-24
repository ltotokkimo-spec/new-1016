// 12/24 使用者：研究對話把要改的持股寫進私人庫的 holdings-pending.json，App 逐筆列出來，使用者按「套用」才改「我的持股」。
// App 只讀這個檔、不寫；處理結果寫在 holdings.json 的 pendingDone。三本實單不受影響。
import { isUsCode, type CodeBook } from "./codeCheck";
import { BROKERS, brokerOf, type Broker, type Holding } from "./score";

export const PENDING_FILE = "holdings-pending.json";
export interface PendingDone { id: string; result: "applied" | "skipped"; at: string }
export interface PendingItem {
  id: string; action: "set" | "remove"; broker: Broker; code: string; name: string; market: Holding["market"];
  shares: number; cost: number; costUnknown: boolean; note: string;
  cur?: Holding; // 手機上現在的這一檔
  stale: boolean; // 寫入當時的股數和手機現在不同（或沒寫）→ 預設不勾選
  bad?: string; // 不能套用的原因
}
export const pendingKey = (x: { broker?: Broker; code: string }) => `${brokerOf(x)}|${x.code}`;

export function readPending(json: any, done: PendingDone[], hs: Holding[], book: CodeBook, marketOf: (code: string) => "TWSE" | "TPEX" | undefined = () => undefined): { items: PendingItem[]; err?: string } {
  if (!json || typeof json !== "object") return { items: [], err: "待確認檔的格式不對，讀不出來" };
  if (json.version !== 1) return { items: [], err: "待確認檔的版本這一版 App 不認得，請先更新 App" };
  if (!Array.isArray(json.changes)) return { items: [], err: "待確認檔的格式不對，讀不出來" };
  const seen = new Set(done.map((d) => d.id)), keys = new Set<string>(), items: PendingItem[] = [];
  for (const c of json.changes.slice(0, 200)) {
    const id = typeof c?.id === "string" ? c.id.trim() : "";
    if (id && seen.has(id)) continue;
    if (id) seen.add(id);
    const code = String(c?.code ?? "").trim().toUpperCase(), us = c?.market === "US";
    const broker = c?.broker as Broker, okBroker = BROKERS.some((b) => b.key === broker);
    const cur = okBroker ? hs.find((h) => h.code === code && brokerOf(h) === broker) : undefined;
    const shares = typeof c?.shares === "number" ? c.shares : NaN, cost = typeof c?.cost === "number" ? c.cost : NaN;
    const known = book.names[code];
    const key = `${broker}|${code}`;
    const bad = !id || id.length > 80 ? "沒有編號"
      : c.action !== "set" && c.action !== "remove" ? "不認得的動作"
      : !okBroker ? "券商不對"
      : keys.has(key) ? "同一檔有兩筆變更，請先處理前一筆"
      : c.action === "remove" ? (cur ? undefined : "手機上沒有這一檔，不用移除")
      : !["TWSE", "TPEX", "US"].includes(c.market) ? "市場不對"
      : !(us ? isUsCode(code) : /^\d{4,6}[A-Z]?$/.test(code)) ? "代號格式不對"
      : !(Number.isFinite(shares) && shares > 0) || (!us && !Number.isInteger(shares)) ? "股數不對"
      : !(Number.isFinite(cost) && cost > 0) ? "均價不對"
      : us || cur || known !== undefined ? undefined
      : book.ready ? "查無此代號" : "行情還沒下載完，暫時不能檢查代號";
    if (okBroker && code) keys.add(key);
    items.push({
      id, action: c?.action === "remove" ? "remove" : "set", broker, code, name: known ?? cur?.name ?? String(c?.name ?? code).slice(0, 40),
      market: us ? "US" : marketOf(code) ?? cur?.market ?? (c?.market === "TPEX" ? "TPEX" : "TWSE"),
      shares, cost, costUnknown: c?.costUnknown === true, note: String(c?.note ?? "").slice(0, 200), cur, stale: c?.expectShares !== (cur?.shares ?? 0), ...(bad ? { bad } : {}),
    });
  }
  return { items };
}

/** 套用：只動指定券商的那一檔，其他原封不動。既有的保留 id／加入日／最高價；新的由存檔時記成當天 */
export function applyPending(hs: Holding[], items: PendingItem[], now = Date.now()): Holding[] {
  let out = hs;
  for (const x of items) {
    if (x.bad) continue;
    const hit = (h: Holding) => h.code === x.code && brokerOf(h) === x.broker;
    if (x.action === "remove") { out = out.filter((h) => !hit(h)); continue; }
    const old = out.find(hit);
    const { costUnknown: _u, ...keep } = old ?? { id: `${now}-${x.broker}-${x.code}`, code: x.code, broker: x.broker };
    const next = { ...keep, name: x.name, market: x.market, shares: x.shares, cost: x.cost, ...(x.costUnknown ? { costUnknown: true } : {}) } as Holding;
    out = old ? out.map((h) => (hit(h) ? next : h)) : [...out, next];
  }
  return out;
}

export const addDone = (done: PendingDone[], ids: string[], result: PendingDone["result"], at = new Date().toISOString()): PendingDone[] =>
  [...done.filter((d) => !ids.includes(d.id)), ...ids.filter(Boolean).map((id) => ({ id, result, at }))].slice(-500); // 手機留 500 筆，避免很久以前的又跳出來；上傳只放最近 100 筆
