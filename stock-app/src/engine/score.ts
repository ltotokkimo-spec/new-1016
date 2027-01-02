// 評分引擎：動能、外資籌碼、族群強弱 → 0~100 分與「買入／觀望／離場」評等。
// 規則全部寫在這裡、可測試，App 顯示的理由也從這裡產生，不是黑箱。

export type Rating = "買入" | "觀望" | "離場";

export interface StockInput {
  code: string;
  name: string;
  market: "TWSE" | "TPEX" | "US";
  sector: string;
  close: number;
  value: number; // 當日成交金額（台幣或美元）
  volume?: number; // 當日成交股數（台股；ETF 清單依成交量排序用）
  ret1w: number; // 小數，0.05 = +5%
  ret1m: number;
  ret3m: number;
  chg1d?: number; // 最近一個交易日的漲跌幅（小數）
  // 台股才有（美股為 undefined）
  foreign5?: number; // 外資近 5 日買賣超（股）
  foreign10?: number;
  foreignStreak?: number; // 外資連續買超天數（負數＝連續賣超）
  trust5?: number; // 投信近 5 日買賣超（股）
  flow1?: [number, number, number]; // 最新一天的 [外資, 投信, 自營] 買賣超（股）
  flow5?: [number, number, number]; // 近 5 日合計 [外資, 投信, 自營] 買賣超（股）
  // 美股才有
  aboveMa50?: boolean;
  ma20AboveMa50?: boolean;
  rsVsIndex1m?: number; // 相對大盤 1 個月超額報酬
  aboveMa200?: boolean; // 12/18：收盤是否在 200 日均線之上（日K不到 200 天為 undefined）；只做事實標示，不進評分
  rsVsIndex3m?: number; // 12/18：近 3 月報酬 − S&P 500（SPY）近 3 月報酬；只做事實標示
}

/** 12/18 美股事實標示（美股模型驗證未通過，所以只給事實、不給買賣判斷） */
export function usFacts(x: { aboveMa200?: boolean; rsVsIndex3m?: number }): { text: string; up: boolean }[] {
  const out: { text: string; up: boolean }[] = [];
  if (x.aboveMa200 !== undefined) out.push({ text: x.aboveMa200 ? "站上200日線" : "跌破200日線", up: x.aboveMa200 });
  if (x.rsVsIndex3m !== undefined && Number.isFinite(x.rsVsIndex3m)) {
    const v = x.rsVsIndex3m;
    out.push({ text: `3月${v >= 0 ? "強於" : "弱於"}大盤 ${Math.abs(v * 100).toFixed(1)}%`, up: v >= 0 });
  }
  return out;
}

export interface SectorStat {
  sector: string;
  count: number;
  ret1w: number; // 中位數
  ret1m: number;
  breadth: number; // 近 1 月上漲家數比例
  foreignValue5: number; // 外資 5 日買賣超金額（元），美股為 NaN
  rank1w: number; // 1 = 最強
  rank1m: number;
  strength: number; // 0~1
  rotation: "轉強" | "轉弱" | "強勢延續" | "弱勢" | "持平";
}

export interface Scored extends StockInput {
  score: number;
  momentum: number; // 0~1
  flow: number; // 0~1（美股為趨勢分數）
  sectorScore: number; // 0~1
  rating: Rating;
  refOnly?: boolean; // ETF：分數只供參考，不顯示買入／觀望／離場
  reasons: string[];
  blocked?: string[]; // 評「觀望」時，買入條件裡沒過的項目（12/4 使用者要求：清單每列標出為什麼不是買入）
  noScore?: boolean; // 12/18：沒有評分的上市櫃股票（剛上市、成交金額低於門檻），只為了能打開個股頁
  rebound?: boolean; // 離場但正在反彈（今天漲 ≥ 3% 且外資近 5 日買超）：只標示，評等不變
  foreignRatio5?: number; // 外資 5 日買超金額 ÷ 5 日成交金額估計
}

