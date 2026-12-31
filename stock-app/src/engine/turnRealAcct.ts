// 剛轉強實單（使用者 12/3）：用真的錢照「剛轉強＋」下單，和我的實單、雙引擎實單分開記帳。
// 規則（和剛轉強觀察組合一樣，見 steady.ts turnPicker hybrid）：
//   買進：剛轉強＋明天要買的新訊號（Claude 已查過新聞、被否決的不在名單）；每檔 9%、最多 10 檔；0050 在 40 日線之下時每檔減半。
//   賣出（12/3 使用者：改成和各組一樣的移動停損）：收盤跌破停損價＝max（買進價 −8%，買進後最高收盤 ×（1 − 12%）），只升不降；不再有「滿 20 天後跌破 20 日線」。
//   補到目標比例（12/30 使用者同意，分 3 天補完；未回測）：已持有、沒跌破停損、低於目標占比的，列出補買；只補不賣，不受 40 日線限制（買新股票仍受限）。
// 本檔只算「要下哪些單」，不碰帳；記帳用 AiEtf 與 engine/aiEtf.ts 同一套。
import { cashFlow, FEE, positions, TRAIL, valuate, type AiEtf, type EtfTrade } from "./aiEtf";
import { TURN_REAL } from "./turnReal";
import type { VirtualEtf } from "./virtualEtf";

export const TURN_ACCT = { budget: 100_000, holdDays: 20 } as const;

export interface TurnAcctOrder { code: string; name: string; side: "buy" | "sell"; shares: number; price: number; kind: "stop" | "new" | "topup"; reason: string; now?: number; target?: number }
export interface TurnAcctSkip { code: string; name: string; why: string }
export interface PosSignal { age?: number; ma20?: number } // age：買進日起算已持有的交易日數；ma20：最近 20 個交易日收盤均價

/** 起始停損價＝自己的買進均價 × 0.92（之後被移動停損拉高的記在 etf.stops） */
export const turnAcctStop = (avgCost: number) => Math.round(avgCost * (1 - TURN_REAL.stop) * 100) / 100;
/** 目前停損價：買進價 −8% 與移動停損（etf.stops，最高價 −12%）取較高者 */
export const turnAcctStopNow = (avgCost: number, stops?: Record<string, number>, code?: string) => Math.max(turnAcctStop(avgCost), (code && stops?.[code]) || 0);

/** 補到目標比例：分幾天、差距多小就不補（占目標的比例）、單檔上限、沒有建議部位時的目標、隔多久沒補就重新分 3 天 */
export const TOP_UP = { days: 3, band: 0.05, cap: 0.13, base: TURN_REAL.weight, staleDays: 14 } as const;
export interface TopUpInput { weight: (code: string) => number | undefined; price: (code: string) => number | undefined; day: string } // weight：建議部位；price：即時價（沒有就用收盤）；day：這張清單的下單日
export interface TopUpInfo { count: number; today: number; rest: number; left: number; targetSum: number; missing: string[] } // today／rest：今天、今天之後還要補的金額；left：全部補完後估計剩的現金；targetSum：目標占比合計

const dayMs = (d: string) => Date.parse(`${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}T00:00:00+08:00`);
const stampOf = (id: string, date: string) => Number(/\d{13}/.exec(id)?.[0]) || dayMs(date);

/**
 * 這檔補買到第幾天：補買＝已經持有之後又買進的成交（清單或手動新增都算，「修改持股」不算）。
 * 之後又存入資金、或賣掉其他持股（多出現金）就重新分 3 天；太久沒補也重新算。
 */
export function topUpProgress(etf: Pick<AiEtf, "trades" | "flows">, code: string, day: string): { doneDays: number; today: number } {
  const since = holdSince(etf.trades, code);
  if (!since) return { doneDays: 0, today: 0 };
  const reset = Math.max(0, ...(etf.flows ?? []).filter((f) => f.amount > 0).map((f) => stampOf(f.id, f.date)), ...etf.trades.filter((t) => t.side === "sell" && !t.adj).map((t) => stampOf(t.id, t.date)));
  const from = dayMs(day) - TOP_UP.staleDays * 86_400_000;
  const xs = etf.trades.filter((t) => t.code === code && t.side === "buy" && !t.adj && t.date > since && t.date <= day && dayMs(t.date) >= from && stampOf(t.id, t.date) >= reset);
  return { doneDays: new Set(xs.filter((t) => t.date < day).map((t) => t.date)).size, today: xs.filter((t) => t.date === day).reduce((a, t) => a + t.shares, 0) };
}

