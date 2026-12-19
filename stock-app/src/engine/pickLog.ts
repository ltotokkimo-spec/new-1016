// 推薦績效追蹤：每天收盤後把 App 的「買入」名單記下來（只新增、不覆蓋），之後每天更新每筆推薦持有 5／10／20 個交易日的報酬，
// 和同期加權指數、0050 比較。由 GitHub Actions 的每日回測（tools/backtest.ts）計算，App 只下載結果顯示。
//
// 報酬算法：
// - 每天的漲跌用證交所／櫃買公布的「漲跌」連乘（對除權息後的參考價計算），配息、除權不會被算成下跌（和回測一樣）。
// - 試算金額每筆 1 萬元，股數＝1 萬 ÷ 推薦價（無條件捨去，可以是零股）；手續費 0.1425%，整股最低 20 元、零股最低 1 元；
//   賣出證交稅股票 0.3%、ETF 0.1%。淨報酬＝（賣出金額 − 手續費 − 證交稅）÷（買進金額＋手續費）− 1。
// - 停損：推薦價 −8%。資料只有每日收盤（沒有盤中最低價），所以「觸及停損」用收盤價判斷，並以那天收盤價出場試算。
// - 加權指數、0050 的報酬是不含成本的同期漲跌；超額報酬＝推薦的淨報酬 − 基準報酬。

export const PICK_HORIZONS = [5, 10, 20] as const;
export type PickH = (typeof PICK_HORIZONS)[number];
export const PICK_NOTIONAL = 10_000; // 每筆試算金額（元）
export const PICK_STOP = 0.08; // 停損：推薦價 −8%
export const FEE_RATE = 0.001425;
export const FEE_MIN_LOT = 20; // 整股最低手續費
export const FEE_MIN_ODD = 1; // 零股最低手續費
export const TAX_STOCK = 0.003;
export const TAX_ETF = 0.001;
// 美股（使用者 11/7 指定）：每筆 1,000 美元、可買小數股；複委託手續費買賣各 0.1%、沒有最低；美國沒有證交稅；不含匯差
export const US_NOTIONAL = 1_000;
export const US_FEE_RATE = 0.001;
export const ETF_TOP_N = 10; // ETF 沒有「買入」評等：記下每天分數最高的 10 檔（使用者 11/7 指定）

/** 三本推薦紀錄：台股個股「買入」、台股 ETF 分數前 10 名、美股「買入」 */
export type PickBook = "TW" | "ETF" | "US" | "TURN";
export const PICK_BOOKS: PickBook[] = ["TW", "ETF", "US", "TURN"];
export const BOOK_INFO: Record<PickBook, { label: string; source: "買入" | "分數前10" | "剛轉強"; rule: string; files: { log: string; final: string; perf: string; csv: string }; bench: [string, string]; currency: "TWD" | "USD" }> = {
  TW: { label: "台股", source: "買入", rule: "每個交易日收盤後，記下 App 評為「買入」的全部股票（不含 ETF）；推薦價為當日收盤，停損為推薦價 −8%。", files: { log: "picks.json", final: "picks-final.json", perf: "picks-perf.json", csv: "picks.csv" }, bench: ["加權指數", "0050"], currency: "TWD" },
  ETF: { label: "ETF", source: "分數前10", rule: `ETF 沒有「買入」評等，每個交易日收盤後記下 ETF 分數最高的 ${ETF_TOP_N} 檔（只當參考）；推薦價為當日收盤，停損為推薦價 −8%。`, files: { log: "picks-etf.json", final: "picks-final-etf.json", perf: "picks-perf-etf.json", csv: "picks-etf.csv" }, bench: ["加權指數", "0050"], currency: "TWD" },
  // 12/3 使用者要求：剛轉強的選股也追蹤 5／10／20 日，過一陣子比較選股有沒有比較好
  TURN: { label: "剛轉強", source: "剛轉強", rule: "每個交易日收盤後，記下 App「剛轉強」名單裡的全部股票（MACD 剛翻正、站上 20 日線附近、RSI 未過熱，不含 ETF）；推薦價為當日收盤，停損為推薦價 −8%（這裡只用固定 −8% 衡量選股本身，實際操作的移動停損 12% 看剛轉強觀察組合）。", files: { log: "picks-turn.json", final: "picks-final-turn.json", perf: "picks-perf-turn.json", csv: "picks-turn.csv" }, bench: ["加權指數", "0050"], currency: "TWD" },
  US: { label: "美股", source: "買入", rule: "每個美股交易日收盤後，記下 App 評為「買入」的全部美股（App 內建的美股清單）；推薦價為當日收盤，停損為推薦價 −8%。", files: { log: "picks-us.json", final: "picks-final-us.json", perf: "picks-perf-us.json", csv: "picks-us.csv" }, bench: ["S&P 500（SPY）", "那斯達克 100（QQQ）"], currency: "USD" },
};

