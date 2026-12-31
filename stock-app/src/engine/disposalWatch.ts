// 12/18 使用者同意（研究對話提議）：處置倒數併入現有「處置／注意」標籤。
// 資料：研究對話每天收盤後算的 gold-radar-compute/app/disposal-watch.json（公開資料，無持股）。
// status：注意（days_min 2～4＝最快幾個交易日後進處置）／即將處置／處置中；asOf 超過 3 個交易日就不用。

import { isTradingDay } from "../lib/marketDays";
export interface WatchEntry { name?: string; status: "注意" | "即將處置" | "處置中"; label: string; days_min?: number; need_more?: number; rule?: string; reason?: string; start?: string; end?: string; noticed_today?: boolean;
  /** 12/18 歷史參考（研究對話：2018～2026 處置後表現的白話說明；只是提醒，不進評分）與處置期間外資＋投信買超占成交值 */
  history?: string; ff_pre?: number; ff_during?: number }
export interface DisposalWatchData { version: number; asOf: string; updated?: string; rule?: string; caveat?: string; errors?: string[]; stocks: Record<string, WatchEntry> }

const ms = (d: string) => Date.UTC(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6, 8));
/** asOf 之後到 today（含）經過幾個台股交易日（連假不算，春節後標籤不會被誤認過期） */
export function weekdaysAfter(asOf: string, today: string): number {
  if (!/^\d{8}$/.test(asOf) || !/^\d{8}$/.test(today)) return Infinity;
  let n = 0;
  for (let t = ms(asOf) + 86_400_000; t <= ms(today); t += 86_400_000) if (isTradingDay(new Date(t).toISOString().slice(0, 10).replace(/-/g, ""))) n++;
  return n;
}

/** 這一檔的倒數資訊；資料太舊、已出關、格式不對就回 undefined */
export function watchOf(d: DisposalWatchData | undefined, code: string, today: string): WatchEntry | undefined {
  if (!d || d.version !== 1 || !d.stocks || weekdaysAfter(d.asOf, today) > 3) return undefined;
  const w = d.stocks[code];
  if (!w || !["注意", "即將處置", "處置中"].includes(w.status) || typeof w.label !== "string" || !w.label) return undefined;
  if (w.status !== "注意" && w.end && /^\d{8}$/.test(w.end) && w.end < today) return undefined; // 已出關
  return w;
}

/** 顏色：處置中／即將處置紅、最快 2 日橘、3～4 日黃 */
export function watchTone(w: WatchEntry): "bad" | "d2" | "d34" {
  if (w.status !== "注意") return "bad";
  return (w.days_min ?? 9) <= 2 ? "d2" : "d34";
}

/** 標籤文字：處置類直接用 label；注意類前面加「注意・」 */
export function watchText(w: WatchEntry): string {
  return w.status === "注意" ? `注意・${w.label}` : w.label;
}

/** 點開看的說明：觸發規則／處置原因＋資料日＋提醒 */
export function watchWhy(w: WatchEntry, d: DisposalWatchData): string {
  const asOf = `${+d.asOf.slice(4, 6)}/${+d.asOf.slice(6, 8)}`;
  const main = w.status === "注意" ? `${w.rule ? `觸發：${w.rule}` : "注意股"}${w.need_more ? `，再被注意 ${w.need_more} 次` : ""}` : `處置原因：${w.reason || "交易所公告"}`;
  return `${main}（${asOf} 收盤資料，天數從這天起算）。${d.caveat || "估計值，以交易所公告為準"}`;
}

/** 歷史參考（處置中／即將處置才有）：原文；外加「處置期間法人買超占成交 x%」小字 */
export function watchHistory(w: WatchEntry): { text: string; ff?: string } | undefined {
  const text = typeof w.history === "string" ? w.history.trim() : "";
  if (!text || w.status === "注意") return undefined;
  const ff = typeof w.ff_during === "number" && Number.isFinite(w.ff_during) ? `處置期間外資＋投信買超占成交 ${(w.ff_during * 100).toFixed(1)}%` : undefined;
  return ff ? { text, ff } : { text };
}

/** 處置資料比行情資料日舊、或沒有資料時的提醒文字；是最新的就回空字串 */
export function disposalStale(d: DisposalWatchData | undefined, twAsOf: string | undefined): string {
  if (!d || !/^\d{8}$/.test(d.asOf ?? "")) return "處置資料未更新（還沒下載到）：沒有標籤不代表沒有處置或注意。";
  if (!twAsOf || d.asOf >= twAsOf) return "";
  return `處置資料未更新（目前是 ${+d.asOf.slice(4, 6)}/${+d.asOf.slice(6, 8)} 的）：沒有標籤不代表沒有處置或注意。`;
}
