// ETF 單位數（12/24 使用者要求）：個股小卡一行「單位數 306.2億 ▲0.75%｜5日 ▲x.xx%」。
// 今日與較前日：證交所 MIS all_etf.txt 的 c（已發行受益權單位數，單位：個）與 d（與前日已發行單位數之差異數）。
// 歷史回補：證交所 MI_QFIIS（外資持股日報）與櫃買每日收盤行情的「發行股數」。兩邊日期不同步（0050 同一天、00406A 的 MIS 慢一個交易日），
// 所以不能直接拿日期相減：要 c 與 c−d 都精確對上官方序列、而且只有一種可能，才拿來算 5 日；否則顯示「累積中」。
import { isTradingDay } from "./marketDays";
export const UNITS_URL = "https://github.com/ltotokkimo-spec/new-1016/releases/download/radar-data-vug13iw701/etf-units.json";

export type MisRow = [c: number, d: number]; // 已發行單位數、較前日增減
export interface UnitSplit { code: string; resume: string; ratio: number } // ratio＝分割後單位數 ÷ 分割前（反分割小於 1）；resume＝恢復買賣日
export interface EtfUnitsFile {
  version: 1; updatedAt: string;
  days: string[]; // 交易日（由舊到新）
  mis: Record<string, Record<string, MisRow>>; // 代號 → 日期 → 每天收盤後存下的 MIS 單位數
  off: Record<string, Record<string, number>>; // 代號 → 日期 → 官方日報發行單位數（回補用）
  splits: UnitSplit[];
  otc?: string[]; // 只在歷史檔：櫃買來源的代號（用來判斷哪天已抓過）
}
export interface LiveUnit { date: string; c: number; d: number }
export interface UnitsView { date: string; units: number; day?: number; d5?: number } // day／d5 是比例（0.0075＝0.75%）；d5 沒有＝資料不足

const num = (x: unknown) => { const s = String(x ?? "").replace(/,/g, "").trim(); return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : NaN; };

/** MIS all_etf.txt → 代號 → 單位數。單位數不是正數、增減不是數字、日期不對的略過（不要顯示成 0） */
export function parseMisUnits(json: any): Record<string, LiveUnit> {
  const out: Record<string, LiveUnit> = {};
  for (const g of json?.a1 ?? []) for (const m of g?.msgArray ?? []) {
    const code = String(m?.a ?? "").trim(), c = num(m?.c), d = num(m?.d), date = String(m?.i ?? "");
    if (code && c > 0 && Number.isFinite(d) && c - d >= 0 && /^\d{8}$/.test(date)) out[code] = { date, c, d };
  }
  return out;
}

/** 證交所 MI_QFIIS 或櫃買 dailyQuotes → ETF（00 開頭）的發行單位數；回傳日期和要的不同（假日會給別天）就不收 */
export function parseOfficialUnits(json: any, date: string): Record<string, number> {
  const out: Record<string, number> = {};
  if (String(json?.date ?? "") !== date) return out;
  for (const t of json?.tables ?? [json]) {
    const j = (t?.fields ?? []).findIndex((f: string) => f.replace(/\s/g, "") === "發行股數");
    if (j < 0) continue;
    for (const r of t.data ?? []) { const c = String(r[0]).trim(), v = num(r[j]); if (/^00/.test(c) && v > 0) out[c] = v; }
  }
  return out;
}

const roc = (s: string) => { const m = /^(\d{2,3})\/(\d\d)\/(\d\d)$/.exec(String(s).trim()); return m ? `${+m[1] + 1911}${m[2]}${m[3]}` : ""; };
/** 分割公告（已恢復買賣：用價格算倍數並取整；預告：直接有比率） */
export function parseSplits(json: any): UnitSplit[] {
  const out: UnitSplit[] = [];
  for (const t of json?.tables ?? [json]) {
    const f: string[] = (t?.fields ?? []).map((x: string) => x.replace(/\s/g, "")), at = (re: RegExp) => f.findIndex((x) => re.test(x));
    const cd = at(/代號/), rs = at(/^恢復買賣日期/), q = at(/比率/), a = at(/收盤價格$/), b = at(/參考價$/);
    if (cd < 0 || rs < 0) continue;
    for (const r of t.data ?? []) {
      const x = q >= 0 ? num(r[q]) : num(r[a]) / num(r[b]);
      const ratio = q >= 0 ? x : x >= 1 ? Math.round(x) : 1 / Math.round(1 / x);
      const resume = roc(r[rs]);
      if (resume && ratio > 0 && Number.isFinite(ratio) && ratio !== 1) out.push({ code: String(r[cd]).trim(), resume, ratio });
    }
  }
  return out;
}

/** 只留「收盤後」的：今天的要過 13:30；部分投信一早（或假日）就把日期換成新的一天，比 0050 還新的不算 */
export function closedOnly(live: Record<string, LiveUnit>, today: string, hhmm: string): Record<string, LiveUnit> {
  const last = live["0050"]?.date;
  if (!last) return {};
  const out: Record<string, LiveUnit> = {};
  for (const [k, v] of Object.entries(live)) if (v.date <= last && (v.date < today || (v.date === today && hhmm >= "13:30"))) out[k] = v;
  return out;
}

