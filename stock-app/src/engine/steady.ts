// 穩健選股回測（研究用，不影響 App 的評分）：使用者要「每天慢慢漲、跌的時候跌得少」。
// 規則參考公開案例：平滑趨勢動能（Clenow：回歸斜率 × R²）、低波動、大盤濾網（Faber）、依波動決定部位、停損。
// 用和每日回測同一份 2 年資料，逐日模擬整個組合（含手續費、證交稅、隔一天才成交），和現行「買入」清單、0050 比較。
import { buildTwInputs } from "../data/twLoader";
import { isCommonStock, isEtf, type Company } from "../data/tw";
import { addDays } from "../lib/dates";
import type { BtDay } from "./backtest";
import { scoreStocks } from "./score";
import { adjustedSeries, indicators, type Indicators } from "./turning";
import { liquidityCut, pickCandidates } from "./aiEtf";
import { withDefFill } from "./defensive";
import { revFactors, type RevTable } from "./revHist";

/**
 * 「我的實單」的選股規則（使用者 11/03 要求和其他組比較）：和 App「請 Claude 建議」用同一份候選清單，
 * 也就是 App 評為「買入」的個股、依分數排序、每個產業最多 3 檔、最多 12 檔、只留成交金額達門檻的大型股；
 * Claude 會從裡面挑 4～8 檔、單檔 ≤ 25%、留 3～5% 現金、每檔設停損。Claude 怎麼挑沒辦法回測，
 * 這裡用固定規則代替：取分數最高的 8 檔平均分配（留 4% 現金）、跌破成本 10% 停損、每 5 個交易日重新選。
 */
export const REAL = { pick: 8, candidates: 12, perSector: 3, cashKeep: 0.04, maxWeight: 0.25, stop: 0.1, every: 5 } as const;
/** 實單規則＋續抱（使用者 11/30 看完回測新增）：每週換股時，原本要換掉的持股若「現價高於成本、收盤在 60 日線之上」就留著；之後收盤跌破 60 日線才賣（跌破成本 10% 照樣停損） */
export const REAL_KEEP = { ma: 60 } as const;

/** 第 j 天（Ctx 索引，舊到新）收盤後，選股頁那份個股評分；資料不夠回傳 undefined */
export function scoredAt(days: BtDay[], companies: Company[], c: Ctx, j: number) {
  const N = c.N, i = N - 1 - j; // days 是新到舊
  const dateIdx = new Map(days.map((d, k) => [d.date, k]));
  const onOrBefore = (ymd: string) => { for (let k = 0; k < 10; k++) { const x = dateIdx.get(addDays(ymd, -k)); if (x !== undefined) return x; } return undefined; };
  const s = days[i]?.date;
  if (!s) return undefined;
  const m1 = onOrBefore(addDays(s, -28)), m3 = onOrBefore(addDays(s, -88));
  if (i + 5 >= N || m1 === undefined || m3 === undefined) return undefined;
  const inputs = buildTwInputs({
    latest: days[i].quotes, week: days[i + 5].quotes, month: days[m1].quotes, quarter: days[m3].quotes,
    flows: days.slice(i, i + 10).map((d) => d.flows), companies, tpexCodes: days[i].tpexCodes,
  });
  return scoreStocks(inputs.filter((x) => !isEtf(x.code))).scored;
}
/** 第 j 天（Ctx 索引，舊到新）收盤後，照實單規則算出的目標權重 */
export function realTargets(days: BtDay[], companies: Company[], c: Ctx, j: number, defFill = false): Map<string, number> {
  const scored = scoredAt(days, companies, c, j);
  if (!scored) return new Map();
  const cands = pickCandidates(defFill ? withDefFill(scored, liquidityCut(scored)) : scored, new Set(), REAL.candidates, REAL.perSector, 6, liquidityCut(scored))
    .sort((a, b) => b.score - a.score).slice(0, REAL.pick);
  if (!cands.length) return new Map();
  const w = Math.min(REAL.maxWeight, (1 - REAL.cashKeep) / cands.length);
  return new Map(cands.map((x) => [x.code, w]));
}

/** 第 j 天（Ctx 索引，舊到新）選股頁評為「買入」的個股代號（和 realTargets、四因子同一份評分，ETF 不算） */
export function buyCodesAt(days: BtDay[], companies: Company[], c: Ctx, j: number): Set<string> {
  const N = c.N, i = N - 1 - j; // days 是新到舊
  const dateIdx = new Map(days.map((d, k) => [d.date, k]));
  const onOrBefore = (ymd: string) => { for (let k = 0; k < 10; k++) { const x = dateIdx.get(addDays(ymd, -k)); if (x !== undefined) return x; } return undefined; };
  const s = days[i]?.date;
  if (!s) return new Set();
  const m1 = onOrBefore(addDays(s, -28)), m3 = onOrBefore(addDays(s, -88));
  if (i + 5 >= N || m1 === undefined || m3 === undefined) return new Set();
  const inputs = buildTwInputs({
    latest: days[i].quotes, week: days[i + 5].quotes, month: days[m1].quotes, quarter: days[m3].quotes,
    flows: days.slice(i, i + 10).map((d) => d.flows), companies, tpexCodes: days[i].tpexCodes,
  });
  return new Set(scoreStocks(inputs.filter((x) => !isEtf(x.code))).scored.filter((x) => x.rating === "買入").map((x) => x.code));
}

/** 規則參數（改這裡就等於換一套規則，結果要重新看） */
export const STEADY = {
  lookback: 90, // 趨勢回歸的天數
  top: 10, // 持有檔數上限
  maxPerSector: 2, // 單一產業最多幾檔（10 檔 ≈ 20%）
  maxWeight: 0.12, // 單檔上限
  minValue: 3e8, // 當日成交金額下限（元）
  jumpDay: 0.07, // 近 5 日有單日漲超過這個就排除（不追急漲）
  w1Max: 0.1, // 近 1 週漲幅上限
  rebalanceEvery: 5, // 每 5 個交易日（約每週）換股一次
  stopAtr: 2.5, // 從買進後最高點回落超過「2.5 × 平均日波動」就停損
  regimeExposure: 0.5, // 0050 跌破 60 日線時，持股降到 5 成
  // 方案 A（低波動為主、趨勢為輔）
  lowVolHalf: 0.5, // 只看波動最低的這個比例
  trendCap: 1, // 年化趨勢超過 100% 視為暴漲股，排除
  // 方案 C（0050 為核心）
  coreWeight: 0.7, // 0050 占 7 成，其餘給選股
  // 全個股（不限檔數、每天局部修正）：沿用方案 A 的條件，但所有通過的都持有
  wideR2: 0.6, // 新買進要求走勢夠像直線（R² ≥ 0.6）
  wideHoldVol: 0.67, // 已持有的，波動排名放寬到前 2/3 才賣（避免在邊界來回買賣）
  wideTrendHold: 1.5, // 已持有的，年化趨勢放寬到 150% 才賣
  wideMaxSector: 0.25, // 單一產業合計不超過淨值 25%
  wideMinCap: 0.05, // 單檔上限至少 5%（檔數少時放寬到 1.5/檔數）
  wideBand: 0.005, // 與目標差距小於淨值 0.5% 就不動，只做局部修正
} as const;

/**
 * 攻守輪動（Claude 自訂規則 R1，使用者 10/23 授權「你決定規則」）：
 * 進攻（0050 站上 60 日線）：0050 七成＋方案 A 三成；防守（0050 跌破 60 日線）：0050 四成＋方案 A 四成，其餘現金。
 * 理由：方案 A 挑的是波動小、已站上 60 日線的股票，大盤轉弱時比 0050 抗跌，所以轉弱時把一部分從 0050 換到 A，
 * 並保留 2 成現金；為了不在 60 日線附近來回切換，加 ±2% 緩衝區（要跌破 98% 才轉防守、站回 102% 才轉進攻）。
 */
export const REGIME = { onCore: 0.7, onSat: 0.3, offCore: 0.4, offSat: 0.4, band: 0.02 } as const;

/**
 * 權值強化（Claude 設計，使用者 10/23 指定：不放 0050、要往贏 0050 的方向、和之前的組合不要太像）：
 * 0050 會贏是因為「依市值配置、大的買最多」，所以核心照市值買市值最大的 50 檔個股（自己組，不買 0050），
 * 再依四個因子調整權重（永遠滿倉，不留現金）：
 * 1. 趨勢：站上且上彎 60 日線 ×1；站上但 60 日線下彎 ×0.7；跌破 60 日線 ×0.3；60、120 日線都跌破 ×0。
 *    減掉的權重轉給其他權值股。第一版（Q2）把減掉的留現金，2 年回測年化少 2 成多、回檔沒變小，所以改成轉給其他股票。
 * 2. 外資：近 20 日外資買超佔成交量，前 1/3 ×1.3、後 1/3 ×0.8（2 年因子分析中微弱正向）。
 * 3. 投信：近 20 日投信買超佔成交量最高的 1/10 ×0.8（因子分析中穩定反向）。
 * 4. 走勢品質：近 90 日「年化趨勢 × R²」前 1/3 ×1.2。
 * 單檔上限 6 成（台積電權重和 0050 差不多，才有機會跟上），每 5 個交易日調整，差距小於淨值 0.5% 不動。
 */
export const LEAD = {
  universe: 50, minValue: 3e8, flowDays: 20,
  slowTrend: 0.7, below60: 0.3, // 趨勢打折
  flowUp: 1.3, flowDown: 0.8, trustCut: 0.8, trustTop: 0.1, qualityUp: 1.2,
  minExposure: 0.5, maxWeight: 0.6, band: 0.005,
} as const;

const FEE = 0.001425, TAX = 0.003, TAX_ETF = 0.001;
const BENCH = "0050";

export interface StrategyStats {
  key: string; label: string;
  days: number; total: number; cagr: number; vol: number; sharpe: number; maxDd: number;
  upDays: number; upWeeks: number; worstDay: number; bestDay: number;
  avgHold: number; exposure: number; turnover: number; // turnover：一年換手幾倍（單邊）
  monthsBeat: number; months: number; // 每月報酬贏過 0050 的月數
  first: { cagr: number; maxDd: number }; second: { cagr: number; maxDd: number }; // 前、後半段
  equity: { date: string; v: number }[]; // 每週取樣的淨值（起點 1）
}
export interface SteadyPick { code: string; name: string; sector: string; score: number; slope: number; r2: number; vol: number; weight: number }
export interface SteadyResult {
  version: 1; generatedAt: number; from: string; to: string; days: number;
  params: typeof STEADY;
  strategies: StrategyStats[];
  latest: { date: string; regimeOk: boolean; picks: SteadyPick[] };
}

type Series = { start: number; adj: number[] };
export interface Ctx {
  N: number; dates: string[]; // 舊到新
  series: Map<string, Series>;
  rows: Map<string, [string, string, number, number, number, number]>[]; // 舊到新：代號 → 當日行情
  sector: Map<string, string>;
  capital: Map<string, number>; // 實收資本額（元）
  flows: Map<string, [string, number, number, number]>[]; // 舊到新：代號 → [代號, 外資, 投信, 自營]（股）
  rev?: RevTable; // 歷史月營收（雙引擎的成長組用；沒有就不選成長股）
}

const px = (s: Series | undefined, j: number) => (s && j >= s.start && j - s.start < s.adj.length ? s.adj[j - s.start] : NaN);
const ret = (s: Series | undefined, j: number) => { const a = px(s, j), b = px(s, j - 1); return a > 0 && b > 0 ? a / b - 1 : NaN; };
function ma(s: Series | undefined, j: number, n: number) {
  let t = 0;
  for (let k = j - n + 1; k <= j; k++) { const p = px(s, k); if (!(p > 0)) return NaN; t += p; }
  return t / n;
}
function rets(s: Series | undefined, j: number, n: number) {
  const out: number[] = [];
  for (let k = j - n + 1; k <= j; k++) { const r = ret(s, k); if (!Number.isFinite(r)) return null; out.push(r); }
  return out;
}
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
const std = (xs: number[]) => { const m = mean(xs); return xs.length > 1 ? Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / (xs.length - 1)) : NaN; };