/** 一筆推薦（記下來之後永遠不改） */
export interface PickRec {
  id: string; // 日期-代號
  date: string; // 推薦日（資料日）YYYYMMDD
  code: string;
  name: string;
  market: "TWSE" | "TPEX" | "US";
  price: number; // 推薦價＝推薦日收盤
  stop: number; // 停損價
  score: number;
  reasons: string[];
  dataDate: string; // 評分用的資料日（行情與三大法人）
  source: "買入" | "分數前10" | "剛轉強";
  /** 12/19 使用者同意（研究對話提議）：推薦當時的標籤，之後週報 7-2 依標籤分組看勝率；只記錄、不影響評等。12/19 之後下一個交易日起的新推薦才有 */
  tags?: PickTags;
}

/** 推薦當時的標籤（缺資料的欄位留空，不猜） */
export interface PickTags {
  votes?: number; // 模型看多票數（高波動已扣 1 票後，和 App 顯示一樣）；模型池沒有收錄的不填
  votesOrig?: number; // 扣票前的原始票數
  of?: number; // 模型總數
  disposal?: "處置中" | "即將處置" | "注意" | "無"; // 處置／注意股狀態
  flowSellBuy?: boolean; // 外資賣、投信買（flow-tags 有標）
  above40?: boolean; // 0050 收盤在 40 日均線之上
  ret1w?: number; // 推薦當時近 1 週漲幅（已還原除權息，小數）
  asOf?: { model?: string; disposal?: string; flow?: string }; // 各標籤資料的日期
}

/** 外部標籤資料（研究對話每天產生的 json），只取需要的欄位 */
export interface TagSources {
  model?: { asOf: string; views: Record<string, { votes?: number; of?: number; vol_pct?: number }> };
  disposal?: { asOf: string; stocks: Record<string, { status?: string }> };
  flow?: { asOf: string; stocks: Record<string, { tag?: string }> };
  above40?: boolean;
}

/** 一檔推薦當時的標籤：票數扣法和 App（voteView）一樣，vol_pct ≥ 0.9 且有票才扣 1 票 */
export function pickTagsOf(code: string, ret1w: number | undefined, src: TagSources): PickTags {
  const t: PickTags = {};
  const v = src.model?.views[code];
  if (v && typeof v.votes === "number") {
    const ded = v.votes >= 1 && typeof v.vol_pct === "number" && v.vol_pct >= 0.9;
    t.votes = ded ? Math.max(0, v.votes - 1) : v.votes;
    t.votesOrig = v.votes;
    if (typeof v.of === "number") t.of = v.of;
  }
  if (src.disposal) { const st = src.disposal.stocks[code]?.status; t.disposal = st === "處置中" || st === "即將處置" || st === "注意" ? st : "無"; }
  if (src.flow) t.flowSellBuy = src.flow.stocks[code]?.tag === "外資賣投信買";
  if (typeof src.above40 === "boolean") t.above40 = src.above40;
  if (typeof ret1w === "number" && Number.isFinite(ret1w)) t.ret1w = Math.round(ret1w * 10000) / 10000;
  const asOf = { ...(src.model ? { model: src.model.asOf } : {}), ...(src.disposal ? { disposal: src.disposal.asOf } : {}), ...(src.flow ? { flow: src.flow.asOf } : {}) };
  if (Object.keys(asOf).length) t.asOf = asOf;
  return t;
}

