import { describe, expect, it } from "vitest";
import { buildMaGap, maGapOf } from "../src/engine/maGap";

const N = 25, dates = Array.from({ length: N }, (_, i) => `202612${String(i + 1).padStart(2, "0")}`);
const ser = (adj: number[], start = 0) => ({ start, adj } as any);
const flat = (last: number, n = N) => [...Array(n - 1).fill(100), last];
const ctx = (m: Record<string, any>, traded = Object.keys(m)) => ({ N, dates, series: new Map(Object.entries(m)), rows: dates.map(() => new Map(traded.map((c) => [c, []]))) } as any);

describe("離月線太遠", () => {
  it("收盤 ÷ 近 20 日平均 − 1（含當天），≥ 20% 才列", () => {
    // 19 天 100、最後一天 130：平均 101.5 → +28.08%；120：平均 101 → +18.8% 不列
    const d = buildMaGap(ctx({ "9001": ser(flat(130)), "9002": ser(flat(120)) }));
    expect(d.asOf).toBe(dates[N - 1]);
    expect(d.stocks).toEqual({ "9001": 0.2808 });
  });
  it("不滿 20 個交易日、ETF、當天沒成交的不列", () => {
    expect(buildMaGap(ctx({ "9001": ser(flat(200, 19), N - 19), "0050": ser(flat(200)), "00981A": ser(flat(200)) })).stocks).toEqual({});
    expect(buildMaGap(ctx({ "9001": ser(flat(200)) }, [])).stocks).toEqual({});
    expect(Object.keys(buildMaGap(ctx({ "9001": ser(flat(200, 20), N - 20) })).stocks)).toEqual(["9001"]);
  });
  it("資料超過 3 個交易日沒更新就不提醒", () => {
    const d = { version: 1 as const, asOf: "20261222", generatedAt: 0, stocks: { "9001": 0.25 } };
    expect(maGapOf(d, "9001", "20261223")?.gap).toBe(0.25);
    expect(maGapOf(d, "9002", "20261223")).toBeUndefined();
    expect(maGapOf(d, "9001", "20261230")).toBeUndefined();
    expect(maGapOf(undefined, "9001", "20261223")).toBeUndefined();
  });
});
