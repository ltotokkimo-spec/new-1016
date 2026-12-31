import { describe, expect, it } from "vitest";
import { emptyEtf, type AiEtf, type EtfTrade } from "../src/engine/aiEtf";
import { halfSellSignal, holdSince, pinStops, posSignal, topUpProgress, turnAcctOrders, turnAcctStop, turnAcctStopNow } from "../src/engine/turnRealAcct";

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

describe("補到目標比例（12/30）：分 3 天、只補不賣", () => {
  const D = "20261201";
  const ten = Array.from({ length: 10 }, (_, i) => `${3000 + i}`);
  const held10 = (budget: number): AiEtf => acct(ten.map((c, i) => T(`t${i}`, D, c, "buy", 100, 90)), budget);
  const run = (etf: AiEtf, over: Partial<Parameters<typeof turnAcctOrders>[0]> = {}, day = "20261214", weight: (c: string) => number | undefined = () => 0.1, price: (c: string) => number | undefined = () => 90) =>
    turnAcctOrders({ etf, newBuys: [], price, weak: false, name: nm, topUp: { weight, price, day }, ...over });
  const buyAll = (etf: AiEtf, day: string, k: number, r = run(etf, {}, day)): AiEtf => ({ ...etf, trades: [...etf.trades, ...r.orders.filter((o) => o.side === "buy").map((o, i) => T(`${Date.parse("2026-12-14T02:00:00Z") + k * 86_400_000 + i}-${o.code}`, day, o.code, "buy", o.shares, o.price))] });
  const cashOf = (e: AiEtf) => e.budget + (e.flows ?? []).reduce((a, f) => a + f.amount, 0) - e.trades.reduce((a, t) => a + (t.side === "buy" ? 1 : -1) * t.shares * t.price * (t.side === "buy" ? 1.001425 : 1), 0);

  it("加入資金後 10 檔舊持股分 3 天補滿，現金接近 0 而且不超買；同一天記完不再列", () => {
    let e: AiEtf = { ...held10(100_000), flows: [{ id: `f${Date.parse("2026-12-13T10:00:00Z")}`, date: "20261211", amount: 400_000 }] };
    const r1 = run(e);
    expect(r1.orders).toHaveLength(10);
    expect(r1.orders.every((o) => o.kind === "topup" && o.reason.includes("第 1／3 天"))).toBe(true);
    const spent = r1.topUp!.today, rest = r1.topUp!.rest;
    expect(spent / (spent + rest)).toBeGreaterThan(0.32); expect(spent / (spent + rest)).toBeLessThan(0.36);
    e = buyAll(e, "20261214", 0);
    expect(run(e).orders).toHaveLength(0); // 今天的份補完
    expect(run(e).topUp!.count).toBe(10);
    const r2 = run(e, {}, "20261215");
    expect(r2.orders.every((o) => o.reason.includes("第 2／3 天"))).toBe(true);
    e = buyAll(e, "20261215", 1); e = buyAll(e, "20261216", 2);
    expect(cashOf(e)).toBeGreaterThanOrEqual(0);
    expect(cashOf(e)).toBeLessThan(500_000 * 0.01);
    expect(run(e, {}, "20261217").orders).toHaveLength(0);
  });
  it("跌破停損的不補（先列賣出）；賣出回收的現金可以拿去補別檔", () => {
    const e = held10(91_000);
    const r = run(e, {}, "20261214", () => 0.13, (c) => (c === "3000" ? 80 : 90));
    expect(r.orders[0]).toMatchObject({ code: "3000", side: "sell", kind: "stop" });
    expect(r.orders.some((o) => o.code === "3000" && o.side === "buy")).toBe(false);
    expect(r.orders.filter((o) => o.kind === "topup").length).toBeGreaterThan(0);
  });
  it("收盤沒跌破、即時價跌破停損：不賣也不補", () => {
    const r = turnAcctOrders({ etf: acct([T("1", D, "3000", "buy", 10, 90)]), newBuys: [], price: () => 90, weak: false, name: nm, topUp: { weight: () => 0.1, price: () => 80, day: "20261214" } });
    expect(r.orders).toHaveLength(0);
    expect(r.skipped[0].why).toContain("不補買");
  });
  it("現金不足時等比例縮小、不超買；保留現金照樣留著", () => {
    const e = held10(95_000);
    const w = (c: string) => (c === "3000" || c === "3001" ? 0.13 : 0.08);
    const r = run(e, {}, "20261214", w), i = r.topUp!;
    expect(i.count).toBeGreaterThan(0);
    expect(i.today + i.rest).toBeLessThanOrEqual(cashOf(e) + 1e-6);
    const k = run({ ...e, cashReserve: 4_000 }, {}, "20261214", w).topUp!;
    expect(k.today + k.rest).toBeLessThanOrEqual(cashOf(e) - 4_000 + 1e-6);
  });
  it("差距在目標的 5% 以內不出單；超過目標不賣", () => {
    const one = (sh: number) => run(acct([T("1", D, "3000", "buy", sh, 90)]), {}, "20261214").orders;
    expect(one(107)).toHaveLength(0); // 約 9.6%，目標 10%
    expect(one(300)).toHaveLength(0);
    expect(one(90)).toHaveLength(1);
  });
  it("檔數少時單檔不超過 13%，剩下的現金照實留著", () => {
    const r = run(acct([T("1", D, "3000", "buy", 10, 90)]), {}, "20261214", () => 0.5);
    expect(r.orders[0].target).toBeCloseTo(0.13, 6);
    expect((10 * 90 + r.topUp!.today + r.topUp!.rest) / 100_000).toBeLessThanOrEqual(0.1302);
    expect(r.topUp!.left).toBeGreaterThan(80_000);
    expect(run(acct([T("1", D, "3000", "buy", 10, 90)]), {}, "20261214", () => undefined).orders[0].target).toBeCloseTo(0.09, 6);
  });
  it("0050 在 40 日線下（TURN+ 清單是空的）：補買照列、不減半，新股票不買", () => {
    const e = acct([T("1", D, "3000", "buy", 10, 90)]);
    const a = run(e), b = run(e, { weak: true });
    expect(b.orders).toEqual(a.orders);
    expect(b.orders.every((o) => o.kind === "topup")).toBe(true);
  });
  it("持股有任何一檔沒價格就先不算（淨值不準）", () => {
    const r = run(held10(500_000), {}, "20261214", () => 0.1, (c) => (c === "3005" ? undefined : 90));
    expect(r.orders).toHaveLength(0); expect(r.topUp!.missing).toEqual(["3005"]);
  });
  it("又存入資金就重新分 3 天", () => {
    let e: AiEtf = held10(500_000);
    e = buyAll(e, "20261214", 0); e = buyAll(e, "20261215", 1);
    expect(topUpProgress(e, "3000", "20261216").doneDays).toBe(2);
    e = { ...e, flows: [{ id: `f${Date.parse("2026-12-15T12:00:00Z")}`, date: "20261215", amount: 300_000 }] };
    expect(topUpProgress(e, "3000", "20261216").doneDays).toBe(0);
  });
  it("往下補買讓均價變低：停損只升不降；往上補買跟著新均價；賣光就清掉", () => {
    const a = acct([T("1", D, "3000", "buy", 100, 100)]);
    const low = [...a.trades, T("2", "20261214", "3000", "buy", 100, 94)];
    const was = turnAcctStop(100 * 1.001425);
    const s1 = pinStops(a, low)!;
    expect(turnAcctStopNow(97 * 1.001425, s1, "3000")).toBeCloseTo(was, 2);
    const up = [...a.trades, T("2", "20261214", "3000", "buy", 100, 120)];
    expect(turnAcctStopNow(110 * 1.001425, pinStops(a, up), "3000")).toBeCloseTo(turnAcctStop(110 * 1.001425), 2);
    expect(pinStops({ ...a, trades: low, stops: s1 }, [...low, T("3", "20261215", "3000", "sell", 200, 90)])!["3000"]).toBeUndefined();
  });
});

