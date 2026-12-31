// 主動式 ETF 個股買賣超：每天抓各主動式 ETF 的完整持股（MoneyDJ「全部持股」頁，各投信每日公布的持股），
// 和同一檔 ETF 前一份持股比對股數，得到每檔 ETF 買賣了哪些股票；全部主動式 ETF 加總就是個股的主動式 ETF 買賣超。
// 只算台股個股（4 碼代號），期貨、現金、國外股票不算。股數變化也包含投資人申購買回造成的同比例買賣，那也是 ETF 實際的買賣。
import { addWeekdays, nextWeekday, taipeiToday, tradingDaysBack } from "./dates";

/** 一份持股：資料日（YYYYMMDD）與各股股數 */
export interface HoldingSnap { date: string; shares: Record<string, number> }
/** 各 ETF 的歷史持股（保留最近幾份，用來比對） */
export interface ActiveHist { version: 1; etfs: Record<string, { name: string; snaps: HoldingSnap[] }> }
/** 某一天某檔股票的主動式 ETF 買賣：s 合計股數，b 各 ETF 的增減 [ETF 代號, 股數]（依增減大小排序） */
export interface ActiveFlow { s: number; b: [string, number][] }
export interface ActiveDay { date: string; prev: Record<string, string>; flows: Record<string, ActiveFlow> }
export interface ActiveEtfData {
  version: 1;
  updatedAt: string;
  etfs: { code: string; name: string; date: string; n: number }[]; // n = 持有台股檔數
  days: ActiveDay[]; // 新到舊
  latest?: Record<string, HoldingSnap>; // 各 ETF 最新一份持股（App 自己抓到更新的持股時，用來比對）
  sold?: { code: string; name: string; date: string }[]; // 台股已全部賣光的 ETF（12/31：00998A 只剩海外股）；不算進「應公布」檔數，買回台股時自動加回 etfs
  live?: string; // App 自己向 MoneyDJ 補抓到的資料日（有的話）
}

const num = (s: string) => Number(s.replace(/,/g, ""));
const stripTags = (s: string) => s.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").trim();

