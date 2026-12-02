import { describe, expect, it } from "vitest";
import { editPositionTrades, positions, valuate, emptyEtf, type AiEtf, type EtfTrade } from "../src/engine/aiEtf";

// 股票與數字都是虛構的
const buy = (id: string, date: string, code: string, shares: number, price: number): EtfTrade => ({ id, date, code, name: code === "0050" ? "測試台灣50" : "測試甲", side: "buy", shares, price, benchPrice: 100 });
const sell = (id: string, date: string, code: string, shares: number, price: number): EtfTrade => ({ ...buy(id, date, code, shares, price), side: "sell" });
const px = (c: string) => (c === "1111" ? 120 : c === "0050" ? 100 : undefined);

const apply = (etf: AiEtf, code: string, shares: number, avg: number): AiEtf => {
  const cur = positions(etf.trades).find((p) => p.code === code)!;
  const add = editPositionTrades(cur, code, cur.name, shares, avg, "20261202").map((t, i) => ({ ...t, id: `adj${i}`, benchPrice: 100 }));
  return { ...etf, trades: [...etf.trades, ...add] };
};

describe("修改持股（改股數與均價）", () => {
  const base: AiEtf = { ...emptyEtf(1_000_000), trades: [buy("a", "20261101", "1111", 500, 100), buy("b", "20261105", "1111", 500, 110), sell("c", "20261110", "1111", 200, 125)] };

  it("股數與均價精確等於填的數字", () => {
    const r = apply(base, "1111", 800, 105.5);
    const p = positions(r.trades).find((x) => x.code === "1111")!;
    expect(p.shares).toBe(800);
    expect(p.avgCost).toBeCloseTo(105.5, 9);
  });

  it("已實現損益不變（賣出那筆的賺賠沒被改掉），修改本身損益 0", () => {
    const before = positions(base.trades).find((x) => x.code === "1111")!;
    const after = positions(apply(base, "1111", 800, 105.5).trades).find((x) => x.code === "1111")!;
    expect(after.realized).toBeCloseTo(before.realized, 6);
  });

  it("現金變動 = 舊成本 − 新成本（買了更多股就扣現金）", () => {
    const b = valuate(base, px), r = valuate(apply(base, "1111", 800, 105.5), px);
    const cur = positions(base.trades).find((x) => x.code === "1111")!;
    expect(r.cash - b.cash).toBeCloseTo(cur.shares * cur.avgCost - 800 * 105.5, 4);
    expect(valuate(apply(base, "1111", 300, 90), px).cash - b.cash).toBeCloseTo(cur.shares * cur.avgCost - 300 * 90, 4);
  });

  it("只改均價、股數不變：現金只差成本的差額", () => {
    const b = valuate(base, px), cur = positions(base.trades).find((x) => x.code === "1111")!;
    const r = valuate(apply(base, "1111", cur.shares, cur.avgCost + 5), px);
    expect(r.cash - b.cash).toBeCloseTo(-5 * cur.shares, 4);
  });

  it("ETF 的證交稅率不同（0.1%）也一樣精確", () => {
    const etf: AiEtf = { ...emptyEtf(1_000_000), trades: [buy("x", "20261101", "0050", 1000, 100)] };
    const r = apply(etf, "0050", 1500, 98.76);
    const p = positions(r.trades).find((x) => x.code === "0050")!;
    expect([p.shares, Number(p.avgCost.toFixed(6))]).toEqual([1500, 98.76]);
  });

  it("沒有變動、或股數／均價不合理時不產生任何成交", () => {
    const cur = positions(base.trades).find((x) => x.code === "1111")!;
    expect(editPositionTrades(cur, "1111", "x", cur.shares, cur.avgCost, "20261202")).toEqual([]);
    expect(editPositionTrades(cur, "1111", "x", 0, 100, "20261202")).toEqual([]);
    expect(editPositionTrades(cur, "1111", "x", 100, 0, "20261202")).toEqual([]);
    expect(editPositionTrades({ shares: 0, avgCost: 0 }, "1111", "x", 100, 100, "20261202")).toEqual([]);
  });

  it("兩筆成交都標 adj（成交紀錄顯示「修改持股」），先清掉舊的、再買新的", () => {
    const cur = positions(base.trades).find((x) => x.code === "1111")!;
    const t = editPositionTrades(cur, "1111", "x", 10, 100, "20261202");
    expect(t.map((x) => [x.side, x.adj])).toEqual([["sell", true], ["buy", true]]);
    expect(t[0].shares).toBe(cur.shares);
  });
});
