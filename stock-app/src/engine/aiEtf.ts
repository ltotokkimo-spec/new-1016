// 自組 ETF：照 Claude 建議實際買進，記錄成交，計算淨值並和「同樣的錢買 0050」比較。
// 純計算，方便單元測試；資料存在手機（store.ts 的 aiEtf）。

export interface EtfTrade {
  id: string;
  date: string; // YYYYMMDD
  code: string;
  name: string;
  side: "buy" | "sell";
  shares: number;
  price: number; // 實際成交價
  benchPrice: number; // 當天 0050 價格（用來模擬「同樣的錢買 0050」）
  hidden?: boolean; // 只從成交紀錄列表隱藏；持股、現金、損益仍照這筆計算
  offList?: boolean; // 買進當下不在 App 選股「買入」清單裡（只警告，不阻擋）
  auto?: string; // 1/2 自動買賣記的成交：原因（手動記的沒有這欄）
  adj?: boolean; // 12/2「修改持股」產生的對帳用成交（成交紀錄上標「修改持股」；計算上和一般成交完全一樣）
}
export interface NavPoint { date: string; nav: number; bench: number }
/** 配息入帳（選用：沒有這個欄位的組合，算出來的數字和以前完全一樣）。date 是除息日；amount = 除息日前一天收盤持有的股數 × 每股配息 */
export interface EtfDividend { id: string; date: string; code: string; name: string; perShare: number; shares: number; amount: number }
/** 中途存入（amount > 0）或提領（amount < 0）的資金；date 和淨值紀錄用同一個資料日，報酬率用時間加權，存提款不影響報酬率 */
export interface EtfFlow {
  id: string; date: string; amount: number;
  navBefore?: number; benchBefore?: number; // 存提款前一刻的淨值（自組 ETF、0050 對照）：把當天切成前後兩段，前一段的賺賠不會被存入的錢稀釋
}
export interface AiEtf {
  budget: number; // 起始資金
  auto?: { on: boolean; since: string; done: string }; // 1/2 自動買賣：since＝第一個成交日、done＝已經補算到哪一天
  skipBuy?: { asOf: string; codes: string[] }; // 雙引擎實單「先不買」：這次判斷（asOf＝目標配置日）不買的代號，下次判斷自動失效
  cashReserve?: number; // 雙引擎實單「保留現金」：要下的單買進時不動用這筆現金（元）
  flows?: EtfFlow[]; // 中途存入／提領資金（選用：沒有就和以前完全一樣）
  trades: EtfTrade[];
  dividends?: EtfDividend[]; // 持股的配息（現金入帳）
  benchDividends?: { date: string; perShare: number }[]; // 0050 的配息（對照組用同樣方式入帳，才公平）
  nav: NavPoint[]; // 每天記一筆
  planKey?: string; // 最近一次 Claude 建議的報告 key
  appliedKey?: string; // 已經填入成交的建議（不再顯示填單表）
  appliedDay?: string; // 已照 Claude 建議記錄成交的下單日（YYYYMMDD）：同一個下單日只能照建議記一次（11/24 使用者：重新解析出新建議又能再下單）
  stops?: Record<string, number>; // 每檔的停損價（Claude 建議或自己設定；12/3 起移動停損也會把它往上拉）
  trailed?: Record<string, number>; // 移動停損目前依據的最高價（每檔）：畫面顯示「最高 X −12%」用
  proKey?: string; // 最近一次貼回的 Claude App（Pro）回覆
  proKeys?: string[]; // 同一個資料日貼回的所有 Claude App 回覆（最多 3 份，用來比對重複出現的交易）
  fillFrom?: "api" | "pro"; // 要照哪一份建議填成交
  planAsOf?: string; // 付費版建議用的收盤資料日（YYYYMMDD）
  proAsOf?: string; // Pro 版建議用的收盤資料日
  planAt?: number; // 付費版建議產生的時間（毫秒）：收盤後才產生的，最早下一個交易日才能照著記成交
  proAt?: number; // 最近一次貼回 Pro 回覆的時間（毫秒）
}

export const FEE = 0.001425; // 券商手續費（未打折）
export const TAX = 0.003; // 證交稅（賣出，一般股票）
export const TAX_ETF = 0.001; // 證交稅（賣出，ETF）
const isEtfCode = (code?: string) => !!code && /^00\d{2,4}[A-Z]?$/.test(code.trim());
export const BENCH = "0050";

export const emptyEtf = (budget = 100_000): AiEtf => ({ budget, trades: [], nav: [] });

/** 一筆交易的現金流（買入為負、賣出為正，已扣手續費與稅） */
export function cashFlow(t: Pick<EtfTrade, "side" | "shares" | "price"> & { code?: string }): number {
  const amt = t.shares * t.price;
  return t.side === "buy" ? -(amt + amt * FEE) : amt - amt * FEE - amt * (isEtfCode(t.code) ? TAX_ETF : TAX);
}

/**
 * 修改持股（12/2 使用者：每檔持股要能直接改股數和均價）：用兩筆對帳用的成交，不動其他計算——
 * ①把目前這檔「整筆按原均價賣掉」（賣出價反推：扣掉手續費與證交稅後剛好等於原成本 → 已實現損益 0）；
 * ②再「按新股數、新均價買進」（買進價反推：含手續費的均價剛好等於你填的均價）。
 * 結果：這檔的股數與均價精確等於你填的；現金會變動「舊成本 − 新成本」（要對上券商的現金，用資金水位的「改現金」）。
 */
export function editPositionTrades(cur: { shares: number; avgCost: number }, code: string, name: string, shares: number, avgCost: number, date: string): Omit<EtfTrade, "id" | "benchPrice">[] {
  if (!(cur.shares > 0) || !(cur.avgCost > 0) || !(shares > 0) || !(avgCost > 0)) return [];
  if (shares === cur.shares && Math.abs(avgCost - cur.avgCost) < 1e-9) return [];
  const sellRate = 1 - FEE - (isEtfCode(code) ? TAX_ETF : TAX);
  return [
    { date, code, name, side: "sell", shares: cur.shares, price: cur.avgCost / sellRate, adj: true },
    { date, code, name, side: "buy", shares, price: avgCost / (1 + FEE), adj: true },
  ];
}

export interface Position { code: string; name: string; shares: number; avgCost: number; realized: number }

/** 依成交紀錄算出目前持股（賣出用平均成本計算已實現損益） */
export function positions(trades: EtfTrade[]): Position[] {
  const m = new Map<string, Position>();
  for (const t of [...trades].sort((a, b) => a.date.localeCompare(b.date))) {
    const p = m.get(t.code) ?? { code: t.code, name: t.name, shares: 0, avgCost: 0, realized: 0 };
    if (t.side === "buy") {
      const cost = p.avgCost * p.shares + t.shares * t.price * (1 + FEE);
      p.shares += t.shares;
      p.avgCost = p.shares ? cost / p.shares : 0;
    } else {
      const n = Math.min(t.shares, p.shares);
      p.realized += cashFlow({ side: "sell", shares: n, price: t.price, code: t.code }) - n * p.avgCost;
      p.shares -= n;
    }
    p.name = t.name || p.name;
    m.set(t.code, p);
  }
  return [...m.values()];
}

/**
 * 成交紀錄每一列的損益：
 * 賣出＝這筆賣出已實現的賺賠（賣出金額扣手續費與證交稅，減去當時的平均成本）；
 * 買進＝這檔還有持股時，用現價算的帳面損益（扣買進手續費）；已經賣光或沒有現價就不給。
 */