/** 對近 n 天的 ln(價格) 做直線回歸：斜率（每天）與 R²（走勢多像一條直線，0～1） */
export function trendFit(prices: number[]): { slope: number; r2: number } {
  const n = prices.length;
  if (n < 10 || prices.some((p) => !(p > 0))) return { slope: NaN, r2: NaN };
  const y = prices.map(Math.log), xm = (n - 1) / 2, ym = mean(y);
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) { sxy += (i - xm) * (y[i] - ym); sxx += (i - xm) ** 2; syy += (y[i] - ym) ** 2; }
  const slope = sxy / sxx;
  return { slope, r2: syy > 0 ? (sxy * sxy) / (sxx * syy) : 0 };
}

/** 穩健分數：年化趨勢 × R²（漲得快但亂跳的會被扣分）；不符合條件回傳 undefined */
function steadyCandidate(c: Ctx, code: string, j: number): Omit<SteadyPick, "weight"> | undefined {
  const row = c.rows[j].get(code);
  if (!row || !isCommonStock(code) || !(row[4] >= STEADY.minValue)) return undefined;
  const s = c.series.get(code);
  const p = px(s, j);
  const m60 = ma(s, j, 60), m60b = ma(s, j - 20, 60);
  if (!(p > m60) || !(m60 > m60b)) return undefined; // 上升趨勢中
  const r5 = rets(s, j, 5);
  if (!r5 || Math.max(...r5) > STEADY.jumpDay) return undefined; // 近 5 日沒有急漲
  if (!(p / px(s, j - 5) - 1 < STEADY.w1Max)) return undefined;
  // 不用 RSI 擋過熱：走勢越平滑 RSI 越高（一路小漲的 RSI 接近 100），會把最想要的股票排除；過熱改由「近 1 週漲幅」與「單日急漲」把關
  const prices: number[] = [];
  for (let k = j - STEADY.lookback + 1; k <= j; k++) prices.push(px(s, k));
  const { slope, r2 } = trendFit(prices);
  const r60 = rets(s, j, 60);
  if (!Number.isFinite(slope) || slope <= 0 || !r60) return undefined;
  const annual = Math.exp(slope * 250) - 1;
  return { code, name: row[1], sector: c.sector.get(code) ?? "其他", score: annual * r2, slope: annual, r2, vol: std(r60) };
}

/** 依波動反比配置（波動大的少買），單檔上限 maxWeight，超出的部分分給其他檔；總和 ≤ 1 */
export function inverseVolWeights(vols: number[], maxW: number): number[] {
  const n = vols.length;
  if (!n) return [];
  const inv = vols.map((v) => (v > 0 ? 1 / v : 0));
  const w = new Array(n).fill(0), capped = new Array(n).fill(false);
  let left = 1;
  for (let it = 0; it < n; it++) {
    const free = inv.reduce((a, x, i) => a + (capped[i] ? 0 : x), 0);
    if (free <= 0) break;
    let changed = false;
    for (let i = 0; i < n; i++) if (!capped[i]) w[i] = (left * inv[i]) / free;
    for (let i = 0; i < n; i++) if (!capped[i] && w[i] > maxW) { w[i] = maxW; capped[i] = true; changed = true; }
    if (!changed) break;
    left = 1 - w.reduce((a, x, i) => a + (capped[i] ? x : 0), 0);
  }
  return w;
}


export function buildCtx(days: BtDay[], companies: Company[], rev?: RevTable): Ctx {
  const old = [...days].reverse();
  return {
    N: days.length, dates: old.map((d) => d.date), series: adjustedSeries(days),
    rows: old.map((d) => new Map(d.quotes.map((r) => [r[0], r]))),
    sector: new Map(companies.map((x) => [x.code, x.industry || "其他"])),
    capital: new Map(companies.filter((x) => (x.capital ?? 0) > 0).map((x) => [x.code, x.capital!])),
    flows: old.map((d) => new Map((d.flows ?? []).map((r) => [r[0], r]))),
    rev,
  };
}

/**
 * 方案 A（低波動為主、趨勢為輔）：波動最低的一半裡，站上且上彎 60 日線、年化趨勢 0～100% 的，
 * 依「趨勢 × R²」排序取前 10 檔（每產業最多 2 檔），依波動配置（單檔上限 12%）。回傳代號 → 權重（合計 ≤ 1）。
 */
/** foreignOk：雙引擎＋（11/15）多一個條件：外資近 60 日買賣超佔成交量 ≥ 0（外資沒有在倒貨） */
export function aPicks(c: Ctx, j: number, opts: { foreignOk?: boolean; allow?: ReadonlySet<string> } = {}): Map<string, number> {
  const vol60 = (code: string) => { const r60 = rets(c.series.get(code), j, 60); return r60 ? std(r60) : NaN; };
  const pool: { code: string; vol: number }[] = [];
  for (const [code, row] of c.rows[j]) {
    if (!isCommonStock(code) || !(row[4] >= STEADY.minValue)) continue;
    if (opts.allow && !opts.allow.has(code)) continue; // 11/17：候選限定在名單內（雙引擎＋用當天選股頁「買入」），在取「波動最低的一半」之前就限定
    const v = vol60(code);
    if (Number.isFinite(v)) pool.push({ code, vol: v });
  }
  pool.sort((a, b) => a.vol - b.vol);
  const cands: { code: string; vol: number; sector: string; score: number }[] = [];
  for (const { code, vol } of pool.slice(0, Math.ceil(pool.length * STEADY.lowVolHalf))) {
    const s = c.series.get(code), p = px(s, j);
    const m60 = ma(s, j, 60), m60b = ma(s, j - 20, 60);
    if (!(p > m60) || !(m60 > m60b)) continue;
    const prices: number[] = [];
    for (let k = j - STEADY.lookback + 1; k <= j; k++) prices.push(px(s, k));
    const { slope, r2 } = trendFit(prices);
    const annual = Math.exp(slope * 250) - 1;
    if (!(annual > 0) || annual > STEADY.trendCap) continue;
    if (opts.foreignOk && !(foreign60(c, code, j) >= 0)) continue;
    cands.push({ code, vol, sector: c.sector.get(code) ?? "其他", score: annual * r2 });
  }
  cands.sort((a, b) => b.score - a.score || a.vol - b.vol);
  const per = new Map<string, number>(), chosen: typeof cands = [];
  for (const x of cands) {
    if (chosen.length >= STEADY.top) break;
    if ((per.get(x.sector) ?? 0) >= STEADY.maxPerSector) continue;
    per.set(x.sector, (per.get(x.sector) ?? 0) + 1); chosen.push(x);
  }
  const w = inverseVolWeights(chosen.map((x) => x.vol), STEADY.maxWeight);
  return new Map(chosen.map((x, i) => [x.code, w[i]]));
}


/**
 * 全個股（使用者 10/23 指定：不限檔數、只要是好的都參考、每天修正，檔數多所以局部修正或不動）：
 * 條件同方案 A（波動最小的一半、站上且上彎 60 日線、年化趨勢 0～100%），再加走勢要夠像直線（R² ≥ 0.6），
 * 通過的全部持有，依波動反比配置，單一產業合計 ≤ 25%。已持有的用較寬的條件（賣出門檻比買進門檻鬆），
 * 避免每天在邊界來回買賣。回傳代號 → 目標權重（合計 ≤ 1，其餘現金）。
 */
export function wideTargets(c: Ctx, j: number, held: ReadonlySet<string>): Map<string, number> {
  const pool: { code: string; vol: number }[] = [];
  for (const [code, row] of c.rows[j]) {
    if (!isCommonStock(code) || !(row[4] >= STEADY.minValue)) continue;
    const r60 = rets(c.series.get(code), j, 60);
    if (r60) { const v = std(r60); if (Number.isFinite(v)) pool.push({ code, vol: v }); }
  }
  pool.sort((a, b) => a.vol - b.vol);
  const enterN = Math.ceil(pool.length * STEADY.lowVolHalf), holdN = Math.ceil(pool.length * STEADY.wideHoldVol);
  const chosen: { code: string; vol: number; sector: string }[] = [];
  pool.forEach((x, i) => {
    const isHeld = held.has(x.code);
    if (i >= (isHeld ? holdN : enterN)) return;
    const s = c.series.get(x.code), p = px(s, j), m60 = ma(s, j, 60);
    if (!(p > m60)) return;
    if (!isHeld && !(m60 > ma(s, j - 20, 60))) return;
    const prices: number[] = [];
    for (let k = j - STEADY.lookback + 1; k <= j; k++) prices.push(px(s, k));
    const { slope, r2 } = trendFit(prices);
    const annual = Math.exp(slope * 250) - 1;
    if (!(annual > 0) || annual > (isHeld ? STEADY.wideTrendHold : STEADY.trendCap)) return;
    if (!isHeld && !(r2 >= STEADY.wideR2)) return;
    chosen.push({ code: x.code, vol: x.vol, sector: c.sector.get(x.code) ?? "其他" });
  });
  if (!chosen.length) return new Map();
  const w = inverseVolWeights(chosen.map((x) => x.vol), Math.max(STEADY.wideMinCap, 1.5 / chosen.length));
  const bySector = new Map<string, number>();
  chosen.forEach((x, i) => bySector.set(x.sector, (bySector.get(x.sector) ?? 0) + w[i]));
  return new Map(chosen.map((x, i) => {
    const tot = bySector.get(x.sector) ?? 0;
    return [x.code, tot > STEADY.wideMaxSector ? w[i] * (STEADY.wideMaxSector / tot) : w[i]];
  }));
}


/**
 * 「雙引擎」（使用者 11/14 同意上線觀察）：一半「成長組」＋一半「低波動組」（方案 A）。
 * 研究（2025/6～2026/11，本機用同一份回測資料）發現兩種風格輪流有效：前段（～2026/4）營收成長股大漲、低波動股落後，
 * 後段相反；單獨用任何一種，總有一段大輸 0050，各放一半則兩段的報酬與回檔都贏 0050。
 * ⚠️ 這個「各半」的組合是看完全部資料後才組出來的（成長組單獨在驗證期是失敗的），回測數字偏樂觀，要靠上線後的實際觀察。
 * 成長組：20 日平均成交金額 ≥ 5 億的普通股，依「近 3 個月營收年增率、月營收創近 12 個月新高、外資近 60 日買超佔成交量」
 * 三項排名平均取前 20 檔（已持有的排名在前 40 內就續抱、單一產業最多 6 檔），依市值平方根配置、單檔上限 25%，每 20 個交易日調整。
 */
export const GROWTH = { minValue: 5e8, top: 20, keep: 40, perSector: 6, maxWeight: 0.25, flowDays: 60, minHistory: 125, every: 20 } as const;
export const DUAL = { growth: 0.5, steady: 0.5, every: 5, band: 0.005, start: "20261113" } as const;
/**
 * 雙引擎＋（11/17 使用者決定，11/18 改成從 11/17 收盤起就用）：從這天起，成長組與低波動組的候選都限定在「當天選股頁評為買入」的個股。
 * 11/17 長期回測（2019～2021 與封存的 2022/1～2025/1）顯示：這樣比原版雙引擎年化較高、最大回撤較淺，但仍落後 0050、持股變少現金變多。
 * 雙引擎＋觀察組合也從這天重新起算（虛擬 50 萬，歷史不含舊規則）：這天收盤做第一次判斷（成長組也重選），之後每 5 個交易日判斷、成長組每 20 個交易日重選。原版雙引擎仍從 DUAL.start 起算、規則不變，當對照。
 */
// 12/3 使用者選方案 C（雙引擎組合比較報告）：雙引擎＋的成長組仍限定選股頁「買入」，但營收年增（近 3 個月）要 ≥ 20%，擋掉營收成長只有 5～8% 的金融股。
// 新規則從 yoyFrom（12/4 收盤判斷）起生效、成長組那天強制重選；之前的歷史不重算，所以 11/17～12/3 的成績仍是舊規則的事後觀察。
export const DUALPLUS = { rankFrom: "20261117", yoyFrom: "20261204", minYoy: 0.2 } as const;

