import { describe, expect, it } from "vitest";
import { holdWeights, recommendedWeight } from "../src/engine/holdWeight";

describe("holdWeights", () => {
  it("每檔市值 ÷ 全部持股市值，美股換台幣", () => {
    const w = holdWeights([
      { code: "2330", shares: 100, price: 1000 }, // 100,000
      { code: "2317", shares: 1000, price: 200 }, // 200,000
      { code: "AAPL", market: "US", shares: 10, price: 100 }, // 1,000 × 30 = 30,000
    ], 30);
    expect(w["2330"]).toBeCloseTo(100 / 330);
    expect(w["2317"]).toBeCloseTo(200 / 330);
    expect(w.AAPL).toBeCloseTo(30 / 330);
  });
  it("沒價格的不算進分母，自己也不顯示", () => {
    const w = holdWeights([{ code: "2330", shares: 10, price: 100 }, { code: "9999", shares: 10, price: NaN }]);
    expect(w["2330"]).toBe(1);
    expect(w["9999"]).toBeUndefined();
  });
  it("美股沒有匯率就不算", () => {
    const w = holdWeights([{ code: "2330", shares: 10, price: 100 }, { code: "AAPL", market: "US", shares: 1, price: 100 }]);
    expect(w["2330"]).toBe(1);
    expect(w.AAPL).toBeUndefined();
  });
});

describe("recommendedWeight", () => {
  const sz = { asOf: "20261216", weights: { "2330": 0.13, "2308": 0.082 } };
  it("有資料就給", () => expect(recommendedWeight(sz, "2308", "TWSE", "20261217")).toBe(0.082));
  it("超過 5 天不給", () => expect(recommendedWeight(sz, "2330", "TWSE", "20261222")).toBeUndefined());
  it("沒這檔或美股不給", () => {
    expect(recommendedWeight(sz, "1101", "TWSE", "20261217")).toBeUndefined();
    expect(recommendedWeight(sz, "2330", "US", "20261217")).toBeUndefined();
  });
});