export function tradePnls(trades: EtfTrade[], price: (code: string) => number | undefined): Record<string, number | undefined> {
  const held = new Map<string, { shares: number; avgCost: number }>();
  const out: Record<string, number | undefined> = {};
  for (const t of [...trades].sort((a, b) => a.date.localeCompare(b.date))) {
    const p = held.get(t.code) ?? { shares: 0, avgCost: 0 };
    if (t.side === "buy") {
      const cost = p.avgCost * p.shares + t.shares * t.price * (1 + FEE);
      p.shares += t.shares;
      p.avgCost = p.shares ? cost / p.shares : 0;
    } else {
      const n = Math.min(t.shares, p.shares);
      out[t.id] = cashFlow({ side: "sell", shares: n, price: t.price, code: t.code }) - n * p.avgCost;
      p.shares -= n;
    }
    held.set(t.code, p);
  }
  for (const t of trades) {
    if (t.side !== "buy") continue;
    const px = price(t.code);
    out[t.id] = (held.get(t.code)?.shares ?? 0) > 0 && px !== undefined && Number.isFinite(px) ? (px - t.price * (1 + FEE)) * t.shares : undefined;
  }
  return out;
}

export interface Valuation {
  cash: number;
  marketValue: number;
  nav: number; // 現金＋股票市值
  ret: number; // 淨值報酬率（對起始資金）
  bench: number; // 同樣的錢買 0050 的淨值
  benchRet: number;
  missing: string[]; // 沒有現價的代號
  invested: number; // 實際投入的本金＝起始資金＋存入－提領
}

/** 時間加權報酬用的存提款（自組 ETF 用 navBefore、0050 對照用 benchBefore） */
export const flowsFor = (flows: EtfFlow[] = [], which: "nav" | "bench") =>
  flows.map((f) => ({ date: f.date, amount: f.amount, before: which === "nav" ? f.navBefore : f.benchBefore }));

/**
 * 時間加權報酬：把每次存提款前後切成一段一段，各段的漲跌連乘。存入、提領的錢不算賺賠，報酬率只反映操作好壞。
 * 存提款算在「該日（含）之後第一筆淨值紀錄」那天：那天的報酬＝當天淨值 ÷（前一筆淨值＋存提款）。
 * 沒有存提款時，連乘會剛好等於 淨值 ÷ 起始資金，和以前的算法完全一樣。
 */
export function twrSeries(points: { date: string; v: number }[], budget: number, flows: { date: string; amount: number; before?: number }[] = []): { date: string; cum: number; day: number }[] {
  const fl = [...flows].sort((a, b) => a.date.localeCompare(b.date));
  let k = 0, prev = budget, growth = 1;
  return points.map((p) => {
    // 有記下存提款前一刻的淨值：前一段＝前一刻淨值 ÷ 上一筆，後一段＝今天淨值 ÷（前一刻淨值＋存提款）
    let base = prev, factor = 1;
    while (k < fl.length && fl[k].date <= p.date) {
      const f = fl[k++];
      if (f.before !== undefined && f.before > 0 && base > 0) { factor *= f.before / base; base = f.before + f.amount; }
      else base += f.amount;
    }
    const day = base > 0 ? (factor * p.v) / base - 1 : 0;
    growth *= 1 + day;
    prev = p.v;
    return { date: p.date, cum: growth - 1, day };
  });
}

/** 除息日前一天收盤時持有的股數（除息日當天才買的不算，除息日開盤賣掉的仍算） */
export function sharesBefore(trades: EtfTrade[], code: string, date: string): number {
  let n = 0;
  for (const t of trades) if (t.code === code && t.date < date) n += t.side === "buy" ? t.shares : -t.shares;
  return Math.max(0, n);
}

/** 除息日前一天收盤時，0050 對照組持有的單位數（和 valuate 的對照組算法一致） */
function benchUnitsBefore(trades: EtfTrade[], date: string): number {
  let u = 0;
  for (const t of [...trades].sort((a, b) => a.date.localeCompare(b.date))) {
    if (t.date >= date || !(t.benchPrice > 0)) continue;
    const units = (t.shares * t.price) / t.benchPrice;
    u = t.side === "buy" ? u + units : u - Math.min(units, u);
  }
  return u;
}

/**
 * 賣出股數超過當時持股的部分（沒有對應買進就賣，例如同一筆賣出記了兩次）：這部分不是真的賣掉你手上的股票，
 * 不能算成現金進帳（2026/11/20 使用者發現：統一超賣出記了兩次，多出約 8.2 萬「憑空現金」，把累積報酬灌高到 +16.59%）。
 * 回傳每筆成交（依原本順序）實際算進帳的股數：買進＝原股數；賣出＝不超過當時持股。判斷順序和 positions 相同（依日期、同日依記錄順序）。
 */
export function effectiveShares(trades: EtfTrade[]): number[] {
  const held = new Map<string, number>();
  const out: number[] = new Array(trades.length).fill(0);
  const order = trades.map((_, i) => i).sort((x, y) => trades[x].date.localeCompare(trades[y].date) || x - y);
  for (const i of order) {
    const t = trades[i], h = held.get(t.code) ?? 0;
    if (t.side === "buy") { held.set(t.code, h + t.shares); out[i] = t.shares; }
    else { const n = Math.min(t.shares, h); held.set(t.code, h - n); out[i] = n; }
  }
  return out;
}
/** 每筆超賣的股數（只列有超賣的）：給成交紀錄顯示警示用 */
export function oversold(trades: EtfTrade[]): Record<string, number> {
  const eff = effectiveShares(trades), out: Record<string, number> = {};
  trades.forEach((t, i) => { if (t.side === "sell" && eff[i] < t.shares) out[t.id] = t.shares - eff[i]; });
  return out;
}

// ---------- 損益表（12/2 使用者：每個自組 ETF 頁面可切換看本日／本月／本季／本年損益）----------
export type PnlPeriod = "day" | "month" | "quarter" | "year";

/** 這個期間從哪一天開始（YYYYMMDD，含）：本日＝今天、本月＝1 號、本季＝1／4／7／10 月 1 號、本年＝1 月 1 號 */
export function pnlPeriodStart(period: PnlPeriod, today: string): string {
  const y = today.slice(0, 4), m = Number(today.slice(4, 6));
  if (period === "day") return today;
  if (period === "month") return `${y}${String(m).padStart(2, "0")}01`;
  if (period === "quarter") return `${y}${String(Math.floor((m - 1) / 3) * 3 + 1).padStart(2, "0")}01`;
  return `${y}0101`;
}

/** 期間內賣出的已實現損益（from 含）：賣出實收（已扣手續費與證交稅）減去當時的平均成本 × 股數 */
export function realizedSince(trades: EtfTrade[], from: string): number {
  const pn = tradePnls(trades, () => undefined); // 賣出的損益和現價無關
  return trades.reduce((a, t) => a + (t.side === "sell" && t.date >= from ? pn[t.id] ?? 0 : 0), 0);
}

export interface PnlStatement {
  period: PnlPeriod; from: string; fromInception: boolean; // fromInception：這個期間開始之前還沒有淨值紀錄 → 期初用起始資金，從組合開始算起
  baseNav: number; flows: number; endNav: number; // 期初淨值、期間存入（＋）／提領（－）、期末淨值
  pnl: number; ret: number; // 期間損益＝期末 − 期初 − 存提款；報酬率＝損益 ÷（期初＋存提款）
  realized: number; dividends: number; unrealized: number; // 損益拆成：賣出已實現、股息入帳、持股漲跌（未實現變動，含買進手續費）
  baseBench: number; endBench: number; benchPnl: number; benchRet: number; // 同樣的錢買 0050 的對照
}

