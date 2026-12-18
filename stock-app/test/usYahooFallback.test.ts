import { beforeEach, describe, expect, it } from "vitest";
import { UsLoader, resetNasdaqDown } from "../src/data/usLoader";
import { parseYahooDaily, parseYahooMeta, yahooDailyUrl } from "../src/data/us";
import { HttpError } from "../src/lib/net";
import { memoryKV } from "../src/lib/kv";

// Yahoo chart 日K：時間戳是紐約 9:30 開盤（gmtoffset -18000＝冬令）
const ny930 = (d: string) => Date.parse(`${d}T14:30:00Z`) / 1000;
const yahoo = (days: string[], closes: (number | null)[], meta: Record<string, unknown> = {}) => ({ chart: { result: [{
  meta: { symbol: "AAPL", gmtoffset: -18000, longName: "Apple Inc.", instrumentType: "EQUITY", ...meta },
  timestamp: days.map(ny930),
  indicators: { quote: [{ open: closes.map((c) => c), high: closes.map((c) => (c == null ? null : c + 1)), low: closes.map((c) => (c == null ? null : c - 1)), close: closes, volume: closes.map(() => 1000) }] },
}], error: null } });

// 12/18 15:00（紐約盤中）：最新收盤日＝12/17
const MID = Date.parse("2026-12-18T20:00:00Z");

describe("美股備用資料來源（12/18 使用者回報評等「無資料」：Nasdaq 逾時）", () => {
  beforeEach(() => resetNasdaqDown());

  it("解析 Yahoo 日K：紐約日期、略過缺值、代號 BRK.B 換成 BRK-B", () => {
    const b = parseYahooDaily(yahoo(["2026-12-15", "2026-12-16", "2026-12-17"], [100, null, 102]));
    expect(b.map((x) => x.date)).toEqual(["20261215", "20261217"]);
    expect(b[1]).toMatchObject({ open: 102, high: 103, low: 101, close: 102, volume: 1000 });
    expect(yahooDailyUrl("BRK.B")).toContain("/chart/BRK-B?");
    expect(parseYahooMeta(yahoo([], [], { longName: "Applied Optoelectronics, Inc.", instrumentType: "EQUITY" }))).toEqual({ name: "Applied Optoelectronics", etf: false });
    expect(parseYahooMeta(yahoo([], [], { longName: "SPDR S&P 500 ETF Trust", instrumentType: "ETF" }))?.etf).toBe(true);
  });

  it("Nasdaq 逾時就改用 Yahoo；之後 30 分鐘內不再等 Nasdaq；盤中還沒收完的那根不用", async () => {
    const calls: string[] = [];
    const f = async (url: string) => {
      calls.push(new URL(url).host);
      if (url.includes("nasdaq")) throw new Error("連線逾時（api.nasdaq.com 沒有回應）");
      return yahoo(["2026-12-16", "2026-12-17", "2026-12-18"], [100, 101, 105]);
    };
    const l = new UsLoader(f, memoryKV(), () => MID);
    const a = await l.history("AAPL", false);
    expect(a.map((x) => x.date)).toEqual(["20261216", "20261217"]); // 12/18 盤中那根略過
    expect(l.fallback.has("AAPL")).toBe(true);
    await l.history("MSFT", false);
    expect(calls).toEqual(["api.nasdaq.com", "query1.finance.yahoo.com", "query1.finance.yahoo.com"]);
  });

  it("Nasdaq 正常就照舊用 Nasdaq，不打 Yahoo", async () => {
    const calls: string[] = [];
    const f = async (url: string) => { calls.push(new URL(url).host); return { data: { tradesTable: { rows: [
      { date: "12/16/2026", open: "$1", high: "$1", low: "$1", close: "$1.00", volume: "10" },
      { date: "12/17/2026", open: "$1", high: "$1", low: "$1", close: "$1.10", volume: "10" },
    ] } } }; };
    const l = new UsLoader(f, memoryKV(), () => MID);
    expect((await l.history("AAPL", false)).length).toBe(2);
    expect(calls).toEqual(["api.nasdaq.com"]);
    expect(l.fallback.size).toBe(0);
  });

  it("查清單外的美股：Nasdaq 連不到時用 Yahoo 的名稱與類別；Yahoo 也 404 就是查不到", async () => {
    const f = async (url: string) => {
      if (url.includes("nasdaq")) throw new Error("連線逾時");
      if (url.includes("/ZZZZ?")) throw new HttpError(404, url, "HTTP 404");
      return yahoo(["2026-12-17"], [80], { longName: "Applied Optoelectronics, Inc." });
    };
    const l = new UsLoader(f, memoryKV(), () => MID);
    expect(await l.lookup("AAOI")).toEqual({ symbol: "AAOI", name: "Applied Optoelectronics", sector: "自選", etf: false });
    expect(await l.lookup("ZZZZ")).toBeNull();
  });
});
