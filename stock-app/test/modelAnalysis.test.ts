import { describe, expect, it } from "vitest";
import { modelAnalysisText } from "../src/ui/aiEtf";

describe("模型分析按鈕文字（12/8）", () => {
  it("只含日期、股名與代號，不含股數價格", () => {
    const names: Record<string, string> = { "2330": "台積電", "6526": "達發" };
    const t = modelAnalysisText(["2330", "6526"], (c) => names[c] ?? c, "20261208");
    expect(t).toBe("【模型分析】2026-12-08 名單：台積電(2330)、達發(6526)");
  });
});