describe("漲 30% 先賣一半的提示（1/1）", () => {
  const buy = [T("1", "20261201", "2603", "buy", 11, 100)];
  const P = (shares = 11) => ({ code: "2603", shares, avgCost: 100 });
  it("收盤漲到均價 +30% 才提示，建議賣一半（無條件捨去）", () => {
    expect(halfSellSignal(buy, P(), 129.9).hit).toBe(false);
    expect(halfSellSignal(buy, P(), 130)).toMatchObject({ hit: true, shares: 5 });
    expect(halfSellSignal(buy, P(), undefined).hit).toBe(false);
  });
  it("只有 1 股不提示；賣過一部分就不再提示；全部賣光重新買進後重新計算", () => {
    expect(halfSellSignal(buy, P(1), 150).hit).toBe(false);
    const part = [...buy, T("2", "20261210", "2603", "sell", 5, 130)];
    expect(halfSellSignal(part, P(6), 150)).toMatchObject({ hit: false, done: true });
    const again = [...part, T("3", "20261211", "2603", "sell", 6, 130), T("4", "20261215", "2603", "buy", 10, 100)];
    expect(halfSellSignal(again, P(10), 150)).toMatchObject({ hit: true, done: false, shares: 5 });
  });
  it("提示中或已先賣一半的，不會又列「補到目標比例」買回來；也不會自動列賣單", () => {
    const run = (trades: EtfTrade[]) => turnAcctOrders({ etf: acct(trades), newBuys: [], price: () => 140, weak: false, name: nm, topUp: { weight: () => 0.1, price: () => 140, day: "20261216" } });
    for (const t of [buy, [...buy, T("2", "20261210", "2603", "sell", 5, 130)]]) {
      const r = run(t);
      expect(r.orders).toEqual([]);
      expect(r.skipped.some((x) => x.code === "2603" && /30%/.test(x.why))).toBe(true);
    }
  });
});
