import { describe, expect, it } from "vitest";
import { industryHeatList, industryOf, themeSearch, type ThemeTagsData } from "../src/engine/themeTags";

const d: ThemeTagsData = {
  asOf: "2026-12-18", themes: {}, stocks: {},
  stockHeat: { "6456": { heat: 80, industry: "光電" }, "1101": { heat: 29, industry: " 水泥 " }, "9999": { heat: 10 } },
  industries: {
    "水泥": { n: 7, heat: 40, ex20: -0.02, stage: "・平淡", top: [{ code: "1101", name: "台泥", heat: 29 }, { code: "1102", name: "亞泥", heat: 51 }] },
    "光電": { n: 60, heat: 72, ex20: 0.08, stage: "🚀起步", top: [{ code: "6456", name: "GIS-KY", heat: 80 }] },
    "壞資料": null as any,
  },
};
describe("產業標籤與產業熱度", () => {
  it("每檔的官方產業別（去空白），沒有就不顯示", () => {
    expect(industryOf(d, "6456")).toBe("光電");
    expect(industryOf(d, "1101")).toBe("水泥");
    expect(industryOf(d, "9999")).toBeUndefined();
    expect(industryOf(undefined, "6456")).toBeUndefined();
  });
  it("產業依熱度高到低，top 也依熱度高到低，壞資料略過", () => {
    const l = industryHeatList(d);
    expect(l.map((x) => x.name)).toEqual(["光電", "水泥"]);
    expect(l[1].top.map((x) => x.code)).toEqual(["1102", "1101"]);
    expect(l[0].kind).toBe("start");
  });
  it("沒有 industries 欄位（舊資料）回空清單", () => {
    expect(industryHeatList({ asOf: "2026-12-18", themes: {}, stocks: {} })).toEqual([]);
  });
  it("個股搜尋帶出產業", () => {
    expect(themeSearch(d, "6456", {})[0].industry).toBe("光電");
  });
});
