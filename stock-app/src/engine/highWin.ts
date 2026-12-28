// 12/28 使用者：選股頁「高勝率組合」。名單由研究對話每個交易日晚上算好（gold-radar-compute/app/high-win.json）。
// 只做顯示：不影響評等、候選股、下單或通知。
export interface HighWinStock { code: string; name: string; close?: number; chg?: number; gap20?: number; foreign5?: number; trust5?: number; votes?: number; rank?: number; appBuy?: boolean }
export interface HighWinTest { period: string; n?: number; beatMedian?: number; up?: number; vs0050?: number }
export interface HighWinGroup { key: string; title: string; desc: string; tests: HighWinTest[]; stocks: HighWinStock[] }
export interface HighWinData { asOf: string; updated: string; rule: string; caveat: string; groups: HighWinGroup[] }

const num = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : undefined);
const str = (x: unknown) => (typeof x === "string" ? x : "");

/** 檢查並整理格式；讀不懂就回 undefined（畫面顯示下載失敗，不顯示半套名單） */
export function parseHighWin(j: any): HighWinData | undefined {
  if (j?.version !== 1 || !/^\d{8}$/.test(str(j.asOf)) || !Array.isArray(j.groups) || !str(j.caveat)) return undefined;
  const order = ["four", "three"];
  const groups = j.groups.filter((g: any) => order.includes(g?.key) && Array.isArray(g.stocks)).map((g: any): HighWinGroup => ({
    key: g.key, title: str(g.title), desc: str(g.desc),
    tests: (Array.isArray(g.backtest?.period) ? g.backtest.period : []).map((p: unknown, i: number) => ({ period: str(p), n: num(g.backtest.n?.[i]), beatMedian: num(g.backtest.beatMedian?.[i]), up: num(g.backtest.up?.[i]), vs0050: num(g.backtest.vs0050?.[i]) })),
    stocks: g.stocks.filter((s: any) => /^[1-9]\d{3}$/.test(str(s?.code))).map((s: any): HighWinStock => ({ code: s.code, name: str(s.name) || s.code, close: num(s.close), chg: num(s.chg), gap20: num(s.gap20), foreign5: num(s.foreign5), trust5: num(s.trust5), votes: num(s.votes), rank: num(s.rank), appBuy: s.appBuy === true })),
  })).sort((a: HighWinGroup, b: HighWinGroup) => order.indexOf(a.key) - order.indexOf(b.key));
  return groups.length ? { asOf: j.asOf, updated: str(j.updated), rule: str(j.rule), caveat: j.caveat, groups } : undefined;
}

/** 名單比行情資料日舊：還沒更新 */
export const highWinStale = (d: { asOf: string }, twAsOf?: string) => !!twAsOf && d.asOf < twAsOf;
export const highWinCount = (d?: HighWinData) => d?.groups.reduce((a, g) => a + g.stocks.length, 0) ?? 0;
