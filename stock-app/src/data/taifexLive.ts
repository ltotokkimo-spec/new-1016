// 台指期即時報價（期交所 MIS）：日盤（MarketType 0，08:45～13:45）與夜盤（MarketType 1，15:00～隔天 05:00）。
// 回傳全部契約，第一檔期貨就是近月；夜盤收盤後到隔天開盤前仍回傳昨晚的夜盤資料。
import { addDays } from "../lib/dates";
import { parseNum } from "./twLive";

export const TAIFEX_URL = "https://mis.taifex.com.tw/futures/api/getQuoteList";
export type FutSession = "day" | "night";

export const taifexBody = (session: FutSession) => ({
  MarketType: session === "day" ? "0" : "1", SymbolType: "F", KindID: "1", CID: "TXF", ExpireMonth: "", RowSize: "全部", PageNo: "", SortColumn: "", AscDesc: "A",
});

export interface FutQuote {
  session: FutSession;
  symbol: string; // 例如 TXFK6-F（K = 11 月，6 = 2026 年）
  last: number;
  ref: number; // 前一個交易日的結算價（漲跌的基準）
  change: number;
  changePct: number; // 百分比，例如 −0.21
  high?: number; low?: number;
  volume?: number; // 累計成交量（口）
  spot?: number; // 同一份報價裡的現貨（加權指數）價位，算基差用；夜盤沒有現貨成交所沒有
  date: string; // 交易日 YYYYMMDD（夜盤算下一個交易日開頭的那一天，即 15:00 開盤那天）
  time: string; // HH:MM（最後一筆成交）
  stale?: boolean; // 這次沒抓到新的，沿用手機上存的最後一筆
  src?: "cnyes"; // 期交所抓不到，改用鉅亨網的報價
  settleOnly?: boolean; // 日盤還沒開盤：沒有成交價，last 是「前一交易日結算價」，不是成交價
}

const positive = (x: number) => (Number.isFinite(x) && x > 0 ? x : undefined);

/** 取近月（清單裡第一個期貨契約）；開盤前沒有成交價就回傳 undefined */
export function parseTaifex(json: any, session: FutSession): FutQuote | undefined {
  const list: any[] = json?.RtData?.QuoteList ?? [];
  const q = list.find((x) => /^TXF[A-L]\d-[FM]$/.test(String(x?.SymbolID ?? "")));
  if (!q) return undefined;
  const last = parseNum(q.CLastPrice), ref = parseNum(q.CRefPrice);
  // 日盤 08:45 開盤前沒有成交價，但有前一交易日結算價：回傳它並標 settleOnly，畫面顯示「昨結算」，不讓整張卡片消失
  if (!(last > 0) && ref > 0 && session === "day") return { session, symbol: String(q.SymbolID), last: ref, ref, change: 0, changePct: 0, date: "", time: "", settleOnly: true };
  if (!(last > 0) || !(ref > 0)) return undefined;
  const spotRow = list.find((x) => /^TXF-[SP]$/.test(String(x?.SymbolID ?? "")));
  const spot = parseNum(spotRow?.CLastPrice);
  const diff = parseNum(q.CDiff);
  const change = Number.isFinite(diff) ? diff : last - ref;
  const t = String(q.CTime ?? "");
  return {
    session, symbol: String(q.SymbolID), last, ref, change, changePct: (change / ref) * 100,
    high: positive(parseNum(q.CHighPrice)), low: positive(parseNum(q.CLowPrice)), volume: positive(parseNum(q.CTotalVolume)), spot: positive(spot),
    date: String(q.CDate ?? ""), time: t.length >= 4 ? `${t.slice(0, 2)}:${t.slice(2, 4)}` : "",
  };
}

/** 這次沒拿到新報價的原因：連線失敗（含 HTTP 代碼，403＝被期交所擋）或期交所有回應但沒有成交價 */
export type FutMiss = "other" | "empty" | "fail" | `http${number}`;
export const futMissText = (m: FutMiss) => (m === "other" ? "期交所抓不到，備用的鉅亨網只有正在交易（或剛收盤）的那一盤" : m === "empty" ? "期交所目前沒有給報價" : m === "http403" ? "被期交所網站擋下（403）" : m === "fail" ? "連不上期交所" : `期交所回應錯誤（${m.slice(4)}）`);

