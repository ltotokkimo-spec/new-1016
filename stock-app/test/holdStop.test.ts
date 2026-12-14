import { describe, expect, it } from "vitest";
import { holdRefStop, stampHoldings } from "../src/engine/holdStop";
import { mergeHoldings } from "../src/engine/score";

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

type H = { code: string; broker?: string; since?: string; peak?: number };
describe("持股頁移動停損（12/15：從加入那天起算，最高價 −12%）", () => {
  it("最高價 −12% 低於成本 −8%：還是用成本 −8%，trail=false", () => {
    const r = holdRefStop("2330", "TWSE", 2000, 2050, 2050)!;
    expect(r.stop).toBeCloseTo(1840);
    expect(r.trail).toBe(false);
  });
  it("最高價 −12% 高於成本 −8%：停損往上移，記下依據的最高價", () => {
    const r = holdRefStop("2330", "TWSE", 2000, 2300, 2400)!;
    expect(r.stop).toBeCloseTo(2112);
    expect(r.trail).toBe(true);
    expect(r.peak).toBe(2400);
    expect(r.dist).toBeCloseTo(2300 / 2112 - 1);
  });
  it("從高點跌下來跌破移動停損：broken", () => {
    const r = holdRefStop("2330", "TWSE", 2000, 2100, 2400)!;
    expect(r.broken).toBe(true);
  });
  it("新持股記成今天；同券商同代號沿用原本的加入日與最高價；另一家券商是新的", () => {
    const prev: H[] = [{ code: "2330", broker: "pocket", since: "20261201", peak: 2400 }];
    const out = stampHoldings<H>([{ code: "2330", broker: "pocket" }, { code: "2330", broker: "yuanta" }, { code: "2317" }], prev, "20261215");
    expect(out[0]).toMatchObject({ since: "20261201", peak: 2400 });
    expect(out[1].since).toBe("20261215");
    expect(out[1].peak).toBeUndefined();
    expect(out[2].since).toBe("20261215");
  });
  it("舊券商欄位空白＝口袋，沿用；已有加入日的不改", () => {
    const out = stampHoldings<H>([{ code: "2330", since: "20261210" }, { code: "2454" }], [{ code: "2454", broker: "pocket", since: "20261205" }], "20261215");
    expect(out[0].since).toBe("20261210");
    expect(out[1].since).toBe("20261205");
  });
  it("統計頁合併兩家券商：加入日取早的、最高價取高的", () => {
    const m = mergeHoldings([
      { id: "a", code: "2330", name: "台積電", market: "TWSE", shares: 1000, cost: 2000, broker: "pocket", since: "20261210", peak: 2200 },
      { id: "b", code: "2330", name: "台積電", market: "TWSE", shares: 1000, cost: 2100, broker: "yuanta", since: "20261201", peak: 2400 },
    ]);
    expect(m[0].since).toBe("20261201");
    expect(m[0].peak).toBe(2400);
  });
});
