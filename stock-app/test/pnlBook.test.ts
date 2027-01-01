import { describe, expect, it } from "vitest";
import { inRange, inSpan, rangeOf, readPnl, sellsBy, shiftSpan, spanKey, spanLabel, sumPnl } from "../src/engine/pnlBook";

// 假股票、假金額
const T = (o: object) => ({ id: Math.random().toString(), date: "20261220", broker: "pocket", side: "sell", code: "1101", name: "測試一", shares: 100, price: 110, amount: 11000, fee: 16, tax: 33, est: false, cost: 100, costAmount: 10000, pnl: 951, ret: 9.51, ...o });
const book = (trades: object[]) => readPnl({ version: 1, updatedAt: "2026-12-31T00:00:00Z", since: "20261217", trades }).book!;
describe("損益表", () => {
  it("期間代號與左右切換會跨年", () => {
    expect((["month", "quarter", "half", "year"] as const).map((s) => spanKey("20261220", s))).toEqual(["2026-12", "2026Q4", "2026H2", "2026"]);
    expect([shiftSpan("2027-01", "month", -1), shiftSpan("2026-12", "month", 1), shiftSpan("2027Q1", "quarter", -1), shiftSpan("2026H2", "half", 1), shiftSpan("2027", "year", -1)]).toEqual(["2026-12", "2027-01", "2026Q4", "2027H1", "2026"]);
    expect([spanLabel("2026-12", "month"), spanLabel("2026Q4", "quarter"), spanLabel("2026H2", "half"), spanLabel("2026", "year")]).toEqual(["2026 年 12 月", "2026 年第 4 季", "2026 年下半年", "2026 年"]);
  });
  it("加總：手續費與稅含買進，券商分開，% 用成本自己算", () => {
    const b = book([T({}), T({ broker: "yuanta", pnl: -500, est: true }), T({ side: "buy", fee: 20, tax: undefined, pnl: undefined }), T({ date: "20270105", pnl: 7 })]);
    expect(sumPnl(inSpan(b, "2026-12", "month"))).toEqual({ pnl: 451, sells: 2, wins: 1, unknown: 0, est: 1, fees: 118 });
    expect(sumPnl(inSpan(b, "2026-12", "month", "yuanta")).pnl).toBe(-500);
    expect(b.trades.find((t) => t.pnl === 951)!.ret).toBeCloseTo(0.0951);
  });
  it("沒有均價的賣出算不出損益：不當成 0", () => {
    const s = sumPnl(book([T({ cost: null, costAmount: undefined, pnl: undefined })]).trades);
    expect(s).toMatchObject({ pnl: undefined, sells: 1, unknown: 1 });
  });
  it("同一筆寫兩次只算一次；欄位壞掉的略過並計數；格式不對說明原因", () => {
    const b = book([T({ id: "a" }), T({ id: "a" }), T({ shares: 0 }), T({ broker: "x" }), null as any]);
    expect([b.trades.length, b.bad]).toEqual([1, 3]);
    expect(readPnl(null).err).toMatch(/格式不對/);
    expect(readPnl({ version: 2, trades: [] }).err).toMatch(/請先更新/);
  });
  it("只看賺、只看賠：兩邊相加等於賺賠相抵；0 元與算不出的只列在賺賠相抵；金額大的排前面", () => {
    const ts = book([T({ pnl: 100 }), T({ pnl: 900 }), T({ pnl: -50 }), T({ pnl: -700 }), T({ pnl: 0 }), T({ cost: null, costAmount: undefined, pnl: undefined }), T({ side: "buy", pnl: undefined })]).trades;
    const win = sellsBy(ts, "win"), loss = sellsBy(ts, "loss"), net = sellsBy(ts, "net");
    expect([win.map((t) => t.pnl), loss.map((t) => t.pnl), net.length]).toEqual([[900, 100], [-700, -50], 6]);
    expect(sumPnl(win).pnl! + sumPnl(loss).pnl!).toBe(sumPnl(net).pnl);
    expect(sellsBy(book([T({ pnl: 5 })]).trades, "loss")).toEqual([]);
  });
  it("自訂日期：含頭尾兩天、可跨年、填反自動對調、空白用開始記帳日與今天", () => {
    const b = book([T({ date: "20261130" }), T({ date: "20261201" }), T({ date: "20261231" }), T({ date: "20270105" }), T({ date: "20270106" })]);
    const ds = (f: string, t: string) => inRange(b, rangeOf(f, t, "20261201", "20270110")).map((x) => x.date).sort();
    expect(ds("20261201", "20270105")).toEqual(["20261201", "20261231", "20270105"]);
    expect(ds("20270105", "20261201")).toEqual(ds("20261201", "20270105"));
    expect(rangeOf("", "", "20261201", "20270110")).toEqual({ from: "20261201", to: "20270110" });
    expect(ds("20261101", "20261130")).toEqual(["20261130"]);
    expect(ds("20261231", "20261231")).toEqual(["20261231"]);
  });
});