/** 橫斷面排名百分位（0～1，越大越好）；不是數字的不給 */
function pctRank(codes: string[], vals: number[]): Map<string, number> {
  const idx = codes.map((_, i) => i).filter((i) => Number.isFinite(vals[i])).sort((a, b) => vals[a] - vals[b]);
  const out = new Map<string, number>();
  idx.forEach((i, r) => out.set(codes[i], idx.length > 1 ? r / (idx.length - 1) : 0.5));
  return out;
}
export interface GrowthPick { code: string; weight: number; score: number; yoy3: number; newHigh: boolean; flow: number }
/** 成長組在第 j 天收盤後的選股（權重合計 1；沒有營收資料就回傳空的）。held：成長組目前持有的代號（續抱緩衝用） */
export function growthPicks(c: Ctx, j: number, held: ReadonlySet<string> = new Set(), allow?: ReadonlySet<string>, minYoy?: number): GrowthPick[] {
  if (!c.rev || j < GROWTH.minHistory) return [];
  const uni: string[] = [];
  for (const [code, row] of c.rows[j]) {
    if (!isCommonStock(code) || !(row[2] > 0)) continue;
    if (allow && !allow.has(code)) continue; // 11/17：候選限定在名單內（雙引擎＋用當天選股頁「買入」）
    let t = 0, ok = true;
    for (let k = j - 19; k <= j; k++) { const r = c.rows[k]?.get(code); if (!r) { ok = false; break; } t += r[4]; }
    if (!ok || !(t / 20 >= GROWTH.minValue)) continue;
    if (!(px(c.series.get(code), j - GROWTH.minHistory) > 0)) continue; // 至少半年的行情
    uni.push(code);
  }
  if (minYoy !== undefined) { // 營收年增門檻：沒有營收資料或年增低於門檻的不選
    for (let k = uni.length - 1; k >= 0; k--) { const y = revFactors(c.rev!, uni[k], c.dates[j])?.yoy3; if (!(y !== undefined && y >= minYoy)) uni.splice(k, 1); }
  }
  const rf = uni.map((code) => revFactors(c.rev!, code, c.dates[j]));
  const flow = uni.map((code) => {
    let f = 0, v = 0;
    for (let k = j - GROWTH.flowDays + 1; k <= j; k++) { f += c.flows[k]?.get(code)?.[1] ?? 0; v += c.rows[k]?.get(code)?.[5] ?? 0; }
    return v > 0 ? f / v : NaN;
  });
  const ranks = [pctRank(uni, rf.map((x) => x?.yoy3 ?? NaN)), pctRank(uni, rf.map((x) => x?.newHigh ?? NaN)), pctRank(uni, flow)];
  const scored: { i: number; code: string; score: number }[] = [];
  uni.forEach((code, i) => {
    const r = ranks.map((m) => m.get(code));
    if (r.every((x) => x !== undefined)) scored.push({ i, code, score: (r[0]! + r[1]! + r[2]!) / 3 }); // 三項都要有資料
  });
  scored.sort((a, b) => b.score - a.score || (a.code < b.code ? -1 : 1));
  const per = new Map<string, number>(), chosen: typeof scored = [];
  const take = (x: (typeof scored)[number]) => {
    const sec = c.sector.get(x.code) ?? "其他";
    if ((per.get(sec) ?? 0) >= GROWTH.perSector) return;
    per.set(sec, (per.get(sec) ?? 0) + 1); chosen.push(x);
  };
  scored.forEach((x, rank) => { if (chosen.length < GROWTH.top && held.has(x.code) && rank < GROWTH.keep) take(x); }); // 已持有且還在前 40 名：續抱
  for (const x of scored) { if (chosen.length >= GROWTH.top) break; if (!chosen.includes(x)) take(x); }
  if (!chosen.length) return [];
  const raw = chosen.map((x) => Math.sqrt(Math.max(0, (c.capital.get(x.code) ?? 0) * (c.rows[j].get(x.code)?.[2] ?? 0))));
  const tot = raw.reduce((a, b) => a + b, 0);
  const w = capWeights(tot > 0 ? raw.map((x) => x / tot) : raw.map(() => 1 / raw.length), GROWTH.maxWeight);
  return chosen.map((x, k) => ({ code: x.code, weight: w[k], score: x.score, yoy3: rf[x.i]!.yoy3, newHigh: rf[x.i]!.newHigh === 1, flow: flow[x.i] }));
}
/** 回測用：雙引擎（成長 wG＋低波動 wA＋0050 wCore）。每 5 個交易日呼叫一次；成長組每 4 次（20 個交易日）才重選 */
/** 外資近 60 日買賣超佔成交量（股數比；沒有成交量回傳 NaN） */
export function foreign60(c: Ctx, code: string, j: number): number {
  let f = 0, v = 0;
  for (let k = j - 59; k <= j; k++) { f += c.flows[k]?.get(code)?.[1] ?? 0; v += c.rows[k]?.get(code)?.[5] ?? 0; }
  return v > 0 ? f / v : NaN;
}
export function dualPicker(c: Ctx, wG: number, wA: number, wCore = 0, opts: { foreignOk?: boolean } = {}): Picker {
  let last: GrowthPick[] | null = null, n = 0;
  return (j) => {
    if (!last || n % (GROWTH.every / DUAL.every) === 0) last = growthPicks(c, j, new Set((last ?? []).map((x) => x.code)));
    n++;
    const m = new Map<string, number>();
    for (const x of last) m.set(x.code, (m.get(x.code) ?? 0) + x.weight * wG);
    if (wA) for (const [k, v] of aPicks(c, j, opts)) m.set(k, (m.get(k) ?? 0) + v * wA);
    if (wCore) m.set(BENCH, (m.get(BENCH) ?? 0) + wCore);
    return m;
  };
}

export interface LeadOpts { universe?: number; tilts?: boolean; trend?: "cash" | "shift" | "off" }
/** 單檔上限：超過的部分依比例分給其他檔（總和不變） */
function capWeights(w: number[], maxW: number): number[] {
  const out = [...w], tot = w.reduce((a, x) => a + x, 0);
  for (let it = 0; it < out.length; it++) {
    const over = out.reduce((a, x) => a + Math.max(0, x - maxW * tot), 0);
    if (over <= 1e-12) break;
    const free = out.reduce((a, x) => a + (x < maxW * tot ? x : 0), 0);
    for (let i = 0; i < out.length; i++) out[i] = out[i] >= maxW * tot ? maxW * tot : out[i] + (free > 0 ? (over * out[i]) / free : 0);
  }
  return out;
}

/**
 * 權值強化（見 LEAD）：回傳代號 → 目標權重（合計 ≤ 1，其餘現金）與說明用的數字。
 * 沒有實收資本額時（資料缺欄位）改用近 20 日平均成交金額當規模。
 */
export function leadTargets(c: Ctx, j: number, o: LeadOpts = {}): { targets: Map<string, number>; exposure: number; byCap: boolean } {
  const tilts = o.tilts ?? true, trend = o.trend ?? (tilts ? "shift" : "off"), useTrend = trend !== "off", n = o.universe ?? LEAD.universe;
  const pool: { code: string; size: number; value: number }[] = [];
  for (const [code, row] of c.rows[j]) {
    if (!isCommonStock(code) || !(row[2] > 0)) continue;
    let v = 0, k = 0;
    for (let i = Math.max(0, j - 19); i <= j; i++) { const r = c.rows[i].get(code); if (r) { v += r[4]; k++; } }
    if (k < 15 || !(v / k >= LEAD.minValue)) continue;
    if (!(ma(c.series.get(code), j, 60) > 0)) continue;
    pool.push({ code, size: 0, value: v / k });
  }
  // 規模：市值（收盤 × 實收資本額 ÷ 10）；前 100 大成交金額裡有 8 成以上查得到資本額才用，否則全部改用成交金額
  const top = [...pool].sort((a, b) => b.value - a.value).slice(0, 100);
  const byCap = top.length > 0 && top.filter((x) => c.capital.has(x.code)).length >= top.length * 0.8;
  for (const x of pool) x.size = byCap ? (c.capital.has(x.code) ? (c.rows[j].get(x.code)![2] * c.capital.get(x.code)!) / 10 : 0) : x.value;
  const uni = pool.filter((x) => x.size > 0).sort((a, b) => b.size - a.size).slice(0, n);
  if (!uni.length) return { targets: new Map(), exposure: 0, byCap };
  const tot = uni.reduce((a, x) => a + x.size, 0);
  const base = uni.map((x) => x.size / tot);
  const trendM = uni.map(({ code }) => {
    if (!useTrend) return 1;
    const s = c.series.get(code), p = px(s, j), m60 = ma(s, j, 60), m120 = ma(s, j, 120);
    if (p < m60 && p < m120) return 0;
    if (p < m60) return LEAD.below60;
    return m60 > ma(s, j - 20, 60) ? 1 : LEAD.slowTrend;
  });
  const exposure = trend === "cash" ? Math.min(1, Math.max(LEAD.minExposure, base.reduce((a, b, i) => a + b * trendM[i], 0))) : 1;
  const mult = [...trendM];
  if (tilts) {
    const ratio = (code: string, col: 1 | 2) => {
      let f = 0, vol = 0;
      for (let i = Math.max(0, j - LEAD.flowDays + 1); i <= j; i++) { f += c.flows[i]?.get(code)?.[col] ?? 0; vol += c.rows[i].get(code)?.[5] ?? 0; }
      return vol > 0 ? f / vol : 0;
    };
    const rankOf = (xs: number[]) => { const idx = xs.map((_, i) => i).sort((a, b) => xs[b] - xs[a]); const r = new Array(xs.length); idx.forEach((i, k) => (r[i] = k / xs.length)); return r as number[]; };
    const fr = rankOf(uni.map((x) => ratio(x.code, 1))), tv = uni.map((x) => ratio(x.code, 2)), tr = rankOf(tv);
    const q = rankOf(uni.map(({ code }) => {
      const s = c.series.get(code), prices: number[] = [];
      for (let k = j - STEADY.lookback + 1; k <= j; k++) prices.push(px(s, k));
      const { slope, r2 } = trendFit(prices);
      return Number.isFinite(slope) ? (Math.exp(slope * 250) - 1) * r2 : -Infinity;
    }));
    uni.forEach((_, i) => {
      if (fr[i] < 1 / 3) mult[i] *= LEAD.flowUp; else if (fr[i] >= 2 / 3) mult[i] *= LEAD.flowDown;
      if (tr[i] < LEAD.trustTop && tv[i] > 0) mult[i] *= LEAD.trustCut;
      if (q[i] < 1 / 3) mult[i] *= LEAD.qualityUp;
    });
  }
  const raw = base.map((b, i) => b * mult[i]), sum = raw.reduce((a, x) => a + x, 0);
  if (!(sum > 0)) return { targets: new Map(), exposure: 0, byCap };
  const w = capWeights(raw.map((x) => (x / sum) * exposure), LEAD.maxWeight / exposure > 1 ? 1 : LEAD.maxWeight / exposure);
  return { targets: new Map(uni.map((x, i) => [x.code, w[i]] as [string, number]).filter(([, x]) => x > 1e-4)), exposure, byCap };
}

/**
 * AI 相關股清單（使用者 10/26 指定做回測；代號與名稱已用證交所即時報價核對）。
 * ⚠️ 這份清單是 2026-10 用「現在的眼光」依供應鏈分類挑的，沒有看過這段期間誰漲誰跌，但仍有事後諸葛的偏誤：
 * 今天看起來是 AI 供應鏈的公司，本來就比較可能是這兩年漲上來的。所以回測結果只能當作上限的參考，
 * 並加一組「一般電子股」對照，看 AI 清單是否比電子股整體更好。
 */
export const AI_GROUPS: Record<string, string[]> = {
  "AI 伺服器／代工": ["2317", "2382", "3231", "6669", "2356", "2376", "2377", "3706"], // 鴻海 廣達 緯創 緯穎 英業達 技嘉 微星 神達
  "晶圓代工／IC 設計／IP": ["2330", "2454", "2379", "3443", "3661", "3035", "3529", "4966", "5274"], // 台積電 聯發科 瑞昱 創意 世芯-KY 智原 力旺 譜瑞-KY 信驊
  "封測／設備／測試": ["3711", "6515", "6223", "6510", "3131", "3583", "6187", "3680"], // 日月光投控 穎崴 旺矽 精測 弘塑 辛耘 萬潤 家登
  "載板／PCB／CCL": ["3037", "8046", "3189", "4958", "2368", "2383", "6213", "6274"], // 欣興 南電 景碩 臻鼎-KY 金像電 台光電 聯茂 台燿
  "散熱／電源／連接": ["2308", "2301", "3017", "3324", "3653", "2059", "3533", "3665"], // 台達電 光寶科 奇鋐 雙鴻 健策 川湖 嘉澤 貿聯-KY
  "記憶體": ["2408", "2344", "2337", "8299"], // 南亞科 華邦電 旺宏 群聯
  "網通／光通訊": ["2345", "6285", "3163", "4979", "3081", "6442"], // 智邦 啟碁 波若威 華星光 聯亞 光聖
};
export const AI_CODES = Object.values(AI_GROUPS).flat();
const ELEC_INDUSTRIES = new Set(["半導體", "電腦週邊", "光電", "通信網路", "電子零組件", "其他電子", "電子通路", "資訊服務"]);