/** 買進（加碼）後停損只升不降：均價變低時，把加碼前的停損價記下來；賣光的清掉，重新買進才不會用到舊的高停損價 */
export function pinStops(before: AiEtf, trades: EtfTrade[]): Record<string, number> | undefined {
  const old = new Map(positions(before.trades).filter((p) => p.shares > 0).map((p) => [p.code, p]));
  const stops = { ...before.stops };
  const now = new Map(positions(trades).filter((p) => p.shares > 0).map((p) => [p.code, p]));
  for (const [code, p] of now) {
    const o = old.get(code);
    if (!o || p.shares <= o.shares) continue;
    const was = turnAcctStopNow(o.avgCost, before.stops, code);
    if (was > turnAcctStopNow(p.avgCost, stops, code) + 1e-9) stops[code] = was;
  }
  for (const code of Object.keys(stops)) if (old.has(code) && !now.has(code)) delete stops[code];
  return Object.keys(stops).length || before.stops ? stops : undefined;
}

/** 目前這一輪持有的買進日（持股從 0 變成 > 0 的那一天；校正用的 adj 成交不算） */
export function holdSince(trades: EtfTrade[], code: string): string | undefined {
  let sh = 0, d: string | undefined;
  for (const t of [...trades].filter((x) => x.code === code && !x.adj).sort((a, b) => a.date.localeCompare(b.date))) {
    if (t.side === "buy") { if (sh <= 0) d = t.date; sh += t.shares; } else { sh = Math.max(0, sh - t.shares); if (sh <= 0) d = undefined; }
  }
  return sh > 0 ? d : undefined;
}

/**
 * 漲 30% 先賣一半的提示（1/1 使用者選：只放剛轉強實單；只提醒，不列進下單清單、不會自動賣）。
 * 收盤價比均價高 ≥ 30%、這一輪持有還沒賣過、至少 2 股才提示；shares＝建議賣的股數（一半，無條件捨去）。
 * 12/20 回測（剛轉強買法）：年化 +86% → +72%、最大跌幅 −8.4% → −6.2%，是少賺一些換比較小的跌幅。
 */