/** 標籤資料要是推薦日當天或之前 5 天內的（太舊就不用，免得標錯） */
export function freshTagSource<T extends { asOf?: unknown }>(j: T | undefined, date: string): (T & { asOf: string }) | undefined {
  const a = j?.asOf;
  if (typeof a !== "string" || !/^\d{8}$/.test(a) || a > date) return undefined;
  const ms = (x: string) => Date.parse(`${x.slice(0, 4)}-${x.slice(4, 6)}-${x.slice(6, 8)}`);
  return (ms(date) - ms(a)) / 86_400_000 <= 5 ? (j as T & { asOf: string }) : undefined;
}

export interface PickLog {
  version: 1;
  start: string; // 第一天記錄的日期
  rule: string; // 記錄規則說明（顯示在 App）
  picks: PickRec[];
}

export const emptyLog = (book: PickBook = "TW"): PickLog => ({ version: 1, start: "", rule: BOOK_INFO[book].rule, picks: [] });

/** 當天的推薦加進紀錄：同一天已經記過就不重記；既有紀錄一筆都不改、不刪 */
export function appendPicks(log: PickLog, date: string, picks: Omit<PickRec, "id" | "date" | "stop" | "source">[], source: PickRec["source"] = "買入"): { log: PickLog; added: number } {
  if (!picks.length || log.picks.some((p) => p.date === date)) return { log, added: 0 };
  if (log.picks.length && date < log.picks[log.picks.length - 1].date) return { log, added: 0 }; // 只往後新增，不補過去的日子
  const add: PickRec[] = picks.map((p) => ({ ...p, id: `${date}-${p.code}`, date, stop: Math.round(p.price * (1 - PICK_STOP) * 100) / 100, source }));
  return { log: { ...log, start: log.start || date, picks: [...log.picks, ...add] }, added: add.length };
}

/** 確認新紀錄包含舊紀錄的每一筆而且內容沒變（防止程式錯誤覆蓋或刪除舊紀錄） */
export function assertAppendOnly(before: PickLog, after: PickLog): void {
  const m = new Map(after.picks.map((p) => [p.id, JSON.stringify(p)]));
  for (const p of before.picks) if (m.get(p.id) !== JSON.stringify(p)) throw new Error(`推薦紀錄 ${p.id} 被改動或刪除`);
}

/** 試算一筆買賣的淨報酬（含手續費、證交稅；零股最低手續費 1 元、整股 20 元） */
export function netReturn(buy: number, sell: number, etf = false, notional = PICK_NOTIONAL): { shares: number; net: number } {
  const shares = Math.max(1, Math.floor(notional / buy));
  const fee = (v: number) => Math.max(shares >= 1000 ? FEE_MIN_LOT : FEE_MIN_ODD, Math.round(v * FEE_RATE));
  const bv = buy * shares, sv = sell * shares;
  const cost = bv + fee(bv);
  const back = sv - fee(sv) - Math.round(sv * (etf ? TAX_ETF : TAX_STOCK));
  return { shares, net: back / cost - 1 };
}

/** 美股：1,000 美元買小數股，買賣各收 0.1% 手續費（沒有最低），沒有證交稅 */
export function netReturnUs(buy: number, sell: number, notional = US_NOTIONAL): { shares: number; net: number } {
  const shares = notional / buy;
  const bv = buy * shares, sv = sell * shares;
  return { shares, net: (sv - sv * US_FEE_RATE) / (bv + bv * US_FEE_RATE) - 1 };
}

