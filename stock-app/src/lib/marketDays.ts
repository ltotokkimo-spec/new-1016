// 台股休市日（12/31 使用者：實單清單把休市的 1/1 當成下單日）。日期一律台北 YYYYMMDD。
// 內建表＋雲端表（virtual/market-holidays.json，App 每 6 小時下載，可補臨時休市）；抓不到雲端表就用內建表。
// 美股不要用這裡的函式。
/** 平日沒有交易的日子：2026 年 9 月起、2027 全年（證交所公布；2/2、2/3 只辦結算交割） */
export const BUILTIN_CLOSED = [
  "20260925", "20260928", "20261009", "20261026", "20261225",
  "20270101", "20270202", "20270203", "20270204", "20270205", "20270208", "20270209", "20270210", "20270301", "20270405", "20270406", "20270430", "20270609", "20270915", "20270928", "20271011", "20271025", "20271224", "20271231",
];
let closed = new Set<string>(BUILTIN_CLOSED);

export interface HolidayFile { version: 1; updated?: string; years?: number[]; closed: string[] }

/** 套用雲端表；格式不對或明顯缺漏（筆數不到內建的一半）就不用，回傳有沒有套用。雲端表涵蓋的年份以雲端為準，其他年份沿用內建 */
export function applyHolidays(f: any): f is HolidayFile {
  if (f?.version !== 1 || !Array.isArray(f.closed) || !f.closed.every((d: unknown) => typeof d === "string" && /^20\d{6}$/.test(d)) || f.closed.length < BUILTIN_CLOSED.length / 2) return false;
  const years = new Set<string>((f.closed as string[]).map((d) => d.slice(0, 4)));
  closed = new Set<string>([...BUILTIN_CLOSED.filter((d) => !years.has(d.slice(0, 4))), ...f.closed]);
  return true;
}

const dow = (ymd: string) => new Date(Date.UTC(+ymd.slice(0, 4), +ymd.slice(4, 6) - 1, +ymd.slice(6, 8))).getUTCDay();
/** 平日、但證交所公布休市 */
export const isHoliday = (ymd: string) => closed.has(ymd);
/** 台股有沒有開市（不是週末、不在休市表） */
export function isTradingDay(ymd: string): boolean {
  const w = dow(ymd);
  return w !== 0 && w !== 6 && !closed.has(ymd);
}

/**
 * 今天本來是交易日，但開盤後抓到的台股報價全都不是今天的 → 臨時休市（颱風）。
 * 一筆都沒抓到時回 false：分不出是休市還是連不上證交所，不能把使用者擋住。
 */
export function noQuotesToday(live: Record<string, { date: string; at?: number }>, today: string, now = Date.now()): boolean {
  const open = Date.UTC(+today.slice(0, 4), +today.slice(4, 6) - 1, +today.slice(6, 8), 1, 0); // 台北 09:00
  if (now < open) return false;
  const xs = Object.entries(live).filter(([c, q]) => /^\d/.test(c) && !!q.date && (q.at ?? 0) >= open).map(([, q]) => q);
  return xs.length > 0 && xs.every((q) => q.date < today);
}