/** AI 供應鏈上線版：比重低於這個的不買（11/9 使用者指定 1%） */
export const AI_MIN_WEIGHT = 0.01;
export interface AiOpts { weight?: "equal" | "cap"; trend?: boolean; pool?: "ai" | "elec"; topN?: number; maxWeight?: number; minWeight?: number }
/**
 * AI 供應鏈／一般電子股（對照）的目標權重：成交金額夠大才納入（單日 ≥ 5000 萬，電子股對照 ≥ 1 億），
 * weight=cap 依市值配置（市值＝收盤×實收資本額÷10）、equal 等權；trend=true 時站上且上彎 60 日線 ×1、下彎 ×0.7、跌破 60 日線 ×0.3、
 * 60 與 120 日線都破 ×0，扣掉的轉給其他股（滿倉）。單檔上限 maxWeight（預設 35%）。
 */
export function aiTargets(c: Ctx, j: number, o: AiOpts = {}): Map<string, number> {
  const elec = o.pool === "elec", wt = o.weight ?? "cap", maxW = o.maxWeight ?? 0.35;
  const codes = elec ? [...c.rows[j].keys()].filter((code) => isCommonStock(code) && ELEC_INDUSTRIES.has(c.sector.get(code) ?? "")) : AI_CODES;
  let items: { code: string; size: number }[] = [];
  for (const code of codes) {
    const row = c.rows[j].get(code);
    if (!row || !(row[2] > 0) || !(row[4] >= (elec ? 1e8 : 5e7))) continue;
    if (!(ma(c.series.get(code), j, 60) > 0)) continue; // 資料不到 60 天（剛上市）不納入
    const cap = c.capital.get(code);
    if (wt === "cap" && !(cap && cap > 0)) continue;
    items.push({ code, size: wt === "cap" ? (row[2] * cap!) / 10 : 1 });
  }
  if (elec || o.topN) items = items.sort((a, b) => b.size - a.size).slice(0, o.topN ?? 50);
  if (!items.length) return new Map();
  const mult = items.map(({ code }) => {
    if (!o.trend) return 1;
    const s = c.series.get(code), p = px(s, j), m60 = ma(s, j, 60), m120 = ma(s, j, 120);
    if (p < m60 && p < m120) return 0;
    if (p < m60) return LEAD.below60;
    return m60 > ma(s, j - 20, 60) ? 1 : LEAD.slowTrend;
  });
  const raw = items.map((x, i) => x.size * mult[i]), sum = raw.reduce((a, x) => a + x, 0);
  if (!(sum > 0)) return new Map();
  let w = capWeights(raw.map((x) => x / sum), maxW);
  // minWeight（只給回測對照 AI5 用；11/9 試過「不足 1% 不買」，使用者為了報酬最大化選回零頭照買）：剔除後依比例放大，仍套單檔上限、滿倉
  if (o.minWeight && o.minWeight > 0) {
    for (let it = 0; it < 10 && w.some((x) => x > 0 && x < o.minWeight!); it++) {
      const kept = w.map((x) => (x >= o.minWeight! ? x : 0)), t = kept.reduce((a, x) => a + x, 0);
      if (!(t > 0)) break;
      w = capWeights(kept.map((x) => x / t), maxW);
    }
  }
  return new Map(items.map((x, i) => [x.code, w[i]] as [string, number]).filter(([, x]) => x > 1e-4));
}

/** 攻守輪動：prevOn 是上一次的狀態（進攻 true／防守 false），回傳新狀態與目標權重 */
export function regimeStep(c: Ctx, j: number, prevOn: boolean | undefined): { on: boolean; targets: Map<string, number> } {
  const bs = c.series.get("0050"), p = px(bs, j), m = ma(bs, j, 60);
  const on = !(p > 0 && m > 0) ? prevOn ?? true : prevOn === undefined ? p >= m : prevOn ? !(p < m * (1 - REGIME.band)) : p > m * (1 + REGIME.band);
  const core = on ? REGIME.onCore : REGIME.offCore, sat = on ? REGIME.onSat : REGIME.offSat;
  const targets = new Map<string, number>([["0050", core]]);
  for (const [code, w] of aPicks(c, j)) targets.set(code, (targets.get(code) ?? 0) + w * sat);
  return { on, targets };
}

export type Picker = (j: number) => Map<string, number>;

/**
 * 「剛轉強」虛擬 ETF 候選規則（使用者 11/04 要求，先回測再決定是否新增）：
 *   strict=false（T1 原版）：App 的剛轉強條件（站上 20 日線 0～5%、MACD 5 天內翻正、RSI<70、外資＋投信 5 日買超），持有 20 天或跌 8% 出場。
 *   strict=true（T2／T3）：只做上升趨勢中的轉強＋大成交金額＋外資連買＋不過熱；出場：-7% 停損、跌破 20 日線 2%、RSI>75 後跌破 5 日線先賣一半、20 天沒賺 5% 換掉。
 *   regime=true：0050 跌破 60 日線時不開新倉（T2），false 不看大盤（T3）。
 * 每檔 9%、最多 10 檔、每產業最多 3 檔、每天最多新增 2 檔，其餘現金。
 */
/** 剛轉強 v2（使用者 11/30 看完條件搜尋後新增）：剛轉強＋0050 跌破 40 日線不買新的＋移動停損（買進後最高收盤跌 12% 才賣，取代「滿 20 天跌破 20 日線」；買進價 −8% 照樣停損）＋每天最多新增 4 檔 */
/** 停損方式比較用的出場變體（12/3 使用者）：進場同原版剛轉強，只改出場 */
export type StopExit = "fix" | "trail" | "lock" | "tp" | "kd" | "kd5" | "ma10" | "trail_kd" | "trail_kd5" | "trail_ma10";
export const STOP_VARIANTS: { key: string; label: string; exit: StopExit; trail?: number; lockGain?: number; halfGain?: number; halfKd?: boolean }[] = [
  { key: "S0_fix8", label: "S0 只有固定停損：買進價 −8%（賺錢的一直抱到跌 8% 為止）", exit: "fix" },
  { key: "S1_trail8", label: "S1 移動停損：最高收盤往下 8%", exit: "trail", trail: 0.08 },
  { key: "S1_trail10", label: "S1 移動停損：最高收盤往下 10%", exit: "trail", trail: 0.1 },
  { key: "S1_trail12", label: "S1 移動停損：最高收盤往下 12%", exit: "trail", trail: 0.12 },
  { key: "S1_trail15", label: "S1 移動停損：最高收盤往下 15%", exit: "trail", trail: 0.15 },
  { key: "S1_trail20", label: "S1 移動停損：最高收盤往下 20%", exit: "trail", trail: 0.2 },
  { key: "S2_lock10_t10", label: "S2 先固定 −8%，獲利達 +10% 後改移動停損 10%", exit: "lock", lockGain: 0.1, trail: 0.1 },
  { key: "S2_lock15_t10", label: "S2 先固定 −8%，獲利達 +15% 後改移動停損 10%", exit: "lock", lockGain: 0.15, trail: 0.1 },
  { key: "S2_lock20_t12", label: "S2 先固定 −8%，獲利達 +20% 後改移動停損 12%", exit: "lock", lockGain: 0.2, trail: 0.12 },
  { key: "S3_tp10", label: "S3 達標先賣：獲利 ≥10% 且收盤跌破 5 日線就賣（另有 −8% 固定停損）", exit: "tp" },
  // 12/20 使用者問「KD 高檔往下、漲多翻黑能不能提前預防，現在的移動停損 12% 是最好的嗎」：同進場、只改出場，和 S1_trail12 比
  // （KD 用收盤價算 9 日高低的版本，回測資料只有調整後收盤；死叉＝K 由上往下穿 D、且前一天 K 或 D 在 80 以上；kd5＝近 3 天內有高檔死叉且收盤跌破 5 日線）
  { key: "S4_kd", label: "S4 KD 高檔死叉就賣（另有 −8% 固定停損，沒有移動停損）", exit: "kd" },
  { key: "S5_kd5", label: "S5 KD 高檔死叉且收盤跌破 5 日線才賣（另有 −8% 固定停損）", exit: "kd5" },
  { key: "S6_ma10", label: "S6 獲利 ≥10% 後收盤跌破 10 日線就賣（另有 −8% 固定停損）", exit: "ma10" },
  { key: "S7_trail12_kd", label: "S7 移動停損 12% ＋ KD 高檔死叉就賣", exit: "trail_kd", trail: 0.12 },
  { key: "S8_trail12_kd5", label: "S8 移動停損 12% ＋ KD 高檔死叉且跌破 5 日線就賣", exit: "trail_kd5", trail: 0.12 },
  { key: "S9_trail12_ma10", label: "S9 移動停損 12% ＋ 獲利 ≥10% 後跌破 10 日線就賣", exit: "trail_ma10", trail: 0.12 },
  // 12/20 使用者「回測看效果」：分批賣。移動停損 12% 照舊，另外一檔獲利（最高收盤）達門檻就先賣一半，剩下一半繼續用移動停損
  { key: "S10_half20", label: "S10 移動停損 12% ＋ 獲利達 +20% 先賣一半", exit: "trail", trail: 0.12, halfGain: 0.2 },
  { key: "S11_half30", label: "S11 移動停損 12% ＋ 獲利達 +30% 先賣一半", exit: "trail", trail: 0.12, halfGain: 0.3 },
  { key: "S12_half50", label: "S12 移動停損 12% ＋ 獲利達 +50% 先賣一半", exit: "trail", trail: 0.12, halfGain: 0.5 },
  { key: "S13_halfKd", label: "S13 移動停損 12% ＋ KD 高檔死叉先賣一半（不全賣）", exit: "trail", trail: 0.12, halfKd: true },
];
/** 12/20 收盤價版 KD(9,3,3)：RSV 用 9 日收盤的高低（回測資料只有調整後收盤） */
export function kdFromCloses(closes: number[], n = 9): { k: number[]; d: number[] } {
  const k: number[] = [], d: number[] = [];
  let pk = 50, pd = 50;
  closes.forEach((_, i) => {
    if (i < n - 1) { k.push(NaN); d.push(NaN); return; }
    let hi = -Infinity, lo = Infinity;
    for (let q = i - n + 1; q <= i; q++) { if (closes[q] > hi) hi = closes[q]; if (closes[q] < lo) lo = closes[q]; }
    const rsv = hi > lo ? ((closes[i] - lo) / (hi - lo)) * 100 : 50;
    pk = (2 / 3) * pk + rsv / 3; pd = (2 / 3) * pd + pk / 3;
    k.push(pk); d.push(pd);
  });
  return { k, d };
}
/** 第 p 根是否剛發生「高檔死叉」：K 由上往下穿 D，且前一根 K 或 D ≥ 80 */
export function kdHighCross(kd: { k: number[]; d: number[] }, p: number): boolean {
  if (p < 1) return false;
  const k0 = kd.k[p - 1], d0 = kd.d[p - 1], k1 = kd.k[p], d1 = kd.d[p];
  return [k0, d0, k1, d1].every(Number.isFinite) && k0 >= d0 && k1 < d1 && Math.max(k0, d0) >= 80;
}
export const TURNV2 = { regimeMa: 40, trail: 0.12, perDay: 4 } as const;
/** 剛轉強 TURN+（12/6 使用者：研究結論 2017–2026 回測夏普 1.6～1.8、年化 26～28%，觀察用；進場多加近 3 月營收年增 > 0、每天最多新增 2 檔，其餘同剛轉強 v2） */
export const TURNREV = { perDay: 2 } as const;
/** 剛轉強的兩個實驗開關（12/6 另一個模型的研究：兩項通過事先登記的穩定性檢驗，但只是「值得前瞻觀察」，不是定論）。
 * 預設全部關閉＝現行行為完全不變；要開時改這裡（或 turnPicker 的 o.revPositive／o.perDay2），之後要等前瞻紙上投組累積 ≥60 個交易日檢討才決定。
 * revPositive：進場多加「近 3 個月累計營收年增率 > 0」（營收 11 日起才算已公布）；沒有營收資料或這檔缺資料就不選（與研究一致）。
 * perDay2：每日新增買進最多 2 檔（v2 原本 4 檔）。 */