/** 「離場但反彈」的 R1 條件（11/11 回測：20 日超額 +2.34%、前後半期都正；5 日前半期 -0.73% 未通過，所以只標示不改評等） */
export const isReboundR1 = (x: { chg1d?: number; foreign5?: number }) => (x.chg1d ?? 0) >= 0.03 && (x.foreign5 ?? 0) > 0;

export const MIN_VALUE = { TW: 50_000_000, US: 20_000_000 }; // 流動性門檻：台幣 5 千萬、美元 2 千萬

const median = (xs: number[]) => {
  const a = xs.filter(Number.isFinite).sort((x, y) => x - y);
  if (!a.length) return NaN;
  const m = a.length >> 1;
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
};

/** 每個值在陣列中的百分位（0~1，NaN 視為 0.5） */
export function percentiles(values: number[]): number[] {
  const idx = values.map((v, i) => [v, i] as const).filter(([v]) => Number.isFinite(v)).sort((a, b) => a[0] - b[0]);
  const out = values.map(() => 0.5);
  const n = idx.length;
  if (n <= 1) return out;
  let i = 0;
  while (i < n) {
    let j = i;
    while (j + 1 < n && idx[j + 1][0] === idx[i][0]) j++;
    const p = (i + j) / 2 / (n - 1); // 同值取平均名次
    for (let k = i; k <= j; k++) out[idx[k][1]] = p;
    i = j + 1;
  }
  return out;
}

const pct = (x: number) => `${x >= 0 ? "+" : ""}${(x * 100).toFixed(1)}%`;
const lots = (shares: number) => `${shares >= 0 ? "+" : ""}${Math.round(shares / 1000).toLocaleString("zh-TW")} 張`;

export function sectorStats(stocks: StockInput[]): SectorStat[] {
  const groups = new Map<string, StockInput[]>();
  for (const s of stocks) {
    if (!groups.has(s.sector)) groups.set(s.sector, []);
    groups.get(s.sector)!.push(s);
  }
  const rows = [...groups.entries()]
    .filter(([, list]) => list.length >= 3)
    .map(([sector, list]) => ({
      sector,
      count: list.length,
      ret1w: median(list.map((s) => s.ret1w)),
      ret1m: median(list.map((s) => s.ret1m)),
      breadth: list.filter((s) => s.ret1m > 0).length / list.length,
      foreignValue5: list.some((s) => s.foreign5 !== undefined)
        ? list.reduce((a, s) => a + (Number.isFinite(s.foreign5!) ? s.foreign5! * s.close : 0), 0)
        : NaN,
    }));
  const rankBy = (key: "ret1w" | "ret1m") => {
    const sorted = [...rows].sort((a, b) => b[key] - a[key]);
    return new Map(sorted.map((r, i) => [r.sector, i + 1]));
  };
  const r1w = rankBy("ret1w"), r1m = rankBy("ret1m");
  const pW = percentiles(rows.map((r) => r.ret1w));
  const pM = percentiles(rows.map((r) => r.ret1m));
  const hasFlow = rows.some((r) => Number.isFinite(r.foreignValue5));
  const pF = percentiles(rows.map((r) => r.foreignValue5));
  const n = rows.length;
  return rows
    .map((r, i) => {
      const rank1w = r1w.get(r.sector)!, rank1m = r1m.get(r.sector)!;
      const strength = hasFlow ? 0.35 * pW[i] + 0.35 * pM[i] + 0.3 * pF[i] : 0.5 * pW[i] + 0.5 * pM[i];
      const top = n / 3, bottom = (2 * n) / 3;
      let rotation: SectorStat["rotation"] = "持平";
      if (rank1w <= top && rank1m > top) rotation = "轉強";
      else if (rank1w <= top && rank1m <= top) rotation = "強勢延續";
      else if (rank1w > bottom && rank1m <= top) rotation = "轉弱";
      else if (rank1w > bottom && rank1m > bottom) rotation = "弱勢";
      return { ...r, rank1w, rank1m, strength, rotation };
    })
    .sort((a, b) => b.strength - a.strength);
}