const netOf = (p: Pick<PickRec, "code" | "market">, buy: number, sell: number) => (p.market === "US" ? netReturnUs(buy, sell).net : netReturn(buy, sell, /^00\d/.test(p.code)).net);

/** 一檔股票從推薦日之後每個交易日的「累積漲跌倍數」（相對推薦價，已排除除權息） */
export interface PathPoint { date: string; f: number } // f：相對推薦日收盤的倍數（1.05＝+5%）

export interface HorizonResult {
  ret: number; // 持有到第 h 天收盤的毛報酬（不含成本）
  net: number; // 淨報酬（扣成本）
  taiex?: number; // 同期加權指數報酬
  b0050?: number; // 同期 0050 報酬
  exTaiex?: number; // 超額報酬（淨報酬 − 加權）
  ex0050?: number;
  stopHit: boolean; // 期間收盤曾跌破停損
  stopNet?: number; // 照停損出場的淨報酬（第一次跌破那天收盤賣）；沒觸及＝持有到期的淨報酬
  stopDate?: string;
}
export interface PickPerf extends PickRec {
  elapsed: number; // 推薦後已經過幾個交易日
  lastDate?: string;
  curRet?: number; // 到最新收盤的毛報酬
  curNet?: number;
  h: Partial<Record<PickH, HorizonResult>>; // 只有已經滿 h 天的才有
}

/** 算一筆推薦的績效；path 是推薦日之後（不含推薦日）依日期排列的累積倍數，bench 同理 */
export function evaluatePick(p: PickRec, path: PathPoint[], taiex: Map<string, number>, b0050: Map<string, number>): PickPerf {
  const out: PickPerf = { ...p, elapsed: path.length, h: {} };
  if (path.length) {
    const last = path[path.length - 1];
    out.lastDate = last.date;
    out.curRet = last.f - 1;
    out.curNet = netOf(p, p.price, p.price * last.f);
  }
  const stopF = p.stop / p.price;
  for (const h of PICK_HORIZONS) {
    if (path.length < h) continue;
    const seg = path.slice(0, h), end = seg[h - 1];
    const hit = seg.find((x) => x.f <= stopF + 1e-9);
    const net = netOf(p, p.price, p.price * end.f);
    const t = taiex.get(end.date), b = b0050.get(end.date);
    out.h[h] = {
      ret: end.f - 1, net,
      ...(t !== undefined ? { taiex: t, exTaiex: net - t } : {}),
      ...(b !== undefined ? { b0050: b, ex0050: net - b } : {}),
      stopHit: !!hit,
      stopNet: hit ? netOf(p, p.price, p.price * hit.f) : net,
      ...(hit ? { stopDate: hit.date } : {}),
    };
  }
  return out;
}

/**
 * 定案結果（11/8 加）：每筆推薦滿 5／10／20 個交易日時，把那個持有期間的結果存下來，之後一律沿用、不再重算。
 * 原因：雲端只下載最近一段股價（美股約 9 個月、台股約 2 年），太舊的推薦重算會找不到推薦日的價格或算錯。
 * 和推薦紀錄一樣只新增、不改。
 */
export interface FinalLog { version: 1; results: Record<string, Partial<Record<PickH, HorizonResult>>> }
export const emptyFinal = (): FinalLog => ({ version: 1, results: {} });

/** 把剛算出來、還沒定案的持有期間結果加進定案；已定案的一個字都不改 */
export function freezeResults(prev: FinalLog, rows: PickPerf[]): { final: FinalLog; added: number } {
  const results: FinalLog["results"] = { ...prev.results };
  let added = 0;
  for (const r of rows) for (const h of PICK_HORIZONS) {
    const x = r.h[h];
    if (!x || results[r.id]?.[h]) continue;
    results[r.id] = { ...results[r.id], [h]: x };
    added++;
  }
  return { final: { version: 1, results }, added };
}