export const TURN_SWITCH = { revPositive: false, perDay2: false };
export const TURN2 = { weight: 0.09, maxN: 10, perSector: 3, newPerDay: 2, minValue: 5e8, stop: 0.07, below20: 0.02, timeDays: 20, timeGain: 0.05, maxRet1m: 0.2, band: 0.03 } as const;
/** exit（只用在原版 strict=false）：days＝持有 hold 天到期出場；trend＝收盤跌破 20 日線才出場；hybrid＝滿 hold 天後還在 20 日線上就續抱 */
export type TurnPicker = Picker & { held: () => Map<string, { j: number; entry: number; half: boolean; hot: boolean; peak: number }>; fill: (j: number) => { code: string; sector: string }[] };
export function turnPicker(c: Ctx, o: { strict: boolean; regime: boolean; exit?: "days" | "trend" | "hybrid" | StopExit; lockGain?: number; halfGain?: number; halfKd?: boolean; hold?: number; revPositive?: boolean; perDay2?: boolean; block?: (j: number) => ReadonlySet<string>; regimeMa?: number; trail?: number; perDay?: number }): TurnPicker {
  const ind = new Map<string, Indicators>();
  const get = (code: string) => { let x = ind.get(code); if (!x) { const s = c.series.get(code); if (!s) return undefined; x = indicators(s.adj); ind.set(code, x); } return x; };
  const held = new Map<string, { j: number; entry: number; half: boolean; hot: boolean; peak: number }>();
  const kdCache = new Map<string, { k: number[]; d: number[] }>();
  const kdOf = (code: string, adj: number[]) => { let x = kdCache.get(code); if (!x) { x = kdFromCloses(adj); kdCache.set(code, x); } return x; };
  const bench = c.series.get(BENCH);
  const buildCands = (j: number, includeHeld: boolean) => {
      const cands: { code: string; value: number; sector: string }[] = [];
      const blocked = o.block?.(j); // 剛轉強＋：Claude 否決的不買新的（已持有的照原規則出場）
      for (const [code, row] of c.rows[j]) {
        if ((!includeHeld && held.has(code)) || isEtf(code) || !isCommonStock(code) || blocked?.has(code)) continue;
        const value = row[4];
        if (!(value >= (o.strict ? TURN2.minValue : 5e7))) continue;
        const s = c.series.get(code); if (!s) continue;
        const p = j - s.start; if (p < 80 || p >= s.adj.length) continue;
        const x = get(code)!; const cl = s.adj[p];
        const gap = cl / x.ma20[p] - 1;
        if (!(gap > 0 && gap <= 0.05) || !(x.osc[p] > 0)) continue;
        const within = o.strict ? 3 : 5;
        let k = 1; while (k <= within && x.osc[p - k] > 0) k++;
        if (k > within) continue;
        const f = (jj: number) => c.flows[jj]?.get(code);
        if (o.strict) {
          if (!(x.rsi[p] >= 50 && x.rsi[p] <= 65) || !(cl > x.ma60[p])) continue;
          let crossed = false; for (let q = 1; q <= 3; q++) if (s.adj[p - q] <= x.ma20[p - q]) crossed = true;
          if (!crossed) continue;
          if (!(cl / s.adj[p - 20] - 1 < TURN2.maxRet1m)) continue;
          let f5 = 0; for (let q = 0; q < 5; q++) f5 += f(j - q)?.[1] ?? 0;
          if (!(f5 > 0) || !((f(j)?.[1] ?? 0) > 0) || !((f(j - 1)?.[1] ?? 0) > 0)) continue;
        } else {
          if (!(x.rsi[p] < 70) || !(cl >= x.ma60[p] * 0.98)) continue;
          let f5 = 0; for (let q = 0; q < 5; q++) { const r = f(j - q); f5 += (r?.[1] ?? 0) + (r?.[2] ?? 0); }
          if (!(f5 > 0)) continue;
          if (o.revPositive ?? TURN_SWITCH.revPositive) { const rf = c.rev ? revFactors(c.rev, code, c.dates[j]) : undefined; if (!(rf && rf.yoy3 > 0)) continue; }
        }
        cands.push({ code, value, sector: c.sector.get(code) ?? "其他" });
      }
      cands.sort((a, b) => b.value - a.value); // 成交金額大的優先
    return cands;
  };
  const pick = ((j: number) => {
    // 1. 出場
    for (const [code, h] of [...held]) {
      const s = c.series.get(code), x = get(code); if (!s || !x) { held.delete(code); continue; }
      const p = j - s.start, cl = s.adj[p];
      if (!(cl > 0)) continue;
      if (o.strict) {
        const ma5 = ma(s, j, 5);
        if (x.rsi[p] > 75) h.hot = true;
        if (cl < h.entry * (1 - TURN2.stop) || cl < x.ma20[p] * (1 - TURN2.below20) || (j - h.j >= TURN2.timeDays && cl < h.entry * (1 + TURN2.timeGain))) { held.delete(code); continue; }
        if (h.hot && !h.half && cl < ma5) h.half = true;
      } else {
        const hold = o.hold ?? 20, age = j - h.j, below = cl < x.ma20[p];
        h.peak = Math.max(h.peak, cl);
        if (!h.half && o.halfGain && h.peak >= h.entry * (1 + o.halfGain)) h.half = true; // 12/20 分批賣：獲利達門檻先賣一半
        if (!h.half && o.halfKd && kdHighCross(kdOf(code, s.adj), p)) h.half = true;
        // 12/3 使用者要比較停損方式（見 STOP_VARIANTS）：fix＝只有買進價 −8% 固定停損；lock＝獲利達 lockGain 後才啟動移動停損（最高價往下 trail），之前只有固定停損；
        // tp＝達標先賣（獲利 ≥10% 且收盤跌破 5 日線）。其餘照原樣
        const out = o.exit === "trail" ? cl < h.peak * (1 - (o.trail ?? 0.12))
          : o.exit === "fix" ? false
          : o.exit === "lock" ? h.peak >= h.entry * (1 + (o.lockGain ?? 0.1)) && cl < h.peak * (1 - (o.trail ?? 0.1))
          : o.exit === "tp" ? cl >= h.entry * 1.1 && cl < ma(s, j, 5)
          : o.exit === "kd" || o.exit === "kd5" || o.exit === "trail_kd" || o.exit === "trail_kd5" ? (() => {
            const kd = kdOf(code, s.adj);
            const five = o.exit === "kd5" || o.exit === "trail_kd5";
            const crossed = five ? [0, 1, 2].some((q) => kdHighCross(kd, p - q)) && cl < ma(s, j, 5) : kdHighCross(kd, p);
            const tr = o.exit === "trail_kd" || o.exit === "trail_kd5" ? cl < h.peak * (1 - (o.trail ?? 0.12)) : false;
            return crossed || tr;
          })()
          : o.exit === "ma10" ? h.peak >= h.entry * 1.1 && cl < ma(s, j, 10)
          : o.exit === "trail_ma10" ? cl < h.peak * (1 - (o.trail ?? 0.12)) || (h.peak >= h.entry * 1.1 && cl < ma(s, j, 10))
          : o.exit === "trend" ? below : o.exit === "hybrid" ? age >= hold && below : age >= hold;
        if (cl < h.entry * 0.92 || out) held.delete(code);
      }
    }
    // 2. 進場
    const regimeOk = !o.regime || !(px(bench, j) < ma(bench, j, o.regimeMa ?? 60));
    if (regimeOk && held.size < TURN2.maxN) {
      const cands = buildCands(j, false);
      const per = new Map<string, number>();
      for (const code of held.keys()) { const sec = c.sector.get(code) ?? "其他"; per.set(sec, (per.get(sec) ?? 0) + 1); }
      let added = 0;
      for (const x of cands) {
        if (held.size >= TURN2.maxN || added >= ((o.perDay2 ?? TURN_SWITCH.perDay2) ? Math.min(2, o.perDay ?? TURN2.newPerDay) : (o.perDay ?? TURN2.newPerDay))) break;
        if ((per.get(x.sector) ?? 0) >= TURN2.perSector) continue;
        const s = c.series.get(x.code)!;
        const nx = px(s, j + 1);
        const e = nx > 0 ? nx : px(s, j);
        held.set(x.code, { j, entry: e, half: false, hot: false, peak: e });
        per.set(x.sector, (per.get(x.sector) ?? 0) + 1); added++;
      }
    }
    return new Map([...held].map(([code, h]) => [code, h.half ? TURN2.weight / 2 : TURN2.weight]));
  }) as TurnPicker;
  pick.held = () => held;
  // 12/4 使用者：剛轉強實單要和觀察組一致。給實單補位用：同樣的候選條件與順序（成交金額大的優先），不看觀察組是否滿檔或持有；大盤濾網不過就沒有
  pick.fill = (j: number) => (!o.regime || !(px(bench, j) < ma(bench, j, o.regimeMa ?? 60)) ? buildCands(j, true).map((x) => ({ code: x.code, sector: x.sector })) : []);
  return pick;
}
 // 目標權重（合計 ≤ 1，其餘現金）
/**
 * 強勢股（使用者 11/27 要求：會大漲強漲的強勢股，不分種類，跌破 8% 停損停利、只要漲停損價就往上拉，每天重新評估）：
 *   候選（11/27 使用者選「更短更猛」）：個股＋ETF（不含槓桿反向）、當天成交金額 ≥ 2 億、近 20 日漲 20% 以上、收盤創 20 日新高、
 *   當天成交金額是近 20 日平均的 1.5 倍以上（量能放大）；依近 20 日漲幅排序（最強的先買）。
 *   （style "long" 是第一版：收盤 > 20 日線 > 60 日線且 60 日線上彎、離 60 日最高價 5% 以內、近 60 日漲 15% 以上、近 20 日也上漲，依 20＋60 日漲幅排序；留著回測比較）
 *   每天最多新增 3 檔、每檔 10%、最多 10 檔、每個產業最多 3 檔，其餘現金。
 *   出場：收盤跌破「買進後最高收盤價 × (1 − 8%)」（移動停損：一開始是買進價 −8%，創新高就跟著往上拉）。賣出後 5 個交易日內不再買回（11/27 使用者：條件達標 5 日後就可買回）。
 *   持有中的不加碼也不減碼（讓漲多的繼續漲），只有停損才賣。
 */
