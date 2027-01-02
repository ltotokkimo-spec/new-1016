// 1/2 使用者：「那三份實單就由你自動操作，我現在也是只當參考」。三本實單改成自動記帳的參考帳：不會向券商送出委託。
// 每個交易日 X 的做法（和觀察組、回測同一標準）：用前一個交易日 D 收盤後的判斷，在 X 的收盤價成交；先賣後買，計手續費與證交稅。
//   我的實單：每 5 個交易日換成候選股（排除金融、電信等防禦股）分數前 8 檔等權；收盤跌破停損就賣。
//   雙引擎實單：照「雙引擎」目標，滿水位、低於 2% 不買、兩組各半；收盤跌破停損就賣，下次判斷前不買回。
//   剛轉強實單：TURN+ 新訊號＋補位＋分 3 天補到目標比例；收盤跌破停損就賣。
// App 幾天沒開也沒關係：雲端檔留 30 個交易日，打開時一天一天補算。純計算，方便單元測試。
import { applyTrail, BENCH, cashFlow, FEE, positions, recordNav, valuate, type AiEtf, type EtfTrade } from "./aiEtf";
import { asOfDay } from "./benchFix";
import { DUAL_REAL, dualExitOrders, dualOrders, soldSinceDecision, trimTargets } from "./dualReal";
import { pinStops, turnAcctOrders, turnAcctStop } from "./turnRealAcct";

export type AutoKind = "real" | "dual" | "turn";
/** 第一批自動買賣：12/31 收盤後的判斷，1/4 收盤成交 */
export const AUTO_START = { done: "20261231", since: "20270104" } as const;
export const PER_SECTOR = 3; // 剛轉強補位：同產業最多 3 檔（和觀察組一樣）
export interface AutoSig {
  version: 1; asOf: string; generatedAt: number;
  dates: string[]; // 交易日，舊到新
  codes: string[]; names: string[]; px: number[][]; // px[日][檔]＝收盤價，0＝那天沒有成交
  sectors: Record<string, string>;
  dual: Record<string, { t: Record<string, number>; g?: Record<string, "growth" | "steady" | "both"> }>; // 判斷日 → 目標
  turn: Record<string, { buy: string[]; fill: [string, string][] }>; // 每天收盤後 → 新訊號、補位候選
  real: Record<string, Record<string, number>>; // 判斷日 → 目標
  realEvery: number; revMissing?: boolean;
}
export interface AutoOrder { side: "buy" | "sell"; code: string; name: string; shares: number; price: number; why: string }
export type Weight = (code: string) => number | undefined;

export const isAuto = (e?: AiEtf): boolean => !!e?.auto?.on;
export function parseSig(x: any): AutoSig {
  if (x?.version !== 1 || !Array.isArray(x.dates) || !Array.isArray(x.codes) || !Array.isArray(x.px) || x.px.length !== x.dates.length || x.px.some((r: any) => !Array.isArray(r) || r.length !== x.codes.length) || !x.dual || !x.turn || !x.real) throw new Error("格式不對");
  return x as AutoSig;
}
/** 需不需要再下載：手上的資料日還沒到 latest（App 已知最近的收盤日） */
export const needSig = (s: AutoSig | undefined, latest: string): boolean => !s || s.asOf < latest;

function prices(sig: AutoSig) {
  const ix = new Map(sig.codes.map((c, i) => [c, i]));
  return {
    name: (c: string) => { const i = ix.get(c); return i === undefined ? c : sig.names[i]; },
    traded: (c: string, k: number) => { const i = ix.get(c); return i === undefined ? undefined : sig.px[k]?.[i] || undefined; },
    /** 停牌那天用前一個有成交的收盤價估值 */
    at: (c: string, k: number) => { const i = ix.get(c); if (i === undefined) return undefined; for (let q = k; q >= 0; q--) if (sig.px[q][i] > 0) return sig.px[q][i]; return undefined; },
  };
}
const latestKey = (o: Record<string, unknown>, d: string) => Object.keys(o).filter((k) => k <= d).sort().at(-1);
const md = (d: string) => `${Number(d.slice(4, 6))}/${Number(d.slice(6, 8))}`;

