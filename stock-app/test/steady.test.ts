import { describe, expect, it } from "vitest";
import type { BtDay } from "../src/engine/backtest";
import { AI_CODES, aiTargets, buildCtx, formatSteady, inverseVolWeights, runSteady, STEADY, trendFit } from "../src/engine/steady";
import { weekdaysBack } from "../src/lib/dates";
import type { FRow, QRow } from "../src/data/twLoader";

// 合成資料：2001～2010 每天穩定 +0.4%（平滑上漲）、2011～2020 平均也漲但每天 ±3% 亂跳、2021～2030 下跌，0050 緩漲
function makeDays(n = 200): BtDay[] {
  const dates = weekdaysBack("20261016", n);
  const codes = [...Array.from({ length: 30 }, (_, k) => String(2001 + k)), "0050"];
  const price = new Map(codes.map((c) => [c, 100]));
  const days: BtDay[] = [];
  for (let t = dates.length - 1, step = 0; t >= 0; t--, step++) {
    const quotes: QRow[] = [], flows: FRow[] = [];
    for (const [k, c] of codes.entries()) {
      const p0 = price.get(c)!;
      const r = c === "0050" ? 0.001 : k < 10 ? 0.004 + (k % 3) * 0.0005 : k < 20 ? 0.002 + (step % 2 ? 0.05 : -0.05) : -0.004;
      const p = +(p0 * (1 + r)).toFixed(4);
      price.set(c, p);
      quotes.push([c, `股${c}`, p, +(p - p0).toFixed(4), 5e8, 1e6]);
      flows.push([c, 0, 0, 0]);
    }
    days.push({ date: dates[t], quotes, flows, tpexCodes: new Set() });
  }
  return days.reverse();
}
const companies = Array.from({ length: 30 }, (_, k) => ({ code: String(2001 + k), name: "", industry: `產業${k % 6}` }));

describe("穩健選股回測", () => {
  it("趨勢回歸：直線上漲 R² 接近 1，亂跳的 R² 低", () => {
    const line = Array.from({ length: 90 }, (_, i) => 100 * 1.004 ** i);
    expect(trendFit(line).r2).toBeGreaterThan(0.999);
    expect(trendFit(line).slope).toBeCloseTo(Math.log(1.004), 6);
    const noisy = Array.from({ length: 90 }, (_, i) => 100 * 1.002 ** i * (i % 2 ? 1.05 : 0.95));
    expect(trendFit(noisy).r2).toBeLessThan(0.8);
  });

  it("依波動反比配置：波動小的權重大、單檔不超過上限、總和不超過 1", () => {
    const w = inverseVolWeights([0.01, 0.02, 0.04], 0.5);
    expect(w[0]).toBeGreaterThan(w[1]);
    expect(Math.max(...w)).toBeLessThanOrEqual(0.5 + 1e-9);
    expect(w.reduce((a, x) => a + x, 0)).toBeLessThanOrEqual(1 + 1e-9);
    const w10 = inverseVolWeights(Array(10).fill(0.02), 0.12);
    expect(w10.every((x) => Math.abs(x - 0.1) < 1e-9)).toBe(true);
  });

  const r = runSteady(makeDays(), companies, { now: 0 });
  it("每個策略都有結果；穩健只挑平滑上漲的，不挑亂跳和下跌的，且每產業最多 2 檔", () => {
    expect(r.strategies.map((s) => s.key)).toEqual(["steady", "steadyNoRegime", "steadyNoStop", "lowVol", "buyList", "A_lowVolTrend", "A_lowVolTrendRegime", "B_buyListVol", "C_coreBuy", "C_coreA", "T60_off", "T60_half", "T120_off", "R1_regime", "W1_wideDaily", "W2_wideWeekly", "Q0_capTop50", "Q1_capTrend", "Q2_lead", "Q3_lead30", "Q4_tiltsOnly", "Q5_lead", "Q6_lead30", "AI1_equal", "AI2_cap", "AI3_capTrend", "AI4_top20", "AI5_min1", "E1_elecCap", "E2_elecEqual", "N1_bigMomWk", "N1_bigMomMo", "N2_relStrength", "N3_etfRotation", "N4_half0050_bigMo", "N5_half0050_A", "N6_half0050_etf", "U1_real", "T1_turnRaw", "T1_hold10", "T1_hold40", "T1_trend", "T1_hybrid", "S0_fix8", "S1_trail8", "S1_trail10", "S1_trail12", "S1_trail15", "S1_trail20", "S2_lock10_t10", "S2_lock15_t10", "S2_lock20_t12", "S3_tp10", "T4_turnV2", "T2_turnPlus", "T3_turnPlusNoRegime", "U2_realDaily", "U3_realDailyFull", "N7_half0050_rs", "M1_mom", "M2_mom12", "M3_momRegime", "M4_momMa20", "M5_momStock", "M7_momRegime40", "F1_fii20", "B1_big50", "M6_momLong", "0050"]);
    const picks = r.latest.picks.map((p) => +p.code);
    expect(picks.length).toBeGreaterThan(0);
    expect(picks.every((c) => c >= 2001 && c <= 2010)).toBe(true);
    const per = new Map<string, number>();
    for (const p of r.latest.picks) per.set(p.sector, (per.get(p.sector) ?? 0) + 1);
    expect(Math.max(...per.values())).toBeLessThanOrEqual(STEADY.maxPerSector);
  });

  it("穩健組合在平滑上漲的資料上賺錢、回檔小，指標合理", () => {
    const s = r.strategies.find((x) => x.key === "steady")!;
    expect(s.total).toBeGreaterThan(0.05);
    expect(s.maxDd).toBeLessThanOrEqual(0);
    expect(s.maxDd).toBeGreaterThan(-0.05);
    expect(s.upDays).toBeGreaterThan(0.8);
    expect(s.equity[0].v).toBeCloseTo(1, 6);
    const b = r.strategies.find((x) => x.key === "0050")!;
    expect(b.total).toBeGreaterThan(0);
    expect(formatSteady(r).length).toBe(r.strategies.length + 2);
  });
});