export const MOM = { weight: 0.1, maxN: 10, perSector: 3, newPerDay: 3, minValue: 2e8, trail: 0.08, cool: 5, near: 0.05, min60: 0.15, min20: 0.2, volX: 1.5, activeBonus: 0.02, regimeMa: 40 } as const; // regimeMa：觀察組大盤濾網用 0050 的幾日線（11/27 使用者看完 5～60 日回測改 40） // activeBonus：每 1 家主動式 ETF 主動加碼，排序分數（近 20 日漲幅）加 2%，最多 3 家
export type MomPicker = Picker & { held: () => Map<string, { j: number; entry: number; peak: number; trail: number }> };
/** trail：移動停損幅度；regime：0050 跌破 60 日線時不開新倉；ma20Exit：收盤跌破 20 日線也出場（每天重新評估強不強）；etf：是否含 ETF */
export function momPicker(c: Ctx, o: { trail?: number; regime?: boolean; ma20Exit?: boolean; etf?: boolean; style?: "short" | "long"; bonus?: (j: number) => ReadonlyMap<string, number>; regimeMa?: number } = {}): MomPicker {
  const trail = o.trail ?? MOM.trail, etfOk = o.etf ?? true;
  const held = new Map<string, { j: number; entry: number; peak: number; trail: number }>();
  const cool = new Map<string, number>(); // 代號 → 賣出那天
  const bench = c.series.get(BENCH);
  const pick = ((j: number) => {
    // 1. 出場：移動停損（以收盤判斷，隔天收盤賣）
    for (const [code, h] of [...held]) {
      const s = c.series.get(code), cl = px(s, j);
      if (!(cl > 0)) continue;
      if (j > h.j) h.peak = Math.max(h.peak, cl);
      if (cl < h.peak * (1 - trail) || (o.ma20Exit && j > h.j && cl < ma(s, j, 20))) { held.delete(code); cool.set(code, j); }
    }
    // 2. 進場
    const regimeOk = !o.regime || !(px(bench, j) < ma(bench, j, o.regimeMa ?? 60));
    if (regimeOk && held.size < MOM.maxN) {
      const cands: { code: string; score: number; sector: string }[] = [];
      const act = o.bonus?.(j); // 主動式 ETF 主動加碼家數（11/27 使用者：同樣強時優先；只有觀察組有資料，2 年回測沒有）
      for (const [code, row] of c.rows[j]) {
        if (held.has(code) || code === BENCH && !etfOk) continue;
        const etf = isEtf(code);
        if (!(isCommonStock(code) || (etfOk && etf && !/[LR]$/.test(code)))) continue;
        if (!(row[4] >= MOM.minValue)) continue;
        const cd = cool.get(code); if (cd !== undefined && j - cd < MOM.cool) continue;
        const s = c.series.get(code); if (!s) continue;
        const p = j - s.start; if (p < 130 || p >= s.adj.length) continue;
        const cl = s.adj[p], r20 = cl / s.adj[p - 20] - 1, r60 = cl / s.adj[p - 60] - 1;
        if (o.style === "long") {
          const m20 = ma(s, j, 20), m60 = ma(s, j, 60), m60b = ma(s, j - 20, 60);
          if (!(cl > m20 && m20 > m60 && m60 > m60b)) continue;
          let hi = 0; for (let k = 0; k < 60; k++) hi = Math.max(hi, s.adj[p - k]);
          if (!(cl >= hi * (1 - MOM.near))) continue;
          if (!(r60 >= MOM.min60 && r20 > 0)) continue;
          cands.push({ code, score: r20 + r60, sector: etf ? "ETF" : c.sector.get(code) ?? "其他" });
          continue;
        }
        if (!(r20 >= MOM.min20)) continue;
        let hi = 0; for (let k = 1; k < 20; k++) hi = Math.max(hi, s.adj[p - k]);
        if (!(cl >= hi)) continue; // 創 20 日新高
        let vs = 0, vn = 0; for (let k = 1; k <= 20; k++) { const v = c.rows[j - k]?.get(code)?.[4]; if (v && v > 0) { vs += v; vn++; } }
        if (!(vn >= 10 && row[4] >= (vs / vn) * MOM.volX)) continue; // 量能放大
        cands.push({ code, score: r20 + MOM.activeBonus * Math.min(3, act?.get(code) ?? 0), sector: etf ? "ETF" : c.sector.get(code) ?? "其他" });
      }
      cands.sort((a, b) => b.score - a.score);
      const per = new Map<string, number>();
      for (const code of held.keys()) { const sec = isEtf(code) ? "ETF" : c.sector.get(code) ?? "其他"; per.set(sec, (per.get(sec) ?? 0) + 1); }
      let added = 0;
      for (const x of cands) {
        if (held.size >= MOM.maxN || added >= MOM.newPerDay) break;
        if ((per.get(x.sector) ?? 0) >= MOM.perSector) continue;
        const s = c.series.get(x.code)!;
        const nx = px(s, j + 1), entry = nx > 0 ? nx : px(s, j);
        held.set(x.code, { j, entry, peak: entry, trail });
        per.set(x.sector, (per.get(x.sector) ?? 0) + 1); added++;
      }
    }
    return new Map([...held].map(([code]) => [code, MOM.weight]));
  }) as MomPicker;
  pick.held = () => held;
  return pick;
}
/**
 * 11/28 使用者看完 685 種規則的回測（前段挑、後段驗證）後加的兩個觀察組（不要正2）：
 * 外資買超組：近 20 個交易日外資買超金額（股數 × 今天收盤）最多的前 10 檔普通股，等權，每 5 個交易日換一次。
 * 大型股組：當天成交金額前 50 大普通股等權，每 5 個交易日換一次；0050 收盤跌破 60 日線時全部放現金。
 */
export const FII = { lookback: 20, top: 10, every: 5 } as const;
export const BIG = { top: 50, every: 5, ma: 60 } as const;
export function fiiTargets(c: Ctx, j: number): Map<string, number> {
  const s = new Map<string, number>();
  for (let q = 0; q < FII.lookback; q++) for (const [k, f] of c.flows[j - q] ?? []) if (isCommonStock(k)) s.set(k, (s.get(k) ?? 0) + f[1] * (c.rows[j].get(k)?.[2] ?? 0));
  const top = [...s].filter(([k, v]) => v > 0 && c.rows[j].has(k)).sort((a, b) => b[1] - a[1]).slice(0, FII.top);
  return new Map(top.map(([k]) => [k, 1 / FII.top]));
}
export function bigTargets(c: Ctx, j: number): Map<string, number> {
  const b = c.series.get(BENCH);
  if (px(b, j) < ma(b, j, BIG.ma)) return new Map();
  const top = [...c.rows[j]].filter(([k, r]) => isCommonStock(k) && r[2] > 0).sort((a, b) => b[1][4] - a[1][4]).slice(0, BIG.top);
  return new Map(top.map(([k]) => [k, 1 / top.length]));
}
export interface SimOpts { stops?: boolean; every?: number; band?: number; costStop?: number; keep?: boolean } // keep：已持有且仍在目標的不加減碼（強勢股：讓漲多的繼續漲） // costStop：收盤跌破買進價這個比例就賣（實單規則用 0.1）

/** 逐日模擬：第 j 天收盤決定，第 j+1 天收盤成交（從 j+2 起承擔漲跌），含手續費與證交稅 */
export function simulate(c: Ctx, j0: number, pick: Picker, opts: SimOpts = {}) {
  const hold = new Map<string, { v: number; peak: number; atr: number; entry?: number }>();
  let cash = 1, traded = 0, holdN = 0, expo = 0;
  let pending: Map<string, number> | null = null; // 明天收盤要換成的目標
  const stopOut = new Set<string>(); // 明天收盤要停損賣出的
  const eq: number[] = [];
  const tax = (code: string) => (isEtf(code) ? TAX_ETF : TAX);
  for (let j = j0; j < c.N; j++) {
    // 1. 今天的漲跌
    for (const [code, h] of hold) {
      const r = ret(c.series.get(code), j);
      if (Number.isFinite(r)) h.v *= 1 + r;
      h.peak = Math.max(h.peak, px(c.series.get(code), j));
    }
    let total = cash + [...hold.values()].reduce((a, h) => a + h.v, 0);
    // 2. 執行昨天決定的交易（今天收盤價）
    for (const code of stopOut) {
      const h = hold.get(code); if (!h) continue;
      cash += h.v * (1 - FEE - tax(code)); traded += h.v; hold.delete(code);
    }
    stopOut.clear();
    if (pending) {
      total = cash + [...hold.values()].reduce((a, h) => a + h.v, 0);
      for (const [code, h] of [...hold]) {
        if (opts.keep && pending.has(code)) continue;
        const want = (pending.get(code) ?? 0) * total;
        if (want < h.v) {
          if (opts.band && want > 1e-12 && h.v - want < opts.band * total) continue; // 差距太小：不動
          const sell = h.v - want; cash += sell * (1 - FEE - tax(code)); traded += sell; h.v = want; if (want <= 1e-12) hold.delete(code); }
      }
      for (const [code, w] of pending) {
        if (opts.keep && hold.has(code)) continue;
        const want = w * total, have = hold.get(code)?.v ?? 0;
        if (want > have + 1e-12) {
          if (opts.band && want - have < opts.band * total) continue;
          const buy = Math.min(want - have, cash / (1 + FEE));
          if (buy <= 0) continue;
          cash -= buy * (1 + FEE); traded += buy;
          const s = c.series.get(code);
          const r20 = rets(s, j, 20);
          const h = hold.get(code) ?? { v: 0, peak: px(s, j), atr: r20 ? mean(r20.map(Math.abs)) : 0.02, entry: px(s, j) };
          h.v += buy; hold.set(code, h);
        }
      }
      pending = null;
    }
    total = cash + [...hold.values()].reduce((a, h) => a + h.v, 0);
    eq.push(total);
    holdN += hold.size; expo += total > 0 ? 1 - cash / total : 0;
    // 3. 收盤後：停損檢查、每週換股
    if (opts.stops) for (const [code, h] of hold) {
      const s = c.series.get(code), p = px(s, j);
      if (p < ma(s, j, 60) || p < h.peak * (1 - STEADY.stopAtr * h.atr)) stopOut.add(code);
    }
    if (opts.costStop) for (const [code, h] of hold) {
      const p = px(c.series.get(code), j);
      if (h.entry && p < h.entry * (1 - opts.costStop)) stopOut.add(code);
    }
    if ((j - j0) % (opts.every ?? STEADY.rebalanceEvery) === 0 && j < c.N - 1) pending = pick(j);
  }
  return { eq, traded, avgHold: holdN / eq.length, exposure: expo / eq.length };
}

export function stats(key: string, label: string, c: Ctx, j0: number, sim: ReturnType<typeof simulate>, bench: number[]): StrategyStats {
  const eq = sim.eq, n = eq.length;
  const r = eq.map((v, i) => (i ? v / eq[i - 1] - 1 : v - 1));
  const dd = (xs: number[]) => { let pk = xs[0], m = 0; for (const x of xs) { pk = Math.max(pk, x); m = Math.min(m, x / pk - 1); } return m; };
  const cagrOf = (xs: number[]) => (xs.length > 1 ? (xs[xs.length - 1] / xs[0]) ** (250 / (xs.length - 1)) - 1 : NaN);
  const weeks: number[] = [];
  for (let i = 5; i < n; i += 5) weeks.push(eq[i] / eq[i - 5] - 1);
  // 每月報酬和 0050 比
  const month = new Map<string, { a: number; b: number; a1: number; b1: number }>();
  for (let i = 0; i < n; i++) {
    const m = c.dates[j0 + i].slice(0, 6);
    const x = month.get(m);
    if (!x) month.set(m, { a: i ? eq[i - 1] : 1, b: i ? bench[i - 1] : 1, a1: eq[i], b1: bench[i] });
    else { x.a1 = eq[i]; x.b1 = bench[i]; }
  }
  const ms = [...month.values()];
  const half = n >> 1;
  const sd = std(r);
  return {
    key, label, days: n, total: eq[n - 1] - 1, cagr: cagrOf(eq), vol: sd * Math.sqrt(250), sharpe: (mean(r) / sd) * Math.sqrt(250), maxDd: dd(eq),
    upDays: r.filter((x) => x > 0).length / n, upWeeks: weeks.filter((x) => x > 0).length / weeks.length,
    worstDay: Math.min(...r), bestDay: Math.max(...r),
    avgHold: sim.avgHold, exposure: sim.exposure, turnover: sim.traded / mean(eq) / (n / 250) / 2,
    monthsBeat: ms.filter((x) => x.a1 / x.a > x.b1 / x.b).length, months: ms.length,
    first: { cagr: cagrOf(eq.slice(0, half + 1)), maxDd: dd(eq.slice(0, half + 1)) },
    second: { cagr: cagrOf(eq.slice(half)), maxDd: dd(eq.slice(half)) },
    equity: eq.filter((_, i) => i % 5 === 0 || i === n - 1).map((v, k, arr) => ({ date: c.dates[j0 + Math.min(n - 1, k * 5)], v: +v.toFixed(4) })).slice(0, Math.ceil(n / 5) + 1),
  };
}

