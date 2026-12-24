import { describe, expect, it } from "vitest";
import { closedOnly, moveText, parseMisUnits, parseOfficialUnits, parseSplits, unitsText, unitsView, type EtfUnitsFile } from "../src/lib/etfUnits";

const D = ["20261211", "20261214", "20261215", "20261216", "20261217", "20261218", "20261221", "20261222", "20261223"];
const ser = (v: number[], days = D) => Object.fromEntries(v.map((x, i) => [days[i], x]));
const file = (o: Partial<EtfUnitsFile>): EtfUnitsFile => ({ version: 1, updatedAt: "", days: D, mis: {}, off: {}, splits: [], ...o });
// 證交所 12/11～12/23 官方日報的真實數字
const A406 = [28589062000, 28909062000, 29310562000, 30169062000, 30184062000, 30241562000, 30396062000, 30622562000, 31676062000];
const A50 = [26820500000, 26851000000, 26961000000, 27059000000, 27059000000, 27060500000, 27080000000, 27099000000, 27153500000];

describe("ETF 單位數：單日", () => {
  it("使用者給的驗證：00406A 12/23 30,622,562,000、+226,500,000 → 306.2億 ▲0.75%（除以前日，不是今日）", () => {
    const v = unitsView("00406A", undefined, { date: "20261223", c: 30622562000, d: 226500000 })!;
    expect(`${unitsText(v.units)} ${moveText(v.day!).t}`).toBe("306.2億 ▲0.75%");
    expect(v.day).toBeCloseTo(226500000 / 30396062000, 12);
    expect(v.d5).toBeUndefined();
  });
  it("減少綠 ▼、沒變灰 0.00%；完全沒資料回 undefined（畫面顯示 —）", () => {
    expect(moveText(-0.01234)).toEqual({ t: "▼1.23%", c: "down" });
    expect(moveText(0.0075)).toEqual({ t: "▲0.75%", c: "up" });
    expect(moveText(unitsView("X", undefined, { date: "20261223", c: 100, d: 0 })!.day!)).toEqual({ t: "0.00%", c: "muted" });
    expect(unitsView("X", file({}))).toBeUndefined();
  });
});

describe("ETF 單位數：5 日", () => {
  it("存滿後用自己存的：5 個交易日前那天", () => {
    const v = unitsView("X", file({ mis: { X: { "20261216": [100, 0], "20261223": [110, 1] } } }))!;
    expect(v.d5).toBeCloseTo(0.1, 12);
  });
  it("只有 4 天前那筆時，用它的「前日單位數」（同一天的數字）", () => {
    const v = unitsView("X", file({ mis: { X: { "20261217": [105, 5], "20261223": [110, 1] } } }))!;
    expect(v.d5).toBeCloseTo(0.1, 12);
  });
  it("回補會對齊日期：0050 同一天、00406A 的 MIS 慢一個交易日", () => {
    const f = file({ off: { "0050": ser(A50), "00406A": ser(A406) }, mis: { "0050": { "20261223": [27153500000, 54500000] }, "00406A": { "20261223": [30622562000, 226500000] } } });
    expect(unitsView("0050", f)!.d5).toBeCloseTo(27153500000 / 27059000000 - 1, 12); // 12/16
    // 00406A 12/23 的 MIS＝官方 12/22，所以 5 日前是官方 12/15；拿官方 12/16 直接除會錯
    // （lag 3 需要更早的資料但 c 對不上，已排除）
    expect(unitsView("00406A", f)!.d5).toBeCloseTo(30622562000 / 29310562000 - 1, 12);
  });
  it("對不上、或有兩種對法且答案不同 → 不給數字", () => {
    expect(unitsView("X", file({ off: { X: ser(A50) }, mis: { X: { "20261223": [27153500001, 54500000] } } }))!.d5).toBeUndefined();
    expect(unitsView("X", file({ off: { X: ser([1, 2, 3, 4, 9, 9, 9, 9, 9]) }, mis: { X: { "20261223": [9, 0] } } }))!.d5).toBeUndefined();
  });
  it("對法不只一種但答案都一樣（一直沒變）→ 0", () => {
    const days = ["20261207", "20261208", "20261209", "20261210", ...D];
    expect(unitsView("X", file({ days, off: { X: ser(days.map(() => 9), days) }, mis: { X: { "20261223": [9, 0] } } }))!.d5).toBe(0);
  });
  it("前幾天明確對不上的對法會排除；官方當天還沒公布也能算", () => {
    const days = ["20261207", "20261208", "20261209", "20261210", ...D], v = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 20, 20];
    const f = file({ days, off: { X: ser(v, days) }, mis: { X: { "20261221": [20, 10], "20261223": [20, 0] } } });
    // 12/21 那筆 [20, +10] 只可能是同一天，所以 12/23 也用同一天：對 12/16（官方第 8 天＝8）
    expect(unitsView("X", f)!.d5).toBeCloseTo(20 / 8 - 1, 12);
  });
  it("用交易日算：手機抓到的新一天接在後面；中間缺平日就不算", () => {
    const f = file({ mis: { X: { "20261217": [100, 0], "20261223": [104, 1] } } });
    expect(unitsView("X", f, { date: "20261224", c: 110, d: 6 })!.d5).toBeCloseTo(0.1, 12);
    expect(unitsView("X", f, { date: "20261228", c: 110, d: 6 })).toMatchObject({ date: "20261228", units: 110 });
    expect(unitsView("X", f, { date: "20261228", c: 110, d: 6 })!.d5).toBeUndefined();
  });
});

