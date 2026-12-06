// 剛轉強實單（使用者 12/3）：用真的錢照「剛轉強＋」下單，和我的實單、雙引擎實單分開記帳。
// 規則（和剛轉強觀察組合一樣，見 steady.ts turnPicker hybrid）：
//   買進：剛轉強＋明天要買的新訊號（Claude 已查過新聞、被否決的不在名單）；每檔 9%、最多 10 檔；0050 在 40 日線之下時每檔減半。
//   賣出（12/3 使用者：改成和各組一樣的移動停損）：收盤跌破停損價＝max（買進價 −8%，買進後最高收盤 ×（1 − 12%）），只升不降；不再有「滿 20 天後跌破 20 日線」。
// 本檔只算「要下哪些單」，不碰帳；記帳用 AiEtf 與 engine/aiEtf.ts 同一套。
import { cashFlow, FEE, positions, TRAIL, valuate, type AiEtf, type EtfTrade } from "./aiEtf";
import { TURN_REAL } from "./turnReal";
import type { VirtualEtf } from "./virtualEtf";

export const TURN_ACCT = { budget: 100_000, holdDays: 20 } as const;

export interface TurnAcctOrder { code: string; name: string; side: "buy" | "sell"; shares: number; price: number; kind: "stop" | "new"; reason: string }
export interface TurnAcctSkip { code: string; name: string; why: string }
export interface PosSignal { age?: number; ma20?: number } // age：買進日起算已持有的交易日數；ma20：最近 20 個交易日收盤均價

/** 起始停損價＝自己的買進均價 × 0.92（之後被移動停損拉高的記在 etf.stops） */
export const turnAcctStop = (avgCost: number) => Math.round(avgCost * (1 - TURN_REAL.stop) * 100) / 100;
/** 目前停損價：買進價 −8% 與移動停損（etf.stops，最高價 −12%）取較高者 */
export const turnAcctStopNow = (avgCost: number, stops?: Record<string, number>, code?: string) => Math.max(turnAcctStop(avgCost), (code && stops?.[code]) || 0);

/** 目前這一輪持有的買進日（持股從 0 變成 > 0 的那一天；校正用的 adj 成交不算） */
export function holdSince(trades: EtfTrade[], code: string): string | undefined {
  let sh = 0, d: string | undefined;
  for (const t of [...trades].filter((x) => x.code === code && !x.adj).sort((a, b) => a.date.localeCompare(b.date))) {
    if (t.side === "buy") { if (sh <= 0) d = t.date; sh += t.shares; } else { sh = Math.max(0, sh - t.shares); if (sh <= 0) d = undefined; }
  }
  return sh > 0 ? d : undefined;
}

/** 由日 K 算持有天數與 20 日均線：age＝買進日（含）起的 K 線根數 − 1（買進當天是第 0 天） */
export function posSignal(bars: { date: string; close: number }[], since: string | undefined): PosSignal {
  const xs = bars.filter((b) => Number.isFinite(b.close) && b.close > 0).sort((a, b) => a.date.localeCompare(b.date));
  const last = xs.slice(-20);
  return {
    age: since ? Math.max(0, xs.filter((b) => b.date >= since).length - 1) : undefined,
    ma20: last.length === 20 ? last.reduce((a, b) => a + b.close, 0) / 20 : undefined,
  };
}

/**
 * 依目前持股與剛轉強＋的新訊號算要下的單：先賣後買。
 * price：現價（盤中即時價或最近收盤）；signal：每檔的持有天數與 20 日線；weak：0050 在 40 日線之下（每檔買一半）。
 */
