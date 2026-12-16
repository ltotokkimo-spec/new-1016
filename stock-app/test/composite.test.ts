import { describe, it, expect } from "vitest";
import { compositeLine, compositePick, type CompositeCand } from "../src/engine/composite";

const c = (o: Partial<CompositeCand> & { code: string; name: string }): CompositeCand => ({ agree: 1, of: 3, heldPct: 0, ...o });

describe("綜合評比", () => {
  it("12/17 範例：聚陽 2 票為首選；東洋、和泰車 1 票列未選並說明", () => {
    const r = compositePick([
      c({ code: "2207", name: "和泰車", votes: 1, agree: 3, rank: 95, sizePct: 0.08 }),
      c({ code: "4105", name: "東洋", votes: 1, agree: 2, rank: 267, sizePct: 0.06 }),
      c({ code: "1477", name: "聚陽", votes: 2, agree: 1, rank: 35, sizePct: 0.13, heldPct: 0.043 }),
    ]);
    expect(r.pick?.name).toBe("聚陽");
    expect(r.pick?.why).toBe("模型 2 票、Claude 1/3 同意、價量第 35 名、建議 13% 目前 4.3%");
    expect(r.others.find((x) => x.code === "2207")?.why).toBe("Claude 3/3 同意，但模型只有 1 票（首選 2 票）");
    expect(r.others).toHaveLength(2);
    expect(compositeLine(r, "20261217")).toBe("【綜合首選】2026-12-17 聚陽(1477)：模型 2 票、Claude 1/3 同意、價量第 35 名、建議 13% 目前 4.3%");
  });
  it("0 票與未評不過門檻；全部不過就沒有首選", () => {
    const r = compositePick([c({ code: "1", name: "甲", votes: 0, agree: 3 }), c({ code: "2", name: "乙", unrated: true, agree: 3 })]);
    expect(r.pick).toBeUndefined();
    expect(r.others.map((x) => x.why)).toEqual(["Claude 3/3 同意，但模型 0 票（未過門檻）", "Claude 3/3 同意，但模型未評（未過門檻）"]);
    expect(compositeLine(r, "20261217")).toBe("【綜合首選】2026-12-17 無（候選皆未獲模型支持）");
  });
  it("同票數依序比 Claude 同意數、價量名次、部位差距", () => {
    expect(compositePick([c({ code: "1", name: "甲", votes: 1, agree: 1 }), c({ code: "2", name: "乙", votes: 1, agree: 2 })]).pick?.code).toBe("2");
    expect(compositePick([c({ code: "1", name: "甲", votes: 1, rank: 50 }), c({ code: "2", name: "乙", votes: 1, rank: 20 })]).pick?.code).toBe("2");
    expect(compositePick([c({ code: "1", name: "甲", votes: 1, rank: 20, sizePct: 0.1, heldPct: 0.08 }), c({ code: "2", name: "乙", votes: 1, rank: 20, sizePct: 0.1 })]).pick?.code).toBe("2");
  });
});
