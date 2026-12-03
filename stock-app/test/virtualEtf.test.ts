import { describe, expect, it } from "vitest";
import { beforeTopUp, cashLevel, closeDay, fillPending, newVirtual, placeOrders, recordDividend, setCashPlan, targetFor, topUp } from "../src/engine/virtualEtf";
import { positions, valuate } from "../src/engine/aiEtf";

const q = (open: number, low = open, close = open, high = open) => ({ open, high, low, close });

describe("虛擬自組 ETF", () => {
  const start = placeOrders(newVirtual("20261019"), "20261018", [
    { code: "2027", name: "大成鋼", side: "buy", shares: 350, limit: 51.5, stop: 46.5, reason: "a" },
    { code: "2480", name: "敦陽科", side: "buy", shares: 90, limit: 180, stop: 170, reason: "b" },
    { code: "3010", name: "華立", side: "buy", shares: 120, limit: 130, stop: 128, reason: "c" },
  ]);
  const quotes = { "2027": q(50.7, 50.1), "2480": q(183.5, 179.5), "3010": q(138, 134), "0050": q(107.45) };
  const filled = fillPending(start, "20261019", quotes);

  it("開盤 ≤ 限價用開盤價成交；盤中碰到限價用限價成交；沒碰到就取消", () => {
    const t = Object.fromEntries(filled.trades.map((x) => [x.code, x.price]));
    expect(t).toEqual({ "2027": 50.7, "2480": 180 });
    expect(filled.cancelled?.map((c) => c.code)).toEqual(["3010"]);
    expect(filled.pending).toEqual([]);
    expect(filled.stops).toEqual({ "2027": 46.5, "2480": 170 });
    expect(filled.trades[0].benchPrice).toBe(107.45);
  });

  it("收盤跌破停損價，自動排入隔天開盤賣出；隔天以開盤價賣掉", () => {
    const closed = closeDay(filled, "20261019", { "2027": q(50.7, 45, 46), "2480": q(183, 180, 182), "0050": q(107, 107, 108) });
    expect(closed.nav).toHaveLength(1);
    expect(closed.pending).toMatchObject([{ code: "2027", side: "sell", shares: 350 }]);
    const next = fillPending(closed, "20261020", { "2027": q(45.5), "0050": q(108) });
    expect(positions(next.trades).find((p) => p.code === "2027")!.shares).toBe(0);
    expect(next.trades.at(-1)).toMatchObject({ side: "sell", price: 45.5 });
  });

  it("移動停損 12%（12/3）：創新高就把停損價往上拉（最高收盤 × 0.88），回跌不降；跌破才排隔天賣出", () => {
    // 2480 買進 180、原停損 170；收盤漲到 220 → 停損拉到 193.6
    let v = closeDay(filled, "20261019", { "2027": q(50.7), "2480": q(220), "0050": q(108) });
    expect(v.stops!["2480"]).toBe(193.6);
    expect(v.trailed!["2480"]).toBe(220);
    expect(v.pending.filter((o) => o.code === "2480")).toEqual([]);
    // 回跌到 200（仍高於 193.6）：停損不降、不賣
    v = closeDay(v, "20261020", { "2027": q(50.7), "2480": q(200), "0050": q(108) });
    expect(v.stops!["2480"]).toBe(193.6);
    expect(v.pending.filter((o) => o.code === "2480")).toEqual([]);
    // 再跌破 193.6：排隔天開盤賣
    v = closeDay(v, "20261021", { "2027": q(50.7), "2480": q(190), "0050": q(108) });
    expect(v.pending.filter((o) => o.code === "2480")).toMatchObject([{ side: "sell", shares: 90 }]);
  });
  it("移動停損：最高價不夠高時，停損價維持原本設的（不會被往下調）", () => {
    const v = closeDay(filled, "20261019", { "2027": q(50.7), "2480": q(185), "0050": q(108) }); // 185×0.88＝162.8 < 170
    expect(v.stops!["2480"]).toBe(170);
  });
  it("賣光後停損與最高價都清掉；重新買進的最高價從買進價起算", () => {
    let v = closeDay(filled, "20261019", { "2027": q(50.7), "2480": q(220), "0050": q(108) });
    v = placeOrders(v, "20261019", [{ code: "2480", name: "敦陽科", side: "sell", shares: 90, reason: "x" }]);
    v = fillPending(v, "20261020", { "2480": q(215), "0050": q(108) });
    expect(v.stops!["2480"]).toBeUndefined();
    expect(v.trailed!["2480"]).toBeUndefined();
    v = placeOrders(v, "20261020", [{ code: "2480", name: "敦陽科", side: "buy", shares: 10, stop: 190, reason: "y" }]);
    v = fillPending(v, "20261021", { "2480": q(200), "0050": q(108) });
    expect(v.trailed!["2480"]).toBe(200);
    expect(v.stops!["2480"]).toBe(190);
  });

  it("現金不夠時自動減少股數，不會變成負的", () => {
    const big = placeOrders(newVirtual("20261019"), "20261018", [{ code: "2603", name: "長榮", side: "buy", shares: 1000, reason: "x" }]);
    const f = fillPending(big, "20261019", { "2603": q(263.5), "0050": q(107) });
    expect(f.trades[0].shares).toBe(378);
    expect(valuate(f, () => 263.5).cash).toBeGreaterThanOrEqual(0);
  });

  it("當天盤中才下的委託不會用當天開盤價成交，留到下一個交易日", () => {
    const v = placeOrders(newVirtual("20261019"), "20261019", [{ code: "2603", name: "長榮", side: "buy", shares: 10, reason: "x" }]);
    const f = fillPending(v, "20261019", { "2603": q(263.5), "0050": q(107) });
    expect(f.trades).toHaveLength(0);
    expect(f.pending).toHaveLength(1);
    expect(fillPending(f, "20261020", { "2603": q(260), "0050": q(107) }).trades[0].price).toBe(260);
  });

  it("加碼到 50 萬：現金多 40 萬、歷史淨值一起加，加碼前的報酬另外算", () => {
    const closed = closeDay(filled, "20261019", { "2027": q(50, 50, 50), "2480": q(170, 170, 170), "0050": q(107.45) });
    const before = valuate(closed, (c) => closed.last[c]?.close);
    const t = topUp(closed, "20261021", 500_000);
    const after = valuate(t, (c) => t.last[c]?.close);
    expect(after.cash - before.cash).toBeCloseTo(400_000);
    expect(after.nav - before.nav).toBeCloseTo(400_000);
    expect(t.nav[0].nav - closed.nav[0].nav).toBe(400_000);
    const b = beforeTopUp(t)!;
    expect(b.ret).toBeCloseTo(closed.nav[0].nav / 100_000 - 1, 6);
    expect(b.days).toBe(1);
    expect(() => topUp(t, "20261022", 400_000)).toThrow();
  });

  it("資金水位：平常 7 成，大盤跌 5% 起 8 成、10% 起 9 成，最多 9 成", () => {
    expect(targetFor(-0.02).target).toBe(0.7);
    expect(targetFor(-0.05).target).toBe(0.8);
    expect(targetFor(-0.059).target).toBe(0.8);
    expect(targetFor(-0.10).target).toBe(0.9);
    expect(targetFor(-0.3).target).toBe(0.9);
    const v = setCashPlan(newVirtual("20261019"), "20261021", -0.059, "x");
    expect(v.cashPlan).toMatchObject({ target: 0.8, drawdown: -0.059 });
    const lv = cashLevel(v.cashPlan, 500_000, 300_000);
    expect(lv.stock).toBeCloseTo(0.6);
    expect(lv.room).toBeCloseTo(100_000);
    expect(cashLevel(undefined, 500_000, 400_000).room).toBeCloseTo(-50_000);
    expect(() => setCashPlan(v, "20261021", 0.05, "x")).toThrow();
  });
});

