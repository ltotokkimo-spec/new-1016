// 「一直抱著元大台灣50」用的 0050 收盤價（1/2 使用者：載過一次就要直接顯示，只在背後補新的）。
// 存成一份長期快取：過去的月份抓過一次就不再抓；本月「查過是空的」也記住（每天早上一次、收盤後再查），下載失敗不算查過。
import type { Fetcher } from "../lib/net";
import type { KV } from "../lib/kv";
import { taipeiHour, taipeiToday } from "../lib/dates";
import { parseTwseStockDay, twHistUrls, type DayBar } from "./tw";

export interface Bench50 {
  c: Record<string, number>; // YYYYMMDD → 收盤價
  full: string[]; // 已經抓齊的過去月份 YYYYMM
  chk?: string; // 本月最近一次查過的時段：日期，15 點後加 c
  at?: number; // 那次的時間
}
export const BENCH50_KEY = "bench50";
export const emptyBench50 = (): Bench50 => ({ c: {}, full: [] });
const RECHECK = 3600_000; // 收盤後當天那根還沒出來：隔 1 小時才再查

function monthsFrom(first: string, today: string): string[] {
  const out: string[] = [];
  for (let y = +first.slice(0, 4), m = +first.slice(4, 6); out.length < 36; ) {
    const ym = `${y}${String(m).padStart(2, "0")}`;
    if (ym > today.slice(0, 6)) break;
    out.push(ym);
    if (++m > 12) { m = 1; y++; }
  }
  return out;
}
const phase = (now: number) => taipeiToday(now) + (taipeiHour(now) >= 15 ? "c" : "");

/** 還要下載哪些月份（新到舊）；trading＝今天有沒有開市 */
export function needMonths(b: Bench50, first: string, now: number, trading: boolean): string[] {
  const today = taipeiToday(now), cur = today.slice(0, 6);
  return monthsFrom(first, today).filter((ym) => {
    if (ym !== cur) return !b.full.includes(ym);
    if (b.chk !== phase(now)) return true;
    return trading && taipeiHour(now) >= 15 && !b.c[today] && now - (b.at ?? 0) > RECHECK;
  }).reverse();
}

const merge = (b: Bench50, bars: DayBar[]): Bench50 => ({ ...b, c: { ...b.c, ...Object.fromEntries(bars.filter((x) => x.close > 0).map((x) => [x.date, x.close])) } });

/** 證交所明確回答「沒有資料」才算空的；被擋、格式不對都當成失敗 */
function readMonth(json: any): DayBar[] {
  const bars = parseTwseStockDay(json);
  if (bars.length || /沒有符合/.test(json?.stat ?? "") || (json?.stat === "OK" && Array.isArray(json.data) && !json.data.length)) return bars;
  throw new Error(`0050 收盤價讀不到：${String(json?.stat ?? "格式不對").slice(0, 40)}`);
}

/** 補齊 first 那個月起的收盤價：每補到一個月就回報、存起來；失敗就丟錯，已經有的都留著 */
export async function fillBench50(fetch: Fetcher, kv: KV, get: () => Bench50, put: (b: Bench50) => Promise<void> | void, first: string, trading: boolean, now = Date.now()): Promise<void> {
  const cur = taipeiToday(now).slice(0, 6);
  const need = needMonths(get(), first, now, trading);
  // K 線圖以前抓過的完整月份直接拿來用，不必連線
  const old = await Promise.all(need.filter((ym) => ym !== cur).map(async (ym) => [ym, await kv.get<DayBar[]>(`tw:h:TWSE:0050:${ym}`)] as const));
  let b = get(), hit = false;
  for (const [ym, bars] of old) if (bars?.length) { b = merge(b, bars); b = { ...b, full: [...b.full, ym] }; hit = true; }
  if (hit) await put(b);
  let err: unknown;
  for (const ym of need) {
    if (get().full.includes(ym)) continue;
    let bars: DayBar[];
    try { bars = readMonth(await fetch(twHistUrls.twse("0050", ym + "01"))); } catch (e) { err ??= e; continue; } // 一個月失敗，其他月份照抓
    b = merge(get(), bars);
    if (ym === cur) b = { ...b, chk: phase(now), at: now };
    else if (bars.length) b = { ...b, full: [...b.full, ym] };
    await put(b);
  }
  if (err) throw err;
}
