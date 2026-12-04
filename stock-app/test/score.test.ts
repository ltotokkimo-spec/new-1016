import { describe, expect, it } from "vitest";
import { percentiles, scoreStocks, sectorStats, reviewHolding, type StockInput } from "../src/engine/score";

function mk(code: string, sector: string, ret1m: number, foreign5: number, extra: Partial<StockInput> = {}): StockInput {
  return { code, name: code, market: "TWSE", sector, close: 100, value: 1e9, ret1w: ret1m / 4, ret1m, ret3m: ret1m * 2, foreign5, foreignStreak: foreign5 > 0 ? 5 : -3, trust5: 0, ...extra };
}

describe("百分位", () => {
  it("由小到大 0~1，同值同分，NaN 給 0.5", () => {
    expect(percentiles([3, 1, 2])).toEqual([1, 0, 0.5]);
    expect(percentiles([5, 5, 1])).toEqual([0.75, 0.75, 0]);
    expect(percentiles([NaN, 1, 2])).toEqual([0.5, 0, 1]);
  });
});

describe("評分與評等", () => {
  const universe: StockInput[] = [];
  for (let i = 0; i < 10; i++) universe.push(mk(`A${i}`, "半導體", 0.1 + i * 0.01, 5_000_000 + i * 1e6));
  for (let i = 0; i < 10; i++) universe.push(mk(`B${i}`, "航運", -0.12 - i * 0.01, -5_000_000 - i * 1e6));
  for (let i = 0; i < 10; i++) universe.push(mk(`C${i}`, "金融保險", 0.0 + i * 0.002, i % 2 ? 1e5 : -1e5));
  universe.push(mk("TINY", "半導體", 0.5, 1e7, { value: 1e6 })); // 成交太小
  const { scored, sectors } = scoreStocks(universe);

  it("離場但今天漲 ≥ 3% 且外資近 5 日買超：標「反彈中」並說明回測結果，評等仍是離場", () => {
    const u = [...universe, mk("RB", "航運", -0.3, 1e5, { chg1d: 0.05, ret1w: -0.08, foreignStreak: 1 })];
    const rb = scoreStocks(u).scored.find((x) => x.code === "RB")!;
    expect(rb.rating).toBe("離場");
    expect(rb.rebound).toBe(true);
    expect(rb.reasons.join("")).toContain("反彈中");
    expect(scoreStocks(u).scored.find((x) => x.code === "B9")!.rebound).toBe(false); // 外資賣超、沒有大漲
  });
  it("流動性不足的股票不列入", () => {
    expect(scored.find((s) => s.code === "TINY")).toBeUndefined();
  });
  it("強動能＋外資買超＝買入；弱動能＋外資賣超＝離場", () => {
    expect(scored.find((s) => s.code === "A9")!.rating).toBe("買入");
    expect(scored.find((s) => s.code === "B9")!.rating).toBe("離場");
    expect(scored[0].score).toBeGreaterThanOrEqual(scored[scored.length - 1].score);
  });
  it("理由寫出實際數字", () => {
    const a = scored.find((s) => s.code === "A9")!;
    expect(a.reasons.join("\n")).toContain("外資近5日 +14,000 張，連續買超 5 天");
    expect(a.reasons.join("\n")).toContain("近1月 +19.0%");
  });
  it("族群強弱排序與輪動標籤", () => {
    expect(sectors[0].sector).toBe("半導體");
    expect(sectors[sectors.length - 1].sector).toBe("航運");
    expect(sectors[0].rotation).toBe("強勢延續");
    expect(sectors.find((s) => s.sector === "航運")!.rotation).toBe("弱勢");
  });
  it("一週漲超過 20% 不給買入", () => {
    const hot = [...universe.slice(0, 30), mk("HOT", "半導體", 0.6, 3e7, { ret1w: 0.35, ret3m: 1.5 })];
    const r = scoreStocks(hot).scored.find((s) => s.code === "HOT")!;
    expect(r.score).toBeGreaterThanOrEqual(70);
    expect(r.rating).toBe("觀望");
    expect(r.reasons.join()).toContain("追高風險");
  });
  // 12/3 推薦績效檢討：台股買入條件收緊
  const base = universe.slice(0, 30);
  it("台股一週漲 15%～20% 可以給買入（12/4 放回 20%），並提醒追高風險", () => {
    const r = scoreStocks([...base, mk("W16", "半導體", 0.6, 3e7, { ret1w: 0.16, ret3m: 1.5 })]).scored.find((s) => s.code === "W16")!;
    expect(r.score).toBeGreaterThanOrEqual(70);
    expect(r.rating).toBe("買入");
    expect(r.reasons.join()).toContain("追高風險較高");
  });
  it("台股一週漲超過 20% 不給買入，並寫出被擋的原因", () => {
    const r = scoreStocks([...base, mk("W21", "半導體", 0.6, 3e7, { ret1w: 0.21, ret3m: 1.5 })]).scored.find((s) => s.code === "W21")!;
    expect(r.score).toBeGreaterThanOrEqual(70);
    expect(r.rating).toBe("觀望");
    expect(r.reasons.join()).toContain("超過 20%");
    expect(r.blocked?.join()).toContain("近1週漲 21.0%");
    expect(r.blocked?.join()).not.toContain("未達 70");
  });
  it("台股近 1 月或近 3 月為負不給買入，並寫出原因", () => {
    const r = scoreStocks([...base, mk("NEG", "半導體", 0.6, 3e7, { ret1w: 0.05, ret3m: -0.02 })]).scored.find((s) => s.code === "NEG")!;
    expect(r.rating).toBe("觀望");
    expect(r.reasons.join()).toContain("還在下跌");
    expect(r.blocked?.join()).toContain("近3月 -2.0% 還在跌");
  });
  it("近 1 週 14%、近 1 月與近 3 月都為正的照常買入", () => {
    const r = scoreStocks([...base, mk("OK", "半導體", 0.6, 3e7, { ret1w: 0.14, ret3m: 1.5 })]).scored.find((s) => s.code === "OK")!;
    expect(r.rating).toBe("買入");
  });
  it("美股維持原條件（一週漲 18% 仍可買入）", () => {
    const us = Array.from({ length: 30 }, (_, i) => ({ ...mk(`U${i}`, "科技", 0.1 + i * 0.01, 1), market: "US" as const, aboveMa50: true, ma20AboveMa50: true, rsVsIndex1m: 0.05 + i * 0.01, value: 1e10 }));
    const r = scoreStocks([...us, { ...mk("UHOT", "科技", 0.6, 1), market: "US" as const, aboveMa50: true, ma20AboveMa50: true, rsVsIndex1m: 0.5, value: 1e10, ret1w: 0.18 }]).scored.find((s) => s.code === "UHOT")!;
    expect(r.rating).toBe("買入");
  });
});