describe("虛擬自組 ETF：審查修正", () => {
  const buy = (v: any, date: string, code: string, shares: number, limit: number, stop?: number) =>
    placeOrders(v, date, [{ code, name: code, side: "buy", shares, limit, stop, reason: "t" }]);
  const sell = (v: any, date: string, code: string, shares: number) => placeOrders(v, date, [{ code, name: code, side: "sell", shares, reason: "t" }]);

  it("賣光後停損價要清掉；之後空手重新買進沒給停損，不會沿用舊停損被隔天賣出", () => {
    let v = fillPending(buy(newVirtual("20261019"), "20261018", "2000", 100, 100, 90), "20261019", { "2000": q(100), "0050": q(100) });
    expect(v.stops).toEqual({ "2000": 90 });
    v = fillPending(sell(v, "20261019", "2000", 100), "20261020", { "2000": q(95), "0050": q(100) });
    expect(positions(v.trades).find((p) => p.code === "2000")?.shares ?? 0).toBe(0);
    expect(v.stops?.["2000"]).toBeUndefined();
    v = fillPending(buy(v, "20261020", "2000", 100, 100), "20261021", { "2000": q(86), "0050": q(100) }); // 沒給 stop
    v = closeDay(v, "20261021", { "2000": q(86, 86, 88), "0050": q(100) });
    expect(v.pending).toEqual([]); // 收盤 88 > 舊停損 90 的情況也不會被誤判
  });

  it("買進時價格有多位小數：現金檢查與記帳用同一個四捨五入後的價格", () => {
    const v = fillPending(buy(newVirtual("20261019", 10_000), "20261018", "2000", 200, 50.126, 45), "20261019", { "2000": q(50.126, 50.126), "0050": q(100) });
    expect(v.trades[0].price).toBe(50.13);
    const cash = valuate(v, () => undefined).cash;
    expect(cash).toBeGreaterThanOrEqual(0);
  });
});

