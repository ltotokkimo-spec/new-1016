// 持股頁「參考停損價」：只對個股（4 碼、不是 0 開頭的 ETF／債券 ETF）顯示。
// 12/14 使用者：成本價 −8%。12/15 使用者：改成移動停損，從加入持股那天起算——
// 停損價＝max（成本 −8%，加入後最高價 −12%），只升不降（12% 和我的實單／雙引擎／剛轉強實單的移動停損相同）。
// 只是顯示，不會自動賣出、不下單，也不改評分裡的「10% 停損線」。
export const HOLD_STOP_PCT = 0.08;
export const HOLD_TRAIL_PCT = 0.12;

export interface HoldRefStop { stop: number; dist: number; broken: boolean; trail: boolean; peak?: number }

/** 個股才回傳；dist＝現價離停損（現價 ÷ 停損 − 1）；broken＝現價已低於停損（剛好等於不算跌破）；trail＝停損已被最高價拉上來（高於成本 −8%） */
export function holdRefStop(code: string, market: string | undefined, avgCost: number, price: number | undefined, peak?: number): HoldRefStop | null {
  if (market === "US" || !/^[1-9]\d{3}$/.test(String(code).trim())) return null;
  if (!(avgCost > 0)) return null;
  const base = avgCost * (1 - HOLD_STOP_PCT);
  const t = peak !== undefined && Number.isFinite(peak) && peak > 0 ? peak * (1 - HOLD_TRAIL_PCT) : 0;
  const trail = t > base + 1e-9;
  const stop = trail ? t : base;
  const ok = price !== undefined && Number.isFinite(price) && price > 0;
  return { stop, dist: ok ? price! / stop - 1 : NaN, broken: ok && price! < stop - 1e-9, trail, ...(trail ? { peak } : {}) };
}

/** 存持股時補上加入日與最高價：同券商同代號原本就有的沿用（改股數、截圖重新匯入都不會重算），新的記成 today */
export function stampHoldings<T extends { code: string; broker?: string; since?: string; peak?: number; buyDate?: string }>(next: T[], prev: T[], today: string): T[] {
  const key = (h: T) => `${h.broker ?? "pocket"}|${h.code}`;
  const old = new Map(prev.map((h) => [key(h), h]));
  return next.map((h0) => {
    const o = old.get(key(h0));
    // 買進日（12/28）：沒帶就沿用原本填的（加碼、截圖重新匯入都不會不見）；空字串＝使用者清掉
    let h = h0;
    if (h0.buyDate === undefined && o?.buyDate) h = { ...h0, buyDate: o.buyDate };
    else if (h0.buyDate === "") { const { buyDate: _b, ...rest } = h0; h = rest as T; }
    if (h.since) return h;
    return o?.since ? { ...h, since: o.since, ...(o.peak !== undefined ? { peak: o.peak } : {}) } : { ...h, since: today };
  });
}
