import { describe, expect, it } from "vitest";
import { emptyEtf, type AiEtf, type EtfTrade } from "../src/engine/aiEtf";
import { holdSince, posSignal, turnAcctOrders, turnAcctStop } from "../src/engine/turnRealAcct";

const T = (id: string, date: string, code: string, side: "buy" | "sell", shares: number, price: number, extra: Partial<EtfTrade> = {}): EtfTrade => ({ id, date, code, name: code, side, shares, price, benchPrice: 100, ...extra });
const acct = (trades: EtfTrade[], budget = 100_000): AiEtf => ({ ...emptyEtf(budget), trades });
const nm = (c: string) => c;

describe("剛轉強實單：要下的單", () => {
  it("停損價＝買進均價 × 0.92", () => { expect(turnAcctStop(100)).toBe(92); expect(turnAcctStop(46.92)).toBe(43.17); });
  it("空帳戶＋新訊號：每檔 9% 淨值，零股，扣手續費後不超過現金", () => {
    const r = turnAcctOrders({ etf: acct([]), newBuys: [{ code: "2603", name: "長榮" }, { code: "2330", name: "台積電" }], price: (c) => (c === "2603" ? 200 : 1000), signal: () => undefined, weak: false, name: nm });
    expect(r.orders.map((o) => [o.code, o.side, o.shares])).toEqual([["2603", "buy", 45], ["2330", "buy", 9]]); // 9,000 元
  });
  it("0050 在 40 日線之下：每檔減半", () => {
    const r = turnAcctOrders({ etf: acct([]), newBuys: [{ code: "2603", name: "長榮" }], price: () => 100, signal: () => undefined, weak: true, name: nm });
    expect(r.orders[0].shares).toBe(45);
  });
  it("收盤價跌破買進價 8%：整檔賣出（停損）", () => {
    const e = acct([T("1", "20261101", "2603", "buy", 100, 100)]);
    const r = turnAcctOrders({ etf: e, newBuys: [], price: () => 91, signal: () => ({ age: 3, ma20: 90 }), weak: false, name: nm });
    expect(r.orders).toHaveLength(1);
    expect(r.orders[0]).toMatchObject({ code: "2603", side: "sell", shares: 100, kind: "stop" });
  });
  it("持有滿 20 個交易日後跌破 20 日線才賣；未滿 20 天跌破 20 日線不賣", () => {
    const e = acct([T("1", "20261101", "2603", "buy", 100, 100)]);
    const base = { etf: e, newBuys: [], price: () => 98, weak: false, name: nm };
    expect(turnAcctOrders({ ...base, signal: () => ({ age: 12, ma20: 100 }) }).orders).toHaveLength(0);
    const r = turnAcctOrders({ ...base, signal: () => ({ age: 20, ma20: 100 }) });
    expect(r.orders[0]).toMatchObject({ side: "sell", kind: "trend" });
    expect(turnAcctOrders({ ...base, signal: () => ({ age: 25, ma20: 95 }) }).orders).toHaveLength(0); // 還在 20 日線上續抱
  });
  it("已持有的新訊號不重複買；滿 10 檔不再買；賣出回收的現金可以拿去買新訊號", () => {
    const held = acct([T("1", "20261101", "2603", "buy", 100, 100)], 20_000);
    const r = turnAcctOrders({ etf: held, newBuys: [{ code: "2603", name: "長榮" }], price: () => 100, signal: () => ({ age: 1 }), weak: false, name: nm });
    expect(r.orders).toHaveLength(0);
    expect(r.skipped[0].why).toContain("已經持有");
    const e = acct([T("1", "20261101", "2603", "buy", 100, 100)], 10_000); // 現金幾乎 0
    const r2 = turnAcctOrders({ etf: e, newBuys: [{ code: "2330", name: "台積電" }], price: (c) => (c === "2603" ? 90 : 50), signal: () => ({ age: 2 }), weak: false, name: nm });
    expect(r2.orders.map((o) => o.side)).toEqual(["sell", "buy"]);
  });
  it("holdSince：目前這輪持有的買進日；賣光再買回重算；adj 不算", () => {
    expect(holdSince([T("1", "20261101", "A", "buy", 10, 1), T("2", "20261105", "A", "buy", 5, 1)], "A")).toBe("20261101");
    expect(holdSince([T("1", "20261101", "A", "buy", 10, 1), T("2", "20261105", "A", "sell", 10, 1), T("3", "20261110", "A", "buy", 3, 1)], "A")).toBe("20261110");
    expect(holdSince([T("1", "20261101", "A", "buy", 10, 1), T("2", "20261120", "A", "sell", 10, 1, { adj: true }), T("3", "20261120", "A", "buy", 12, 1, { adj: true })], "A")).toBe("20261101");
  });
  it("posSignal：持有天數＝買進日起的 K 線根數 −1；20 日均線需要 20 根", () => {
    const bars = Array.from({ length: 25 }, (_, i) => ({ date: `202611${String(i + 1).padStart(2, "0")}`, close: 100 + i }));
    const s = posSignal(bars, "20261106");
    expect(s.age).toBe(19); // 11/06～11/25 共 20 根 → 第 19 天
    expect(s.ma20).toBeCloseTo(114.5, 5); // 最近 20 根：105..124
    expect(posSignal(bars.slice(0, 10), "20261106").ma20).toBeUndefined();
  });
});