/** 解析 MoneyDJ「個別ETF-全部持股」頁（Basic0007B） */
export function parseMoneyDjHoldings(html: string): { code: string; name: string; date: string; shares: Record<string, number>; rows: number } | undefined {
  const dm = /資料日期[：:]\s*(\d{4})\/(\d{1,2})\/(\d{1,2})/.exec(html);
  const nm = /([^\s>〈(]+)[〈(](\d{4,6}[A-Z]?)\.TW[〉)]\s*-\s*全部持股/.exec(stripTags(html));
  if (!dm || !nm) return undefined;
  const date = `${dm[1]}${dm[2].padStart(2, "0")}${dm[3].padStart(2, "0")}`;
  const shares: Record<string, number> = {};
  let rows = 0; // 讀到幾列持股（含海外股、期貨）：有列數但沒有台股＝真的沒有台股，不是頁面讀壞
  for (const tr of html.match(/<tr[\s\S]*?<\/tr>/g) ?? []) {
    const td = [...tr.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((m) => stripTags(m[1]));
    if (td.length < 3) continue;
    const cm = /\(([1-9]\d{3})\.TWO?\)\s*$/.exec(td[0]);
    const sh = num(td[2]);
    if (!Number.isFinite(sh)) continue;
    rows++;
    if (!cm) continue;
    shares[cm[1]] = (shares[cm[1]] ?? 0) + sh;
  }
  return { code: nm[2], name: nm[1], date, shares, rows };
}

/**
 * 原本有台股、這次頁面讀得到持股但一檔台股都沒有：是不是真的賣光。
 * 只認「頁面至少 5 列持股、上一份台股不超過 5 檔」：持有幾十檔台股的 ETF 突然變 0 檔多半是頁面不完整，不能當成清倉。
 */
export function isSoldOut(p: { date: string; shares: Record<string, number>; rows: number }, prev: HoldingSnap | undefined): boolean {
  const n = prev ? Object.keys(prev.shares).length : 0;
  return !!prev && !Object.keys(p.shares).length && p.rows >= 5 && n > 0 && n <= 5 && p.date > prev.date;
}
/** 賣光算在哪一天：平常就是頁面的資料日；中間漏記很多天（以前遇到沒有台股會略過）時算在上一份的下一個交易日，不誤列成今天的賣出 */
export const soldOutDate = (prev: string, page: string) => (page > addWeekdays(prev, 3) ? nextWeekday(prev) : page);

/** 把新抓到的持股加進歷史；同一天的覆蓋，只留最近 keep 份 */
export function addSnap(hist: ActiveHist, code: string, name: string, snap: HoldingSnap, keep = 12): ActiveHist {
  const cur = hist.etfs[code]?.snaps ?? [];
  const snaps = [...cur.filter((s) => s.date !== snap.date), snap].sort((a, b) => a.date.localeCompare(b.date)).slice(-keep);
  return { ...hist, etfs: { ...hist.etfs, [code]: { name, snaps } } };
}

/** 從歷史持股算每天的主動式 ETF 個股買賣超：每檔 ETF 相鄰兩份持股的股數差，算在後一份的日期 */
export function buildActiveDays(hist: ActiveHist, maxDays = 10): ActiveDay[] {
  const byDate = new Map<string, ActiveDay>();
  for (const [etf, { snaps }] of Object.entries(hist.etfs)) {
    for (let i = 1; i < snaps.length; i++) {
      const p = snaps[i - 1], d = snaps[i];
      const day = byDate.get(d.date) ?? { date: d.date, prev: {}, flows: {} };
      byDate.set(d.date, day);
      day.prev[etf] = p.date;
      for (const code of new Set([...Object.keys(p.shares), ...Object.keys(d.shares)])) {
        const delta = (d.shares[code] ?? 0) - (p.shares[code] ?? 0);
        if (!delta) continue;
        const f = (day.flows[code] ??= { s: 0, b: [] });
        f.s += delta;
        f.b.push([etf, delta]);
      }
    }
  }
  const days = [...byDate.values()].sort((a, b) => b.date.localeCompare(a.date)).slice(0, maxDays);
  for (const d of days) for (const f of Object.values(d.flows)) f.b.sort((x, y) => Math.abs(y[1]) - Math.abs(x[1]));
  return days;
}

export function buildActiveData(hist: ActiveHist, updatedAt: string): ActiveEtfData {
  const etfs = Object.entries(hist.etfs)
    .map(([code, e]) => { const last = e.snaps[e.snaps.length - 1]; return { code, name: e.name, date: last?.date ?? "", n: last ? Object.keys(last.shares).length : 0 }; })
    .filter((e) => e.n > 0)
    .sort((a, b) => a.code.localeCompare(b.code));
  const latest: Record<string, HoldingSnap> = {};
  for (const [code, e] of Object.entries(hist.etfs)) { const last = e.snaps[e.snaps.length - 1]; if (last && Object.keys(last.shares).length) latest[code] = last; }
  const sold = Object.entries(hist.etfs).flatMap(([code, e]) => { const last = e.snaps[e.snaps.length - 1]; return last && !Object.keys(last.shares).length ? [{ code, name: e.name, date: last.date }] : []; });
  return { version: 1, updatedAt, etfs, days: buildActiveDays(hist), latest, ...(sold.length ? { sold } : {}) };
}

/** App 自己抓到的最新持股（比 GitHub 那份新的）併進資料：和 latest 那份比對，算出新的日子；同一天已經有的 ETF 不重複算 */
export function mergeLive(data: ActiveEtfData, fresh: { code: string; name: string; date: string; shares: Record<string, number>; rows?: number }[]): ActiveEtfData {
  const latest = { ...(data.latest ?? {}) };
  let hist: ActiveHist = { version: 1, etfs: {} };
  const names = new Map(data.etfs.map((e) => [e.code, e.name]));
  const sold = [...(data.sold ?? [])];
  let changed = false;
  for (const f of fresh) {
    const prev = latest[f.code];
    if (!prev || f.date <= prev.date) continue;
    if (!Object.keys(f.shares).length) {
      if (!isSoldOut({ ...f, rows: f.rows ?? 0 }, prev)) continue;
      const date = soldOutDate(prev.date, f.date);
      hist = addSnap(addSnap(hist, f.code, f.name, prev), f.code, f.name, { date, shares: {} });
      delete latest[f.code];
      sold.push({ code: f.code, name: f.name, date });
      changed = true;
      continue;
    }
    hist = addSnap(hist, f.code, f.name, prev);
    hist = addSnap(hist, f.code, f.name, { date: f.date, shares: f.shares });
    latest[f.code] = { date: f.date, shares: f.shares };
    names.set(f.code, f.name);
    changed = true;
  }
  if (!changed) return data;
  const byDate = new Map(data.days.map((d) => [d.date, { date: d.date, prev: { ...d.prev }, flows: Object.fromEntries(Object.entries(d.flows).map(([c, f]) => [c, { s: f.s, b: [...f.b] }])) }]));
  for (const nd of buildActiveDays(hist, 99)) {
    const day = byDate.get(nd.date) ?? { date: nd.date, prev: {}, flows: {} };
    byDate.set(nd.date, day);
    const add = new Set(Object.keys(nd.prev).filter((e) => !(e in day.prev)));
    for (const e of add) day.prev[e] = nd.prev[e];
    for (const [code, f] of Object.entries(nd.flows)) for (const [e, v] of f.b) {
      if (!add.has(e)) continue;
      const t = (day.flows[code] ??= { s: 0, b: [] });
      t.s += v; t.b.push([e, v]); t.b.sort((x, y) => Math.abs(y[1]) - Math.abs(x[1]));
    }
  }
  const days = [...byDate.values()].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 10);
  const etfs = Object.entries(latest).map(([code, l]) => ({ code, name: names.get(code) ?? code, date: l.date, n: Object.keys(l.shares).length })).sort((a, b) => a.code.localeCompare(b.code));
  const live = Object.values(latest).reduce((m, l) => (l.date > m ? l.date : m), "");
  return { ...data, etfs, days, latest, live, ...(sold.length ? { sold } : {}) };
}

/** 各 ETF 最新持股的公布進度：最新的持股日、已公布那天的家數、全部家數（各投信公布時間不一，晚的要到晚上） */
export function activeCoverage(data: ActiveEtfData | undefined): { date: string; n: number; of: number } | undefined {
  const l = Object.values(data?.latest ?? {});
  if (!l.length) return undefined;
  const date = l.reduce((m, x) => (x.date > m ? x.date : m), "");
  return { date, n: l.filter((x) => x.date === date).length, of: l.length };
}

/** 取最近 n 個持股日。「最新一天」只取公布家數過半的那天：各投信公布時間不一，最新那天常常只有 1～2 檔先公布，不能拿來當整天的買賣超 */
export function pickDays(data: ActiveEtfData | undefined, n: number): { used: ActiveDay[]; partial?: { date: string; n: number; of: number } } {
  const days = data?.days ?? [];
  if (n !== 1) return { used: days.slice(0, n) };
  const total = Math.max(data?.etfs.length ?? 0, ...days.map((d) => Object.keys(d.prev).length));
  const i = days.findIndex((d) => Object.keys(d.prev).length * 2 >= total);
  if (i < 0) return { used: days.slice(0, 1) };
  return { used: [days[i]], partial: i > 0 ? { date: days[0].date, n: Object.keys(days[0].prev).length, of: total } : undefined };
}

export interface ActiveRankRow<T> { item: T; shares: number; amount: number; buyers: [string, number][]; before?: number; pct?: number }

/** 排名方式（11/10 使用者：新增「加碼幅度排名」）：金額＝張數 × 收盤價；幅度＝增減股數 ÷ 期間開始前的持股（新建倉排最前、清倉為 −100%） */
export type RankSort = "amount" | "pct";
/** 依幅度排名時，金額太小的不列（避免一兩張的零星買賣排到前面） */
export const PCT_MIN_AMOUNT = 1e7;

/** 依加碼幅度排序：新建倉（期間前沒有持股）最前面、依金額；其他依幅度大到小 */
export function byPct<R extends { pct?: number; amount: number }>(rows: R[], side: 1 | -1): R[] {
  return rows.filter((r) => Math.abs(r.amount) >= PCT_MIN_AMOUNT && r.pct !== undefined).sort((a, b) => {
    const ai = a.pct === Infinity, bi = b.pct === Infinity;
    if (ai || bi) return ai && bi ? Math.abs(b.amount) - Math.abs(a.amount) : ai ? -1 : 1;
    return side > 0 ? b.pct! - a.pct! : a.pct! - b.pct!;
  });
}

/** 主動式 ETF 個股買賣超排名：最近 days 天合計，依金額（股數 × 收盤價）取買超、賣超前 n 名 */
export function activeRank<T extends { close: number }>(data: ActiveEtfData | undefined, days: number, lookup: (code: string) => T | undefined, n = 20, sort: RankSort = "amount"): { buy: ActiveRankRow<T>[]; sell: ActiveRankRow<T>[]; used: ActiveDay[]; partial?: { date: string; n: number; of: number } } {
  const { used, partial } = pickDays(data, days);
  const sum = new Map<string, { s: number; by: Map<string, number> }>();
  for (const d of used) for (const [code, f] of Object.entries(d.flows)) {
    const x = sum.get(code) ?? { s: 0, by: new Map() };
    sum.set(code, x);
    x.s += f.s;
    for (const [etf, v] of f.b) x.by.set(etf, (x.by.get(etf) ?? 0) + v);
  }
  // 期間開始前的持股＝各 ETF 最新持股合計 − 期間之後（較新、還沒算進來的日子）的增減 − 期間內的增减
  const held = new Map<string, number>();
  for (const l of Object.values(data?.latest ?? {})) for (const [code, sh] of Object.entries(l.shares)) held.set(code, (held.get(code) ?? 0) + sh);
  const newer = used.length ? (data?.days ?? []).filter((d) => d.date > used[0].date) : [];
  for (const d of newer) for (const [code, f] of Object.entries(d.flows)) held.set(code, (held.get(code) ?? 0) - f.s);
  const rows: ActiveRankRow<T>[] = [];
  for (const [code, x] of sum) {
    const item = lookup(code);
    if (!item || !(item.close > 0) || !x.s) continue;
    const buyers = [...x.by].filter(([, v]) => v !== 0).sort((a, b) => (x.s > 0 ? b[1] - a[1] : a[1] - b[1]));
    // 最新持股裡沒有這檔（已清倉）＝0 股
    const before = data?.latest ? Math.max(0, (held.get(code) ?? 0) - x.s) : undefined;
    const pct = before === undefined ? undefined : before > 0 ? x.s / before : x.s > 0 ? Infinity : undefined;
    rows.push({ item, shares: x.s, amount: x.s * item.close, buyers, before, pct });
  }
  const buys = rows.filter((r) => r.amount > 0), sells = rows.filter((r) => r.amount < 0);
  return {
    buy: (sort === "pct" ? byPct(buys, 1) : buys.sort((a, b) => b.amount - a.amount)).slice(0, n),
    sell: (sort === "pct" ? byPct(sells, -1) : sells.sort((a, b) => a.amount - b.amount)).slice(0, n),
    used,
    partial,
  };
}

export type MoveKind = "新增" | "清倉" | "加碼" | "減碼";
export interface ActiveMove<T> extends ActiveRankRow<T> { kind: MoveKind; nBuy: number; nSell: number }
/** 12/29 選股頁 ETF「買賣超」：和 ETF排行同一個算法（activeRank），全部列出並分類。
 * 新增＝期間前全部主動式 ETF 都沒有持股；清倉＝期間後全部賣光；其餘依合計增減分加碼／減碼。missing＝沒有股價、沒辦法列出的檔數 */
export function activeMoves<T extends { close: number }>(data: ActiveEtfData | undefined, days: number, lookup: (code: string) => T | undefined): { rows: ActiveMove<T>[]; used: ActiveDay[]; partial?: { date: string; n: number; of: number }; missing: number } {
  const r = activeRank(data, days, lookup, Infinity);
  const net = new Map<string, number>();
  for (const d of r.used) for (const [c, f] of Object.entries(d.flows)) net.set(c, (net.get(c) ?? 0) + f.s);
  const rows = [...r.buy, ...r.sell].map((x): ActiveMove<T> => ({
    ...x, nBuy: x.buyers.filter(([, v]) => v > 0).length, nSell: x.buyers.filter(([, v]) => v < 0).length,
    kind: x.shares > 0 ? (x.before === 0 ? "新增" : "加碼") : x.before !== undefined && x.before + x.shares <= 0 ? "清倉" : "減碼",
  }));
  return { rows, used: r.used, partial: r.partial, missing: [...net.values()].filter((v) => v !== 0).length - rows.length };
}

export type MoveSort = "chg" | "amount" | "pct";
/** 排序：只看減碼／清倉時，金額與幅度用絕對值比（由大到小＝賣最多的在前）；新增沒有幅度，視為最大；沒有數字的排最後 */
export function sortMoves<R extends { amount: number; pct?: number; chg?: number }>(rows: R[], by: MoveSort, desc: boolean, sellOnly: boolean): R[] {
  const v = (r: R) => { const x = by === "chg" ? r.chg : by === "amount" ? r.amount : r.pct; return x === undefined || Number.isNaN(x) ? undefined : sellOnly && by !== "chg" ? -x : x; };
  return [...rows].sort((a, b) => {
    const x = v(a), y = v(b);
    if (x === undefined || y === undefined) return x === y ? 0 : x === undefined ? 1 : -1;
    if (x !== y) return desc ? (y > x ? 1 : -1) : y > x ? -1 : 1;
    return Math.abs(b.amount) - Math.abs(a.amount);
  });
}

export interface EtfWho { etf: string; name: string; delta: number; before: number; after: number; perDay: [string, number][] }

/** 某檔股票在最近 days 天，是哪幾檔主動式 ETF 買賣：每檔合計增減、持股前後（股）與每天明細，依增減大小排序 */
export function etfBreakdown(data: ActiveEtfData | undefined, code: string, days: number): { rows: EtfWho[]; used: ActiveDay[] } {
  const { used } = pickDays(data, days);
  const names = new Map([...(data?.sold ?? []), ...(data?.etfs ?? [])].map((e) => [e.code, e.name]));
  const by = new Map<string, [string, number][]>();
  for (const d of used) for (const [etf, v] of d.flows[code]?.b ?? []) by.set(etf, [...(by.get(etf) ?? []), [d.date, v]]);
  const rows: EtfWho[] = [];
  for (const [etf, perDay] of by) {
    const delta = perDay.reduce((a, [, v]) => a + v, 0);
    if (!delta) continue;
    const after = data?.latest?.[etf]?.shares[code] ?? 0;
    rows.push({ etf, name: names.get(etf) ?? etf, delta, before: Math.max(0, after - delta), after, perDay });
  }
  rows.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
  return { rows, used };
}

export interface EtfMove { code: string; delta: number; before: number; after: number; perDay: [string, number][] }
export interface EtfHold { code: string; shares: number; delta: number }

/** 某檔主動式 ETF 最近 days 天買賣了哪些股票（含新增、清倉）與目前完整持股（台股個股）；沒有這檔就回傳 undefined */
export function etfHoldings(data: ActiveEtfData | undefined, etf: string, days: number): { name: string; date: string; n: number; moves: EtfMove[]; hold: EtfHold[]; used: string[] } | undefined {
  const gone = data?.sold?.find((e) => e.code === etf);
  const latest = data?.latest?.[etf] ?? (gone && { date: gone.date, shares: {} as Record<string, number> });
  const info = data?.etfs.find((e) => e.code === etf) ?? gone;
  if (!latest || !info) return undefined;
  const used = (data?.days ?? []).filter((d) => etf in d.prev).slice(0, days);
  const by = new Map<string, [string, number][]>();
  for (const d of used) for (const [code, f] of Object.entries(d.flows)) for (const [e, v] of f.b) if (e === etf) by.set(code, [...(by.get(code) ?? []), [d.date, v]]);
  const moves: EtfMove[] = [];
  for (const [code, perDay] of by) {
    const delta = perDay.reduce((a, [, v]) => a + v, 0);
    if (!delta) continue;
    const after = latest.shares[code] ?? 0;
    moves.push({ code, delta, before: Math.max(0, after - delta), after, perDay });
  }
  moves.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
  const delta = new Map(moves.map((m) => [m.code, m.delta]));
  const hold = Object.entries(latest.shares).map(([code, shares]) => ({ code, shares, delta: delta.get(code) ?? 0 })).sort((a, b) => b.shares - a.shares);
  return { name: info.name, date: latest.date, n: hold.length, moves, hold, used: used.map((d) => d.date) };
}

/** 現在「應該已經公布」的最新持股日：平日 15:30 後是今天，其餘是前一個交易日 */
export function expectedHoldingDate(now = Date.now()): string {
  const d = new Date(now + 8 * 3600_000);
  const h = d.getUTCHours() + d.getUTCMinutes() / 60;
  const today = taipeiToday(now);
  const days = tradingDaysBack(today, 2); // [今天或最近的交易日, 再前一個交易日]
  return days[0] === today && h >= 15.5 ? days[0] : days[0] === today ? days[1] : days[0];
}

/** 要不要向 MoneyDJ 重抓最新持股：已經全部公布到應有的日期就不用再等一輪 */
export function liveNeeded(data: ActiveEtfData | undefined, now = Date.now()): boolean {
  const cov = activeCoverage(data);
  if (!cov) return true;
  return cov.date < expectedHoldingDate(now) || cov.n < cov.of;
}

/**
 * 主動加減碼（11/27 使用者：主動式 ETF 買超當參考）：股數變化含申購買回造成的「全部同比例」買賣，那不是經理人看好或看壞。
 * 所以每檔 ETF 先算它所有持股股數變化率的中位數（≈ 資金進出造成的同比例變化），某檔股票變化率比中位數多 TILT 以上才算「主動加碼」、少 TILT 以上算「主動減碼」；新買進算加碼、全部賣光算減碼。
 */
export const TILT = 0.02;
export function tiltOf(s0: Record<string, number>, s1: Record<string, number>): { buys: string[]; sells: string[] } {
  const codes = [...new Set([...Object.keys(s0), ...Object.keys(s1)])].filter((c) => /^[1-9]\d{3}$/.test(c));
  const r = codes.filter((c) => (s0[c] ?? 0) > 0 && (s1[c] ?? 0) > 0).map((c) => s1[c] / s0[c] - 1).sort((a, b) => a - b);
  if (!r.length) return { buys: [], sells: [] };
  const med = r[r.length >> 1];
  const buys: string[] = [], sells: string[] = [];
  for (const c of codes) {
    const a = s0[c] ?? 0, b = s1[c] ?? 0;
    if (a <= 0 && b > 0) buys.push(c);
    else if (a > 0 && b <= 0) sells.push(c);
    else if (a > 0 && b / a - 1 > med + TILT) buys.push(c);
    else if (a > 0 && b / a - 1 < med - TILT) sells.push(c);
  }
  return { buys, sells };
}
export interface TiltCount { date: string; buy: Record<string, string[]>; sell: Record<string, string[]> } // 代號 → 主動加碼／減碼的 ETF
/** 歷史持股：每個資料日各股被幾檔主動式 ETF 主動加碼／減碼（舊到新） */
export function tiltDays(hist: ActiveHist): TiltCount[] {
  const by = new Map<string, TiltCount>();
  for (const [etf, { snaps }] of Object.entries(hist.etfs)) {
    for (let i = 1; i < snaps.length; i++) {
      const t = tiltOf(snaps[i - 1].shares, snaps[i].shares), d = snaps[i].date;
      const x = by.get(d) ?? { date: d, buy: {}, sell: {} }; by.set(d, x);
      for (const c of t.buys) (x.buy[c] ??= []).push(etf);
      for (const c of t.sells) (x.sell[c] ??= []).push(etf);
    }
  }
  return [...by.values()].sort((a, b) => a.date.localeCompare(b.date));
}
/** App 用：最新一天各股被幾檔主動式 ETF 主動加碼／減碼（用最新持股和當天增減還原前一份） */
export function latestTilt(data: ActiveEtfData | undefined): TiltCount | undefined {
  const day = data?.days[0];
  if (!day || !data?.latest) return undefined;
  const out: TiltCount = { date: day.date, buy: {}, sell: {} };
  for (const etf of Object.keys(day.prev)) {
    const last = data.latest[etf];
    if (!last || last.date !== day.date) continue;
    const s1 = last.shares, s0: Record<string, number> = { ...s1 };
    for (const [code, f] of Object.entries(day.flows)) { const d = f.b.find((x) => x[0] === etf)?.[1]; if (d) s0[code] = (s1[code] ?? 0) - d; }
    const t = tiltOf(s0, s1);
    for (const c of t.buys) (out.buy[c] ??= []).push(etf);
    for (const c of t.sells) (out.sell[c] ??= []).push(etf);
  }
  return out;
}
