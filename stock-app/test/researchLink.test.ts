import { describe, it, expect } from "vitest";
import { MODEL_ANALYSIS_URL, researchLink } from "../src/ui/modelView";

describe("研究對話連結", () => {
  it("預設是 12/14 的新對話，不是舊的 1204", () => {
    expect(MODEL_ANALYSIS_URL).toBe("https://claude.ai/code/session_01JrEEmaEzkNdwtGSWrkrPrm");
    expect(researchLink(undefined)).toMatchObject({ url: MODEL_ANALYSIS_URL, fromData: false });
  });
  it("model-views.json 有 research_url 就用它（換對話不必發版）", () => {
    expect(researchLink({ research_url: "https://claude.ai/code/session_01ABCDEFGHIJKLMN", research_title: "新對話" })).toEqual({ url: "https://claude.ai/code/session_01ABCDEFGHIJKLMN", title: "新對話", fromData: true });
  });
  it("格式不對的網址不用", () => {
    expect(researchLink({ research_url: "https://evil.example.com/x" }).url).toBe(MODEL_ANALYSIS_URL);
    expect(researchLink({ research_url: "javascript:alert(1)" }).url).toBe(MODEL_ANALYSIS_URL);
  });
});