/**
 * 損益表：期初淨值＝期間開始前最後一筆淨值紀錄（沒有就用起始資金）；期末淨值用現在這一刻的淨值。
 * 期間損益 ＝ 期末 − 期初 − 期間存提款；拆成「賣出已實現 ＋ 股息 ＋ 持股漲跌」，三項加起來剛好等於損益。
 */
export function pnlStatement(etf: AiEtf, endNav: number, endBench: number, period: PnlPeriod, today: string): PnlStatement {
  const from = pnlPeriodStart(period, today);
  const before = [...etf.nav].filter((x) => x.date < from).sort((a, b) => a.date.localeCompare(b.date)).at(-1);
  const fromInception = !before;
  const eff = fromInception ? "00000000" : from;
  const baseNav = before?.nav ?? etf.budget, baseBench = before?.bench ?? etf.budget;
  const flows = (etf.flows ?? []).filter((f) => f.date >= eff).reduce((a, f) => a + f.amount, 0);
  const dividends = (etf.dividends ?? []).filter((d) => d.date >= eff).reduce((a, d) => a + d.amount, 0);
  const realized = realizedSince(etf.trades, eff);
  const pnl = endNav - baseNav - flows;
  const benchPnl = endBench - baseBench - flows;
  const base = baseNav + flows, bbase = baseBench + flows;
  return {
    period, from, fromInception, baseNav, flows, endNav, pnl, ret: base > 0 ? pnl / base : 0,
    realized, dividends, unrealized: pnl - realized - dividends,
    baseBench, endBench, benchPnl, benchRet: bbase > 0 ? benchPnl / bbase : 0,
  };
}

/** 用目前價格算淨值；0050 對照組：每次買賣都用同樣金額買賣 0050 */
export function valuate(etf: AiEtf, price: (code: string) => number | undefined): Valuation {
  let cash = etf.budget, bCash = etf.budget, bUnits = 0, lastBench = NaN;
  const eff = effectiveShares(etf.trades);
  for (const [i, t0] of etf.trades.entries()) {
    const t = { ...t0, shares: eff[i] }; // 超賣的部分不算進帳
    const cf = cashFlow(t);
    cash += cf;
    if (t.benchPrice > 0) {
      lastBench = t.benchPrice;
      const units = (t.shares * t.price) / t.benchPrice;
      if (t.side === "buy") { bUnits += units; bCash += cf; }
      else { const u = Math.min(units, bUnits); bUnits -= u; bCash += cashFlow({ side: "sell", shares: u, price: t.benchPrice, code: BENCH }); }
    }
  }
  // 配息（沒有這兩個欄位就完全不影響）
  for (const d of etf.dividends ?? []) cash += d.amount;
  // 中途存入／提領：自組 ETF 和 0050 對照組同一天加減同樣的現金
  const flowSum = (etf.flows ?? []).reduce((a, f) => a + f.amount, 0);
  cash += flowSum; bCash += flowSum;
  for (const d of etf.benchDividends ?? []) bCash += benchUnitsBefore(etf.trades, d.date) * d.perShare;
  const missing: string[] = [];
  let marketValue = 0;
  for (const p of positions(etf.trades)) {
    if (p.shares <= 0) continue;
    const px = price(p.code);
    if (px === undefined || !Number.isFinite(px)) { missing.push(p.code); marketValue += p.shares * p.avgCost; continue; }
    marketValue += p.shares * px;
  }
  // 0050 還沒有最新價時，先用最後一次成交時的 0050 價格，免得對照組看起來像賠光
  const live = price(BENCH);
  const bp = live !== undefined && Number.isFinite(live) ? live : lastBench;
  if (bUnits > 0 && bp !== live) missing.push(BENCH);
  const bench = bCash + bUnits * (Number.isFinite(bp) ? bp : 0);
  const nav = cash + marketValue;
  const invested = etf.budget + flowSum;
  if (!etf.flows?.length) return { cash, marketValue, nav, ret: nav / etf.budget - 1, bench, benchRet: bench / etf.budget - 1, missing, invested };
  // 有存提款：用時間加權報酬（過去每天的淨值紀錄，加上現在這一刻）
  const now = "99999999";
  const ret = twrSeries([...etf.nav.map((p) => ({ date: p.date, v: p.nav })), { date: now, v: nav }], etf.budget, flowsFor(etf.flows, "nav")).at(-1)!.cum;
  const benchRet = twrSeries([...etf.nav.map((p) => ({ date: p.date, v: p.bench })), { date: now, v: bench }], etf.budget, flowsFor(etf.flows, "bench")).at(-1)!.cum;
  return { cash, marketValue, nav, ret, bench, benchRet, missing, invested };
}

/** 記錄今天的淨值（同一天只留最後一筆） */
export function recordNav(etf: AiEtf, date: string, v: Valuation): AiEtf {
  if (!etf.trades.length) return etf;
  const nav = etf.nav.filter((x) => x.date !== date);
  nav.push({ date, nav: Math.round(v.nav), bench: Math.round(v.bench) });
  nav.sort((a, b) => a.date.localeCompare(b.date));
  return { ...etf, nav: nav.slice(-400) };
}

// ---------- Claude 建議的格式 ----------
export type Conf = "高" | "中" | "低";
export interface PlanItem { code: string; side: "buy" | "sell"; shares: number; reason: string; stop?: number; rank?: number; cond?: string[]; conf?: Conf } // cond＝Claude 寫的「如果…就…」 // rank＝買進優先順位（1＝最先買）