/** days：新到舊、連續的交易日（和 runBacktest 一樣） */
export function runSteady(days: BtDay[], companies: Company[], opts: { now?: number; rev?: RevTable } = {}): SteadyResult {
  const c = buildCtx(days, companies, opts.rev), N = c.N;
  const j0 = Math.max(STEADY.lookback + 25, 100);
  if (N < j0 + 30) throw new Error(`交易日太少（${N}），至少要 ${j0 + 30} 天`);
  const benchS = c.series.get(BENCH);
  const regimeOk = (j: number) => { const p = px(benchS, j), m = ma(benchS, j, 60); return !(p < m); };

  const steadyPicks = (j: number): SteadyPick[] => {
    const cands: Omit<SteadyPick, "weight">[] = [];
    for (const code of c.rows[j].keys()) { const x = steadyCandidate(c, code, j); if (x) cands.push(x); }
    cands.sort((a, b) => b.score - a.score || a.vol - b.vol);
    const per = new Map<string, number>(), chosen: Omit<SteadyPick, "weight">[] = [];
    for (const x of cands) {
      if (chosen.length >= STEADY.top) break;
      if ((per.get(x.sector) ?? 0) >= STEADY.maxPerSector) continue;
      per.set(x.sector, (per.get(x.sector) ?? 0) + 1); chosen.push(x);
    }
    const w = inverseVolWeights(chosen.map((x) => x.vol), STEADY.maxWeight);
    return chosen.map((x, i) => ({ ...x, weight: w[i] }));
  };
  const steady = (useRegime: boolean): Picker => (j) => {
    const k = useRegime && !regimeOk(j) ? STEADY.regimeExposure : 1;
    return new Map(steadyPicks(j).map((p) => [p.code, p.weight * k]));
  };
  // 純低波動：成交金額達標的普通股中，近 60 日波動最小的 10 檔（同樣每產業最多 2 檔、依波動配置），不看趨勢、不停損
  const lowVol: Picker = (j) => {
    const cands: { code: string; vol: number; sector: string }[] = [];
    for (const [code, row] of c.rows[j]) {
      if (!isCommonStock(code) || !(row[4] >= STEADY.minValue)) continue;
      const r60 = rets(c.series.get(code), j, 60);
      if (r60) cands.push({ code, vol: std(r60), sector: c.sector.get(code) ?? "其他" });
    }
    cands.sort((a, b) => a.vol - b.vol);
    const per = new Map<string, number>(), chosen: typeof cands = [];
    for (const x of cands) {
      if (chosen.length >= STEADY.top) break;
      if ((per.get(x.sector) ?? 0) >= STEADY.maxPerSector) continue;
      per.set(x.sector, (per.get(x.sector) ?? 0) + 1); chosen.push(x);
    }
    const w = inverseVolWeights(chosen.map((x) => x.vol), STEADY.maxWeight);
    return new Map(chosen.map((x, i) => [x.code, w[i]]));
  };
  // 現行 App：評等「買入」中分數最高的 10 檔，等權，不停損
  const dateIdx = new Map(days.map((d, i) => [d.date, i]));
  const onOrBefore = (ymd: string) => { for (let k = 0; k < 10; k++) { const i = dateIdx.get(addDays(ymd, -k)); if (i !== undefined) return i; } return undefined; };
  const buyList: Picker = (j) => {
    const i = N - 1 - j, s = days[i].date;
    const m1 = onOrBefore(addDays(s, -28)), m3 = onOrBefore(addDays(s, -88));
    if (i + 5 >= N || m1 === undefined || m3 === undefined) return new Map();
    const inputs = buildTwInputs({
      latest: days[i].quotes, week: days[i + 5].quotes, month: days[m1].quotes, quarter: days[m3].quotes,
      flows: days.slice(i, i + 10).map((d) => d.flows), companies, tpexCodes: days[i].tpexCodes,
    });
    const buys = scoreStocks(inputs.filter((x) => !isEtf(x.code))).scored.filter((x) => x.rating === "買入").sort((a, b) => b.score - a.score).slice(0, STEADY.top);
    return new Map(buys.map((x) => [x.code, 1 / STEADY.top]));
  };
  const hold0050: Picker = () => new Map([[BENCH, 1]]);
  // 全個股（不限檔數）：每天或每週重算，已持有的用寬鬆條件，差距小於 0.5% 淨值就不動
  const widePicker = (): Picker => { let held = new Set<string>(); return (j) => { const t = wideTargets(c, j, held); held = new Set(t.keys()); return t; }; };
  // 攻守輪動 R1（見 regimeStep）：每週判斷一次
  const regimePicker = (): Picker => { let on: boolean | undefined; return (j) => { const r = regimeStep(c, j, on); on = r.on; return r.targets; }; };
  const vol60 = (code: string, j: number) => { const r60 = rets(c.series.get(code), j, 60); return r60 ? std(r60) : NaN; };
  // 方案 A（見 aPicks）
  const lowVolTrendPicks = (j: number) => aPicks(c, j);
  const lowVolTrend: Picker = (j) => lowVolTrendPicks(j);
  const lowVolTrendRegime: Picker = (j) => { const k = regimeOk(j) ? 1 : STEADY.regimeExposure; return new Map([...lowVolTrendPicks(j)].map(([code, w]) => [code, w * k])); };
  // 方案 B：同一份「買入」前 10 檔，改成依波動配置（單檔上限 maxWeight）
  const buyListVol: Picker = (j) => {
    const codes = [...buyList(j).keys()];
    const vols = codes.map((code) => vol60(code, j));
    const ok = codes.filter((_, i) => Number.isFinite(vols[i]));
    const w = inverseVolWeights(ok.map((code) => vol60(code, j)), STEADY.maxWeight);
    return new Map(ok.map((code, i) => [code, w[i]]));
  };
  // 方案 C：0050 占 coreWeight，其餘給選股
  const core = (sat: Picker): Picker => (j) => {
    const m = new Map<string, number>([[BENCH, STEADY.coreWeight]]);
    for (const [code, w] of sat(j)) m.set(code, (m.get(code) ?? 0) + w * (1 - STEADY.coreWeight));
    return m;
  };

  // 想贏 0050 的做法（研究）：1 槓桿 ETF 00631L（正 2）；2 0050 跌破均線就減碼
  const LEV = "00631L";
  const aboveMa = (n: number) => (j: number) => { const p = px(benchS, j), m = ma(benchS, j, n); return !(p < m); };
  const timing = (n: number, off: number): Picker => (j) => new Map([[BENCH, aboveMa(n)(j) ? 1 : off]]);
  const levTiming = (n: number): Picker => (j) => (aboveMa(n)(j) ? new Map([[LEV, 1]]) : new Map());
  const half: Picker = () => new Map([[BENCH, 0.5], [LEV, 0.5]]);

  // 不用槓桿的做法（研究）：大型股動能、相對強度、ETF 輪動，以及和 0050 搭配
  const momRet = (code: string, j: number) => { const s = c.series.get(code); return px(s, j) / px(s, j - STEADY.lookback) - 1; };
  const largeCapMom = (pool: number, top: number, needAbove0050: boolean): Picker => (j) => {
    const rows = [...c.rows[j]].filter(([code, r]) => isCommonStock(code) && r[4] >= STEADY.minValue).sort((a, b) => b[1][4] - a[1][4]).slice(0, pool);
    const b = momRet(BENCH, j);
    const cands: { code: string; m: number; sector: string }[] = [];
    for (const [code] of rows) {
      const sr = c.series.get(code), p = px(sr, j);
      const m = momRet(code, j);
      if (!Number.isFinite(m) || m <= 0 || !(p > ma(sr, j, 60))) continue;
      if (needAbove0050 && !(m > b)) continue;
      cands.push({ code, m, sector: c.sector.get(code) ?? "其他" });
    }
    cands.sort((x, y) => y.m - x.m);
    const per = new Map<string, number>(), chosen: typeof cands = [];
    for (const x of cands) {
      if (chosen.length >= top) break;
      if ((per.get(x.sector) ?? 0) >= STEADY.maxPerSector) continue;
      per.set(x.sector, (per.get(x.sector) ?? 0) + 1); chosen.push(x);
    }
    return new Map(chosen.map((x) => [x.code, 1 / top]));
  };
  // ETF 輪動：排除槓桿與反向（代號結尾 L／R），近 90 日報酬最強的 3 檔，要站上 60 日線
  const etfRotation: Picker = (j) => {
    const cands: { code: string; m: number }[] = [];
    for (const [code, r] of c.rows[j]) {
      if (!isEtf(code) || /[LR]$/.test(code) || !(r[4] >= 1e8)) continue;
      const sr = c.series.get(code), m = momRet(code, j);
      if (Number.isFinite(m) && m > 0 && px(sr, j) > ma(sr, j, 60)) cands.push({ code, m });
    }
    cands.sort((x, y) => y.m - x.m);
    const top = cands.slice(0, 3);
    return new Map(top.map((x) => [x.code, 1 / 3]));
  };
  const mix = (a: Picker, wa: number, b: Picker): Picker => (j) => {
    const m = new Map<string, number>();
    for (const [code, w] of a(j)) m.set(code, (m.get(code) ?? 0) + w * wa);
    for (const [code, w] of b(j)) m.set(code, (m.get(code) ?? 0) + w * (1 - wa));
    return m;
  };
  const bigWk = largeCapMom(100, 10, false), bigRs = largeCapMom(150, 10, true);

  const benchSim = simulate(c, j0, hold0050);
  const out: StrategyStats[] = [];
  const add = (key: string, label: string, p: Picker, o?: SimOpts) => out.push(stats(key, label, c, j0, simulate(c, j0, p, o), benchSim.eq));
  add("steady", "穩健（趨勢平滑＋低波動配置＋停損＋大盤濾網）", steady(true), { stops: true });
  add("steadyNoRegime", "穩健但不看大盤", steady(false), { stops: true });
  add("steadyNoStop", "穩健但不停損", steady(true));
  add("lowVol", "純低波動（不看趨勢、不停損）", lowVol);
  add("buyList", "現行 App「買入」前 10 檔（等權）", buyList);
  add("A_lowVolTrend", "A 低波動為主＋趨勢為輔（排除年化趨勢 >100%）", lowVolTrend);
  add("A_lowVolTrendRegime", "A＋大盤濾網", lowVolTrendRegime);
  add("B_buyListVol", "B 現行買入＋依波動配置", buyListVol);
  add("C_coreBuy", "C 0050 七成＋買入三成", core(buyList));
  add("C_coreA", "C 0050 七成＋A 三成", core(lowVolTrend));
  add("T60_off", "2 0050 跌破 60 日線全賣（站回再買）", timing(60, 0));
  add("T60_half", "2 0050 跌破 60 日線減半", timing(60, 0.5));
  add("T120_off", "2 0050 跌破 120 日線全賣", timing(120, 0));
  if (c.series.has(LEV)) {
    add("L_hold", "1 抱 00631L（正 2）", (() => new Map([[LEV, 1]])) as Picker);
    add("L_half", "1 0050 五成＋00631L 五成", half);
    add("L_T60", "1＋2 00631L，0050 跌破 60 日線全賣", levTiming(60));
  }
  add("R1_regime", "R1 攻守輪動（進攻 0050 七成＋A 三成，防守 0050 四成＋A 四成）", regimePicker());
  add("W1_wideDaily", "W1 全個股不限檔數（每天局部修正）", widePicker(), { every: 1, band: STEADY.wideBand });
  add("W2_wideWeekly", "W2 全個股不限檔數（每週修正）", widePicker(), { every: 5, band: STEADY.wideBand });
  add("Q0_capTop50", "Q0 市值前 50 檔依市值配置（自組權值股，不調整）", (j) => leadTargets(c, j, { tilts: false }).targets, { band: LEAD.band });
  add("Q1_capTrend", "Q1 同上＋趨勢打折留現金", (j) => leadTargets(c, j, { tilts: false, trend: "cash" }).targets, { band: LEAD.band });
  add("Q2_lead", "Q2 第一版：市值前 50＋趨勢打折留現金＋外資、投信、走勢品質", (j) => leadTargets(c, j, { trend: "cash" }).targets, { band: LEAD.band });
  add("Q3_lead30", "Q3 第一版，只取市值前 30", (j) => leadTargets(c, j, { universe: 30, trend: "cash" }).targets, { band: LEAD.band });
  add("Q4_tiltsOnly", "Q4 市值前 50＋外資、投信、走勢品質（不看趨勢）", (j) => leadTargets(c, j, { trend: "off" }).targets, { band: LEAD.band });
  add("Q5_lead", "Q5 權值強化（市值前 50＋趨勢轉移權重、外資、投信、走勢品質，永遠滿倉）", (j) => leadTargets(c, j).targets, { band: LEAD.band });
  add("Q6_lead30", "Q6 Q5 只取市值前 30", (j) => leadTargets(c, j, { universe: 30 }).targets, { band: LEAD.band });
  // AI 供應鏈回測（使用者 10/26 指定）：AI 清單（偏事後諸葛，見 AI_GROUPS）對照一般電子股與 0050。每月（20 個交易日）調整，差距 0.5% 內不動
  const aiOpt = { every: 20, band: LEAD.band };
  add("AI1_equal", "AI1 AI 供應鏈 51 檔等權（月調）", (j) => aiTargets(c, j, { weight: "equal" }), aiOpt);
  add("AI2_cap", "AI2 AI 供應鏈依市值配置（單檔上限 35%，月調）", (j) => aiTargets(c, j, { weight: "cap" }), aiOpt);
  add("AI3_capTrend", "AI3 AI 供應鏈依市值＋趨勢轉移（月調）", (j) => aiTargets(c, j, { weight: "cap", trend: true }), aiOpt);
  add("AI4_top20", "AI4 AI 供應鏈市值前 20 檔依市值配置（月調）", (j) => aiTargets(c, j, { weight: "cap", topN: 20 }), aiOpt);
  add("AI5_min1", "AI5 參考：AI2 但比重低於 1% 的不買、分給其他檔（11/9 試過，使用者選回零頭照買）", (j) => aiTargets(c, j, { weight: "cap", minWeight: AI_MIN_WEIGHT }), aiOpt);
  add("E1_elecCap", "E1 對照：電子相關產業市值前 50 檔依市值配置（月調）", (j) => aiTargets(c, j, { pool: "elec", weight: "cap" }), aiOpt);
  add("E2_elecEqual", "E2 對照：電子相關產業成交金額夠大者前 50 檔等權（月調）", (j) => aiTargets(c, j, { pool: "elec", weight: "equal" }), aiOpt);
  add("N1_bigMomWk", "N1 大型股動能（成交金額前 100，近 90 日最強 10 檔，每週換）", bigWk);
  add("N1_bigMomMo", "N1 同上，每月換（約 20 個交易日）", bigWk, { every: 20 });
  add("N2_relStrength", "N2 相對強度（前 150 大，需贏過 0050，每月換）", bigRs, { every: 20 });
  add("N3_etfRotation", "N3 ETF 輪動（近 90 日最強 3 檔，不含槓桿反向，每月換）", etfRotation, { every: 20 });
  add("N4_half0050_bigMo", "N4 0050 五成＋大型股動能五成（月換）", mix(hold0050, 0.5, bigWk), { every: 20 });
  add("N5_half0050_A", "N5 0050 五成＋A 五成", mix(hold0050, 0.5, lowVolTrend));
  add("N6_half0050_etf", "N6 0050 五成＋ETF 輪動五成（月換）", mix(hold0050, 0.5, etfRotation), { every: 20 });
  add("U1_real", "U1 我的實單規則（App 買入候選、每產業 ≤3 檔、分數前 8 檔等權、跌破成本 10% 停損、每週換）", (j) => realTargets(days, companies, c, j), { every: REAL.every, costStop: REAL.stop });
  // 使用者 11/04 問：實單規則改成每天微調（像全個股那樣，差距小於淨值 0.5% 就不動）會怎樣
  // 使用者 11/04：「剛轉強」虛擬 ETF 候選規則，先回測再決定是否新增
  add("T1_turnRaw", "T1 原版剛轉強（站上 20 日線、MACD 翻正、法人買超；持有 20 天或跌 8% 出場，每檔 9%）", turnPicker(c, { strict: false, regime: false }), { every: 1, band: TURN2.band });
  add("T1_hold10", "T1-10 原版剛轉強，持有 10 天或跌 8% 出場", turnPicker(c, { strict: false, regime: false, hold: 10 }), { every: 1, band: TURN2.band });
  add("T1_hold40", "T1-40 原版剛轉強，持有 40 天或跌 8% 出場", turnPicker(c, { strict: false, regime: false, hold: 40 }), { every: 1, band: TURN2.band });
  add("T1_trend", "T1-趨勢 原版剛轉強，不限天數，收盤跌破 20 日線或跌 8% 才出場", turnPicker(c, { strict: false, regime: false, exit: "trend" }), { every: 1, band: TURN2.band });
  add("T1_hybrid", "T1-混合 原版剛轉強，滿 20 天後還在 20 日線上就續抱，跌破或跌 8% 才出場", turnPicker(c, { strict: false, regime: false, exit: "hybrid" }), { every: 1, band: TURN2.band });
  // 12/3 使用者：比較停損方式。進場完全同原版剛轉強（沒有大盤濾網、每天不限新增檔數、每檔 9%、最多 10 檔），只改出場：
  // 固定（買進價 −8%）／移動（最高收盤往下 8、10、12、15、20%，另加 −8% 固定）／獲利達 10、15%＋後才啟動移動／達標先賣（+10% 且跌破 5 日線）。
  // 對照：T1_turnRaw（持有 20 天或跌 8%）、T1_trend（跌破 20 日線或跌 8%）、T1_hybrid（滿 20 天後跌破 20 日線或跌 8%）
  for (const v of STOP_VARIANTS) add(v.key, v.label, turnPicker(c, { strict: false, regime: false, exit: v.exit, trail: v.trail, lockGain: v.lockGain, halfGain: v.halfGain, halfKd: v.halfKd }), { every: 1, band: TURN2.band });
  add("T4_turnV2", "T4 剛轉強 v2：0050 跌破 40 日線不買新的、移動停損 12%（買進價 −8% 照樣停損）、每天最多新增 4 檔", turnPicker(c, { strict: false, regime: true, regimeMa: TURNV2.regimeMa, exit: "trail", trail: TURNV2.trail, perDay: TURNV2.perDay }), { every: 1, band: TURN2.band });
  add("T2_turnPlus", "T2 轉強精選（上升趨勢＋成交金額 ≥5 億＋外資連買＋不過熱；-7% 停損、跌破 20 日線、停利、時間停損；0050 跌破 60 日線不開新倉）", turnPicker(c, { strict: true, regime: true }), { every: 1, band: TURN2.band });
  add("T3_turnPlusNoRegime", "T3 轉強精選但不看大盤", turnPicker(c, { strict: true, regime: false }), { every: 1, band: TURN2.band });
  add("U2_realDaily", "U2 實單規則改成每天微調（差距 <0.5% 不動，其餘同 U1）", (j) => realTargets(days, companies, c, j), { every: 1, band: STEADY.wideBand, costStop: REAL.stop });
  add("U3_realDailyFull", "U3 實單規則每天完全照目標換（不留差距，看手續費拖累）", (j) => realTargets(days, companies, c, j), { every: 1, costStop: REAL.stop });
  add("N7_half0050_rs", "N7 0050 五成＋相對強度五成（月換）", mix(hold0050, 0.5, bigRs), { every: 20 });
  // 雙引擎（使用者 11/14 同意上線觀察）：有歷史月營收才算。成長組單獨、各半（上線版）、成長 3 低波 7、三分（含 0050）
  if (c.rev) {
    const dOpt = { every: DUAL.every, band: DUAL.band };
    add("G1_growth", "G1 成長組單獨（營收年增＋營收創高＋外資買超，前 20 檔，月調）", dualPicker(c, 1, 0), dOpt);
    add("D1_dual", "D1 雙引擎（成長組五成＋低波動方案 A 五成）", dualPicker(c, DUAL.growth, DUAL.steady), dOpt);
    add("D2_dual37", "D2 雙引擎偏穩（成長三成＋低波動七成）", dualPicker(c, 0.3, 0.7), dOpt);
    add("D3_third", "D3 三分（0050、成長、低波動各三分之一）", dualPicker(c, 1 / 3, 1 / 3, 1 / 3), dOpt);
    add("D4_dualPlus", "D4 雙引擎＋的法人部分（低波動組也要外資近 60 日沒有賣超；新聞否決無法回測）", dualPicker(c, DUAL.growth, DUAL.steady, 0, { foreignOk: true }), dOpt);
  }
  // 強勢股（使用者 11/27）：移動停損 8%（創新高停損價跟著拉高），每天重新評估；比較停損幅度、大盤濾網、跌破 20 日線出場、只做個股
  const mOpt = { every: 1, keep: true };
  add("M1_mom", "M1 強勢股（個股＋ETF，近 20 日漲 20% 以上、創 20 日新高、量能 1.5 倍，移動停損 8%，每檔 10% 最多 10 檔）", momPicker(c), mOpt);
  add("M2_mom12", "M2 強勢股，移動停損 12%", momPicker(c, { trail: 0.12 }), mOpt);
  add("M3_momRegime", "M3 強勢股＋大盤濾網（0050 跌破 60 日線不開新倉）", momPicker(c, { regime: true }), mOpt);
  add("M4_momMa20", "M4 強勢股，另外收盤跌破 20 日線也出場", momPicker(c, { ma20Exit: true }), mOpt);
  add("M5_momStock", "M5 強勢股只做個股（不含 ETF）", momPicker(c, { etf: false }), mOpt);
  add("M7_momRegime40", "M7 強勢股＋大盤濾網改 40 日線（0050 跌破 40 日線不開新倉；觀察組現行規則）", momPicker(c, { regime: true, regimeMa: MOM.regimeMa }), mOpt);
  add("F1_fii20", "F1 外資近 20 日買超最多前 10 檔等權，每 5 日換（外資買超組）", (j) => fiiTargets(c, j), { every: FII.every });
  add("B1_big50", "B1 成交金額前 50 大等權，每 5 日換，0050 跌破 60 日線放現金（大型股組）", (j) => bigTargets(c, j), { every: BIG.every });
  add("M6_momLong", "M6 第一版強勢股（近 60 日漲 15%、60 日新高附近、多頭排列；移動停損 8%）", momPicker(c, { style: "long" }), mOpt);
  out.push(stats("0050", "買進持有 0050", c, j0, benchSim, benchSim.eq));

  const last = N - 1;
  return {
    version: 1, generatedAt: opts.now ?? Date.now(), from: c.dates[j0], to: c.dates[last], days: N - j0,
    params: STEADY, strategies: out,
    latest: { date: c.dates[last], regimeOk: regimeOk(last), picks: steadyPicks(last) },
  };
}