/** 確認舊的定案結果都還在而且沒被改 */
export function assertFinalAppendOnly(before: FinalLog, after: FinalLog): void {
  for (const [id, hs] of Object.entries(before.results))
    for (const [h, x] of Object.entries(hs)) if (JSON.stringify(after.results[id]?.[Number(h) as PickH]) !== JSON.stringify(x)) throw new Error(`定案結果 ${id} ${h} 日被改動或刪除`);
}

/** 已定案的持有期間一律用定案值（重算結果可能因為舊股價已不在下載範圍而缺漏或不同） */
export function applyFinal(r: PickPerf, final: FinalLog): PickPerf {
  const f = final.results[r.id];
  if (!f) return r;
  const h = { ...r.h, ...f };
  const done = Math.max(...PICK_HORIZONS.filter((x) => h[x]), 0);
  return { ...r, h, elapsed: Math.max(r.elapsed, done) };
}

export interface PerfStat {
  n: number; // 已滿 h 天的筆數
  win: number; // 淨報酬 > 0 的比例
  avg: number; // 平均淨報酬
  avgExTaiex?: number;
  avgEx0050?: number;
  worst?: { id: string; name: string; code: string; date: string; net: number }; // 最大單筆虧損（淨報酬最低）
  stopRate: number; // 期間收盤曾跌破停損的比例
  avgStopNet: number; // 照停損出場的平均淨報酬
  benchTaiex?: number; // 同期加權平均報酬
  bench0050?: number;
}

/**
 * 首次推薦：連續好幾天都在買入名單的股票，只算進入名單的第一天；掉出名單後再回來，算新的一次。
 * 判斷方式：前一個記錄日的名單裡沒有這檔（第一個記錄日全部算首次）。
 */
export function firstPickIds(rows: Pick<PickRec, "id" | "date" | "code">[]): Set<string> {
  const byDate = new Map<string, Set<string>>();
  for (const r of rows) { let s = byDate.get(r.date); if (!s) byDate.set(r.date, (s = new Set())); s.add(r.code); }
  const dates = [...byDate.keys()].sort();
  const prevOf = new Map(dates.map((d, i) => [d, i ? byDate.get(dates[i - 1])! : undefined]));
  return new Set(rows.filter((r) => !prevOf.get(r.date)?.has(r.code)).map((r) => r.id));
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);

export function perfStats(rows: PickPerf[], h: PickH, from?: string, to?: string): PerfStat {
  const rs = rows.filter((r) => r.h[h] && (!from || r.date >= from) && (!to || r.date <= to));
  const H = rs.map((r) => r.h[h]!);
  const nets = H.map((x) => x.net);
  let worst: PerfStat["worst"];
  rs.forEach((r) => { const x = r.h[h]!.net; if (!worst || x < worst.net) worst = { id: r.id, name: r.name, code: r.code, date: r.date, net: x }; });
  const def = (xs: (number | undefined)[]) => { const v = xs.filter((x): x is number => x !== undefined); return v.length ? mean(v) : undefined; };
  return {
    n: rs.length,
    win: rs.length ? nets.filter((x) => x > 0).length / rs.length : NaN,
    avg: mean(nets),
    avgExTaiex: def(H.map((x) => x.exTaiex)),
    avgEx0050: def(H.map((x) => x.ex0050)),
    worst: worst && worst.net < 0 ? worst : undefined,
    stopRate: rs.length ? H.filter((x) => x.stopHit).length / rs.length : NaN,
    avgStopNet: mean(H.map((x) => x.stopNet ?? x.net)),
    benchTaiex: def(H.map((x) => x.taiex)),
    bench0050: def(H.map((x) => x.b0050)),
  };
}

/** 給 App 下載的結果 */
/** 全部股票對照：n 檔、勝率（淨報酬 > 0 的比例）、平均淨報酬、平均毛報酬、期間跌破停損的比例 */
export interface BaseStat { n: number; win: number; avg: number; ret: number; stop: number }

