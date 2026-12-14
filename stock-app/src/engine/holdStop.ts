// 持股頁「參考停損價」（12/14 使用者決定）：只對個股（4 碼、不是 0 開頭的 ETF／債券 ETF）顯示成本價 −8%。
// 只用成本價，不做「最高收盤回落 12%」的移動停損（持股頁沒有買進日期，算不準）。只是顯示，不改任何買賣規則或持股資料。
export const HOLD_STOP_PCT = 0.08;

export interface HoldRefStop { stop: number; dist: number; broken: boolean }

/** 個股才回傳；dist＝現價離停損（現價 ÷ 停損 − 1）；broken＝現價已低於停損（剛好等於不算跌破） */
export function holdRefStop(code: string, market: string | undefined, avgCost: number, price: number | undefined): HoldRefStop | null {
  if (market === "US" || !/^[1-9]\d{3}$/.test(String(code).trim())) return null;
  if (!(avgCost > 0)) return null;
  const stop = avgCost * (1 - HOLD_STOP_PCT);
  const ok = price !== undefined && Number.isFinite(price) && price > 0;
  return { stop, dist: ok ? price! / stop - 1 : NaN, broken: ok && price! < stop - 1e-9 };
}
