// 12/18 使用者同意（研究對話提供）：兩項「只是參考」的顯示，不進評分、不是買賣訊號。
// 1) index-position.json：大盤離月線／季線／半年線／年線／60 日前高多遠；near 非空＝在其下方 1.5% 內（黃色提示）
// 2) flow-tags.json：近 5 日「外資賣、投信買」的個股
// 兩份資料 asOf 超過 3 個交易日就不顯示。
import { weekdaysAfter } from "./disposalWatch";

export interface IndexPosData { version?: number; asOf: string; close?: number; levels?: { name: string; value: number; gap: number }[]; near?: string[]; text: string; note?: string }
export interface FlowTagEntry { name?: string; tag?: string; f5?: number; t5?: number; label?: string; note?: string }
export interface FlowTagsData { version?: number; asOf: string; rule?: string; note?: string; stocks: Record<string, FlowTagEntry> }

export function indexPosOf(d: IndexPosData | undefined, today: string): IndexPosData | undefined {
  if (!d || typeof d.text !== "string" || !d.text || weekdaysAfter(d.asOf, today) > 3) return undefined;
  return d;
}

export function flowTagOf(d: FlowTagsData | undefined, code: string, today: string): FlowTagEntry | undefined {
  if (!d || !d.stocks || typeof d.stocks !== "object" || weekdaysAfter(d.asOf, today) > 3) return undefined;
  const e = d.stocks[code];
  return e && typeof e === "object" ? e : undefined;
}