/** 一個推薦日的全部股票對照（純函式，回測與測試共用）：每檔當成那天收盤「推薦」，用 evaluatePick 同一套算法 */
export function baselineOf(date: string, universe: { code: string; close: number }[], pathOf: (code: string, from: string) => PathPoint[]): Partial<Record<PickH, BaseStat>> {
  const acc: Record<number, { n: number; win: number; net: number; ret: number; stop: number }> = {};
  const none = new Map<string, number>();
  for (const u of universe) {
    if (!(u.close > 0)) continue;
    const r = evaluatePick({ id: `${date}-${u.code}`, date, code: u.code, name: "", market: "TWSE", price: u.close, stop: u.close * (1 - PICK_STOP), score: 0, reasons: [], dataDate: date, source: "買入" }, pathOf(u.code, date), none, none);
    for (const h of PICK_HORIZONS) {
      const x = r.h[h];
      if (!x) continue;
      const a = (acc[h] ??= { n: 0, win: 0, net: 0, ret: 0, stop: 0 });
      a.n++; a.net += x.net; a.ret += x.ret; if (x.net > 0) a.win++; if (x.stopHit) a.stop++;
    }
  }
  const out: Partial<Record<PickH, BaseStat>> = {};
  for (const h of PICK_HORIZONS) { const a = acc[h]; if (a?.n) out[h] = { n: a.n, win: a.win / a.n, avg: a.net / a.n, ret: a.ret / a.n, stop: a.stop / a.n }; }
  return out;
}

/** 12/19 試驗 59：「買入（10% 版）」＝現行買入，另外排除推薦日收盤相對 5 個交易日前收盤（還原價）漲 ≥ 10% 的股票；
 *  被排除的另列「被排除組」繼續追蹤。只比較、不取代現行買入。判定標準固定（研究對話 README §59），不要改。 */
export const BUY10 = {
  limit: 0.1,
  forwardFrom: "20261221", // 12/19（六）之後第一個交易日起是前瞻；之前的是用既有推薦紀錄回補，只供參考
  minExcluded20: 100, // 被排除組 20 日已結算 ≥ 100 筆
  minDays: 60, // 而且前瞻累計 ≥ 60 個交易日
} as const;
export type Cmp10Group = "cur" | "v10" | "ex";
export const CMP10_LABEL: Record<Cmp10Group, string> = { cur: "現行買入", v10: "買入（10% 版）", ex: "被排除組（前週漲 ≥10%）" };
export interface Cmp10Cell { n: number; win?: number; avg?: number; ex0050?: number; exTaiex?: number; medEx0050?: number; baseWin?: number; baseAvg?: number }
export interface Cmp10Part { from: string; to: string; days: number; groups: Record<Cmp10Group, Partial<Record<PickH, Cmp10Cell>> & { picks: number }> }
export interface Cmp10 { limit: number; forwardFrom: string; forward: Cmp10Part; backfill: Cmp10Part; unknown: number; verdict: { status: "資料不足" | "建議改用 10% 版" | "不建議改"; text: string } }

