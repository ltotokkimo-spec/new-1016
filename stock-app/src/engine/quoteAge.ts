// 12/23 使用者（漢翔截圖）：證交所逾時後，大字停在十幾分鐘前的報價，畫面卻只寫「盤中」，和走勢圖兩個價格矛盾。
// 新舊用「最後一次成功抓到的時間」（at）判斷，不用報價本身的 time：冷門股沒成交時 time 可能不會前進，
// 證交所資料本身也常慢約 1 分鐘（10/28 實測），用 time 判斷會誤報。沒有 at 的（舊版存下來的）才退回用 time。
import { isTradingDay } from "../lib/marketDays";
import type { LiveQuote } from "../data/twLive";

export const STALE_MS = 120_000;
const DAY = 24 * 3600_000;
const tpe = (ms: number) => new Date(ms + 8 * 3600_000);
const ymd = (ms: number) => tpe(ms).toISOString().slice(0, 10).replace(/-/g, "");
const hhmm = (ms: number) => tpe(ms).toISOString().slice(11, 16);
/** 台北日期＋時刻 → 毫秒 */
export const tpeMs = (date: string, time: string) => Date.parse(`${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)}T${/^\d\d:\d\d:\d\d/.test(time) ? time.slice(0, 8) : `${(time || "00:00").slice(0, 5)}:00`}+08:00`);

type Q = Pick<LiveQuote, "date" | "time" | "final" | "trial" | "session" | "at" | "price">;
/** 這筆報價代表的時間：最後一次成功抓到的時間；沒有就用報價自己的時間 */
export const quoteAt = (q: Q) => q.at ?? tpeMs(q.date, q.time);
/** 是不是收盤價：證交所標成收盤，或收盤（13:30）之後還成功抓過一次（整天沒什麼成交的冷門股，報價時間會停在 13:30 以前） */
export const isClosing = (q: Q, close = "13:30") => !!q.session || (close === "13:30" && q.final) || quoteAt(q) >= tpeMs(q.date, close) + 60_000;

/** 能不能拿來當現價：比收盤資料新；同一天的正式收盤已經有了，就不要再用盤中停住的舊報價 */
export const usableQuote = (q: Q | undefined, asOf: string | undefined): boolean =>
  !!q && !!q.date && q.price > 0 && (q.date > (asOf ?? "") || (q.date === (asOf ?? "") && isClosing(q)));

export interface QuoteAge { state: "live" | "stale" | "closed" | "missed"; min: number; clock: string }
/** live＝盤中且最近抓到；stale＝盤中但超過 2 分鐘沒抓到；closed＝收盤價；missed＝已收盤，但手上停在盤中的報價 */
export function quoteAge(q: Q, now = Date.now(), close = "13:30"): QuoteAge {
  const clock = (q.time ?? "").slice(0, 5), at = quoteAt(q);
  if (isClosing(q, close)) return { state: "closed", min: 0, clock };
  const t = hhmm(now), end = tpeMs(q.date, close) + 5 * 60_000;
  const open = q.date === ymd(now) && isTradingDay(ymd(now)) && t >= "09:00" && now <= end;
  if (open) return now - at > STALE_MS ? { state: "stale", min: Math.floor((now - at) / 60_000), clock } : { state: "live", min: 0, clock };
  if (q.date === ymd(now) && t < "09:00") return { state: "live", min: 0, clock }; // 開盤前試搓
  return { state: "missed", min: 0, clock };
}

/** 大字旁邊的說明：「盤中 10:43」「收盤」「最後報價 10:22（還沒抓到收盤價）」 */
export function quoteLabel(q: Q, now = Date.now(), close = "13:30"): string {
  const a = quoteAge(q, now, close);
  if (q.trial) return hhmm(now) < "09:00" && q.date === ymd(now) ? "試搓（開盤前試算價，還沒成交）" : `試搓舊價 ${a.clock}（盤中價還沒抓到）`;
  if (a.state === "closed") return "收盤";
  if (a.state === "missed") return `最後報價 ${now - tpeMs(q.date, "00:00") >= DAY ? `${+q.date.slice(4, 6)}/${+q.date.slice(6, 8)} ` : ""}${a.clock}（還沒抓到收盤價）`;
  return `盤中 ${a.clock}`;
}
export const staleText = (q: Q, now = Date.now(), close = "13:30") => { const a = quoteAge(q, now, close); return a.state === "stale" ? `報價已 ${a.min} 分鐘沒更新` : ""; };