export function turnAcctOrders(o: {
  etf: AiEtf; newBuys: { code: string; name: string }[]; fillers?: { code: string; name: string }[]; maxFill?: number; price: (code: string) => number | undefined;
  signal?: (code: string) => PosSignal | undefined; weak: boolean; name: (code: string) => string;
}): { orders: TurnAcctOrder[]; skipped: TurnAcctSkip[] } {
  const v = valuate(o.etf, o.price);
  const orders: TurnAcctOrder[] = [], skipped: TurnAcctSkip[] = [];
  const pos = positions(o.etf.trades).filter((p) => p.shares > 0);
  let cash = v.cash;
  const sold = new Set<string>();
  for (const p of pos) {
    const px = o.price(p.code);
    if (!(px && px > 0)) continue;
    const stop = turnAcctStopNow(p.avgCost, o.etf.stops, p.code);
    let kind: "stop" | undefined, reason = "";
    if (px <= stop) { kind = "stop"; reason = `跌破停損 ${stop}（${stop > turnAcctStop(p.avgCost) + 0.005 ? `移動停損：最高價 −${TRAIL * 100}%` : `買進價 −${TURN_REAL.stop * 100}%`}），現價 ${px}`; }
    if (!kind) continue;
    cash += cashFlow({ side: "sell", shares: p.shares, price: px, code: p.code });
    sold.add(p.code);
    orders.push({ code: p.code, name: p.name || o.name(p.code), side: "sell", shares: p.shares, price: px, kind, reason });
  }
  const heldAfter = new Set(pos.filter((p) => !sold.has(p.code)).map((p) => p.code));
  const per = v.nav * TURN_REAL.weight * (o.weak ? TURN_REAL.weakFactor : 1);
  const reserve = Math.max(0, o.etf.cashReserve ?? 0); // 保留現金：買進最多動用到這個水位（賣出回收的錢先補回）
  const seen = new Set<string>();
  for (const b of o.newBuys) {
    if (seen.has(b.code)) continue;
    seen.add(b.code);
    if (heldAfter.has(b.code)) { skipped.push({ code: b.code, name: b.name, why: "已經持有，不重複買" }); continue; }
    if (heldAfter.size >= TURN_REAL.maxN) { skipped.push({ code: b.code, name: b.name, why: `已持有 ${TURN_REAL.maxN} 檔，滿了` }); continue; }
    const px = o.price(b.code);
    if (!(px && px > 0)) { skipped.push({ code: b.code, name: b.name, why: "沒有價格" }); continue; }
    const shares = Math.floor(Math.min(per, Math.max(0, cash - reserve) / (1 + FEE)) / px);
    if (shares <= 0) { skipped.push({ code: b.code, name: b.name, why: per < px ? "每檔金額不夠買 1 股" : "現金不夠" }); continue; }
    cash += cashFlow({ side: "buy", shares, price: px, code: b.code });
    heldAfter.add(b.code);
    orders.push({ code: b.code, name: b.name, side: "buy", shares, price: px, kind: "new", reason: `剛轉強＋的新買進訊號：每檔約淨值 ${(TURN_REAL.weight * (o.weak ? TURN_REAL.weakFactor : 1) * 100).toFixed(1)}%（${Math.round(per).toLocaleString()} 元），停損 ${turnAcctStop(px)}` });
  }
  // 12/4 使用者：剛轉強＋觀察組滿檔、沒有新訊號時，實單也想有新股票可買。
  // 補位：從雲端算好的觀察組候選 fill（同一套進場條件與順序：成交金額大的優先、已排除被 Claude 否決的；每個產業最多 3 檔由呼叫端處理）挑還沒持有的，同樣每檔約淨值 9%，最多補 maxFill 檔（預設 2＝觀察組每天最多新增 2 檔），
  // 只在實單還沒滿 10 檔且有現金時補；訊號品質和觀察組新訊號一樣（站上 20 日線 0～5%、MACD 剛翻正、外資＋投信買超），但不是觀察組的持股，所以另外標示。
  let filled = 0;
  for (const b of o.fillers ?? []) {
    if (filled >= (o.maxFill ?? 2)) break;
    if (seen.has(b.code)) continue;
    seen.add(b.code);
    if (heldAfter.has(b.code) || heldAfter.size >= TURN_REAL.maxN) continue;
    const px = o.price(b.code);
    if (!(px && px > 0)) continue;
    const shares = Math.floor(Math.min(per, Math.max(0, cash - reserve) / (1 + FEE)) / px);
    if (shares <= 0) { skipped.push({ code: b.code, name: b.name, why: per < px ? "每檔金額不夠買 1 股" : "現金不夠" }); continue; }
    cash += cashFlow({ side: "buy", shares, price: px, code: b.code });
    heldAfter.add(b.code); filled++;
    orders.push({ code: b.code, name: b.name, side: "buy", shares, price: px, kind: "new", reason: `補位：今日剛轉強名單（剛轉強＋觀察組沒有新訊號／已滿檔）。每檔約淨值 ${(TURN_REAL.weight * (o.weak ? TURN_REAL.weakFactor : 1) * 100).toFixed(1)}%，停損 ${turnAcctStop(px)}（買進價 −${TURN_REAL.stop * 100}%）` });
  }
  return { orders, skipped };
}

/** 剛轉強實單的選股規則（使用者 12/6 同意改成 TURN+，附一鍵退回舊規則）：turnrev＝TURN+（剛轉強 v2＋近 3 個月營收年增 > 0＋每天最多新增 2 檔，Claude 否決照樣不買）；plus＝舊規則（剛轉強＋） */
export type TurnRule = "turnrev" | "plus";
export const DEFAULT_TURN_RULE: TurnRule = "turnrev";
export interface TurnAcctSource { data?: VirtualEtf; label: string; halt?: string }
/** 依規則挑出實單用的雲端資料；TURN+ 的資料還沒產生、或營收資料缺漏時 halt 會有說明，呼叫端要暫停買新的（已持有的照停損出場），不能默默變成全部不買或偷偷退回舊規則 */
export function turnAcctSource(rule: TurnRule, plus?: VirtualEtf, plusRev?: VirtualEtf): TurnAcctSource {
  if (rule === "plus") return { data: plus, label: "舊規則（剛轉強＋）" };
  if (!plusRev) return { label: "TURN+", halt: "TURN+ 的清單還沒下載到（雲端每天收盤後更新），暫停買新的；已持有的照停損出場。可按下面「退回舊規則」。" };
  if (plusRev.revMissing) return { data: plusRev, label: "TURN+", halt: "營收資料缺漏，暫停買新的（已持有的照停損出場）。" };
  return { data: plusRev, label: "TURN+" };
}