const median = (xs: number[]) => { if (!xs.length) return undefined; const v = [...xs].sort((a, b) => a - b), m = v.length >> 1; return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2; };
function cmpCell(rows: PickPerf[], h: PickH, baseline?: PickPerfFile["baseline"]): Cmp10Cell {
  const rs = rows.filter((r) => r.h[h]);
  if (!rs.length) return { n: 0 };
  const H = rs.map((r) => r.h[h]!);
  const def = (xs: (number | undefined)[]) => { const v = xs.filter((x): x is number => typeof x === "number" && Number.isFinite(x)); return v.length ? mean(v) : undefined; };
  const bs = rs.map((r) => baseline?.[r.date]?.[h]).filter((b): b is BaseStat => !!b && b.n > 0);
  return {
    n: rs.length, win: H.filter((x) => x.net > 0).length / rs.length, avg: mean(H.map((x) => x.net)),
    ex0050: def(H.map((x) => x.ex0050)), exTaiex: def(H.map((x) => x.exTaiex)),
    medEx0050: median(H.map((x) => x.ex0050).filter((x): x is number => typeof x === "number" && Number.isFinite(x))),
    ...(bs.length === rs.length ? { baseWin: mean(bs.map((b) => b.win)), baseAvg: mean(bs.map((b) => b.avg)) } : {}),
  };
}
/** r1w：每筆推薦的「推薦日收盤 ÷ 5 個交易日前收盤 − 1」（還原價）；算不出來的不分組（計入 unknown） */
export function compare10(rows: PickPerf[], r1w: (r: PickPerf) => number | undefined, baseline?: PickPerfFile["baseline"]): Cmp10 {
  const known = rows.map((r) => ({ r, w: r1w(r) })).filter((x) => typeof x.w === "number" && Number.isFinite(x.w));
  const part = (from: string, to: string): Cmp10Part => {
    const xs = known.filter((x) => x.r.date >= from && x.r.date <= to);
    const g = { cur: xs.map((x) => x.r), v10: xs.filter((x) => x.w! < BUY10.limit).map((x) => x.r), ex: xs.filter((x) => x.w! >= BUY10.limit).map((x) => x.r) };
    const out = {} as Cmp10Part["groups"];
    for (const k of ["cur", "v10", "ex"] as const) { const o: Cmp10Part["groups"][Cmp10Group] = { picks: g[k].length }; for (const h of PICK_HORIZONS) o[h] = cmpCell(g[k], h, baseline); out[k] = o; }
    const ds = [...new Set(xs.map((x) => x.r.date))].sort();
    return { from: ds[0] ?? "", to: ds.at(-1) ?? "", days: ds.length, groups: out };
  };
  const forward = part(BUY10.forwardFrom, "99999999"), backfill = part("00000000", addDaysYmd(BUY10.forwardFrom, -1));
  const ex20 = forward.groups.ex[20], v20 = forward.groups.v10[20], c20 = forward.groups.cur[20];
  let verdict: Cmp10["verdict"];
  if (!ex20 || ex20.n < BUY10.minExcluded20 || forward.days < BUY10.minDays) verdict = { status: "資料不足", text: `資料不足：被排除組 20 日已結算 ${ex20?.n ?? 0} 筆（要 ≥ ${BUY10.minExcluded20} 筆）、前瞻累計 ${forward.days} 個交易日（要 ≥ ${BUY10.minDays} 個），達到後才判讀` };
  else {
    const a = (ex20.medEx0050 ?? 0) < 0, b = (v20?.ex0050 ?? -Infinity) > (c20?.ex0050 ?? Infinity);
    verdict = a && b
      ? { status: "建議改用 10% 版", text: "兩個條件都成立：被排除組 20 日超額（對 0050）中位數 < 0，而且 10% 版 20 日平均超額高於現行買入。是否改用由使用者決定" }
      : { status: "不建議改", text: `條件未同時成立：被排除組 20 日超額中位數${a ? " < 0（成立）" : " ≥ 0（不成立）"}；10% 版 20 日平均超額${b ? "高於現行買入（成立）" : "沒有高於現行買入（不成立）"}` };
  }
  return { limit: BUY10.limit, forwardFrom: BUY10.forwardFrom, forward, backfill, unknown: rows.length - known.length, verdict };
}
const addDaysYmd = (ymd: string, n: number) => { const t = Date.UTC(+ymd.slice(0, 4), +ymd.slice(4, 6) - 1, +ymd.slice(6, 8)) + n * 86_400_000; const d = new Date(t); return `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, "0")}${String(d.getUTCDate()).padStart(2, "0")}`; };