describe("族群：上週轉強", () => {
  it("1 週排名前段、1 月排名後段 → 轉強", () => {
    const xs: StockInput[] = [];
    const sectors = ["甲", "乙", "丙", "丁", "戊", "己"];
    sectors.forEach((sec, k) => {
      for (let i = 0; i < 3; i++) {
        const s = mk(`${sec}${i}`, sec, 0.1 - k * 0.04, 0);
        if (sec === "己") s.ret1w = 0.2; // 月線最弱、週線最強
        xs.push(s);
      }
    });
    expect(sectorStats(xs).find((s) => s.sector === "己")!.rotation).toBe("轉強");
  });
});

describe("持股健檢", () => {
  const base = { id: "1", code: "2330", name: "台積電", market: "TWSE" as const, shares: 1000 };
  it("損益與停損", () => {
    const v = reviewHolding({ ...base, cost: 2800 }, undefined, 2440);
    expect(v.pnl).toBe(-360000);
    expect(v.pnlPct).toBeCloseTo(-0.1286, 3);
    expect(v.advice.join()).toContain("已達 10% 停損線");
  });
});

describe("停損線用盤中即時價（12/3）", () => {
  const h = { id: "1", code: "3037", name: "欣興", market: "TWSE" as const, shares: 80, cost: 843.7 };
  const sc = (o: any = {}): any => ({ code: "3037", name: "欣興", market: "TWSE", sector: "電子", close: 759, value: 1e9, ret1w: 0.01, ret1m: -0.05, ret3m: 0, score: 55, momentum: 0, flow: 0, sectorScore: 0, rating: "觀望", reasons: [], ...o });
  it("昨收虧損 −10%、盤中漲回 −2.6%：不再顯示已達停損線，評等也不被改成離場", () => {
    const v = reviewHolding(h, sc(), undefined, { livePrice: 822 });
    expect(v.advice.join()).not.toContain("停損線");
    expect(v.rating).toBe("觀望");
  });
  it("沒有即時價時照舊用收盤價：昨收虧損 −10% 就達停損線、觀望改離場", () => {
    const v = reviewHolding(h, sc());
    expect(v.advice.join()).toContain("已達 10% 停損線");
    expect(v.rating).toBe("離場");
  });
  it("盤中跌破 −10%（昨收還沒到）：用盤中價判斷，標明盤中價", () => {
    const v = reviewHolding(h, sc({ close: 800 }), undefined, { livePrice: 755 });
    expect(v.advice.join()).toMatch(/虧損 -10\.5%，已達 10% 停損線（用盤中價）/);
    expect(v.rating).toBe("離場");
  });
});

