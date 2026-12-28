import { describe, expect, it } from "vitest";
import { highWinCount, highWinStale, parseHighWin } from "../src/engine/highWin";

const J = () => ({ version: 1, asOf: "20261224", updated: "x", rule: "r", caveat: "是記錄", groups: [
  { key: "three", title: "三個條件", desc: "", backtest: { period: ["a", "b"], n: [1, 2], beatMedian: [0.5, 0.6], up: [0.4, 0.5], vs0050: [-0.01, null] }, stocks: [{ code: "2002", name: "甲", rank: null }, { code: "壞" }] },
  { key: "four", title: "四個條件", desc: "", backtest: {}, stocks: [] },
] });

describe("高勝率組合名單", () => {
  it("四個條件排前面；壞的代號丟掉；沒有的數字留空；空名單保留", () => {
    const d = parseHighWin(J())!;
    expect(d.groups.map((g) => g.key)).toEqual(["four", "three"]);
    expect(d.groups[0].stocks).toEqual([]);
    expect(highWinCount(d)).toBe(1);
    expect(d.groups[1].stocks[0].rank).toBeUndefined();
    expect(d.groups[1].tests[1]).toMatchObject({ period: "b", n: 2, beatMedian: 0.6, up: 0.5, vs0050: undefined });
  });
  it("版本、日期、提醒文字不對就不顯示", () => {
    expect(parseHighWin({ ...J(), version: 2 })).toBeUndefined();
    expect(parseHighWin({ ...J(), asOf: "1224" })).toBeUndefined();
    expect(parseHighWin({ ...J(), caveat: "" })).toBeUndefined();
    expect(parseHighWin(null)).toBeUndefined();
  });
  it("比行情日舊才算還沒更新", () => {
    expect(highWinStale({ asOf: "20261224" }, "20261228")).toBe(true);
    expect(highWinStale({ asOf: "20261228" }, "20261228")).toBe(false);
    expect(highWinStale({ asOf: "20261224" }, undefined)).toBe(false);
  });
});
