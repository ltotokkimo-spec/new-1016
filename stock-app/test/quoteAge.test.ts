import { describe, expect, it } from "vitest";
import { fromChart, isClosing, mergeQuotes, quoteAge, quoteLabel, staleList, staleText, tpeMs, usableQuote } from "../src/engine/quoteAge";

const at = (t: string, d = "20261223") => tpeMs(d, t);
const q = (time: string, fetched?: string, o: any = {}) => ({ code: "2634", name: "漢翔", price: 58.3, prevClose: 56.6, open: 57, high: 58.5, low: 56, date: "20261223", time, final: time >= "13:30:00", volume: 1000, ...(fetched ? { at: at(fetched) } : {}), ...o }) as any;
const chart = (m: number, price: number) => ({ date: "20261223", prevClose: 56.6, points: [{ m: 0, price: 57 }, { m, price }] });

describe("報價新舊", () => {
  it("剛抓到：盤中＋時間", () => { expect(quoteLabel(q("10:42:34", "10:43:00"), at("10:43:30"))).toBe("盤中 10:42"); expect(staleText(q("10:42:34", "10:43:00"), at("10:43:30"))).toBe(""); });
  it("漢翔：10:15 之後沒抓到，10:43 要寫 28 分鐘", () => { expect(staleText(q("10:14:30", "10:15:00"), at("10:43:30"))).toBe("報價已 28 分鐘沒更新"); });
  it("冷門股：報價時間沒前進，但剛剛有抓到 → 不誤報", () => { expect(quoteAge(q("09:31:00", "10:43:00"), at("10:43:30")).state).toBe("live"); });
  it("沒有 at 的舊資料用報價時間", () => { expect(quoteAge(q("10:00:00"), at("10:05:00"))).toMatchObject({ state: "stale", min: 5 }); });
  it("收盤：正式收盤、或收盤後有抓到的冷門股；停在盤中的寫最後報價", () => {
    expect(quoteLabel(q("13:30:00", "13:32:00"), at("20:00"))).toBe("收盤");
    expect(quoteLabel(q("11:05:00", "13:33:00"), at("20:00"))).toBe("收盤");
    expect(quoteLabel(q("10:22:00", "10:23:00"), at("20:00"))).toBe("最後報價 10:22（還沒抓到收盤價）");
    expect(quoteLabel(q("10:22:00", "10:23:00"), at("10:00", "20261224"))).toBe("最後報價 12/23 10:22（還沒抓到收盤價）");
  });
  it("正式收盤資料出來後，不再用停住的盤中報價", () => {
    expect(usableQuote(q("10:22:00", "10:23:00"), "20261222")).toBe(true);
    expect(usableQuote(q("10:22:00", "10:23:00"), "20261223")).toBe(false);
    expect(usableQuote(q("13:30:00"), "20261223")).toBe(true);
    expect(usableQuote(undefined, "20261223")).toBe(false);
  });
  it("試搓", () => { const t = q("08:50:00", "08:50:10", { trial: true }); expect(quoteLabel(t, at("08:50:30"))).toMatch(/^試搓（/); expect(quoteLabel(t, at("09:10"))).toMatch(/^試搓舊價 08:50/); });
  it("興櫃到 15:00", () => { expect(quoteAge(q("14:20:00", "14:21:00"), at("14:21:30"), "15:00").state).toBe("live"); expect(isClosing(q("14:20:00", "14:21:00"), "15:00")).toBe(false); });
});
describe("走勢圖比較新就改用", () => {
  it("改用較新的價格，時間照走勢圖，仍會標幾分鐘沒更新", () => {
    const n = fromChart(q("10:14:30", "10:15:00"), chart(82, 55.7), "2634", at("10:43:30"))!;
    expect(n).toMatchObject({ price: 55.7, time: "10:22:00", src: "chart", prevClose: 56.6, low: 55.7, high: 58.5, final: false });
    expect(staleText(n, at("10:43:30"))).toBe("報價已 20 分鐘沒更新");
  });
  it("走勢圖比較舊、同一分鐘、不是今天、已收盤 → 不動", () => {
    expect(fromChart(q("10:43:10", "10:43:12"), chart(82, 55.7), "2634", at("10:43:30"))).toBeUndefined();
    expect(fromChart(q("10:22:10", "10:43:12"), chart(82, 55.7), "2634", at("10:43:30"))).toBeUndefined();
    expect(fromChart(q("10:14:30"), { ...chart(82, 55.7), date: "20261222" }, "2634", at("10:43:30"))).toBeUndefined();
    expect(fromChart(q("13:30:00"), chart(270, 55), "2634", at("14:00"))).toBeUndefined();
  });
  it("沒有即時價、或只有試搓價：用走勢圖", () => {
    expect(fromChart(undefined, chart(82, 55.7), "2634", at("10:43:30"))?.price).toBe(55.7);
    expect(fromChart(q("08:59:00", "08:59:10", { trial: true }), chart(82, 55.7), "2634", at("10:43:30"))?.trial).toBeUndefined();
  });
  it("之後證交所回來：較新就換掉，較舊的快照只更新抓到的時間", () => {
    const c = fromChart(q("10:14:30", "10:15:00"), chart(82, 55.7), "2634", at("10:43:30"))!;
    expect(mergeQuotes({ "2634": c }, { "2634": q("10:43:20", "10:43:40", { price: 56.3 }) })["2634"].price).toBe(56.3);
    expect(mergeQuotes({ "2634": c }, { "2634": q("10:21:50", "10:22:30") })["2634"]).toMatchObject({ price: 55.7, at: at("10:22:30") });
  });
});
describe("整頁提醒", () => {
  it("只列太舊的；美股不列", () => {
    const now = at("10:43:30");
    expect(staleList([{ code: "1", name: "甲", q: q("10:42:00", "10:43:00") }], now)).toBe("");
    expect(staleList([{ code: "1", name: "甲", q: q("10:30:00", "10:30:30") }, { code: "2", name: "乙", q: q("10:42:00", "10:43:00") }], now)).toBe("⚠ 甲報價最久 13 分鐘沒更新，損益與停損提醒可能不準，自動重試中");
    expect(staleList([{ code: "A", name: "A", q: q("04:00:00", undefined, { session: "收盤" }) }], now)).toBe("");
  });
});
