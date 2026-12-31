import { describe, expect, it } from "vitest";
import { flowCell, noScoreWhy, retCell, shortWhy, streakOf, type FlowPair } from "../src/engine/unscored";
import { reviewHolding } from "../src/engine/score";

// 證交所公開資料：7861 貝爾威勒 2026/12/18 上市後的收盤價
const px: [string, number][] = [["20261218", 465.5], ["20261221", 442], ["20261222", 453.5], ["20261223", 416], ["20261224", 440], ["20261228", 419.5], ["20261229", 435.5], ["20261230", 440], ["20261231", 484]];
const bars = px.map(([date, close]) => ({ date, close }));
const F: FlowPair[] = [[109_300, 0], [-26_600, 0], [30_000, 0], [-15_400, 0], [65_700, 0], [1000, 0], [1000, 0], [1000, 0], [1000, 0]]; // 前 5 天是公開數字，新到舊
const day = (i: number) => new Date(Date.UTC(2026, 3, 1) + i * 864e5).toISOString().slice(0, 10).replace(/-/g, "");

describe("沒有評分的股票，6 格各自計算", () => {
  it("剛上市 9 天：近 1 週有數字，近 1 月、近 3 月寫上市未滿", () => {
    expect(retCell(bars, 5, "done").v).toBeCloseTo(484 / 416 - 1, 10);
    expect(retCell(bars, 21, "done")).toEqual({ note: "上市未滿 22 天" });
    expect(retCell(bars, 63, "done")).toEqual({ note: "上市未滿 64 天" });
  });
  it("法人近 5 日夠就顯示（投信沒買賣是 0，不是沒資料），近 10 日寫上市未滿", () => {
    expect(flowCell(F, 0, 5, "done", bars, "done").v).toBe(163_000);
    expect(flowCell(F, 1, 5, "done", bars, "done")).toEqual({ v: 0 });
    expect(flowCell(F, 0, 10, "done", bars, "done")).toEqual({ note: "上市未滿 10 天" });
  });
  it("還在下載、下載失敗時不會誤寫成上市未滿", () => {
    expect(retCell(bars, 21, "loading").note).toBe("計算中…");
    expect(retCell(bars, 21, "failed").note).toBe("資料沒抓完整");
    expect(flowCell([], 0, 5, "loading", bars, "done").note).toBe("計算中…");
    expect(flowCell(F.slice(0, 3), 0, 5, "failed", bars, "done").note).toBe("法人資料下載失敗");
  });
  it("上市很久、每天有成交的都有數字；很多天沒成交的寫成交天數不足", () => {
    const old = Array.from({ length: 100 }, (_, i) => ({ date: day(i), close: 10 + i }));
    for (const n of [5, 21, 63]) expect(retCell(old, n, "done").v).toBeCloseTo(109 / (109 - n) - 1, 10);
    const sparse = Array.from({ length: 10 }, (_, i) => ({ date: day(i * 20), close: 10 }));
    expect(shortWhy(sparse, 22, "done")).toBe("成交天數不足");
  });
  it("期間內除息會加回去", () => {
    expect(retCell([...bars.slice(0, 8), { date: "20261231", close: 396 }], 1, "done", [["20261231", 0.9, 44, 440]]).v).toBeCloseTo(0, 10);
  });
  it("連買連賣天數", () => {
    expect(streakOf([[5, 0], [3, 0], [-1, 0]])).toBe(2);
    expect(streakOf([[-5, 0], [-3, 0], [1, 0]])).toBe(-2);
    expect(streakOf([[0, 0], [3, 0]])).toBe(0);
    expect(streakOf([])).toBe(0);
  });
  it("原因：成交金額低於門檻／剛上市；持股卡片寫同一個原因", () => {
    expect(noScoreWhy({ value: 4e8, hasMonth: false })).toBe("剛上市，尚未評分");
    expect(noScoreWhy({ value: 1e6, hasMonth: true })).toBe("成交金額低於門檻，不評分");
    expect(noScoreWhy(undefined)).toBeUndefined();
    const h = { id: "1", code: "7861", name: "貝爾威勒", market: "TWSE", shares: 1, cost: 400 } as any;
    expect(reviewHolding(h, undefined, 484, { noScoreWhy: "剛上市，尚未評分" }).advice[0]).toBe("剛上市，尚未評分，只計算損益");
    expect(reviewHolding(h, undefined, 484).advice[0]).toBe("成交金額低於門檻，只計算損益、不評分");
  });
});