export interface PickPerfFile {
  version: 1;
  generatedAt: number;
  start: string; // 開始記錄的日期
  dataTo: string; // 最新資料日
  rule: string;
  source: string; // 資料來源說明
  book?: PickBook; // 沒有＝台股（1.0.286 以前的檔案）
  bench?: [string, string]; // 兩個對照基準的名稱；沒有＝加權指數、0050
  currency?: "TWD" | "USD";
  cost: { notional: number; feeRate: number; feeMinLot: number; feeMinOdd: number; taxStock: number; taxEtf: number; stop: number };
  rows: PickPerf[]; // 新到舊
  /** 12/19 使用者要求（週報勝率表加「全部股票」對照）：每個推薦日，同一天所有成交金額 ≥ 5 千萬的一般股票（和評分同一群）
   *  用同一套算法（推薦價＝當日收盤、−8% 停損以收盤判斷、扣手續費與證交稅）算 5／10／20 日的結果。只有台股與剛轉強有。 */
  baseline?: Record<string, Partial<Record<PickH, BaseStat>>>;
  /** 12/19 試驗 59（使用者決定並列比較，不改現行買入）：現行買入／買入（10% 版）／被排除組。只有台股 */
  cmp10?: Cmp10;
}

/** 推薦列表與 CSV 的順序：新的日期在前；同一天依分數高到低（和選股頁「買入」名單同順序），同分維持原順序 */
export function sortPerfRows<T extends Pick<PickRec, "date" | "score">>(rows: T[]): T[] {
  return rows.map((r, i) => ({ r, i })).sort((a, b) => (a.r.date < b.r.date ? 1 : a.r.date > b.r.date ? -1 : b.r.score - a.r.score || a.i - b.i)).map((x) => x.r);
}

const pct = (x: number | undefined) => (x === undefined || !Number.isFinite(x) ? "" : (x * 100).toFixed(2));

/** CSV（Excel 可直接開：UTF-8 BOM、逗號分隔、文字有逗號就加引號） */
export function toCsv(f: PickPerfFile): string {
  const q = (s: string) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  const [bA, bB] = (f.bench ?? ["加權", "0050"]).map((x) => q(x.replace(/指數$/, "")));
  const head = ["推薦日", "代號", "名稱", "市場", "推薦價", "停損價", "分數", "推薦理由", "資料日", "首次推薦", "已過交易日", "最新資料日", "至今報酬%", "至今淨報酬%"];
  for (const h of PICK_HORIZONS) head.push(`${h}日報酬%`, `${h}日淨報酬%`, `${h}日${bA}%`, `${h}日${bB}%`, `${h}日超額(${bA})%`, `${h}日超額(${bB})%`, `${h}日觸及停損`, `${h}日停損出場淨報酬%`);
  head.push("模型票數(扣高波動後)", "處置注意", "外資賣投信買", "0050在40日線上", "推薦時近1週漲幅%");
  const lines = [head.join(",")];
  const first = firstPickIds(f.rows);
  for (const r of sortPerfRows(f.rows)) {
    const cells = [r.date, r.code, q(r.name), r.market === "TPEX" ? "上櫃" : r.market === "US" ? "美股" : "上市", String(r.price), String(r.stop), String(r.score), q(r.reasons.join("；")), r.dataDate, first.has(r.id) ? "是" : "否", String(r.elapsed), r.lastDate ?? "", pct(r.curRet), pct(r.curNet)];
    for (const h of PICK_HORIZONS) {
      const x = r.h[h];
      cells.push(pct(x?.ret), pct(x?.net), pct(x?.taiex), pct(x?.b0050), pct(x?.exTaiex), pct(x?.ex0050), x ? (x.stopHit ? "是" : "否") : "", pct(x?.stopNet));
    }
    const t = r.tags, yn = (b?: boolean) => (b === undefined ? "" : b ? "是" : "否");
    cells.push(t?.votes === undefined ? "" : String(t.votes), t?.disposal ?? "", yn(t?.flowSellBuy), yn(t?.above40), pct(t?.ret1w));
    lines.push(cells.join(","));
  }
  return "﻿" + lines.join("\n") + "\n";
}
