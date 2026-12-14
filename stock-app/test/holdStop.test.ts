import { describe, expect, it } from "vitest";
import { holdRefStop } from "../src/engine/holdStop";

describe("持股頁參考停損（成本 −8%）", () => {
  it("ETF、債券 ETF、美股不顯示", () => {
    expect(holdRefStop("0050", "TWSE", 100, 95)).toBeNull();
    expect(holdRefStop("00679B", "TPEX", 30, 29)).toBeNull();
    expect(holdRefStop("00631L", "TWSE", 30, 29)).toBeNull();
    expect(holdRefStop("AAPL", "US", 200, 190)).toBeNull();
  });
  it("個股顯示：停損＝均價×0.92，距離＝現價÷停損−1", () => {
    const r = holdRefStop("2330", "TWSE", 1000, 1012)!;
    expect(r.stop).toBeCloseTo(920);
    expect(r.dist).toBeCloseTo(1012 / 920 - 1);
    expect(r.broken).toBe(false);
  });
  it("剛好等於停損價：不算跌破、距離 0%", () => {
    const r = holdRefStop("1477", "TWSE", 250, 230)!;
    expect(r.stop).toBeCloseTo(230);
    expect(r.dist).toBeCloseTo(0);
    expect(r.broken).toBe(false);
  });
  it("已跌破：現價低於停損", () => {
    const r = holdRefStop("6245", "TPEX", 120, 110)!;
    expect(r.stop).toBeCloseTo(110.4);
    expect(r.broken).toBe(true);
    expect(r.dist).toBeLessThan(0);
  });
});