/** D（索引 kd）收盤後的判斷，用 X（索引 kx）的收盤價成交要下的單；預告下一個交易日時 kx＝kd */
function decide(kind: AutoKind, etf: AiEtf, sig: AutoSig, kd: number, kx: number, day: string, weight?: Weight): AutoOrder[] {
  const P = prices(sig), D = sig.dates[kd], pd = (c: string) => P.at(c, kd), px = (c: string) => P.at(c, kx);
  const out: AutoOrder[] = [];
  let cur = etf;
  const book = (o: AutoOrder) => { // 先記到暫時的帳上，後面的買進才知道還剩多少現金
    const have = positions(cur.trades).find((p) => p.code === o.code)?.shares ?? 0;
    const price = o.price, cash = valuate(cur, px).cash;
    const shares = o.side === "sell" ? Math.min(o.shares, have) : Math.min(o.shares, Math.floor(Math.max(0, cash) / (1 + FEE) / price));
    if (!(shares > 0) || (kx !== kd && !P.traded(o.code, kx))) return; // 停牌：這天不成交
    out.push({ ...o, shares });
    cur = { ...cur, trades: [...cur.trades, { id: "tmp", date: day, code: o.code, name: o.name, side: o.side, shares, price, benchPrice: 1 }] };
  };
  const nm = (c: string) => positions(etf.trades).find((p) => p.code === c)?.name || P.name(c);
  const order = (o: { side: "buy" | "sell"; code: string; name: string; shares: number }, why: string) => { const x = px(o.code); if (x) book({ side: o.side, code: o.code, name: o.name, shares: o.shares, price: x, why }); };

  if (kind === "turn") {
    const s = sig.turn[D], held = positions(etf.trades).filter((p) => p.shares > 0), heldSet = new Set(held.map((p) => p.code));
    const sec = (c: string) => sig.sectors[c] ?? "其他", n = new Map<string, number>();
    for (const p of held) n.set(sec(p.code), (n.get(sec(p.code)) ?? 0) + 1);
    const halt = !s || sig.revMissing;
    const fillers = halt ? [] : s.fill.filter(([c, q]) => { const k = q || sec(c), x = n.get(k) ?? 0; if (x >= PER_SECTOR || heldSet.has(c)) return false; n.set(k, x + 1); return true; });
    const r = turnAcctOrders({ etf, weak: false, name: nm, newBuys: halt ? [] : s.buy.map((c) => ({ code: c, name: P.name(c) })), fillers: fillers.map(([c]) => ({ code: c, name: P.name(c) })),
      price: (c) => (heldSet.has(c) ? pd(c) : px(c)), topUp: { weight: weight ?? (() => undefined), price: px, day } });
    for (const o of r.orders) order(o, o.kind === "stop" ? `${md(D)} 收盤${o.reason.replace(/，現價.*$/, "")}` : o.kind === "topup" ? o.reason.replace(/：.*$/, "") : o.reason.startsWith("補位") ? "補位：剛轉強名單" : "剛轉強新訊號");
    return out;
  }
  for (const o of dualExitOrders(etf, pd, nm)) order(o, `${md(D)} 收盤${o.reason.replace(/（(預設|你設的).*$/, "")}`);
  const table = kind === "dual" ? Object.fromEntries(Object.entries(sig.dual).map(([d, x]) => [d, x.t])) : sig.real;
  const td = latestKey(table, D);
  if (!td || (kind === "real" && td !== D)) return out; // 我的實單只在判斷日的下一個交易日換股
  const sold = new Set([...soldSinceDecision(cur, td), ...out.filter((o) => o.side === "sell").map((o) => o.code)]);
  let target = table[td];
  if (kind === "dual") target = trimTargets(target, valuate(cur, px).nav, cur.cashReserve ?? 0, DUAL_REAL.minWeight, sig.dual[td].g).targets;
  else if (!Object.keys(target).length) return out; // 一檔候選都沒有多半是資料不齊：先不動
  const first = kind === "dual" && td === D && (cur.cashReserve ?? 0) > 0; // 判斷日這次可以動用保留現金當緩衝
  for (const o of dualOrders(cur, target, px, nm, DUAL_REAL.band, sold, first)) {
    const why = /^(減碼|加碼|新增)/.test(o.reason) ? o.reason : kind === "dual" ? "不在雙引擎名單" : `不在 ${md(td)} 的候選前 8 名`;
    order(o, kind === "real" && o.side === "buy" && why.startsWith("新增") ? `候選前 8 名：${why.slice(3)}` : why);
  }
  return out;
}

/** 補算到雲端資料的最後一天。沒有新的交易日就原樣回傳 */
export function runAutoBook(kind: AutoKind, etf: AiEtf, sig: AutoSig, weight?: Weight): AiEtf {
  if (!etf.auto?.on) return etf;
  const P = prices(sig);
  let cur = etf;
  for (let k = 1; k < sig.dates.length; k++) {
    const X = sig.dates[k], a = cur.auto!;
    if (X <= a.done || X < a.since) continue;
    const px = (c: string) => P.at(c, k), bench = px(BENCH);
    if (!bench) break; // 0050 沒有收盤價＝那天資料不完整，等下次
    const orders = decide(kind, asOfDay(cur, X), sig, k - 1, k, X, weight);
    const add: EtfTrade[] = orders.map((o, i) => ({ id: `auto-${X}-${i}-${o.code}`, date: X, code: o.code, name: o.name, side: o.side, shares: o.shares, price: o.price, benchPrice: bench, auto: o.why }));
    const trades = [...cur.trades, ...add];
    const stops = kind === "turn" ? pinStops(cur, trades) : cur.stops;
    let next: AiEtf = { ...cur, trades, stops, auto: { ...a, done: X } };
    const held = positions(trades).filter((p) => p.shares > 0), heldSet = new Set(held.map((p) => p.code));
    if (next.stops) next = { ...next, stops: Object.fromEntries(Object.entries(next.stops).filter(([c]) => heldSet.has(c))) };
    // 移動停損只用收盤價往上拉
    const t = applyTrail(next, Object.fromEntries(held.map((p) => [p.code, P.traded(p.code, k)])), kind === "turn" ? (p) => turnAcctStop(p.avgCost) : undefined);
    if (t) next = { ...next, ...t };
    const v = valuate(asOfDay(next, X), px);
    if (!v.missing.length) next = recordNav(next, X, v);
    cur = next;
  }
  return cur;
}

/** 下一個交易日預計的買賣（用最近收盤價估股數；實際以那天收盤價成交） */
export function autoPreview(kind: AutoKind, etf: AiEtf, sig: AutoSig, day: string, weight?: Weight): AutoOrder[] {
  const k = sig.dates.length - 1;
  return k < 0 ? [] : decide(kind, etf, sig, k, k, day, weight);
}
/** 我的實單下一次換股判斷還有幾個交易日（0＝今天收盤就是判斷日） */
export function realNext(sig: AutoSig): number | undefined {
  const last = Object.keys(sig.real).sort().at(-1);
  if (!last) return undefined;
  return sig.realEvery - (sig.dates.length - 1 - sig.dates.indexOf(last));
}
// 手續費口徑和手動記帳相同
export const autoCash = (o: AutoOrder) => cashFlow(o);