/** 從 index 開始的 { 或 [ 往後找到對應的結尾（字串裡的括號不算），找不到回傳 -1 */
function matchEnd(text: string, start: number): number {
  let depth = 0, inStr = false;
  for (let k = start; k < text.length; k++) {
    const c = text[k];
    if (inStr) { if (c === "\\") k++; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = true;
    else if (c === "{" || c === "[") depth++;
    else if (c === "}" || c === "]") { if (--depth === 0) return k + 1; }
  }
  return -1;
}

/**
 * 修復從 Claude App 複製回來時壞掉的 JSON（11/9 實際遇到）：
 * - 空陣列 [] 不見（"trades":, 變成沒有值）→ 補成 null（當作沒有）
 * - 複製時被截斷（結尾少了引號、括號）→ 去掉最後不完整的一項，再把括號補齊，盡量讀出前面完整的部分
 * 修不好回傳 null。
 */
export function repairJson(src: string): { json: string; truncated: boolean } | null {
  // 1) 冒號後面直接接 , } ] 或結尾（值不見了）→ 補 null；字串裡的不動
  let out = "", inStr = false;
  for (let k = 0; k < src.length; k++) {
    const c = src[k];
    out += c;
    if (inStr) {
      if (c === "\\") { out += src[k + 1] ?? ""; k++; }
      else if (c === '"') inStr = false;
      else if (c === "\n" || c === "\r" || c === "\t") out = out.slice(0, -1) + " "; // 字串裡的換行（複製時被折行）JSON 不接受，換成空白
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === ":") { let n = k + 1; while (n < src.length && /\s/.test(src[n])) n++; if (n >= src.length || /[,}\]]/.test(src[n])) out += "null"; }
  }
  try { JSON.parse(out); return { json: out, truncated: false }; } catch { /* 可能被截斷 */ }
  // 2) 截斷：從結尾往前找可以收尾的位置（逗號、或一個值剛結束的地方），補上缺的引號與括號
  const closeAt = (cut: string): string | null => {
    const stack: string[] = []; let q = false;
    for (let k = 0; k < cut.length; k++) {
      const c = cut[k];
      if (q) { if (c === "\\") k++; else if (c === '"') q = false; continue; }
      if (c === '"') q = true; else if (c === "{" || c === "[") stack.push(c); else if (c === "}" || c === "]") stack.pop();
    }
    if (q) return null;
    let t = cut.replace(/[\s,]+$/, "");
    if (/[:{[]\s*$/.test(t) && !/[{[]\s*$/.test(t)) return null;
    return t + stack.reverse().map((c) => (c === "{" ? "}" : "]")).join("");
  };
  const marks: number[] = [];
  { let q = false; for (let k = 0; k < out.length; k++) { const c = out[k]; if (q) { if (c === "\\") k++; else if (c === '"') { q = false; marks.push(k + 1); } continue; } if (c === '"') q = true; else if (c === "," || c === "}" || c === "]" || c === "{" || c === "[") marks.push(c === "," ? k : k + 1); } }
  for (let i = marks.length - 1, tries = 0; i >= 0 && tries < 400; i--, tries++) {
    const fixed = closeAt(out.slice(0, marks[i]));
    if (!fixed) continue;
    try { JSON.parse(fixed); return { json: fixed, truncated: true }; } catch { /* 往前再試 */ }
  }
  return null;
}

/**
 * 找出回覆裡的買賣清單 JSON：優先用最後一個 ```json 區塊；
 * 從 Claude App 複製回覆常會掉掉 ``` 框，所以也認「沒有框的 JSON」（以 {"trades"、{"stops"、{"picks" 或 [{"code" 開頭，最後一段能解析的）。
 */
function findPlanJson(text: string): { json: string; start: number; end: number; broken?: "repaired" | "truncated" } | null {
  const re = /```json\s*([\s\S]*?)```/g;
  let m: RegExpExecArray | null, last: RegExpExecArray | null = null;
  while ((m = re.exec(text))) last = m;
  if (last) {
    try { JSON.parse(last[1]); return { json: last[1], start: last.index, end: last.index + last[0].length }; } catch { /* 壞掉的話試著修 */ }
    const r = repairJson(last[1]);
    return r ? { json: r.json, start: last.index, end: last.index + last[0].length, broken: r.truncated ? "truncated" : "repaired" } : { json: last[1], start: last.index, end: last.index + last[0].length };
  }
  // 手機輸入法或複製時把直引號換成彎引號（“ ”）：換回來再找（長度不變，位置對得上）
  if (!/[{[]\s*"(?:trades|picks|stops)"/.test(text) && /[{[]\s*[“”„‟″〝〞＂](?:trades|picks|stops)[“”„‟″〝〞＂]/.test(text)) text = text.replace(/[“”„‟″〝〞＂]/g, '"');
  const starts = [...text.matchAll(/[{[]\s*(?:"(?:trades|picks|stops)"\s*:|\{\s*"code"\s*:)/g)].map((x) => x.index!);
  // 能解析的候選裡，取結尾最後面的；結尾相同取最外層（最前面開始），免得只抓到裡面那層陣列
  let best: { json: string; start: number; end: number } | null = null;
  for (const st of starts) {
    const end = matchEnd(text, st);
    if (end < 0 || (best && end <= best.end)) continue;
    try { JSON.parse(text.slice(st, end)); best = { json: text.slice(st, end), start: st, end }; } catch { /* 下一個 */ }
  }
  if (best) return best;
  // 都解析不了：從第一個像 JSON 開頭的地方起試著修（值不見、被截斷）；修好的話後面的文字都算 JSON 的一部分
  for (const st of starts) {
    const end = matchEnd(text, st), seg = text.slice(st, end < 0 ? undefined : end);
    const r = repairJson(seg);
    if (r) return { json: r.json, start: st, end: end < 0 ? text.length : end, broken: end < 0 || r.truncated ? "truncated" : "repaired" };
  }
  return null;
}

/** 從 Claude 回覆取出買賣清單；回傳清單與去掉 JSON 後的說明文字 */
export interface HoldNote { why?: string; cond: string[] }
/** Claude 標的信心（11/12 使用者：低的先不做）：高／中／低，也接受 high/medium/low */
export function normConf(v: unknown): Conf | undefined {
  const s = String(v ?? "").trim().toLowerCase();
  if (!s) return undefined;
  if (/^(高|high|h)$/.test(s)) return "高";
  if (/^(中|medium|mid|m)$/.test(s)) return "中";
  if (/^(低|low|l)$/.test(s)) return "低";
  return undefined;
}
const condList = (v: unknown): string[] => (Array.isArray(v) ? v : typeof v === "string" && v.trim() ? [v] : []).map((x) => String(x).trim().replace(/^(如果|假如|若)\s*/, "")).filter(Boolean).slice(0, 3);

/** 回覆裡只有 JSON、沒有說明文字時（或 JSON 被截斷），把讀到的內容整理成易讀的文字，不要把原始 JSON 丟給使用者看 */
export function planReadable(p: ReturnType<typeof parsePlan>, name: (code: string) => string = (c) => c): string {
  const out: string[] = [];
  if (p.broken === "truncated") out.push("⚠ **這份回覆不完整**（從 Claude App 複製時被截斷，或 Claude 沒寫完）。下面是讀得到的部分；要完整內容請回 Claude App，按回覆下方的「複製」重新複製整段再貼一次。");
  if (!p.body.trim()) {
    const lab = (c: string) => { const n = name(c); return n && n !== c ? `${n} ${c}` : c; };
    out.push(p.items.length ? "**買賣**\n" + p.items.map((x) => `- ${x.side === "buy" ? "買進" : "賣出"} ${lab(x.code)} ${x.shares.toLocaleString()} 股${x.conf ? `（信心${x.conf}）` : ""}${x.reason ? `：${x.reason}` : ""}${x.cond?.length ? `（${x.cond.join("；")}）` : ""}`).join("\n") : "**買賣**：這次沒有要買賣");
    const st = Object.entries(p.stops);
    if (st.length) out.push("**停損價**：" + st.map(([c, v]) => `${lab(c)} ${v}`).join("、"));
    const hs = Object.entries(p.holds);
    if (hs.length) out.push("**續抱**\n" + hs.map(([c, h]) => `- ${lab(c)}${h.why ? `：${h.why}` : ""}${h.cond.length ? `（${h.cond.join("；")}）` : ""}`).join("\n"));
  } else out.push(p.body);
  return out.join("\n\n");
}

export function parsePlan(text: string): { items: PlanItem[]; body: string; stops: Record<string, number>; holds: Record<string, HoldNote>; broken?: "repaired" | "truncated" } {
  const last = findPlanJson(text);
  const holds: Record<string, HoldNote> = {};
  if (!last) return { items: [], body: text, stops: {}, holds };
  let items: PlanItem[] = [];
  const stops: Record<string, number> = {};
  try {
    const j = JSON.parse(last.json);
    const arr = Array.isArray(j) ? j : j.trades ?? j.picks ?? [];
    items = arr
      .filter((x: any) => /^(buy|sell|買|賣|買進|賣出)$/i.test(String(x?.side ?? "buy").trim())) // 「hold／不動」等不是委託，不能被當成買進
      .map((x: any) => ({
        code: String(x.code ?? "").trim().toUpperCase(),
        side: /^(sell|賣|賣出)$/i.test(String(x.side ?? "").trim()) ? "sell" : "buy",
        shares: Math.max(0, Math.round(Number(x.shares))),
        reason: String(x.reason ?? ""),
        stop: Number(x.stop) > 0 ? Number(x.stop) : undefined,
        rank: Number(x.rank ?? x.priority ?? x.順位) > 0 ? Math.round(Number(x.rank ?? x.priority ?? x.順位)) : undefined,
        cond: condList(x.cond ?? x.if ?? x.條件),
        conf: normConf(x.conf ?? x.confidence ?? x.信心),
      }))
      .filter((x: PlanItem) => x.code && x.shares > 0);
    // 買進優先順位：有給 rank 就照 rank 排，沒給的照 JSON 裡的先後（Claude 被要求依優先順序列）；賣出排在前面
    const buys = items.filter((x) => x.side === "buy").map((x, i) => ({ x, i }));
    buys.sort((a, b) => (a.x.rank ?? 1e3 + a.i) - (b.x.rank ?? 1e3 + b.i));
    buys.forEach(({ x }, k) => { x.rank = k + 1; });
    items = [...items.filter((x) => x.side === "sell"), ...buys.map((b) => b.x)];
    // 停損價：每筆買進的 stop，加上檢視時對「不動」持股另外給的 stops
    if (j && typeof j.stops === "object" && !Array.isArray(j.stops))
      for (const [k, v] of Object.entries(j.stops)) if (Number(v) > 0) stops[k.trim().toUpperCase()] = Number(v);
    for (const it of items) if (it.stop) stops[it.code] = it.stop;
    // 不動的持股：Claude 寫的續抱理由與條件 {"holds":{"2412":{"why":"…","cond":["如果…就…"]}}}
    if (j && typeof j.holds === "object" && !Array.isArray(j.holds))
      for (const [k, v] of Object.entries(j.holds as Record<string, any>)) {
        const why = typeof v === "string" ? v : String(v?.why ?? v?.reason ?? "").trim() || undefined;
        const cond = v && typeof v === "object" ? condList(v?.cond ?? v?.if) : [];
        if (why || cond.length) holds[k.trim().toUpperCase()] = { why, cond }; // 被截斷只剩代號的不列
      }
  } catch { /* JSON 壞掉就只顯示文字 */ }
  return { items, body: (text.slice(0, last.start) + text.slice(last.end)).trim(), stops, holds, ...(last.broken ? { broken: last.broken } : {}) };
}

/** 給 Claude 的候選股：只取 App「買入」且成交金額在前一半的高分股，每個產業最多 perSector 檔、全部最多 max 檔，已持有的不重複列（持股那邊已有最新價格）。不夠 minCount 檔時用高分的「觀望」補 */
/** 買進的股票是否不在 App 選股的「買入」清單裡（ETF 只當參考、不評等，不算）；查不到資料也算不在 */
export function isOffList(s: { rating: string; refOnly?: boolean } | undefined): boolean {
  return s ? !s.refOnly && s.rating !== "買入" : true;
}

/** 候選股的成交金額門檻＝全部評分股票當日成交金額的中位數（只留成交金額在前一半的大型股；2 年回測：成交金額大的股票之後 20 日平均多賺約 2.5%、最穩定的因子） */
export const CANDIDATE_LIQUIDITY_PCT = 0.5;
export function liquidityCut(scored: { value?: number }[], pct = CANDIDATE_LIQUIDITY_PCT): number {
  const v = scored.map((x) => x.value).filter((x): x is number => Number.isFinite(x) && x! > 0).sort((a, b) => a - b);
  return v.length ? v[Math.min(v.length - 1, Math.floor(v.length * pct))] : 0;
}

export function pickCandidates<T extends { code: string; sector: string; rating: string; value?: number }>(scored: T[], held: Set<string>, max = 12, perSector = 3, minCount = 6, cut = liquidityCut(scored)): T[] {
  minCount = Math.min(minCount, max);
  // 成交金額沒有資料的（測試或少數情況）不擋；有資料的要達到門檻
  scored = scored.filter((x) => !(Number.isFinite(x.value) && (x.value as number) < cut));
  const out: T[] = [];
  const per = new Map<string, number>();
  const take = (list: T[], limit: number) => {
    for (const x of list) {
      if (out.length >= limit) break;
      if (held.has(x.code) || out.includes(x) || (per.get(x.sector) ?? 0) >= perSector) continue;
      out.push(x); per.set(x.sector, (per.get(x.sector) ?? 0) + 1);
    }
  };
  take(scored.filter((x) => x.rating === "買入"), max);
  if (out.length < minCount) take(scored.filter((x) => x.rating === "觀望"), minCount); // 只補到 minCount 檔
  return out;
}

/** 是不是 App 自己送給 Claude 的提問（貼錯時要擋下來，不能存成 Claude 的回覆） */
export function isOwnPrompt(text: string): boolean {
  const t = text.trim();
  return t.slice(0, 200).includes("我要用新台幣") && /【(候選股|持股)/.test(t);
}

/** 候選股依產業分組（組內分數高到低，組與組依最高分排序），給畫面顯示用 */
export function groupBySector<T extends { sector: string; score: number }>(list: T[]): { sector: string; items: T[] }[] {
  const m = new Map<string, T[]>();
  for (const x of list) m.set(x.sector, [...(m.get(x.sector) ?? []), x]);
  return [...m.entries()]
    .map(([sector, items]) => ({ sector, items: [...items].sort((a, b) => b.score - a.score) }))
    .sort((a, b) => b.items[0].score - a.items[0].score);
}

/** 剪貼簿裡的文字像不像 Claude 對自組 ETF 的回覆：有買賣清單，或明說維持不變；App 自己送出去的提問不算 */
export function looksLikePlanReply(text: string): { ok: boolean; items: number; truncated?: boolean } {
  const t = text.trim();
  if (t.length < 80 || isOwnPrompt(t) || t.slice(0, 80).includes("我要用新台幣")) return { ok: false, items: 0 };
  const p = parsePlan(t), items = p.items.length;
  // 只有停損、續抱（這次不買賣）的 JSON 也算 Claude 的回覆
  const hasJson = Object.keys(p.holds).length > 0 || Object.keys(p.stops).length > 0;
  return { ok: items > 0 || hasJson || (/維持不變/.test(t) && t.length > 150), items, ...(p.broken === "truncated" ? { truncated: true } : {}) };
}

/** 回覆的指紋（長度＋雜湊）：記住上次載入的是哪一份，同一份不會再自動載入一次 */
export function replySig(text: string): string {
  const t = text.trim();
  let h = 5381;
  for (let i = 0; i < t.length; i++) h = ((h << 5) + h + t.charCodeAt(i)) | 0;
  return `${t.length}:${h >>> 0}`;
}
/**
 * 從 Claude App 回到金雷達時，剪貼簿的內容要怎麼處理（使用者 11/14 要求少按一步）：
 * "load"＝完整的 Claude 回覆，直接載入並整理；"ask"＝回覆被截斷，先問要不要載入讀得到的部分；
 * "none"＝不是回覆（例如還是 App 自己的提問）、或和上次載入／略過的是同一份。
 */
export function proClipboardAction(text: string, seenSigs: readonly string[]): { action: "load" | "ask" | "none"; items: number; truncated?: boolean } {
  const r = looksLikePlanReply(text);
  if (!r.ok || seenSigs.includes(replySig(text))) return { action: "none", items: 0 };
  return { action: r.truncated ? "ask" : "load", items: r.items, ...(r.truncated ? { truncated: true } : {}) };
}

/** 依預算檢查：買進總額（含手續費）超過可用現金時，等比例縮小股數 */
export function fitBudget(items: PlanItem[], price: (code: string) => number | undefined, cash: number): PlanItem[] {
  const sells = items.filter((x) => x.side === "sell").reduce((a, x) => a + cashFlow({ side: "sell", shares: x.shares, price: price(x.code) ?? 0, code: x.code }), 0);
  const buys = items.filter((x) => x.side === "buy");
  const need = buys.reduce((a, x) => a + -cashFlow({ side: "buy", shares: x.shares, price: price(x.code) ?? 0 }), 0);
  const avail = cash + sells;
  if (need <= avail || need <= 0) return items;
  const k = avail / need;
  return items.map((x) => (x.side === "buy" ? { ...x, shares: Math.floor(x.shares * k) } : x)).filter((x) => x.shares > 0);
}

// ---------- 免費提醒：離場評等、跌破停損 ----------
export const DEFAULT_STOP = 0.1; // 沒設定停損價時，用平均成本 −10%

/** 這檔的停損價；沒設定就用預設（成本 −10%） */
export function stopOf(p: Pick<Position, "code" | "avgCost">, stops: Record<string, number> = {}): { stop: number; isDefault: boolean } {
  const s = stops[p.code];
  return s > 0 ? { stop: s, isDefault: false } : { stop: Math.round(p.avgCost * (1 - DEFAULT_STOP) * 100) / 100, isDefault: true };
}

// ---------- 移動停損 12%（12/3 使用者：Claude 虛擬、我的實單、剛轉強各組與實單都一樣）----------
// 回測（2025/6～2026/12，進場同剛轉強）：移動停損 10～15% 最好（回撤 −10～−13%，固定 −8% 回撤 −27%），12% 前後半段最一致。
// 做法：停損價＝max（原本的停損價［自己設的、預設成本 −10%、或剛轉強實單的買進價 −8%］，買進後最高價 ×（1 − 12%）），只升不降。
export const TRAIL = 0.12;
export const trailStopPx = (peak: number, pct = TRAIL) => Math.round(peak * (1 - pct) * 100) / 100;

/** 買進日（含）起的最高收盤價，加上現在的即時價（盤中創高就先把停損往上拉） */
export function trailPeak(bars: { date: string; close: number }[], entry: string, live?: number): number | undefined {
  const xs = bars.filter((b) => b.date >= entry && Number.isFinite(b.close) && b.close > 0).map((b) => b.close);
  if (live !== undefined && Number.isFinite(live) && live > 0) xs.push(live);
  return xs.length ? Math.max(...xs) : undefined;
}

/**
 * 依各檔最高價把停損價往上拉（只升不降）：新的移動停損價高於目前停損（stops 裡的，沒有就用 base）才換，並記下依據的最高價。
 * 賣光的持股：清掉被移動停損拉高的停損價（之後重新買進才不會被舊的高停損價誤觸發）。回傳 null＝沒有變動。
 */
export function applyTrail(etf: AiEtf, peaks: Record<string, number | undefined>, base?: (p: Position) => number): Pick<AiEtf, "stops" | "trailed"> | null {
  const stops = { ...etf.stops }, trailed = { ...etf.trailed };
  let changed = false;
  const held = positions(etf.trades).filter((p) => p.shares > 0);
  for (const p of held) {
    const peak = peaks[p.code];
    if (!(peak! > 0)) continue;
    const t = trailStopPx(peak!);
    const cur = Math.max(stops[p.code] ?? 0, base ? base(p) : stopOf(p, stops).stop);
    if (t > cur + 1e-9) { stops[p.code] = t; trailed[p.code] = peak!; changed = true; }
  }
  for (const k of Object.keys(trailed)) if (!held.some((p) => p.code === k)) { delete trailed[k]; delete stops[k]; changed = true; }
  return changed ? { stops, trailed } : null;
}

export interface EtfAlert { code: string; name: string; kind: "stop" | "exit"; price?: number; stop?: number; isDefault?: boolean; avgCost?: number }

/** 目前持股中：跌破停損價、或被 App 評為「離場」的 */
export function etfAlerts(etf: AiEtf, price: (code: string) => number | undefined, rating: (code: string) => string | undefined): EtfAlert[] {
  const out: EtfAlert[] = [];
  for (const p of positions(etf.trades)) {
    if (p.shares <= 0) continue;
    const px = price(p.code);
    const { stop, isDefault } = stopOf(p, etf.stops);
    if (px !== undefined && Number.isFinite(px) && px <= stop) out.push({ code: p.code, name: p.name, kind: "stop", price: px, stop, isDefault, avgCost: p.avgCost });
    if (rating(p.code) === "離場") out.push({ code: p.code, name: p.name, kind: "exit", price: px });
  }
  return out;
}

// ---------- 拍照匯入：庫存截圖和目前自組 ETF 對帳 ----------
export interface PhotoRow { code: string; name: string; side: "buy" | "sell"; shares: number; price: number; suggested: boolean }

/**
 * 把庫存截圖辨識到的「股數、平均成本」和目前的自組 ETF 持股比對，算出要補記的買賣。
 * 多出來的股數記成買進（價格由截圖的平均成本反推，推不出來用現價）；變少的記成賣出（用現價）。
 * 截圖沒出現的持股不自動賣出（截圖可能只拍到一部分）。
 */
export function reconcilePhoto(
  etf: AiEtf,
  photo: { code: string; name: string; shares: number; cost: number }[],
  price: (code: string) => number | undefined,
  suggested: Set<string>,
): PhotoRow[] {
  const cur = new Map(positions(etf.trades).map((p) => [p.code, p]));
  const rows: PhotoRow[] = [];
  for (const h of photo) {
    const code = h.code.trim().toUpperCase();
    const p = cur.get(code);
    const have = p?.shares ?? 0;
    const diff = Math.round(h.shares) - have;
    if (!code || diff === 0) continue;
    const px = price(code);
    let fill = px ?? 0;
    if (diff > 0 && h.cost > 0) {
      // 截圖的平均成本 × 股數 − 已記錄的成本 = 這次買進花的錢
      const spent = h.cost * h.shares - (p ? p.avgCost * have : 0);
      const each = spent / diff;
      if (each > 0 && (!px || Math.abs(each / px - 1) < 0.3)) fill = Math.round(each * 100) / 100;
    }
    rows.push({ code, name: h.name || p?.name || code, side: diff > 0 ? "buy" : "sell", shares: Math.abs(diff), price: fill, suggested: suggested.has(code) || have > 0 });
  }
  return rows;
}

// ---------- 付費 API 與 Claude App（Pro）兩份建議的比較 ----------
export interface PlanCompare { code: string; api?: PlanItem; pro?: PlanItem; same: boolean }

/** 依代號並排兩份建議；方向與股數都一樣（股數差 10% 以內）才算相同 */
export function comparePlans(api: PlanItem[], pro: PlanItem[]): PlanCompare[] {
  const codes = [...new Set([...api.map((x) => x.code), ...pro.map((x) => x.code)])];
  return codes.map((code) => {
    const a = api.find((x) => x.code === code), b = pro.find((x) => x.code === code);
    const same = !!a && !!b && a.side === b.side && Math.abs(a.shares - b.shares) <= Math.max(a.shares, b.shares) * 0.1;
    return { code, api: a, pro: b, same };
  });
}

// ---------- 我的實單：每天自動的持股規則檢查（免費，不呼叫 Claude） ----------
export type HoldVerdict = "出場" | "減碼" | "續抱" | "可加碼";
export interface HoldCheck {
  code: string; name: string; shares: number; avgCost: number; price?: number;
  pnl?: number; weight?: number; stop: number; verdict: HoldVerdict; reasons: string[];
}
/** 評分資料（只用到這幾個欄位） */
export interface HoldScore { rating?: string; score?: number; ret1w?: number; ret1m?: number; foreignStreak?: number; foreign5?: number; refOnly?: boolean }

const VERDICT_ORDER: Record<HoldVerdict, number> = { 出場: 0, 減碼: 1, 可加碼: 2, 續抱: 3 };

/**
 * 規則：
 * - 出場：收盤（或即時價）跌破停損價，或 App 評為「離場」
 * - 減碼：外資連賣 3 天以上且近 1 週下跌、虧損超過 8%（接近預設 10% 停損）、近 1 月跌超過 10%、單一持股超過淨值 30%
 * - 可加碼：App 評為「買入」、分數 70 以上、目前賺錢、近 1 週漲幅還沒超過 15%
 * - 其餘續抱
 * 依嚴重程度排序（出場、減碼、可加碼、續抱）。
 */
export function dailyHoldingCheck(
  etf: AiEtf,
  price: (code: string) => number | undefined,
  score: (code: string) => HoldScore | undefined,
): HoldCheck[] {
  const v = valuate(etf, price);
  const out: HoldCheck[] = [];
  for (const p of positions(etf.trades)) {
    if (p.shares <= 0) continue;
    const px = price(p.code);
    const has = px !== undefined && Number.isFinite(px);
    const { stop } = stopOf(p, etf.stops);
    const s = score(p.code);
    const pnl = has && p.avgCost > 0 ? px! / p.avgCost - 1 : undefined;
    const weight = has && v.nav > 0 ? (px! * p.shares) / v.nav : undefined;
    const pct = (x: number) => `${x > 0 ? "+" : ""}${(x * 100).toFixed(1)}%`;
    const out1: string[] = [], warn: string[] = [], good: string[] = [];
    if (has && px! <= stop) out1.push(`價格 ${px} 跌破停損 ${stop}`);
    if (s?.rating === "離場") out1.push("App 評為「離場」（動能或籌碼轉弱）");
    if ((s?.foreignStreak ?? 0) <= -3 && (s?.ret1w ?? 0) < 0) warn.push(`外資連賣 ${-(s!.foreignStreak!)} 天、近 1 週 ${pct(s!.ret1w!)}`);
    if (pnl !== undefined && pnl <= -0.08 && !(has && px! <= stop)) warn.push(`虧損 ${pct(pnl)}，接近停損`);
    if ((s?.ret1m ?? 0) <= -0.1) warn.push(`近 1 月 ${pct(s!.ret1m!)}`);
    if (weight !== undefined && weight > 0.3) warn.push(`佔淨值 ${(weight * 100).toFixed(0)}%，太集中`);
    if (s?.rating === "買入" && (s.score ?? 0) >= 70 && (pnl ?? -1) > 0 && (s.ret1w ?? 1) < 0.15) good.push(`App 評為「買入」（${s.score} 分）、目前獲利 ${pct(pnl!)}、近 1 週還沒過熱`);
    const verdict: HoldVerdict = out1.length ? "出場" : warn.length ? "減碼" : good.length ? "可加碼" : "續抱";
    const reasons = out1.length ? [...out1, ...warn] : warn.length ? warn : good.length ? good : [s?.rating ? `App 評為「${s.rating}」${s.score !== undefined ? `（${s.score} 分）` : ""}，沒有觸發出場或減碼條件` : "沒有評分資料，只檢查停損"];
    out.push({ code: p.code, name: p.name, shares: p.shares, avgCost: p.avgCost, price: has ? px : undefined, pnl, weight, stop, verdict, reasons });
  }
  return out.sort((a, b) => VERDICT_ORDER[a.verdict] - VERDICT_ORDER[b.verdict] || (b.weight ?? 0) - (a.weight ?? 0));
}

// ---------- 今日下單清單的「條件」：規則自動算的「如果…就…」 ----------
const px2 = (x: number) => (x >= 100 ? Math.round(x * 2) / 2 : x >= 10 ? Math.round(x * 20) / 20 : Math.round(x * 100) / 100);
const n = (x: number) => px2(x).toLocaleString("zh-TW", { maximumFractionDigits: 2 });

/** 買進：限價不追、停損、漲多後停損上移保本 */
export function buyConds(ref: number, stop?: number): string[] {
  const out = [`開盤高於 ${n(ref * 1.015)}（+1.5%）→ 不追，今天不買`];
  if (stop) out.push(`成交後收盤跌破 ${n(stop)} → 隔天開盤停損賣出`);
  out.push(`漲到 ${n(ref * 1.1)} 以上 → 停損價調高到買進價 ${n(ref)}：之後跌回這裡就賣，至少不虧`);
  return out;
}

/** 賣出：規則觸發的出場直接賣；Claude 建議的賣出遇到開盤急跌先不殺低；有剩下的寫續抱與停損 */
export function sellConds(o: { ref?: number; byRule: boolean; stopHit: boolean; held?: number; shares: number; stop?: number }): string[] {
  const out: string[] = [];
  if (o.stopHit) out.push("已跌破停損：開盤直接賣出，不等反彈");
  else if (o.ref && !o.byRule) {
    out.push(`開盤漲到 ${n(o.ref * 1.015)} 以上 → 照賣，等於賣在相對高點`);
    out.push(`開盤跌到 ${n(o.ref * 0.98)} 以下（−2%）→ 先不賣，收盤再看，不殺低`);
  } else if (o.ref) out.push(`規則減碼：開盤照賣；之後收盤站回 ${n(o.ref * 1.05)} 以上可考慮買回`);
  const left = (o.held ?? 0) - o.shares;
  if (left > 0) out.push(`剩下 ${left.toLocaleString()} 股續抱${o.stop ? `，停損 ${n(o.stop)}` : ""}`);
  else if (o.held !== undefined) out.push("全部賣出");
  return out;
}

/** 不動（續抱）：跌破停損賣出、接近停損或外資連賣減碼、漲多停損上移 */
export function holdConds(o: { price?: number; avgCost: number; stop: number; verdict: string }): string[] {
  const out = [`收盤跌破 ${n(o.stop)} → 隔天開盤全部賣出`];
  if (o.verdict === "可加碼" && o.price) out.push(`想加碼：限價不高於 ${n(o.price * 1.015)}，加碼後停損一樣 ${n(o.stop)}`);
  else out.push(`外資連賣 3 天且近 1 週下跌，或虧損達 8%（${n(o.avgCost * 0.92)}）→ 減碼一半`);
  if (o.price) {
    const up = o.price * 1.1, ns = Math.max(o.stop, o.price);
    if (ns > o.stop * 1.005) out.push(`漲到 ${n(up)} 以上 → 停損價從 ${n(o.stop)} 調高到 ${n(ns)}（現在的價格）：之後跌回這裡就賣，${ns >= o.avgCost ? "鎖住獲利" : "少虧一點"}`);
  }
  return out;
}

// ---------- 多份回覆比對（11/12 使用者：同樣的問題問 2～3 次，只執行重複出現的；信心低的先不做） ----------
export interface Agreed {
  n: number; // 同一個資料日有幾份回覆
  go: PlanItem[]; // 至少 2 份都有（同代號、同方向）且信心不是「低」：列入下單
  once: (PlanItem & { count: number })[]; // 只出現 1 次：等再問一次確認
  low: PlanItem[]; // 信心低：先不做
}
const CONF_RANK: Record<Conf, number> = { 低: 0, 中: 1, 高: 2 };
/**
 * plans：同一個資料日的每一份回覆（付費版、Claude App 貼回的都算）；base：要照著下單的那一份（決定順位、理由、停損）。
 * 同代號、同方向算同一筆；股數取各份裡最少的（保守）；信心取最低的。只有 1 份回覆時全部先不執行。
 */
export function agreePlans(plans: PlanItem[][], base: PlanItem[], opts: { single?: boolean } = {}): Agreed {
  // single：付費版維持原本「問一次就照做」（11/12 使用者），不要求重複出現，只排除信心低的
  if (opts.single) return { n: 1, go: base.filter((x) => x.conf !== "低"), once: [], low: base.filter((x) => x.conf === "低") };
  const n = plans.length;
  const key = (x: PlanItem) => `${x.side}:${x.code}`;
  const all = new Map<string, PlanItem[]>();
  for (const p of plans) for (const x of p) all.set(key(x), [...(all.get(key(x)) ?? []), x]);
  const counted = (k: string) => new Set(plans.filter((p) => p.some((x) => key(x) === k))).size;
  const order = [...base.map(key), ...[...all.keys()].filter((k) => !base.some((x) => key(x) === k))];
  const out: Agreed = { n, go: [], once: [], low: [] };
  for (const k of [...new Set(order)]) {
    const occ = all.get(k) ?? [];
    const rep = base.find((x) => key(x) === k) ?? occ[0];
    if (!rep) continue;
    const confs = occ.map((x) => x.conf).filter(Boolean) as Conf[];
    const conf = confs.length ? confs.reduce((a, b) => (CONF_RANK[b] < CONF_RANK[a] ? b : a)) : rep.conf;
    const item: PlanItem = { ...rep, shares: Math.min(...occ.map((x) => x.shares)), conf };
    const c = counted(k);
    if (conf === "低") out.low.push(item);
    else if (n >= 2 && c >= 2) out.go.push(item);
    else out.once.push({ ...item, count: c });
  }
  return out;
}

// ---------- 選股清單的逐檔文字評語（12/8 使用者）：研究對話看完新聞後回覆，最後附一個 json 區塊，使用者貼回 App 存本機 ----------
export interface ModelNote { stance: "buy" | "watch" | "sell"; text: string; date: string }
export function parseModelNotes(text: string): { date: string; notes: Record<string, ModelNote> } | null {
  const cands: string[] = [];
  for (const m of text.matchAll(/```(?:json)?\s*([\s\S]*?)```/g)) cands.push(m[1]);
  for (let i = text.indexOf("{"); i >= 0 && i < text.length; i = text.indexOf("{", i + 1)) {
    const e = matchEnd(text, i);
    if (e > 0) { cands.push(text.slice(i, e)); i = e - 1; }
  }
  for (const c of cands) {
    let j: any;
    try { j = JSON.parse(c); } catch { continue; }
    if (!j || typeof j !== "object" || typeof j.notes !== "object" || !j.notes) continue;
    const date = typeof j.date === "string" && /^\d{8}$/.test(j.date) ? j.date : "";
    if (!date) continue;
    const notes: Record<string, ModelNote> = {};
    for (const [code, v] of Object.entries<any>(j.notes)) {
      if (!/^[0-9A-Za-z]{4,8}$/.test(code) || !v || !["buy", "watch", "sell"].includes(v.stance) || typeof v.text !== "string" || !v.text.trim()) continue;
      notes[code] = { stance: v.stance, text: v.text.trim().slice(0, 400), date };
    }
    if (Object.keys(notes).length) return { date, notes };
  }
  return null;
}

// ---------- 換股門檻 10 分（12/8 使用者：只限「我的實單」；模型端試驗 37 回測 7/7 起點通過，年化 7.5%→11.4%、回撤 −46%→−39%）----------
// 原持股要被換掉、換成新股時，新股分數必須比原持股高 SWAP_GATE 分以上；否則這筆換股不執行（原持股續留、新股不買）。
// 做法照回測：原持股若不在新名單，逐一拿「分數最低的新進股」跟它比。收盤跌破停損價的原持股照賣，不受限制；查不到分數的不擋。
export const SWAP_GATE = 10;
export interface SwapBlock { sell: string; buy: string; diff: number }
export function applySwapGate(go: PlanItem[], held: Set<string>, scoreOf: (code: string) => number | undefined, stopped: (code: string) => boolean, min = SWAP_GATE): { go: PlanItem[]; blocked: SwapBlock[] } {
  const sells = go.filter((x) => x.side === "sell" && held.has(x.code) && !stopped(x.code) && scoreOf(x.code) !== undefined)
    .sort((a, b) => scoreOf(b.code)! - scoreOf(a.code)!);
  let pool = go.filter((x) => x.side === "buy" && !held.has(x.code) && scoreOf(x.code) !== undefined).sort((a, b) => scoreOf(a.code)! - scoreOf(b.code)!);
  const blocked: SwapBlock[] = [];
  for (const sl of sells) {
    const nb = pool[0];
    if (!nb) break;
    pool = pool.slice(1);
    const diff = Math.round((scoreOf(nb.code)! - scoreOf(sl.code)!) * 10) / 10;
    if (diff < min) blocked.push({ sell: sl.code, buy: nb.code, diff });
  }
  const drop = new Set(blocked.flatMap((b) => [`sell:${b.sell}`, `buy:${b.buy}`]));
  return { go: go.filter((x) => !drop.has(`${x.side}:${x.code}`)), blocked };
}

// ---------- 達標離場（11/13 使用者：App 評等旁加燈號，紅燈；條件選「獲利達標＋轉弱才亮」） ----------
export const TAKE_PROFIT = 0.1; // 累計報酬 ≥ +10%（我的實單的燈號與通知）
/** 雙引擎實單的「達標離場」通知門檻（1/1 使用者選 +30%）：2025/5～2026/12 回測三個起算日平均，+10% 先賣年化 +46.1%、+30% 先賣 +49.6%、不先賣 +53.8%，最大跌幅都約 27% */
export const TAKE_PROFIT_DUAL = 0.3;
/**
 * closes：最近的日收盤（舊→新，最後一根可能是今天）；price：現價（盤中即時或收盤）。
 * 5 日線＝最近 4 個交易日收盤＋現價（今天已有日 K 時用今天以前的 4 根）；現價跌破 5 日線就算「轉弱」。
 */
export function takeProfitSignal(avgCost: number, price: number | undefined, closes: { date: string; close: number }[], today: string, minGain = TAKE_PROFIT): { hit: boolean; gain: number; ma5?: number } {
  if (!(avgCost > 0) || price === undefined || !Number.isFinite(price)) return { hit: false, gain: NaN };
  const gain = price / avgCost - 1;
  const past = closes.filter((b) => b.date < today && Number.isFinite(b.close)).slice(-4).map((b) => b.close);
  if (past.length < 4) return { hit: false, gain };
  const ma5 = (past.reduce((a, b) => a + b, 0) + price) / 5;
  return { hit: gain >= minGain && price < ma5, gain, ma5 };
}