/** 評分權重。App 用的是 DEFAULT_WEIGHTS；其他組合只給回測比較用（tools/backtest.ts 的新舊評分對照） */
export interface ScoreWeights {
  momentum: number; flow: number; sector: number; liquidity: number; // 總分：動能、籌碼、族群、流動性（成交金額百分位）
  foreign: number; streak: number; trust: number; // 台股籌碼分數：外資買超佔比、外資連買天數、投信買超佔比
  rebound?: number; // 短線轉強：最近一天漲跌幅的百分位（11/11 研究中，App 預設 0）
}
export const DEFAULT_WEIGHTS: ScoreWeights = { momentum: 0.4, flow: 0.4, sector: 0.2, liquidity: 0, foreign: 0.6, streak: 0.2, trust: 0.2 };

/** keep：一定要評分的代號（使用者自己加的股票），不受成交金額門檻限制 */
export function scoreStocks(stocks: StockInput[], keep?: Set<string>, w: ScoreWeights = DEFAULT_WEIGHTS): { scored: Scored[]; sectors: SectorStat[] } {
  const isUS = stocks[0]?.market === "US";
  const liquid = stocks.filter(
    (s) => Number.isFinite(s.close) && Number.isFinite(s.ret1m) && (s.value >= (isUS ? MIN_VALUE.US : MIN_VALUE.TW) || !!keep?.has(s.code)),
  );
  const sectors = sectorStats(liquid);
  const secMap = new Map(sectors.map((s) => [s.sector, s]));

  const p1w = percentiles(liquid.map((s) => s.ret1w));
  const p1m = percentiles(liquid.map((s) => s.ret1m));
  const p3m = percentiles(liquid.map((s) => s.ret3m));
  // 外資 5 日買超金額 ÷（當日成交金額 × 5）≈ 外資買超佔成交比重
  const fRatio = liquid.map((s) => (s.foreign5 !== undefined && s.value > 0 ? (s.foreign5 * s.close) / (s.value * 5) : NaN));
  const tRatio = liquid.map((s) => (s.trust5 !== undefined && s.value > 0 ? (s.trust5 * s.close) / (s.value * 5) : NaN));
  const pF = percentiles(fRatio);
  const pT = percentiles(tRatio);
  const pRS = percentiles(liquid.map((s) => s.rsVsIndex1m ?? NaN));
  const pL = w.liquidity > 0 ? percentiles(liquid.map((s) => s.value)) : [];
  const pD = w.rebound ? percentiles(liquid.map((s) => s.chg1d ?? NaN)) : [];

  const scored = liquid.map((s, i): Scored => {
    const momentum = 0.5 * p1m[i] + 0.3 * p3m[i] + 0.2 * p1w[i];
    let flow: number;
    if (isUS) {
      flow = 0.4 * (s.aboveMa50 ? 1 : 0) + 0.3 * (s.ma20AboveMa50 ? 1 : 0) + 0.3 * pRS[i];
    } else {
      const streak = Math.max(0, Math.min(s.foreignStreak ?? 0, 5)) / 5;
      flow = w.foreign * pF[i] + w.streak * streak + w.trust * pT[i];
    }
    const sec = secMap.get(s.sector);
    const sectorScore = sec ? sec.strength : 0.5;
    const score = Math.round(100 * (w.momentum * momentum + w.flow * flow + w.sector * sectorScore + (w.liquidity > 0 ? w.liquidity * pL[i] : 0) + (w.rebound ? w.rebound * (Number.isFinite(pD[i]) ? pD[i] : 0.5) : 0)));

    const reasons: string[] = [];
    reasons.push(`近1週 ${pct(s.ret1w)}、近1月 ${pct(s.ret1m)}、近3月 ${pct(s.ret3m)}（動能贏過 ${Math.round(momentum * 100)}% 的股票）`);
    if (!isUS && s.foreign5 !== undefined) {
      const streak = s.foreignStreak ?? 0;
      const streakText = streak > 0 ? `，連續買超 ${streak} 天` : streak < 0 ? `，連續賣超 ${-streak} 天` : "";
      reasons.push(`外資近5日 ${lots(s.foreign5)}${streakText}`);
      if (s.trust5 !== undefined && Math.abs(s.trust5) >= 1000) reasons.push(`投信近5日 ${lots(s.trust5)}`);
    }
    if (isUS) {
      reasons.push(s.aboveMa50 ? "股價在 50 日均線之上" : "股價跌破 50 日均線");
      if (s.rsVsIndex1m !== undefined) reasons.push(`近1月相對 S&P 500 ${pct(s.rsVsIndex1m)}`);
    }
    if (sec) reasons.push(`${s.sector}族群：${sec.rotation}（近1週族群排名第 ${sec.rank1w}/${sectors.length}）`);

    const foreignOk = isUS ? !!s.aboveMa50 : (s.foreign5 ?? 0) > 0;
    const foreignBad = isUS ? !s.aboveMa50 : (s.foreign5 ?? 0) < 0;
    let rating: Rating = "觀望";
    // 12/3 推薦績效檢討（台股「買入」753 筆，11/6～12/3）：近 1 週漲超過 15% 的 10 日平均 −15%、95% 碰停損；近 1 月或近 3 月為負的（還在跌）勝率只有 15～16%。
    // 所以台股改成：一週漲幅上限 20%→15%，且近 1 月、近 3 月都要不是負的才給買入（美股維持原樣，美股推薦績效沒有這個問題）。
    // 12/4 兩年回測（買入其他條件都過的約 2 萬筆）：近 1 週漲 15～20% 的 10 日平均 +3.7%（碰 −8% 停損後 +2.9%），不比 15% 以下差；
    // 12/3 那個月樣本短、碰大盤急跌。使用者選 20%（回到舊上限）；25% 以上碰停損比例升到 47%，30% 以上前半期不穩，所以不放更寬。
    const chaseLimit = 0.2;
    const stillFalling = !isUS && (s.ret1m < 0 || s.ret3m < 0);
    if (score >= 70 && foreignOk && s.ret1w < chaseLimit && !stillFalling) rating = "買入";
    else if (score < 40 || (s.ret1m < -0.1 && foreignBad)) rating = "離場";
    if (score >= 70 && s.ret1w >= chaseLimit) reasons.push(`短線一週漲幅超過 ${Math.round(chaseLimit * 100)}%，追高風險大，先觀望`);
    else if (score >= 70 && foreignOk && stillFalling) reasons.push(`近${s.ret1m < 0 ? "1" : "3"}月還在下跌（推薦績效檢討：這種買入勝率只有約 15%），先觀望`);
    if (rating === "買入" && !isUS && s.ret1w >= 0.15) reasons.push(`近1週已漲 ${pct(s.ret1w)}（15～20%）：兩年回測仍有優勢，但追高風險較高；當天漲停通常買不到，不要追價`);
    if (rating === "離場" && s.ret1m < -0.1 && foreignBad) reasons.push(isUS ? "近1月跌逾 10% 且跌破均線" : "近1月跌逾 10% 且外資賣超");
    const rebound = !isUS && rating === "離場" && isReboundR1(s);
    if (rebound) reasons.push(`反彈中：今天漲 ${pct(s.chg1d!)}、外資近 5 日買超。回測過去約 2 年同樣情況，之後 20 日平均比大盤多約 2%，但 5 日內常回檔、前半段期間不穩定，所以評等仍是離場`);

    let blocked: string[] | undefined;
    if (rating === "觀望") {
      blocked = [];
      if (score < 70) blocked.push(`分數 ${Math.round(score)} 未達 70`);
      if (!foreignOk) blocked.push(isUS ? "跌破 50 日線" : (s.foreign5 ?? 0) < 0 ? "外資近5日賣超" : "外資近5日沒買超");
      if (s.ret1w >= chaseLimit) blocked.push(`近1週漲 ${(s.ret1w * 100).toFixed(1)}%，超過 ${Math.round(chaseLimit * 100)}% 追高`);
      if (stillFalling) blocked.push(s.ret1m < 0 ? `近1月 ${(s.ret1m * 100).toFixed(1)}% 還在跌` : `近3月 ${(s.ret3m * 100).toFixed(1)}% 還在跌`);
    }
    return { ...s, score, momentum, flow, sectorScore, rating, reasons, blocked, rebound, foreignRatio5: isUS ? undefined : fRatio[i] };
  });
  scored.sort((a, b) => b.score - a.score);
  return { scored, sectors };
}

