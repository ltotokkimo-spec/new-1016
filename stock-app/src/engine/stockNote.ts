// 12/23 使用者：選股清單每一檔直接寫出「評語」，不用逐一點進去看。
// 純規則（不用 AI、不花錢、不上網）：把 App 已經有的資料整理成一句優點、一句留意；不影響分數、評等與排序。
import type { Scored } from "./score";

export interface NoteCtx {
  votes?: number; // 模型看多票數（高波動已扣 1 票）；模型未評＝undefined
  disposal?: "處置中" | "即將處置" | "注意";
  flowSellBuy?: boolean; // 外資賣、投信買
  maGap?: number; // 離月線 ≥ 20%（小數）
  theme?: { name: string; kind: "hot" | "up" | "start" | "flat" | "cool" };
}
export type NoteView = "偏正面" | "有利有弊" | "偏負面";
export interface StockNote { view: NoteView; plus: string[]; minus: string[] }

const p0 = (x: number) => `${Math.abs(x * 100).toFixed(Math.abs(x) < 0.1 ? 1 : 0)}%`;

export function stockNote(s: Scored, c: NoteCtx = {}): StockNote | undefined {
  if (s.market === "US" || s.refOnly || s.noScore) return undefined; // 美股不給評等、ETF 只供參考、沒評分的不寫
  const plus: string[] = [], minus: string[] = [];
  const f5 = s.foreign5 ?? 0, st = s.foreignStreak ?? 0, t5 = s.trust5 ?? 0;

  // 留意（重要的在前）
  if (c.disposal) minus.push(c.disposal === "處置中" ? "處置中，買賣受限" : c.disposal === "即將處置" ? "即將被處置" : "被列注意股");
  // 離月線太遠和近 1 週漲 ≥10% 大多重疊：合併成一則，不重複提醒
  if (c.maGap !== undefined) minus.push(`漲離月線太遠（+${Math.round(c.maGap * 100)}%${s.ret1w >= 0.1 ? `、近1週漲 ${p0(s.ret1w)}` : ""}），追高要小心`);
  else if (s.ret1w >= 0.1) minus.push(`近1週已漲 ${p0(s.ret1w)}，別追高`);
  if (s.ret1m < 0) minus.push(`近1月跌 ${p0(s.ret1m)}`);
  else if (s.ret3m < 0) minus.push(`近3月跌 ${p0(s.ret3m)}`);
  if (f5 < 0) minus.push(st <= -3 ? `外資連賣 ${-st} 天` : "外資近5日賣超");
  if (c.votes === 0) minus.push("模型 0 票");
  if (c.theme?.kind === "hot") minus.push(`${c.theme.name}題材過熱`);
  else if (c.theme?.kind === "cool") minus.push(`${c.theme.name}題材退燒`);
  if (s.sectorScore <= 0.3) minus.push("族群偏弱");
  if (s.momentum <= 0.3) minus.push("動能弱");

  // 優點
  if (s.momentum >= 0.7) plus.push(`動能贏過 ${Math.round(s.momentum * 100)}% 股票`);
  if (f5 > 0) plus.push(st >= 3 ? `外資連買 ${st} 天` : "外資近5日買超");
  if (t5 >= 100_000) plus.push(f5 > 0 ? "投信也買" : c.flowSellBuy ? "投信逆勢買" : "投信買超");
  if ((c.votes ?? 0) >= 2) plus.push("模型 2 票看好");
  if (c.theme?.kind === "up") plus.push(`${c.theme.name}題材主升`);
  if (s.sectorScore >= 0.7) plus.push("族群強勢");

  // 不和評等打架：離場一律偏負面；只有「買入」才可能偏正面；處置／注意、近1週漲 ≥10%、離月線太遠、留意事項兩項以上的不寫偏正面
  const view: NoteView = s.rating === "離場" ? "偏負面"
    : s.rating === "買入" && !c.disposal && c.maGap === undefined && s.ret1w < 0.1 && minus.length <= 1 && plus.length - minus.length >= 2 ? "偏正面"
    : minus.length - plus.length >= 2 ? "偏負面" : "有利有弊";
  return { view, plus: plus.slice(0, 4), minus: minus.slice(0, 4) };
}

export function stockNoteText(n: StockNote): string {
  return [n.plus.length ? `優點：${n.plus.join("、")}` : "", n.minus.length ? `留意：${n.minus.join("、")}` : ""].filter(Boolean).join("；") || "沒有明顯的優點或警訊";
}
