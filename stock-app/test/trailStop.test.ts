import { describe, expect, it } from "vitest";
import { applyTrail, emptyEtf, positions, stopOf, TRAIL, trailPeak, trailStopPx, type AiEtf, type EtfTrade } from "../src/engine/aiEtf";

const T = (id: string, date: string, side: "buy" | "sell", shares: number, price: number, extra: Partial<EtfTrade> = {}): EtfTrade => ({ id, date, code: "2330", name: "台積電", side, shares, price, benchPrice: 100, ...extra });
const etf = (trades: EtfTrade[], extra: Partial<AiEtf> = {}): AiEtf => ({ ...emptyEtf(1_000_000), trades, ...extra });

describe("移動停損 12%（各帳戶共用）", () => {
  it("TRAIL＝12%；停損價＝最高價 × 0.88，取到小數兩位", () => {
    expect(TRAIL).toBe(0.12);
    expect(trailStopPx(130)).toBe(114.4);
    expect(trailStopPx(2330)).toBe(2050.4);
  });
  it("trailPeak：買進日（含）起的最高收盤，加上即時價；買進日之前的高點不算", () => {
    const bars = [{ date: "20261028", close: 200 }, { date: "20261101", close: 100 }, { date: "20261104", close: 130 }, { date: "20261105", close: 120 }];
    expect(trailPeak(bars, "20261101")).toBe(130);
    expect(trailPeak(bars, "20261101", 140)).toBe(140);
    expect(trailPeak(bars, "20261101", 125)).toBe(130);
    expect(trailPeak([], "20261101")).toBeUndefined();
  });
  it("最高價往下 12% 高於預設停損（成本 −10%）才換，並記下最高價", () => {
    const e = etf([T("1", "20261101", "buy", 10, 100)]);
    const r = applyTrail(e, { "2330": 130 })!;
    expect(r.stops!["2330"]).toBe(114.4);
    expect(r.trailed!["2330"]).toBe(130);
  });
  it("最高價不夠高（移動停損還低於預設停損）：不換", () => {
    const e = etf([T("1", "20261101", "buy", 10, 100)]);
    expect(applyTrail(e, { "2330": 100 })).toBeNull(); // 88 < 預設 90.13
    expect(applyTrail(e, { "2330": 101 })).toBeNull(); // 88.88 < 90.13
  });
  it("只升不降：回跌（最高價沒變）不降；創新高才再往上拉", () => {
    const e = etf([T("1", "20261101", "buy", 10, 100)], { stops: { "2330": 114.4 }, trailed: { "2330": 130 } });
    expect(applyTrail(e, { "2330": 130 })).toBeNull();
    expect(applyTrail(e, { "2330": 140 })!.stops!["2330"]).toBe(123.2);
  });
  it("自己設的停損價比移動停損高就保留", () => {
    const e = etf([T("1", "20261101", "buy", 10, 100)], { stops: { "2330": 120 } });
    expect(applyTrail(e, { "2330": 125 })).toBeNull(); // 110 < 120
  });
  it("剛轉強實單用買進價 −8% 當 base：最高價 −12% 高於它才換", () => {
    const e = etf([T("1", "20261101", "buy", 10, 100)]);
    const base = () => 92;
    expect(applyTrail(e, { "2330": 104 }, base)).toBeNull(); // 91.52 < 92
    expect(applyTrail(e, { "2330": 106 }, base)!.stops!["2330"]).toBe(93.28);
  });
  it("賣光的持股：移動停損拉高的價格清掉，之後重新買進不會被舊的高停損誤觸發", () => {
    const e = etf([T("1", "20261101", "buy", 10, 100), T("2", "20261110", "sell", 10, 125)], { stops: { "2330": 114.4 }, trailed: { "2330": 130 } });
    const r = applyTrail(e, {})!;
    expect(r.stops!["2330"]).toBeUndefined();
    expect(r.trailed!["2330"]).toBeUndefined();
  });
  it("套用後 stopOf 就是移動停損價（燈號、推播、背景檢查都用這個）", () => {
    const e = etf([T("1", "20261101", "buy", 10, 100)]);
    const r = applyTrail(e, { "2330": 150 })!;
    const p = positions(e.trades)[0];
    expect(stopOf(p, r.stops).stop).toBe(132);
  });
});