/** 一整頁持股的提醒：哪幾檔的報價太舊（損益、停損提醒都用同一份報價） */
export function staleList(rows: { code: string; name: string; q?: Q; close?: string }[], now = Date.now()): string {
  const bad = rows.flatMap((r) => { if (!r.q || r.q.session) return []; const a = quoteAge(r.q, now, r.close); return a.state === "stale" || a.state === "missed" ? [{ ...r, a }] : []; });
  if (!bad.length) return "";
  const names = bad.slice(0, 3).map((b) => b.name).join("、") + (bad.length > 3 ? `等 ${bad.length} 檔` : "");
  const st = bad.filter((b) => b.a.state === "stale");
  return st.length ? `⚠ ${names}報價最久 ${Math.max(...st.map((b) => b.a.min))} 分鐘沒更新，損益與停損提醒可能不準，自動重試中`
    : `⚠ ${names}還沒抓到今天的收盤價，目前用盤中最後報價，損益與停損提醒可能不準`;
}

/** 即時價抓不到的原因（白話） */
export function liveWhy(err: string | undefined): string {
  if (!err) return "";
  if (/HTTP 5\d\d|HTTP 4\d\d|JSON|Unexpected|token/i.test(err)) return "證交所暫時擋下請求";
  if (/逾時|timeout|timed out/i.test(err)) return "證交所沒有回應";
  return "連不到證交所";
}
/** 盤中要不要改抓走勢圖的分鐘價：沒有今天的成交價，或手上這筆超過 90 秒 */
export const RESCUE_MS = 90_000;
export const needRescue = (q: Q | undefined, now = Date.now()): boolean => !q || q.date !== ymd(now) || !!q.trial || (!isClosing(q) && now - quoteAt(q) > RESCUE_MS);

/** 走勢圖（Yahoo 分鐘線）最後一點比手上的報價新，就用它當現價；時間照它自己的分鐘，太舊仍會標「沒更新」 */
export function fromChart(q: LiveQuote | undefined, d: { date: string; prevClose: number; points: { m: number; price: number }[] } | null, code: string, now = Date.now(), span = 270): LiveQuote | undefined {
  const p = d?.points.at(-1);
  if (!d || !p || !(p.price > 0) || d.date !== ymd(now)) return undefined;
  if (q && q.date > d.date) return undefined;
  const hm = (m: number) => `${String(9 + Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
  const time = `${hm(p.m)}:00`;
  const same = !!q && q.date === d.date && !q.trial;
  if (same && (q.final || isClosing(q, span > 270 ? "15:00" : "13:30") || q.time.slice(0, 5) >= time.slice(0, 5))) return undefined;
  const prices = d.points.map((x) => x.price);
  const best = (f: (...n: number[]) => number, x: number | undefined) => f(...prices, ...(same && x && x > 0 ? [x] : []));
  return {
    code, name: q?.name ?? code, price: p.price, prevClose: q && q.prevClose > 0 && q.date === d.date ? q.prevClose : d.prevClose,
    open: same && q.open > 0 ? q.open : d.points[0].price, high: best(Math.max, q?.high), low: best(Math.min, q?.low),
    date: d.date, time, final: span <= 270 && p.m >= 270, volume: same ? q.volume : undefined, ex: q?.ex, src: "chart",
    at: Math.min(now, tpeMs(d.date, time) + 60_000),
  };
}

/** 併入新抓到的報價：證交所的快照若比走勢圖的那一筆還舊，留走勢圖的價格（只更新「有抓到」的時間） */
export function mergeQuotes(old: Record<string, LiveQuote>, got: Record<string, LiveQuote>): Record<string, LiveQuote> {
  const out = { ...old };
  for (const [c, q] of Object.entries(got)) {
    const o = old[c];
    // 12/29：證交所各台伺服器的快取新舊不一，後抓到的可能反而比較舊：同一天、時間較早的不要蓋掉較新的
    if (o && o.date === q.date && !o.trial && !o.session && !q.final && o.src !== "chart" && o.time > q.time) { out[c] = { ...o, at: Math.max(o.at ?? 0, q.at ?? 0) || undefined }; continue; }
    out[c] = o?.src === "chart" && o.date === q.date && !q.final && !q.trial && o.time > q.time ? { ...o, at: q.at, volume: q.volume, limit: undefined } : q;
  }
  return out;
}

/** 一整頁台股報價的時間範圍（最舊～最新）；沒有今天的報價回 null。chart＝幾檔用走勢圖的分鐘價 */
export function quoteSpan(qs: ((Q & { src?: string }) | undefined)[], today: string, now = Date.now()): { text: string; missing: number; chart: number } | null {
  const ok = qs.filter((q): q is Q & { src?: string } => !!q && q.date === today);
  if (!ok.length) return null;
  const ts = ok.map((q) => hhmm(Math.min(now, quoteAt(q)))).sort();
  const a = ts[0], b = ts[ts.length - 1];
  return { text: ok.every((q) => isClosing(q)) ? "今天收盤" : a === b ? b : `${a}～${b}`, missing: qs.length - ok.length, chart: ok.filter((q) => q.src === "chart").length };
}
