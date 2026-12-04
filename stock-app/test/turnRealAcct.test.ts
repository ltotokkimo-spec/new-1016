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
  it("移動停損（12/3）：stops 裡被拉高的停損價比買進價 −8% 高時，以拉高的為準；沒跌破不賣、跌破才賣", () => {
    const e: AiEtf = { ...acct([T("1", "20261101", "2603", "buy", 100, 100)]), stops: { "2603": 117.04 } }; // 最高 133 × 0.88
    const hold = turnAcctOrders({ etf: e, newBuys: [], price: () => 120, weak: false, name: nm });
    expect(hold.orders).toHaveLength(0);
    const hit = turnAcctOrders({ etf: e, newBuys: [], price: () => 117, weak: false, name: nm });
    expect(hit.orders[0]).toMatchObject({ code: "2603", side: "sell", kind: "stop" });
    expect(hit.orders[0].reason).toContain("移動停損");
  });
  it("不再有「滿 20 天後跌破 20 日線」賣出：持有很久、跌破 20 日線但還在停損之上不賣", () => {
    const e = acct([T("1", "20261101", "2603", "buy", 100, 100)]);
    const r = turnAcctOrders({ etf: e, newBuys: [], price: () => 98, signal: () => ({ age: 30, ma20: 105 }), weak: false, name: nm });
    expect(r.orders).toHaveLength(0);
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
  it("補位：沒有新訊號時從觀察組候選補，預設最多 2 檔（和觀察組每天最多新增 2 檔一致）、不重複持有、標示補位", () => {
    const e = acct([T("a", "20261203", "1111", "buy", 10, 100)], 1_000_000);
    const fillers = ["1111", "2222", "3333", "4444", "5555"].map((code) => ({ code, name: code }));
    const r = turnAcctOrders({ etf: e, newBuys: [], fillers, price: () => 100, signal: () => undefined, weak: false, name: nm });
    const buys = r.orders.filter((o) => o.side === "buy");
    expect(buys.map((o) => o.code)).toEqual(["2222", "3333"]);
    expect(buys[0].reason).toContain("補位");
    expect(buys[0].reason).toContain("停損 92");
  });
  it("補位：持股已滿 10 檔就不補；新訊號優先於補位", () => {
    const full = acct(Array.from({ length: 10 }, (_, i) => T(`t${i}`, "20261203", `90${i}0`, "buy", 10, 100)), 1_000_000);
    expect(turnAcctOrders({ etf: full, newBuys: [], fillers: [{ code: "2222", name: "x" }], price: () => 100, signal: () => undefined, weak: false, name: nm }).orders).toEqual([]);
    const e = acct([], 1_000_000);
    const r = turnAcctOrders({ etf: e, newBuys: [{ code: "7777", name: "新訊號" }], fillers: [{ code: "2222", name: "x" }], price: () => 100, signal: () => undefined, weak: false, name: nm });
    expect(r.orders.map((o) => o.code)).toEqual(["7777", "2222"]);
    expect(r.orders[0].reason).toContain("新買進訊號");
  });
});
