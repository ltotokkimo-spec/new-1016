import { describe, expect, it } from "vitest";
import { stageKind, themeAsOf, themeGroups, themeStatsText, themeTagText, themeTagsOf, type ThemeTagsData } from "../src/engine/themeTags";

const d: ThemeTagsData = {
  asOf: "2026-12-17",
  themes: { 資安軟體: { stage: "⚠️過熱", vr: 4.23, br: 0.89, ex20: 0.5729 }, 機器人: { stage: "🔥主升", vr: 1.5, br: 0.6, ex20: 0.1 }, PQC後量子密碼: { stage: "🌱起步" }, 散熱: { stage: "🧊退燒", ex20: -0.05 } },
  stocks: {
    "7765": [{ theme: "PQC後量子密碼", role: "core" }, { theme: "資安軟體", role: "core" }, { theme: "散熱", role: "related" }],
    "2481": [{ theme: "機器人", role: "edge" }, { theme: "散熱", role: "related" }],
    "9999": [{ theme: "不存在", role: "core" }],
  },
  members: { 資安軟體: [{ code: "6614", name: "資拓宏宇", role: "core", heat: 100, ex20: 1.2, vr: 7.2 }, { code: "7765", name: "中華資安", role: "core", heat: 90, ex20: 0.5, vr: 3 }, { code: "7714", name: "創泓科技", role: "edge", heat: null, ex20: null, vr: null, corr: 0.68 }] },
};

describe("題材標籤（12/19）", () => {
  it("階段排序：過熱>主升>起步>平淡>退燒", () => {
    expect(["・平淡", "🧊退燒", "⚠️過熱", "🌱起步", "🔥主升"].map((s) => stageKind(s).rank)).toEqual([2, 1, 5, 3, 4]);
  });
  it("日期兩種寫法都可以", () => {
    expect(themeAsOf(d)).toBe("20261217");
    expect(themeAsOf({ asOf: "20261218" })).toBe("20261218");
    expect(themeAsOf({ asOf: "x" })).toBe("");
  });
  it("先依角色、再依熱度，最多 2 個，其餘 +N", () => {
    const r = themeTagsOf(d, "7765", "20261217")!;
    expect(r.tags.map((t) => t.theme)).toEqual(["資安軟體", "PQC後量子密碼"]);
    expect(r.more).toBe(1);
    expect(r.stale).toBe(false);
    const e = themeTagsOf(d, "2481", "20261217")!;
    expect(e.tags.map((t) => [t.theme, t.role])).toEqual([["散熱", "related"], ["機器人", "edge"]]);
  });
  it("不在名單不顯示；資料比最新台股資料舊就標淡色；太舊不顯示", () => {
    expect(themeTagsOf(d, "2330", "20261217")).toBeUndefined();
    expect(themeTagsOf(d, "9999", "20261217")).toBeUndefined();
    expect(themeTagsOf(d, "7765", "20261218")!.stale).toBe(true);
    expect(themeTagsOf(d, "7765", "20261228")).toBeUndefined();
  });
  it("標籤縮短（12/24）：平淡不寫階段、題材N、相關／沾邊", () => {
    expect(themeTagText({ theme: "機器人", stage: "⚠️過熱", role: "core" }, 92.6)).toBe("機器人 ⚠️過熱 題材93");
    expect(themeTagText({ theme: "散熱", stage: "・平淡", role: "related" }, 45)).toBe("散熱 題材45・相關");
    expect(themeTagText({ theme: "散熱", stage: "・平淡", role: "edge" }, null)).toBe("散熱・沾邊");
  });
  it("說明文字與三段分組", () => {
    expect(themeStatsText(d.themes["資安軟體"])).toBe("量能 4.2 倍、89% 站上月線、20 日比 0050 多漲 57%");
    expect(themeStatsText(d.themes["散熱"])).toBe("20 日比 0050 少漲 5%");
    expect(themeGroups(d, "資安軟體").map((g) => [g.label, g.rows.length])).toEqual([["主要", 2], ["沾邊", 1]]);
    expect(themeGroups(d, "機器人")).toEqual([]);
  });
});
