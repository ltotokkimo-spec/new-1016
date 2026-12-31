import { describe, expect, it } from "vitest";
import { stockHeatOf, type ThemeTagsData } from "../src/engine/themeTags";

const d: ThemeTagsData = { asOf: "2026-12-18", themes: {}, stocks: {}, stockHeat: { "6263": { heat: 97, ex20: 0.28, vr: 4.3 }, "1101": { heat: null } } };
describe("個股熱度", () => {
  it("有熱度就顯示（不屬於任何題材也有），沒有或格式不對不顯示", () => {
    expect(stockHeatOf(d, "6263", "20261218")).toMatchObject({ heat: 97, stale: false });
    expect(stockHeatOf(d, "1101", "20261218")).toBeUndefined();
    expect(stockHeatOf(d, "9999", "20261218")).toBeUndefined();
  });
  it("資料比台股舊標 stale，超過 5 個交易日不顯示", () => {
    expect(stockHeatOf(d, "6263", "20261221")?.stale).toBe(true);
    expect(stockHeatOf(d, "6263", "20261229")).toBeUndefined(); // 12/25 休市不算
  });
});
