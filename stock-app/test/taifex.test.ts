import { describe, expect, it } from "vitest";
import { futMissText, futWhen, keepFut, parseTaifex, taifexBody } from "../src/data/taifexLive";

// 期交所 MIS 的真實回應（2026/10/22 日盤 10:21、夜盤為 10/21 晚上到 10/22 清晨），只留前幾個契約
const DAY = { RtCode: "0", RtMsg: "", RtData: { QuoteList: [
  { SymbolID: "TXF-S", DispCName: "臺指現貨", CTotalVolume: "", COpenPrice: "46942.75", CHighPrice: "47332.18", CLowPrice: "46705.72", CLastPrice: "46794.63", CRefPrice: "46887.77", CDate: "20261022", CTime: "102155", CDiff: "-93.14", CDiffRate: "-0.20" },
  { SymbolID: "TXFK6-F", DispCName: "臺指期116", CTotalVolume: "24199", COpenPrice: "47164.00", CHighPrice: "47337.00", CLowPrice: "46840.00", CLastPrice: "46914.00", CRefPrice: "47013.00", CDate: "20261022", CTime: "102153", CDiff: "-99.00", CDiffRate: "-0.21" },
  { SymbolID: "TXFL6-F", DispCName: "臺指期126", CTotalVolume: "192", CHighPrice: "47463.00", CLowPrice: "46990.00", CLastPrice: "47014.00", CRefPrice: "47159.00", CDate: "20261022", CTime: "102038", CDiff: "-145.00", CDiffRate: "-0.31" },
] } };
const NIGHT = { RtCode: "0", RtMsg: "", RtData: { QuoteList: [
  { SymbolID: "TXF-P", DispCName: "臺指現貨", CLastPrice: "", CRefPrice: "46887.77", CDate: "20261021", CTime: "", CDiff: "0.00", CDiffRate: "0.00" },
  { SymbolID: "TXFK6-M", DispCName: "臺指期116", Status: "TC", CTotalVolume: "35705", COpenPrice: "46991.00", CHighPrice: "47555.00", CLowPrice: "46983.00", CLastPrice: "47482.00", CRefPrice: "47013.00", CDate: "20261021", CTime: "045958", CDiff: "469.00", CDiffRate: "1.00" },
  { SymbolID: "TXFL6-M", DispCName: "臺指期126", CLastPrice: "47636.00", CRefPrice: "47159.00", CDate: "20261021", CTime: "045446", CDiff: "477.00" },
] } };

describe("台指期（期交所 MIS）", () => {
  it("日盤：略過現貨，取近月契約的價格、漲跌、高低與成交量", () => {
    const q = parseTaifex(DAY, "day")!;
    expect(q.symbol).toBe("TXFK6-F");
    expect(q.last).toBe(46914);
    expect(q.change).toBe(-99);
    expect(q.changePct).toBeCloseTo(-0.2106, 3);
    expect([q.high, q.low, q.volume]).toEqual([47337, 46840, 24199]);
    expect(q.time).toBe("10:21");
    expect(q.session).toBe("day");
    expect(q.spot).toBe(46794.63); // 同一份報價裡的現貨（TXF-S）：基差 = 期貨 − 現貨 = 46,914 − 46,794.63
  });
  it("夜盤：昨晚到清晨的近月，漲跌對前一日結算價，時間是最後一筆成交", () => {
    const q = parseTaifex(NIGHT, "night")!;
    expect(q.symbol).toBe("TXFK6-M");
    expect(q.last).toBe(47482);
    expect(q.change).toBe(469);
    expect(q.changePct).toBeCloseTo(0.9976, 3);
    expect(q.time).toBe("04:59");
    expect(q.spot).toBeUndefined(); // 夜盤沒有現貨成交價，不算基差
  });
  it("日盤開盤前只有前一交易日結算價：回傳 settleOnly，數字是結算價、漲跌為 0", () => {
    const q = parseTaifex({ RtData: { QuoteList: [{ SymbolID: "TXFK6-F", CLastPrice: "", CRefPrice: "47013.00" }] } }, "day")!;
    expect([q.settleOnly, q.last, q.ref, q.change]).toEqual([true, 47013, 47013, 0]);
  });
  it("開盤前沒有成交價（只有現貨或空值）就不顯示", () => {
    expect(parseTaifex({ RtData: { QuoteList: [{ SymbolID: "TXFK6-F", CLastPrice: "", CRefPrice: "47013.00" }] } }, "night")).toBeUndefined();
    expect(parseTaifex({ RtData: { QuoteList: [DAY.RtData.QuoteList[0]] } }, "day")).toBeUndefined();
    expect(parseTaifex({}, "day")).toBeUndefined();
    expect(parseTaifex(null, "night")).toBeUndefined();
  });
  it("請求內容：日盤 MarketType 0、夜盤 1，台指期 TXF", () => {
    expect(taifexBody("day")).toMatchObject({ MarketType: "0", CID: "TXF", SymbolType: "F" });
    expect(taifexBody("night").MarketType).toBe("1");
  });
});

describe("台指期沒抓到新的時沿用最後一筆（1/1）", () => {
  const day = parseTaifex(DAY, "day")!, night = parseTaifex(NIGHT, "night")!;
  const settle = { ...day, settleOnly: true, date: "", time: "" };
  it("抓到新的就用新的並存起來；沒抓到沿用最後一筆並標 stale、不重存", () => {
    expect(keepFut(night, [])).toEqual({ q: night, save: night });
    const r = keepFut(undefined, [undefined, night]);
    expect(r.q).toMatchObject({ last: 47482, stale: true });
    expect(r.save).toBeUndefined();
    expect(keepFut(undefined, [undefined, undefined]).q).toBeUndefined();
    expect(keepFut(night, [{ ...night, stale: true }]).q!.stale).toBeUndefined();
  });
  it("日盤只有昨結算價時：優先沿用上一個真正的日盤，沒有才用結算價，結算價不存", () => {
    expect(keepFut(settle, [day]).q!.last).toBe(day.last);
    expect(keepFut(settle, [settle])).toEqual({ q: settle });
  });
  it("時間寫明是哪一天：夜盤的日期是 15:00 開盤那天", () => {
    expect(futWhen(night, "20261022")).toBe("10/21 晚上的夜盤 04:59");
    expect(futWhen(night, "20261021")).toBe("04:59");
    expect(futWhen(day, "20261023")).toBe("10/22 收盤");
    expect(futWhen(day, "20261022")).toBe("10:21");
  });
  it("原因分得出被擋、連不上、沒有報價", () => {
    expect([futMissText("http403"), futMissText("fail"), futMissText("empty"), futMissText("http500")]).toEqual(["被期交所網站擋下（403）", "連不上期交所", "期交所目前沒有給報價", "期交所回應錯誤（500）"]);
  });
});