const pc = (x: number, d = 1) => (Number.isFinite(x) ? `${x >= 0 ? "+" : ""}${(x * 100).toFixed(d)}%` : "—");

/** 給 Actions 紀錄看的文字表 */
export function formatSteady(r: SteadyResult): string[] {
  const out = [`穩健選股回測：${r.from} ~ ${r.to}，${r.days} 個交易日（含手續費、證交稅，隔天收盤成交）`];
  for (const s of r.strategies) {
    out.push(`${s.label}｜總報酬 ${pc(s.total)} 年化 ${pc(s.cagr)} 年化波動 ${pc(s.vol)} 夏普 ${s.sharpe.toFixed(2)} 最大回檔 ${pc(s.maxDd)}｜上漲天數 ${pc(s.upDays, 0)} 上漲週數 ${pc(s.upWeeks, 0)} 最差一天 ${pc(s.worstDay)}｜月報酬贏 0050 ${s.monthsBeat}/${s.months}｜平均持股 ${s.avgHold.toFixed(1)} 檔 持股比重 ${pc(s.exposure, 0)} 年換手 ${s.turnover.toFixed(1)} 倍｜前半 年化 ${pc(s.first.cagr)} 回檔 ${pc(s.first.maxDd)}／後半 年化 ${pc(s.second.cagr)} 回檔 ${pc(s.second.maxDd)}`);
  }
  out.push(`最新（${r.latest.date}，大盤濾網${r.latest.regimeOk ? "通過" : "未通過：持股減半"}）：` + r.latest.picks.map((p) => `${p.code}${p.name}（${p.sector}）年化趨勢 ${pc(p.slope, 0)} R² ${p.r2.toFixed(2)} 權重 ${pc(p.weight, 0)}`).join("；"));
  return out;
}
