// 12/17 使用者：我的持股每檔卡片加上「佔比」與「推薦佔比」。
// 佔比＝該檔市值 ÷ 這個分頁全部持股市值（美股換成台幣；還沒抓到價格的不算進分母）。
// 推薦佔比＝研究對話每晚算的「依波動調整的建議部位」（gold-radar-compute/app/sizing.json：
// 每檔 = 9% × 池中位數波動 ÷ 該股 20 日波動，限制 5%～13%）；那是佔「總資金」的比例，
// App 不知道使用者的現金，所以只並列參考。資料超過 5 天沒更新、或沒有這一檔就不顯示。

export interface WeightRow { code: string; market?: string; shares: number; price: number }
export interface SizingLike { asOf: string; weights: Record<string, number> }

const dayNum = (d: string) => Date.parse(`${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`) / 86_400_000;

/** 每檔市值佔比（0～1）；同一代號出現多次會合併。價格無效的回傳 undefined */
export function holdWeights(rows: WeightRow[], fx?: number): Record<string, number | undefined> {
  const val = (r: WeightRow) => {
    if (!(Number.isFinite(r.price) && r.price > 0 && r.shares > 0)) return NaN;
    const v = r.price * r.shares;
    return r.market === "US" ? (fx && fx > 0 ? v * fx : NaN) : v;
  };
  const by: Record<string, number> = {};
  let total = 0;
  for (const r of rows) {
    const v = val(r);
    if (!Number.isFinite(v)) continue;
    by[r.code] = (by[r.code] ?? 0) + v;
    total += v;
  }
  const out: Record<string, number | undefined> = {};
  for (const r of rows) out[r.code] = total > 0 && by[r.code] !== undefined ? by[r.code] / total : undefined;
  return out;
}

/** 推薦佔比（0～1）；資料太舊（> 5 天）、沒有這檔或不是台股就不給 */
export function recommendedWeight(sz: SizingLike | undefined, code: string, market: string | undefined, today: string): number | undefined {
  if (!sz || market === "US") return undefined;
  const w = sz.weights?.[code];
  if (!(typeof w === "number" && w > 0)) return undefined;
  const age = dayNum(today) - dayNum(sz.asOf);
  return age >= 0 && age <= 5 ? w : undefined;
}