export interface Holding {
  id: string;
  code: string;
  name: string;
  market: "TWSE" | "TPEX" | "US";
  shares: number;
  cost: number; // 平均成本（每股）
  broker?: Broker; // 哪一家券商（11/10 使用者：分口袋、元大；舊資料沒有這欄＝口袋）
  since?: string; // 12/15 使用者：加入持股那天（YYYYMMDD），移動停損從這天起算；舊資料第一次打開新版時記成當天
  buyDate?: string; // 12/28 使用者：自己填的買進日（YYYYMMDD），只用來顯示持有天數；停損仍從 since 起算
  buyUnsure?: boolean; // 合併顯示時用：有一家沒填買進日，天數只能寫「至少」（不存檔）
  costUnknown?: boolean; // 12/24：券商沒有均價，cost 只是起算價，不是真正的成本
  peak?: number; // 加入後看過的最高價（收盤價與盤中即時價），只升不降；移動停損＝最高價 −12%
}

export type Broker = "pocket" | "yuanta";
export const BROKERS: { key: Broker; label: string }[] = [{ key: "pocket", label: "口袋" }, { key: "yuanta", label: "元大" }];
export const brokerOf = (h: { broker?: Broker }): Broker => h.broker ?? "pocket";

/** 候選股標「已持有（口袋、元大）」用（1/2 使用者）：只看「持股」頁的真實持股、股數大於 0 */
export function heldBrokers(hs: Holding[]): Map<string, string> {
  const by = new Map<string, Set<Broker>>();
  for (const h of hs) if (h.shares > 0) by.set(h.code, (by.get(h.code) ?? new Set<Broker>()).add(brokerOf(h)));
  return new Map([...by].map(([c, s]) => [c, BROKERS.filter((b) => s.has(b.key)).map((b) => b.label).join("、")]));
}
/** 統計用：同一檔在不同券商的持股合併成一筆（股數相加、成本加權平均），記下來自哪幾家 */
export function mergeHoldings<T extends Holding>(hs: T[]): (T & { brokers: Broker[] })[] {
  const by = new Map<string, T & { brokers: Broker[] }>();
  for (const h of hs) {
    const k = `${h.market}:${h.code}`, prev = by.get(k);
    if (!prev) { by.set(k, { ...h, brokers: [brokerOf(h)] }); continue; }
    const shares = prev.shares + h.shares;
    // 12/15：加入日取較早的、最高價取較高的（移動停損用）
    const since = [prev.since, h.since].filter(Boolean).sort()[0];
    const buy = prev.buyDate || h.buyDate ? [prev.buyDate || prev.since, h.buyDate || h.since].filter(Boolean).sort()[0] : undefined;
    const unsure = !!buy && (prev.buyUnsure || !prev.buyDate || !h.buyDate);
    const peak = Math.max(prev.peak ?? 0, h.peak ?? 0) || undefined;
    by.set(k, { ...prev, shares, cost: (prev.shares * prev.cost + h.shares * h.cost) / shares, brokers: [...new Set([...prev.brokers, brokerOf(h)])], ...(since ? { since } : {}), ...(buy ? { buyDate: buy } : {}), ...(unsure ? { buyUnsure: true } : {}), ...(peak ? { peak } : {}), ...(prev.costUnknown || h.costUnknown ? { costUnknown: true } : {}) });
  }
  return [...by.values()];
}

