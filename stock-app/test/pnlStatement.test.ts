import { describe, expect, it } from "vitest";
import { pnlPeriodStart, pnlStatement, realizedSince, type AiEtf, type EtfTrade } from "../src/engine/aiEtf";

// 股票與數字都是虛構的
const t = (id: string, date: string, side: "buy" | "sell", shares: number, price: number): EtfTrade => ({ id, date, code: "1111", name: "測試甲", side, shares, price, benchPrice: 100 });

describe("損益表期間", () => {
  it("本日、本月、本季、本年的起點", () => {
    expect(pnlPeriodStart("day", "20261202")).toBe("20261202");
    expect(pnlPeriodStart("month", "20261202")).toBe("20261201");
    expect(pnlPeriodStart("quarter", "20261202")).toBe("20261001");
    expect(pnlPeriodStart("quarter", "20260514")).toBe("20260401");
    expect(pnlPeriodStart("quarter", "20260331")).toBe("20260101");
    expect(pnlPeriodStart("year", "20261202")).toBe("20260101");
  });
});

describe("損益表", () => {
  const etf: AiEtf = {
    budget: 1_000_000,
    trades: [t("a", "20261020", "buy", 1000, 100), t("b", "20261120", "sell", 400, 110), t("c", "20261202", "sell", 100, 120)],
    nav: [{ date: "20261031", nav: 1_000_000, bench: 1_000_000 }, { date: "20261130", nav: 1_020_000, bench: 1_010_000 }, { date: "20261201", nav: 1_030_000, bench: 1_005_000 }],
    flows: [{ id: "f1", date: "20261125", amount: 50_000 }],
    dividends: [{ id: "d1", date: "20261110", code: "1111", name: "測試甲", perShare: 1, shares: 1000, amount: 1000 }, { id: "d2", date: "20261202", code: "1111", name: "測試甲", perShare: 2, shares: 500, amount: 1000 }],
  };

  it("本日：期初＝前一個有紀錄的淨值，損益＝期末−期初，已實現只算今天賣的", () => {
    const r = pnlStatement(etf, 1_040_000, 1_000_000, "day", "20261202");
    expect(r.baseNav).toBe(1_030_000);
    expect(r.pnl).toBe(10_000);
    expect(r.flows).toBe(0);
    expect(r.dividends).toBe(1000);
    expect(r.realized).toBeCloseTo(100 * 120 * (1 - 0.001425 - 0.003) - 100 * 100 * 1.001425, 4);
    expect(r.realized + r.dividends + r.unrealized).toBeCloseTo(r.pnl, 6); // 三項加起來剛好是損益
    expect(r.benchPnl).toBe(1_000_000 - 1_005_000);
  });

  it("本月（12 月）：期初＝11/30 的淨值，11 月的存入不算在 12 月，已實現只算 12 月的賣出", () => {
    const r = pnlStatement(etf, 1_100_000, 1_040_000, "month", "20261202");
    expect(r.baseNav).toBe(1_020_000);
    expect(r.flows).toBe(0); // 11/25 的存入在 11 月，不在 12 月
    expect(r.pnl).toBe(1_100_000 - 1_020_000);
    expect(r.realized).toBeCloseTo(realizedSince(etf.trades, "20261201"), 6); // 12 月只有 12/2 那筆賣出
  });

  it("本季：10/1 之前沒有淨值紀錄 → 從組合開始算起，期初用起始資金，存提款、股息、已實現全部算進來", () => {
    const r = pnlStatement(etf, 1_100_000, 1_040_000, "quarter", "20261202");
    expect(r.fromInception).toBe(true);
    expect(r.baseNav).toBe(1_000_000);
    expect(r.flows).toBe(50_000);
    expect(r.pnl).toBe(1_100_000 - 1_000_000 - 50_000);
    expect(r.dividends).toBe(2000);
    expect(r.realized + r.dividends + r.unrealized).toBeCloseTo(r.pnl, 6);
    expect(r.ret).toBeCloseTo(r.pnl / 1_050_000, 9);
  });

  it("本年：同樣從頭算；沒有任何交易時已實現＝0", () => {
    const empty: AiEtf = { budget: 100_000, trades: [], nav: [] };
    const r = pnlStatement(empty, 100_000, 100_000, "year", "20261202");
    expect([r.pnl, r.realized, r.dividends, r.unrealized, r.ret]).toEqual([0, 0, 0, 0, 0]);
  });

  it("realizedSince：只算 from（含）之後的賣出", () => {
    expect(realizedSince(etf.trades, "20261202")).toBeCloseTo(100 * 120 * (1 - 0.001425 - 0.003) - 100 * 100 * 1.001425, 4);
    expect(realizedSince(etf.trades, "20261201")).toBe(realizedSince(etf.trades, "20261202"));
    expect(realizedSince(etf.trades, "20261101")).toBeGreaterThan(realizedSince(etf.trades, "20261202"));
    expect(realizedSince(etf.trades, "20261203")).toBe(0);
  });
});