describe("ETF 單位數：分割還原", () => {
  const splits = [{ code: "X", resume: "20261221", ratio: 4 }];
  it("單日與 5 日都先還原，一拆四不會變成 +300%", () => {
    const day = unitsView("X", file({ splits, mis: { X: { "20261221": [404, 304] } } }))!;
    expect(day.day).toBeCloseTo(0.01, 12);
    const f = file({ splits, mis: { X: { "20261216": [100, 0], "20261218": [100, 0], "20261221": [404, 304], "20261223": [404, 0] } } });
    expect(unitsView("X", f)!.d5).toBeCloseTo(0.01, 12);
  });
  it("反分割也一樣；交易所的增減已排除分割時不重複還原", () => {
    const rev = [{ code: "X", resume: "20261221", ratio: 1 / 6 }];
    expect(unitsView("X", file({ splits: rev, mis: { X: { "20261216": [600, 0], "20261221": [101, 1], "20261223": [101, 0] } } }))!.d5).toBeCloseTo(0.01, 12);
  });
  it("回補用的官方序列也還原", () => {
    const f = file({ splits, off: { X: ser([91, 92, 93, 100, 101, 102, 412, 416, 420]) }, mis: { X: { "20261223": [420, 4] } } });
    expect(unitsView("X", f)!.d5).toBeCloseTo(0.05, 12);
  });
  it("沒公告的大增減照實顯示（真的申購）", () => {
    expect(unitsView("X", file({ mis: { X: { "20261221": [400, 300] } } }))!.day).toBeCloseTo(3, 12);
  });
  it("解析公告：已恢復（用價格）與預告（用比率）", () => {
    expect(parseSplits({ fields: ["恢復買賣日期", "ETF代號", "名稱", "分割(反分割)", "停止買賣前收盤價格", "恢復買賣參考價", "漲停價格"], data: [["114/06/18", "0050", "元大台灣50", "分割", "188.65", "47.16", "51.85"], ["114/02/19", "00676R", "富邦臺灣加權反1", "反分割", "2.04", "12.23", "13.45"]] }))
      .toEqual([{ code: "0050", resume: "20250618", ratio: 4 }, { code: "00676R", resume: "20250219", ratio: 1 / 6 }]);
    expect(parseSplits({ fields: ["停止買賣日期", "ETF代號", "名稱", "分割(反分割)", "恢復買賣日期", "分割(反分割)比率", "參考價試算", "恢復買賣參考價"], data: [["115/12/02", "0053", "元大科技市值", "分割", "115/12/08", "8.00000000", ",8.00000000", "20261208,0053"]] }))
      .toEqual([{ code: "0053", resume: "20261208", ratio: 8 }]);
    expect(parseSplits(null)).toEqual([]);
  });
});

describe("ETF 單位數：來源解析", () => {
  it("MIS：數字或字串都行；抓不到的不收，不會變 0", () => {
    const m = parseMisUnits({ a1: [{ msgArray: [{ a: "00406A", c: 30622562000, d: "226,500,000", i: "20261223" }, { a: "A", c: "0", d: "0", i: "20261223" }, { a: "B", c: "100", d: "--", i: "20261223" }, { a: "C", c: "", d: "", i: "20261223" }] }, {}] });
    expect(m).toEqual({ "00406A": { date: "20261223", c: 30622562000, d: 226500000 } });
    expect(parseMisUnits(null)).toEqual({});
  });
  it("今天的要 13:30 後才算；一早就換日期、比 0050 還新的不算", () => {
    const l = { "0050": { date: "20261223", c: 1, d: 0 }, A: { date: "20261224", c: 1, d: 0 } };
    expect(Object.keys(closedOnly(l, "20261224", "08:00"))).toEqual(["0050"]);
    expect(Object.keys(closedOnly(l, "20261223", "10:00"))).toEqual([]);
    expect(Object.keys(closedOnly(l, "20261223", "13:30"))).toEqual(["0050"]);
  });
  it("官方日報：只收 ETF；日期不符（假日）不收", () => {
    const j = { date: "20261223", fields: ["證券代號", "證券名稱", "國際證券編碼", "發行股數"], data: [["0050", "元大台灣50", "x", "27,153,500,000"], ["2330", "台積電", "x", "1"]] };
    expect(parseOfficialUnits(j, "20261223")).toEqual({ "0050": 27153500000 });
    expect(parseOfficialUnits(j, "20261224")).toEqual({});
    expect(parseOfficialUnits({ date: "20261223", tables: [{ fields: ["代號", "名稱", "發行股數"], data: [["00679B", "x", "5,633,692,000"]] }] }, "20261223")).toEqual({ "00679B": 5633692000 });
  });
});