const toMs = (d: string) => Date.UTC(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6));
/** a 到 b 的單位數變化像不像這次公告的分割（公告日前後 10 天內、倍數接近） */
function isSplitJump(a: number, b: number, date: string, sp: UnitSplit): boolean {
  if (!(a > 0) || !(b > 0) || !(sp.ratio > 0) || sp.ratio === 1) return false;
  const gap = Math.abs(toMs(date) - toMs(sp.resume)) / 864e5, l = Math.log(sp.ratio);
  return gap <= 10 && Math.abs(Math.log(b / a) - l) < Math.abs(l) / 2;
}
const factor = (a: number, b: number, date: string, sps: UnitSplit[]) => sps.find((s) => isSplitJump(a, b, date, s))?.ratio ?? 1;

/** 兩個日期之間有沒有漏掉的交易日（休市日不算漏） */
function weekdayBetween(a: string, b: string): boolean {
  for (let t = toMs(a) + 864e5; t < toMs(b); t += 864e5) if (isTradingDay(new Date(t).toISOString().slice(0, 10).replace(/-/g, ""))) return true;
  return false;
}

/** 由舊到新的數列 → 全部換算成最後一筆的單位（遇到公告過的分割就乘上倍數）；沒有值的不參與 */
function toLatestUnit(pts: { date: string; v: number | undefined }[], sps: UnitSplit[]): (number | undefined)[] {
  const out: (number | undefined)[] = pts.map(() => undefined);
  let f = 1, later: { date: string; v: number } | undefined;
  for (let i = pts.length - 1; i >= 0; i--) {
    const { date, v } = pts[i];
    if (v === undefined) continue;
    if (later) f *= factor(v, later.v, later.date, sps);
    out[i] = v * f; later = { date, v };
  }
  return out;
}

const LAGS = [-1, 0, 1, 2, 3]; // MIS 比官方日報慢幾個交易日（−1＝快一天）

export function unitsView(code: string, file?: EtfUnitsFile, live?: LiveUnit): UnitsView | undefined {
  const rows: Record<string, MisRow> = { ...(file?.mis[code] ?? {}) };
  if (live && live.date >= (Object.keys(rows).sort().at(-1) ?? "")) rows[live.date] = [live.c, live.d];
  const dates = Object.keys(rows).sort(), date = dates.at(-1);
  if (!date) return undefined;
  const [c, d] = rows[date];
  const sps = (file?.splits ?? []).filter((s) => s.code === code);
  // 每天兩個點：前日單位數（今日 − 較前日增減）、今日單位數
  const adjMis = toLatestUnit(dates.flatMap((dt) => [{ date: dt, v: rows[dt][0] - rows[dt][1] || undefined }, { date: dt, v: rows[dt][0] }]), sps);
  const prevAt = (dt: string) => adjMis[dates.indexOf(dt) * 2], at0 = (dt: string) => adjMis[dates.indexOf(dt) * 2 + 1];
  const prev = prevAt(date);
  const out: UnitsView = { date, units: c, ...(prev ? { day: d === 0 ? 0 : c / prev - 1 } : {}) };

  let days = file?.days ?? [];
  const last = days.at(-1);
  if (last && date > last) { if (weekdayBetween(last, date)) return out; days = [...days, date]; }
  const at = days.indexOf(date);
  if (at < 5) return out;

  // 1) 自己存下的：5 個交易日前那天，或它隔天那筆的「前日單位數」
  const base = rows[days[at - 5]] ? at0(days[at - 5]) : rows[days[at - 4]] ? prevAt(days[at - 4]) : undefined;
  if (base) return { ...out, d5: c / base - 1 };

  // 2) 回補：官方日報。先確認 MIS 對應官方序列的哪一天
  const off = file?.off[code];
  if (!off) return out;
  const raw = days.map((x) => off[x] as number | undefined);
  const adj = toLatestUnit(days.map((x, i) => ({ date: x, v: raw[i] })), sps);
  /** dt 那筆 MIS 是不是慢 lag 天；undefined＝官方資料不夠、看不出來 */
  const match = (dt: string, lag: number): boolean | undefined => {
    const i = days.indexOf(dt) - lag, [x, y] = rows[dt], cur = raw[i], pre = raw[i - 1];
    if ((cur !== undefined && cur !== x) || (pre !== undefined && pre !== x - y)) return false;
    return pre === undefined ? undefined : true;
  };
  const got: number[] = [];
  for (const lag of LAGS) {
    const m = match(date, lag);
    if (m === false) continue;
    // 對得上的可能不只一種時，先前幾天明確對不上的就排除
    if (dates.slice(0, -1).some((dt) => days.includes(dt) && match(dt, lag) === false)) continue;
    const i = at - lag, b = adj[i - 5];
    if (m === undefined || !b) return out; // 有這種可能、但缺資料，不能確定
    const cur = adj[i] ?? c * (adj[i - 1]! / raw[i - 1]!); // 官方還沒公布那天：和 MIS 同單位
    got.push(cur / (b * (adj[i] === undefined ? factor(raw[i - 1]!, c, date, sps) : 1)) - 1);
  }
  return got.length && got.every((x) => Math.abs(x - got[0]) < 1e-9) ? { ...out, d5: got[0] } : out;
}

export const unitsText = (u: number) => { const y = u / 1e8; return y > 0 && y < 0.05 ? "<0.1億" : `${y.toFixed(1)}億`; };
/** 增減：增加紅 ▲、減少綠 ▼、沒變灰 0.00% */
export function moveText(x: number): { t: string; c: "up" | "down" | "muted" } {
  if (x === 0) return { t: "0.00%", c: "muted" };
  return { t: `${x > 0 ? "▲" : "▼"}${Math.abs(x * 100).toFixed(2)}%`, c: x > 0 ? "up" : "down" };
}
