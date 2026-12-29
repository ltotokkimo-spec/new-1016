// 12/29 使用者回報：持股頁盤中價格沒有更新。用當天實測到的證交所回應重現
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { _inject, _setState, forceLive, getState, refreshLive, rescueQuotes } from "../src/store";
import { memoryKV } from "../src/lib/kv";
import { liveAge, parseLive } from "../src/data/twLive";
import { liveWhy, mergeQuotes, needRescue, quoteAge, quoteSpan, tpeMs } from "../src/engine/quoteAge";

const row = (c: string, x: object = {}) => ({ c, n: c, d: "20261229", t: "10:55:55", z: "-", pz: "-", b: "2145.0000_2140.0000_", a: "2150.0000_2155.0000_", y: "2120.0000", o: "2150", h: "2155", l: "2125", v: "7981", u: "2330", w: "1910", trade: { t: "10:54:51", v: 3, z: "2150.0000" }, ...x });
const NOW = tpeMs("20261229", "10:57:29");

describe("證交所回應的讀法", () => {
  it("成交價空白時用最後一筆成交，不是最佳買價；開盤前不用", () => {
    expect(parseLive({ msgArray: [row("2330")] })["2330"].price).toBe(2150);
    expect(parseLive({ msgArray: [row("2330", { trade: undefined })] })["2330"].price).toBe(2145);
    expect(parseLive({ msgArray: [row("2330", { t: "08:50:00", pz: "2160" })] })["2330"]).toMatchObject({ price: 2160, trial: true });
  });
  it("快取放了多久", () => { expect(liveAge({ cachedAlive: 87157 })).toBe(87157); expect(liveAge({})).toBe(0); expect(liveAge({ cachedAlive: -5 })).toBe(0); });
  it("後抓到但比較舊的快照不會蓋掉較新的", () => {
    const q = (time: string, price: number, at: number) => ({ ...parseLive({ msgArray: [row("2330")] })["2330"], time, price, at });
    expect(mergeQuotes({ "2330": q("10:55:55", 2150, 100) }, { "2330": q("10:53:15", 2100, 90) })["2330"]).toMatchObject({ price: 2150, at: 100 });
    expect(mergeQuotes({ "2330": q("10:53:15", 2100, 90) }, { "2330": q("10:55:55", 2150, 100) })["2330"].price).toBe(2150);
  });
  it("原因與時間範圍", () => {
    expect(liveWhy("HTTP 502")).toBe("證交所暫時擋下請求");
    expect(liveWhy("連線逾時")).toBe("證交所沒有回應");
    const q = parseLive({ msgArray: [row("2330")] })["2330"];
    expect(quoteSpan([{ ...q, at: NOW - 120_000 }, { ...q, at: NOW }, undefined], "20261229", NOW)).toEqual({ text: "10:55～10:57", missing: 1, chart: 0 });
    expect(quoteSpan([undefined], "20261229", NOW)).toBeNull();
    expect(needRescue({ ...q, at: NOW - 80_000 }, NOW)).toBe(false);
    expect(needRescue({ ...q, at: NOW - 95_000 }, NOW)).toBe(true);
    expect(needRescue(undefined, NOW)).toBe(true);
  });
});

describe("持股即時價", () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(NOW); _setState({ live: {}, liveError: undefined, holdings: [{ code: "2330", name: "台積電", market: "TWSE", shares: 1, cost: 1 } as any], tw: { ...getState().tw, status: "ready", scored: [{ code: "2330", market: "TWSE" } as any] } }); });
  afterEach(async () => { _inject(memoryKV(), async () => ({ msgArray: [row("9999")] })); await forceLive(["9999"]); vi.useRealTimers(); });
  const chart = { chart: { result: [{ timestamp: [tpeMs("20261229", "10:56:00") / 1000], meta: { chartPreviousClose: 2120 }, indicators: { quote: [{ close: [2160], volume: [1000] }] } }] } };

  it("舊內容不會當成剛更新", async () => {
    _inject(memoryKV(), async () => ({ msgArray: [row("2330")], cachedAlive: 150_000 }));
    await refreshLive(["2330"]);
    expect(quoteAge(getState().live["2330"]).state).toBe("stale");
  });
  it("證交所一直擋：持股改用走勢圖分鐘價；請求間隔拉長；按「更新報價」馬上再試", async () => {
    let mis = 0, ok = false;
    _inject(memoryKV(), async (u: string) => { if (!u.includes("mis.twse")) return chart; mis++; if (ok) return { msgArray: [row("2330", { t: "11:20:00", z: "2170" })] }; throw new Error("HTTP 502"); });
    for (let i = 0; i < 10; i++) { await refreshLive(["2330"], [], true).then(() => rescueQuotes(["2330"])); await vi.advanceTimersByTimeAsync(30_000); }
    expect(getState().live["2330"]).toMatchObject({ price: 2160, src: "chart" });
    expect(getState().liveError).toBe("HTTP 502");
    expect(mis).toBeLessThanOrEqual(15); // 以前 5 分鐘會送 30 次（每次裡面還會再重試）
    expect(mis).toBeGreaterThanOrEqual(9);
    ok = true;
    await forceLive(["2330"]);
    expect(getState().live["2330"].price).toBe(2170);
    expect(getState().liveError).toBeUndefined();
  });
  it("第二批失敗時，重試只抓還沒抓到的", async () => {
    const urls: string[] = [];
    _inject(memoryKV(), async (u: string) => { urls.push(u); if (urls.length === 2) throw new Error("HTTP 502"); return { msgArray: [] }; });
    await refreshLive(Array.from({ length: 12 }, (_, i) => String(4000 + i)));
    await vi.advanceTimersByTimeAsync(5_000);
    expect(urls).toHaveLength(3);
    expect(urls[2]).not.toContain("4000.tw"); expect(urls[2]).toContain("4011.tw");
  });
});