export const HALF_GAIN = 0.3;
export function halfSellSignal(trades: EtfTrade[], p: { code: string; shares: number; avgCost: number }, close: number | undefined): { hit: boolean; done: boolean; gain: number; shares: number } {
  const done = halfSold(trades, p.code), gain = close && close > 0 && p.avgCost > 0 ? close / p.avgCost - 1 : NaN;
  const shares = Math.floor(p.shares / 2);
  return { hit: !done && shares >= 1 && gain >= HALF_GAIN - 1e-9, done, gain, shares };
}
/** 這一輪持有（從 0 股買進後）是不是已經賣過一部分 */
export function halfSold(trades: EtfTrade[], code: string): boolean {
  const since = holdSince(trades, code);
  if (!since) return false;
  let sh = 0, sold = false;
  for (const t of trades.filter((x) => x.code === code && !x.adj).sort((a, b) => a.date.localeCompare(b.date))) {
    if (t.side === "buy") { if (sh <= 0) sold = false; sh += t.shares; } else { sh = Math.max(0, sh - t.shares); sold = true; }
  }
  return sold;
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
  signal?: (code: string) => PosSignal | undefined; weak: boolean; name: (code: string) => string; topUp?: TopUpInput;
}): { orders: TurnAcctOrder[]; skipped: TurnAcctSkip[]; topUp?: TopUpInfo } {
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
  return { orders, skipped, topUp: o.topUp ? addTopUps(o.topUp) : undefined };

  /** 補到目標比例：賣出與新買進都算完後，用剩下的現金補；每檔分 3 天，現金不夠就等比例縮小 */
  function addTopUps(t: TopUpInput): TopUpInfo {
    const px = (c: string) => { const x = t.price(c) ?? o.price(c); return x && x > 0 ? x : undefined; };
    const keep = pos.filter((p) => !sold.has(p.code));
    const fresh = orders.filter((x) => x.kind === "new");
    const missing = keep.filter((p) => !px(p.code)).map((p) => p.name || p.code);
    const info: TopUpInfo = { count: 0, today: 0, rest: 0, left: Math.max(0, cash), targetSum: 0, missing };
    if (!keep.length || missing.length) return info; // 有持股沒價格時淨值不準，先不算
    const nav = cash + keep.reduce((a, p) => a + p.shares * px(p.code)!, 0) + fresh.reduce((a, x) => a + x.shares * x.price, 0);
    if (!(nav > 0)) return info;
    const w = new Map(keep.map((p) => { const x = t.weight(p.code); return [p.code, Math.min(TOP_UP.cap, x && x > 0 ? x : TOP_UP.base)] as const; }));
    const sum = [...w.values()].reduce((a, x) => a + x, 0) + fresh.reduce((a, x) => a + (x.shares * x.price) / nav, 0);
    const scale = Math.min(1, Math.max(0, nav - reserve) / nav / sum);
    info.targetSum = sum * scale;
    const avail = Math.max(0, cash - reserve);
    const rows = keep.flatMap((p) => {
      const x = px(p.code)!, target = w.get(p.code)! * scale, now = (p.shares * x) / nav, stop = turnAcctStopNow(p.avgCost, o.etf.stops, p.code);
      if (target - now <= target * TOP_UP.band) return [];
      if (x <= stop) { skipped.push({ code: p.code, name: p.name, why: `現價在停損價 ${stop} 之下，不補買` }); return []; }
      // 1/1：漲 30% 提示先賣一半的，不能又叫人買回來
      const hs = halfSellSignal(o.etf.trades, p, o.price(p.code) ?? x);
      if (hs.gain >= HALF_GAIN && (hs.hit || hs.done)) { skipped.push({ code: p.code, name: p.name, why: hs.done ? "漲過 30% 已先賣一部分，不再補買回來" : "已漲 30% 以上，提示先賣一半，不補買" }); return []; }
      const want = Math.floor(((target - now) * nav) / x);
      return want > 0 ? [{ p, x, target, now, want, n: 0 }] : [];
    });
    const cost = (r: { x: number }, n: number) => -cashFlow({ side: "buy", shares: n, price: r.x });
    const need = rows.reduce((a, r) => a + cost(r, r.want), 0);
    const ratio = need > avail ? avail / need : 1;
    let room = avail;
    for (const r of rows) { r.n = Math.floor(r.want * ratio + 1e-9); room -= cost(r, r.n); }
    // 零頭：依還差多少錢，一股一股補到買不起為止
    for (;;) {
      const r = rows.filter((q) => q.n < q.want && cost(q, 1) <= room + 1e-9).sort((a, b) => (b.want - b.n) * b.x - (a.want - a.n) * a.x)[0];
      if (!r) break;
      r.n++; room -= cost(r, 1);
    }
    for (const r of rows.sort((a, b) => b.n * b.x - a.n * a.x)) {
      if (r.n <= 0) { skipped.push({ code: r.p.code, name: r.p.name, why: "低於目標，但現金不夠補 1 股" }); continue; }
      const g = topUpProgress(o.etf, r.p.code, t.day), nth = Math.min(TOP_UP.days, g.doneDays + 1);
      const today = Math.min(r.n, Math.max(0, Math.ceil((r.n + g.today) / (TOP_UP.days - nth + 1)) - g.today));
      info.count++;
      info.rest += cost(r, r.n) - (today ? cost(r, today) : 0);
      if (!today) continue;
      info.today += cost(r, today);
      cash -= cost(r, today);
      const pc = (v: number) => `${(v * 100).toFixed(1)}%`;
      orders.push({ code: r.p.code, name: r.p.name || o.name(r.p.code), side: "buy", shares: today, price: r.x, kind: "topup", now: r.now, target: r.target,
        reason: `補到目標比例（第 ${nth}／${TOP_UP.days} 天）：目前占 ${pc(r.now)} → 目標 ${pc(r.target)}，還差 ${r.n.toLocaleString()} 股，今天補 ${today.toLocaleString()} 股` });
    }
    info.left = Math.max(0, cash - info.rest);
    return info;
  }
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
