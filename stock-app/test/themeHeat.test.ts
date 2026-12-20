import { describe, expect, it } from "vitest";
import { themeHeat, themeHeatList, themeMembersByHeat, type ThemeTagsData } from "../src/engine/themeTags";

const d: ThemeTagsData = {
  asOf: "2026-12-17", stocks: {},
  themes: { A: { stage: "・平淡", n: 3 }, B: { stage: "🔥主升", n: 2 }, C: { stage: "🧊退燒", n: 1 } },
  members: {
    A: [{ code: "1", name: "甲", role: "core", heat: 40 }, { code: "2", name: "乙", role: "related", heat: 90 }, { code: "3", name: "丙", role: "edge", heat: 90 }, { code: "4", name: "丁", role: "core", heat: null }],
    B: [{ code: "5", name: "戊", role: "core", heat: 70 }, { code: "6", name: "己", role: "core", heat: 50 }],
    C: [{ code: "7", name: "庚", role: "related", heat: 20 }],
  },
};

describe("題材熱度", () => {
  it("相關股依熱度高到低、同熱度主要在前、沒熱度排最後", () => {
    expect(themeMembersByHeat(d, "A").map((m) => m.code)).toEqual(["2", "3", "1", "4"]);
    expect(themeMembersByHeat(d, "沒有")).toEqual([]);
  });
  it("題材熱度用主要股平均，沒有主要股用全部；清單依熱度排", () => {
    expect(themeHeat(d, "A")).toBe(40);
    expect(themeHeat(d, "B")).toBe(60);
    expect(themeHeat(d, "C")).toBe(20);
    expect(themeHeatList(d).map((x) => x.theme)).toEqual(["B", "A", "C"]);
    expect(themeHeatList(d)[0].kind).toBe("up");
  });
});

import { themeSearch } from "../src/engine/themeTags";
describe("題材個股搜尋", () => {
  const d2: ThemeTagsData = { ...d, stocks: { "1": [{ theme: "A", role: "core" }], "5": [{ theme: "B", role: "core" }, { theme: "A", role: "related" }] }, stockHeat: { "1": { heat: 40 }, "5": { heat: 70 }, "9": { heat: 12 } } };
  it("代號或名稱都找得到，列出題材（主要在前）與熱度；沒題材的只有熱度", () => {
    const r = themeSearch(d2, "5", {});
    expect(r[0]).toMatchObject({ code: "5", name: "戊", heat: 70 });
    expect(r[0].themes.map((t) => [t.theme, t.role, t.heat])).toEqual([["B", "core", 60], ["A", "related", 40]]);
    expect(themeSearch(d2, "甲", {})[0].code).toBe("1");
    expect(themeSearch(d2, "水泥", { "9": "台泥水泥" })[0]).toMatchObject({ code: "9", heat: 12, themes: [] });
    expect(themeSearch(d2, " ", {})).toEqual([]);
  });
});