describe("配息入帳（選用，沒有配息的組合算出來不變）", () => {
  // 10/19 買 00878 1000 股（成交價 35）與 0050 對照；10/20 開盤再買 500 股
  const bought = fillPending(placeOrders(newVirtual("20261019", 100_000), "20261018", [{ code: "00878", name: "國泰永續高股息", side: "buy", shares: 1000, reason: "a" }]), "20261019", { "00878": q(35), "0050": q(100) });
  const more = fillPending(placeOrders(bought, "20261019", [{ code: "00878", name: "國泰永續高股息", side: "buy", shares: 500, reason: "b" }]), "20261020", { "00878": q(35), "0050": q(100) });
  const price = (c: string) => (c === "00878" ? 35 : c === "0050" ? 100 : undefined);

  it("沒有配息紀錄時淨值和以前完全一樣", () => {
    const a = valuate(more, price);
    const b = valuate({ ...more, dividends: [], benchDividends: [] }, price);
    expect(b).toEqual(a);
  });

  it("除息日前一天收盤持有的股數 × 每股配息入帳到現金", () => {
    const base = valuate(more, price);
    const d = recordDividend(more, "20261021", "00878", 0.5);
    expect(d.dividends).toMatchObject([{ code: "00878", shares: 1500, perShare: 0.5, amount: 750 }]);
    expect(valuate(d, price).cash).toBeCloseTo(base.cash + 750, 6);
    expect(valuate(d, price).nav).toBeCloseTo(base.nav + 750, 6);
  });

  it("除息日當天才買的不算，之前買的才算；重複記同一筆只留一筆", () => {
    const d = recordDividend(more, "20261020", "00878", 0.5); // 10/20 開盤才買的 500 股不算
    expect(d.dividends![0].shares).toBe(1000);
    const again = recordDividend(d, "20261020", "00878", 0.6);
    expect(again.dividends).toHaveLength(1);
    expect(again.dividends![0].amount).toBe(600);
  });

  it("沒有持股也不是 0050 → 丟錯，不會憑空入帳", () => {
    expect(() => recordDividend(more, "20261021", "00919", 0.3)).toThrow();
    expect(() => recordDividend(more, "20261021", "00878", 0)).toThrow();
  });

  it("0050 配息也記進對照組（同樣的錢買 0050 的單位數 × 每股配息）", () => {
    const base = valuate(more, price);
    // 對照組單位數：(1000×35 + 500×35 但 10/20 那筆除息日 10/21 前已買) / 100 = 525 單位
    const d = recordDividend(more, "20261021", "0050", 2);
    expect(d.dividends).toBeUndefined(); // 沒持有 0050，持股現金不變
    expect(valuate(d, price).cash).toBeCloseTo(base.cash, 6);
    expect(valuate(d, price).bench).toBeGreaterThan(base.bench + 1000); // 約多 525 × 2
    expect(valuate(d, price).bench - base.bench).toBeCloseTo(525 * 2, 6);
  });
});

describe("核心股跌破停損多看一天（11/14 使用者選 A）", () => {
  const base = { ...fillPending(placeOrders(newVirtual("20261019"), "20261018", [
    { code: "2330", name: "台積電", side: "buy", shares: 10, limit: 2500, stop: 2200, reason: "核心" },
    { code: "2027", name: "大成鋼", side: "buy", shares: 100, limit: 52, stop: 46.5, reason: "衛星" },
  ]), "20261019", { "2330": q(2400), "2027": q(50), "0050": q(100) }), core: ["2330"] };
  it("核心第一次收盤跌破只記下、不賣；衛星照舊隔天賣", () => {
    const d1 = closeDay(base, "20261020", { "2330": q(2150), "2027": q(46), "0050": q(98) });
    expect(d1.pending.map((o) => o.code)).toEqual(["2027"]);
    expect(d1.stopWatch).toEqual({ "2330": "20261020" });
    // 同一天重跑 close 不會變成第二天
    expect(closeDay(d1, "20261020", { "2330": q(2150), "2027": q(46), "0050": q(98) }).pending.map((o) => o.code)).toEqual(["2027"]);
  });
  it("隔天收盤仍在停損價之下 → 排下一個交易日開盤賣出", () => {
    const d1 = closeDay(base, "20261020", { "2330": q(2150), "2027": q(50), "0050": q(98) });
    const d2 = closeDay(d1, "20261021", { "2330": q(2180), "2027": q(50), "0050": q(98) });
    expect(d2.pending).toMatchObject([{ code: "2330", side: "sell", shares: 10 }]);
    expect(d2.pending[0].reason).toContain("10/20 起連續 2 天");
    expect(d2.stopWatch).toEqual({});
  });
  it("隔天站回停損價之上 → 取消觀察、不賣", () => {
    const d1 = closeDay(base, "20261020", { "2330": q(2150), "2027": q(50), "0050": q(98) });
    const d2 = closeDay(d1, "20261021", { "2330": q(2250), "2027": q(50), "0050": q(98) });
    expect(d2.pending).toEqual([]);
    expect(d2.stopWatch).toEqual({});
  });
});
