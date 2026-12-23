import { describe, expect, it } from "vitest";
import { pickCandidates } from "../src/engine/aiEtf";
import { buildCandFile, CAND_WATCH } from "../src/engine/candFile";
import { disposalStale } from "../src/engine/disposalWatch";

const mk = (i: number, rating: string, value = 1e9) => ({ code: String(1000 + i), name: `股${i}`, sector: `產業${i % 7}`, close: 100, score: 90 - i / 10, rating, ret1w: 0.012345, ret1m: 0.752, foreign5: 1500000.4, value, reasons: [] }) as any;
describe("candidates.json", () => {
  const scored = [...Array(3)].map((_, i) => mk(i, "買入")).concat([...Array(80)].map((_, i) => mk(10 + i, "觀望")), [...Array(90)].map((_, i) => mk(200 + i, "離場", 1e7)), [mk(500, "買入", 1e6)]);
  const f = buildCandFile(scored, "20261222", 1);
  it("全部買入＋前 60 檔觀望，達成交金額門檻，維持原順序", () => {
    expect(f).toMatchObject({ version: 1, asOf: "20261222", generatedAt: 1, cut: 1e7 });
    expect(f.list.filter((x) => x.rating === "買入")).toHaveLength(3);
    expect(f.list.filter((x) => x.rating === "觀望")).toHaveLength(CAND_WATCH);
    expect(f.list.map((x) => x.score)).toEqual([...f.list.map((x) => x.score)].sort((a, b) => b - a));
    expect(f.list[0]).toEqual({ code: "1000", name: "股0", sector: "產業0", close: 100, score: 90, rating: "買入", ret1m: 0.752, ret1w: 0.0123, foreign5: 1500000, value: 1e9 });
  });
  it("用檔案挑出來的和 App 直接挑的一樣", () => {
    const app = pickCandidates(scored, new Set()).map((x) => x.code);
    expect(pickCandidates(f.list as any[], new Set(), 12, 3, 6, f.cut).map((x) => x.code)).toEqual(app);
    expect(app.length).toBe(6);
  });
});
describe("處置資料未更新", () => {
  const d = (asOf: string) => ({ version: 1, asOf, stocks: {} });
  it("比行情舊或沒有資料才提醒", () => {
    expect(disposalStale(d("20261222"), "20261222")).toBe("");
    expect(disposalStale(d("20261222"), "20261223")).toMatch(/處置資料未更新（目前是 12\/22 的）/);
    expect(disposalStale(undefined, "20261222")).toMatch(/處置資料未更新（還沒下載到）/);
  });
});
