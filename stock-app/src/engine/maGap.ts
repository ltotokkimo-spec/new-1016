// 12/23 使用者同意（研究對話提供）：離月線太遠的追高提醒。只做顯示，不改分數、評等、排序與任何買賣規則。
// 離月線＝最新還原收盤 ÷ 近 20 個交易日還原收盤平均 − 1；雲端每天收盤後用全市場還原價算好（magap.json），App 只下載顯示。
import { weekdaysAfter } from "./disposalWatch";
import type { Ctx } from "./steady";

export const MA_GAP = { days: 20, min: 0.2 } as const;
export const MA_GAP_WHY = "2018～2026 年回測：離月線 20% 以上的股票，之後 20 個交易日只有 44～47% 贏過當天一般股票，中位數落後約 1.3～2.3 個百分點。不代表一定會跌，少數仍會大漲。";
export interface MaGapData { version: 1; asOf: string; generatedAt: number; stocks: Record<string, number> } // 只列 ≥ +20% 的

/** 最後一個交易日離月線 ≥ 20% 的 4 碼普通股；不滿 20 個交易日、當天沒有成交的不列 */
export function buildMaGap(c: Pick<Ctx, "N" | "dates" | "series" | "rows">, now = Date.now()): MaGapData {
  const j = c.N - 1, stocks: Record<string, number> = {};
  for (const [code, s] of c.series) {
    if (!/^[1-9]\d{3}$/.test(code) || !c.rows[j]?.has(code)) continue;
    let sum = 0, last = NaN, ok = true;
    for (let k = j - MA_GAP.days + 1; k <= j; k++) {
      const p = k >= s.start && k - s.start < s.adj.length ? s.adj[k - s.start] : NaN;
      if (!(p > 0)) { ok = false; break; }
      sum += p; last = p;
    }
    if (!ok) continue;
    const g = last / (sum / MA_GAP.days) - 1;
    if (g >= MA_GAP.min - 1e-9) stocks[code] = Math.round(g * 1e4) / 1e4;
  }
  return { version: 1, asOf: c.dates[j], generatedAt: now, stocks };
}

/** 這檔要不要提醒；資料超過 3 個交易日沒更新就不顯示 */
export function maGapOf(d: MaGapData | undefined, code: string, today: string): { gap: number; asOf: string } | undefined {
  if (!d?.stocks || !/^[1-9]\d{3}$/.test(code) || weekdaysAfter(d.asOf, today) > 3) return undefined;
  const g = d.stocks[code];
  return typeof g === "number" && g >= MA_GAP.min - 1e-9 ? { gap: g, asOf: d.asOf } : undefined;
}
export const maGapText = (g: number) => `漲離月線太遠（+${Math.round(g * 100)}%），追高要小心`;