describe("AI 供應鏈權重", () => {
  // 3 檔 AI 清單內的股票：台積電、鴻海、聯發科；股本不同，台積電最大；2330 之外一檔不在清單內的 2001
  const dates = weekdaysBack("20261016", 130);
  // 漲跌必須是「今天收盤減前一天收盤」，還原價序列才會有走勢（index 0 是最新一天）
  const px = (i: number, k: number) => +(100 + (k === 2 ? i * 0.1 : 0.2 * (dates.length - i))).toFixed(4);
  const days: BtDay[] = dates.map((d, i) => ({
    date: d, tpexCodes: new Set<string>(), flows: [],
    quotes: ["2330", "2317", "2454", "2001"].map((code, k): QRow => [code, `股${code}`, px(i, k), i + 1 < dates.length ? +(px(i, k) - px(i + 1, k)).toFixed(4) : 0, 1e9, 1e6]),
  })); // weekdaysBack 是新到舊，和 BtDay[] 的順序相同
  const companies = [
    { code: "2330", name: "台積電", industry: "半導體", capital: 2.6e11 }, { code: "2317", name: "鴻海", industry: "其他電子", capital: 1.4e11 },
    { code: "2454", name: "聯發科", industry: "半導體", capital: 1.6e10 }, { code: "2001", name: "非AI", industry: "鋼鐵", capital: 1e10 },
  ];
  const c = buildCtx(days, companies);
  const j = c.N - 1;
  it("只含 AI 清單內的股票，加總為 1，單檔不超過上限", () => {
    expect(AI_CODES).toContain("2330");
    const t = aiTargets(c, j, { weight: "cap", maxWeight: 0.6 });
    expect([...t.keys()].sort()).toEqual(["2317", "2330", "2454"]);
    expect([...t.values()].reduce((a, b) => a + b, 0)).toBeCloseTo(1, 6);
    expect(Math.max(...t.values())).toBeLessThanOrEqual(0.6 + 1e-9);
    expect(t.get("2330")!).toBeGreaterThan(t.get("2454")!); // 市值大的多
  });
  it("等權時三檔各 1/3；沒有股本資料的股票在市值配置時被略過", () => {
    const eq = aiTargets(c, j, { weight: "equal", maxWeight: 1 });
    for (const v of eq.values()) expect(v).toBeCloseTo(1 / 3, 6);
    const c2 = buildCtx(days, companies.filter((x) => x.code !== "2454"));
    expect([...aiTargets(c2, j, { weight: "cap" }).keys()].sort()).toEqual(["2317", "2330"]);
  });
  it("比重低於門檻的不買（11/9）：剔除後其餘依比例放大、仍滿倉", () => {
    const plain = aiTargets(c, j, { weight: "cap", maxWeight: 1 });
    const small = plain.get("2454")!;
    const t = aiTargets(c, j, { weight: "cap", maxWeight: 1, minWeight: small + 0.001 });
    expect(t.has("2454")).toBe(false);
    expect([...t.values()].reduce((a, b) => a + b, 0)).toBeCloseTo(1, 6);
    expect(t.get("2330")! / t.get("2317")!).toBeCloseTo(plain.get("2330")! / plain.get("2317")!, 6);
    expect(aiTargets(c, j, { weight: "cap", maxWeight: 1, minWeight: 0.001 }).size).toBe(3);
  });
  it("趨勢轉移：下跌（跌破 60 日線）的聯發科權重比不看趨勢時小，仍然滿倉", () => {
    const plain = aiTargets(c, j, { weight: "cap", maxWeight: 1 }), tr = aiTargets(c, j, { weight: "cap", trend: true, maxWeight: 1 });
    expect(tr.get("2454") ?? 0).toBeLessThan(plain.get("2454")!);
    expect([...tr.values()].reduce((a, b) => a + b, 0)).toBeCloseTo(1, 6);
  });
});