describe("離場評等的反彈提示", () => {
  const h = { id: "1", code: "AXTI", name: "AXT", market: "US" as const, shares: 32, cost: 56.03 };
  const s = (o: any): any => ({ code: "AXTI", name: "AXT", market: "US", sector: "半導體", close: 58, value: 1e9, ret1w: 0.02, ret1m: -0.21, ret3m: 0.09, score: 30, momentum: 0, flow: 0, sectorScore: 0, rating: "離場", aboveMa50: false, reasons: [], ...o });
  it("離場但近 1 週上漲、近 1 月仍下跌：多一句反彈提示，評等不變", () => {
    const v = reviewHolding(h, s({}));
    expect(v.rating).toBe("離場");
    expect(v.advice.join()).toMatch(/訊號轉弱/);
    expect(v.advice.join()).toMatch(/反彈中：近1週 \+2\.0%.*近1月仍 -21\.0%、還在 50 日均線下/);
  });
  it("近 1 週沒漲、或評為買入／觀望時不加反彈提示", () => {
    expect(reviewHolding(h, s({ ret1w: -0.01 })).advice.join()).not.toMatch(/反彈中/);
    expect(reviewHolding(h, s({ rating: "觀望" })).advice.join()).not.toMatch(/反彈中/);
  });
});

describe("ETF 只當參考", () => {
  it("持股健檢不給買入／觀望／離場，但仍提醒停損", async () => {
    const { reviewHolding } = await import("../src/engine/score");
    const s: any = { code: "0050", name: "元大台灣50", market: "TWSE", sector: "市值型", close: 88, value: 1e10, ret1w: 0, ret1m: -0.05, ret3m: 0, score: 30, momentum: 0, flow: 0, sectorScore: 0, rating: "離場", refOnly: true, reasons: [] };
    const v = reviewHolding({ id: "1", code: "0050", name: "元大台灣50", market: "TWSE", shares: 1000, cost: 100 }, s);
    expect(v.rating).toBe("參考");
    expect(v.advice.join()).toMatch(/停損/);
    expect(v.advice.join()).toMatch(/ETF 只供參考/);
    expect(v.advice.join()).not.toMatch(/減碼或出場/);
  });
});