export interface HoldingView extends Holding {
  price: number;
  pnl: number;
  pnlPct: number;
  rating: Rating | "無資料" | "無評等" | "參考";
  advice: string[];
  scored?: Scored;
}

export const STOP_LOSS = -0.1;

export function reviewHolding(h: Holding, scored: Scored | undefined, lastPrice?: number, opts: { esb?: boolean; livePrice?: number; noScoreWhy?: string } = {}): HoldingView {
  const price = scored?.close ?? lastPrice ?? NaN;
  const pnl = (price - h.cost) * h.shares;
  const pnlPct = h.cost > 0 ? price / h.cost - 1 : NaN;
  const advice: string[] = [];
  let rating: HoldingView["rating"] = scored?.refOnly ? "參考" : scored?.rating ?? (opts.esb && Number.isFinite(price) ? "無評等" : "無資料");
  if (!scored && opts.esb && Number.isFinite(price)) advice.push("興櫃股票沒有三大法人資料，只計算損益、不評分");
  else if (!scored) advice.push(Number.isFinite(price) ? (opts.noScoreWhy?.startsWith("剛上市") ? `${opts.noScoreWhy}，只計算損益` : "成交金額低於門檻，只計算損益、不評分") : "找不到這檔股票的行情，請確認代號");
  // 12/3 使用者：停損線的判斷用盤中即時價（評分資料每天收盤後才更新，欣興昨收 −10.0% 但今天大漲回 −2.6%，不該還顯示「已達停損線」）
  const useLive = opts.livePrice !== undefined && Number.isFinite(opts.livePrice) && opts.livePrice > 0;
  const stopPct = useLive && h.cost > 0 ? opts.livePrice! / h.cost - 1 : pnlPct;
  if (Number.isFinite(stopPct) && stopPct <= STOP_LOSS) {
    advice.push(`虧損 ${(stopPct * 100).toFixed(1)}%，已達 10% 停損線${useLive ? "（用盤中價）" : ""}`);
    if (rating === "觀望") rating = "離場";
  }
  if (scored?.refOnly) {
    advice.push(`ETF 只供參考：分數 ${scored.score}、近1月 ${pct(scored.ret1m)}`);
  } else if (scored) {
    if (rating === "買入") advice.push("動能與籌碼仍強，可續抱");
    else if (rating === "觀望") advice.push("訊號分歧，續抱但留意外資動向");
    else {
      advice.push("訊號轉弱，考慮減碼或出場");
      // 跌深反彈中：評等看的是中期趨勢，反彈要等站回均線才會改評，這裡先提醒一句，不改評等
      if (scored.ret1w > 0 && scored.ret1m < 0) advice.push(`反彈中：近1週 ${pct(scored.ret1w)}，但近1月仍 ${pct(scored.ret1m)}${scored.market === "US" && scored.aboveMa50 === false ? "、還在 50 日均線下" : ""}，離場訊號尚未解除，是否出場請自己判斷`);
    }
  }
  return { ...h, price, pnl, pnlPct, rating, advice, scored };
}

/** 沒有評分的上市櫃股票（剛上市、成交金額低於門檻）→ 只為打開個股頁用的資料；價格不合理就不做 */
export function unscoredStub(code: string, name: string, price: number, p?: { name?: string; market?: "TWSE" | "TPEX"; sector?: string }): Scored | undefined {
  if (!Number.isFinite(price) || price <= 0) return undefined;
  return {
    code, name: p?.name || name, market: p?.market ?? "TWSE", sector: p?.sector || "—", close: price, value: NaN,
    ret1w: NaN, ret1m: NaN, ret3m: NaN, score: NaN, momentum: NaN, flow: NaN, sectorScore: NaN, rating: "觀望",
    noScore: true, reasons: ["這檔沒有評分：剛上市（交易天數還不夠算近 1 月、近 3 月報酬）或成交金額低於門檻，所以不給買入／觀望／離場。報價、K 線與法人資料照常顯示。"],
  };
}