/** 有新報價就用新的；沒有就沿用上一筆真正的成交價並標 stale，再沒有才用昨結算價 */
export function keepFut(fresh: FutQuote | undefined, prev: (FutQuote | undefined)[]): { q?: FutQuote; save?: FutQuote } {
  if (fresh && !fresh.settleOnly) return { q: fresh, save: fresh };
  const old = prev.find((x) => x && !x.settleOnly);
  return { q: old ? { ...old, stale: true } : fresh };
}

/** 備用來源：鉅亨網的台指期近月報價（期交所 1/1 起用 403 擋下 App）。一個代號，日盤時給日盤、夜盤時給夜盤，夜盤收完到日盤開盤前仍是昨晚的夜盤 */
export const CNYES_FUT_URL = "https://ws.api.cnyes.com/ws/api/v1/quote/quotes/TWF:TXF:FUTURES,TWS:TSE01:INDEX";

/** 欄位：6 成交價、11 漲跌、12 最高、13 最低、21 前一交易日結算價、200007 最後成交時間（秒）、200013 成交量 */
export function parseCnyesFut(json: any): FutQuote | undefined {
  const rows: any[] = Array.isArray(json?.data) ? json.data : [];
  const q = rows.find((x) => x?.["0"] === "TWF:TXF:FUTURES"), ix = rows.find((x) => x?.["0"] === "TWS:TSE01:INDEX");
  const n = (v: unknown) => (typeof v === "number" ? v : NaN);
  const last = n(q?.["6"]), ref = n(q?.["21"]), at = n(q?.["200007"]);
  if (!(last > 0) || !(ref > 0) || !(at > 0)) return undefined;
  const tpe = (sec: number) => new Date((sec + 8 * 3600) * 1000), ymd = (d: Date) => d.toISOString().slice(0, 10).replace(/-/g, "");
  const d = tpe(at), m = d.getUTCHours() * 60 + d.getUTCMinutes(), session: FutSession = m >= 8 * 60 + 45 && m < 14 * 60 + 30 ? "day" : "night";
  const date = ymd(session === "night" && m < 8 * 60 + 45 ? tpe(at - 86400) : d), change = last - ref;
  const ixAt = n(ix?.["200007"]), spot = session === "day" && ixAt > 0 && ymd(tpe(ixAt)) === date ? positive(n(ix?.["6"])) : undefined;
  return { session, symbol: "TXF", last, ref, change, changePct: (change / ref) * 100, high: positive(n(q["12"])), low: positive(n(q["13"])), volume: positive(n(q["200013"])), spot, date, time: d.toISOString().slice(11, 16), src: "cnyes" };
}

/** 這筆是不是那一盤收盤的價格（日盤 13:45、夜盤隔天 05:00 收） */
const closed = (q: FutQuote) => !q.settleOnly && (q.session === "day" ? q.time >= "13:40" : q.time >= "04:45" && q.time < "08:45");

/**
 * 期交所缺哪一盤就用鉅亨補。鉅亨只有目前這一盤，另一盤：手機存過、而且就是緊鄰的那一盤收盤價，就照常用；
 * 夜盤時沒有存到當天日盤收盤，改顯示當天結算價（夜盤漲跌的基準就是它）；都沒有才寫原因。
 */
export function fillFut(k: FutSession, miss: FutMiss, c: FutQuote | undefined, prev: (FutQuote | undefined)[]): { q?: FutQuote; save?: FutQuote; miss?: FutMiss } {
  if (c?.session === k) return { q: c, save: c };
  const old = keepFut(undefined, prev).q;
  if (!c) return { q: old, miss };
  if (k === "day") {
    if (old && old.date === c.date && closed(old)) return { q: { ...old, stale: undefined } };
    return { q: { session: "day", symbol: c.symbol, last: c.ref, ref: c.ref, change: 0, changePct: 0, date: c.date, time: "", settleOnly: true, src: "cnyes" } };
  }
  if (old && closed(old) && old.date < c.date && c.date <= addDays(old.date, 4)) return { q: { ...old, stale: undefined } };
  return { q: old, miss: "other" };
}

const md = (d: string) => `${+d.slice(4, 6)}/${+d.slice(6, 8)}`;
/** 報價的時間說明。夜盤的 date 是 15:00 開盤那天：不是今天開盤的都寫出是哪一晚，免得把舊的夜盤當成昨晚的 */
export function futWhen(q: FutQuote, today: string): string {
  if (q.session === "day") return q.date && q.date !== today ? `${md(q.date)} 收盤` : q.time;
  return q.date && q.date !== today ? `${md(q.date)} 晚上的夜盤 ${q.time}`.trim() : q.time;
}
