// 沒有評分的股票（剛上市、成交金額低於門檻），個股頁上方 6 格改用同一頁的日 K 與三大法人每日資料直接算（12/31 使用者：貝爾威勒 6 格全是「—」）。
// 只影響顯示，不改評分規則與流動性門檻。每一格各自判斷天數，夠就顯示、不夠寫原因。
import { exFactor, type ExEvent } from "./exdiv";
import { MIN_VALUE } from "./score";

export interface Cell { v?: number; note?: string } // v：漲跌幅（小數）或買賣超（股）；note：沒有數字的原因
export type LoadState = "loading" | "done" | "failed";
export const RET_DAYS = { ret1w: 5, ret1m: 21, ret3m: 63 } as const; // 和點進去的詳細頁同一套天數

const dayNo = (d: string) => Date.UTC(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6, 8)) / 864e5;

/** 需要 need 根日 K 但不夠時的原因：真的剛上市，或上市很久但很多天沒成交 */
export function shortWhy(bars: { date: string }[], need: number, state: LoadState): string {
  if (state === "loading") return "計算中…";
  if (state === "failed") return "資料沒抓完整";
  if (!bars.length) return "沒有走勢資料";
  const span = dayNo(bars[bars.length - 1].date) - dayNo(bars[0].date);
  return span > need * 2.2 + 12 ? "成交天數不足" : `上市未滿 ${need} 天`; // 過年連假最長約 12 天，不能誤當成很久沒成交
}

/** 最新收盤 ÷ n 個交易日前收盤 − 1（期間有除權息就加回去，和有評分的股票一致）；要有 n＋1 根日 K */
export function retCell(bars: { date: string; close: number }[], n: number, state: LoadState, ev?: ExEvent[]): Cell {
  if (bars.length <= n) return { note: shortWhy(bars, n + 1, state) };
  const last = bars[bars.length - 1], base = bars[bars.length - 1 - n];
  return base.close > 0 ? { v: last.close / base.close / exFactor(ev, base.date, last.date) - 1 } : { note: "資料不足" };
}

/** 一天的法人買賣超（股）：[外資, 投信] */
export type FlowPair = [foreign: number, trust: number];

/** 最近 n 個交易日加總；days 是新到舊 */
export function flowCell(days: FlowPair[], col: 0 | 1, n: number, state: LoadState, bars: { date: string }[], barState: LoadState): Cell {
  if (days.length >= n) return { v: days.slice(0, n).reduce((a, d) => a + d[col], 0) };
  if (barState !== "loading" && bars.length < n) return { note: shortWhy(bars, n, barState) };
  return { note: state === "loading" || barState === "loading" ? "計算中…" : state === "failed" ? "法人資料下載失敗" : "資料不足" };
}

/** 連買（正）／連賣（負）天數；days 新到舊 */
export function streakOf(days: FlowPair[]): number {
  const dir = Math.sign(days[0]?.[0] ?? 0);
  let n = 0;
  while (dir && n < days.length && Math.sign(days[n][0]) === dir) n++;
  return dir * n || 0;
}

/** 沒評分的原因。value：最新一天成交金額；hasMonth：一個月前有沒有收盤價（評分的必要條件） */
export function noScoreWhy(p?: { value?: number; hasMonth?: boolean }): string | undefined {
  if (!p) return undefined;
  if (p.value !== undefined && !(p.value >= MIN_VALUE.TW)) return "成交金額低於門檻，不評分";
  return p.hasMonth === false ? "剛上市，尚未評分" : undefined;
}
