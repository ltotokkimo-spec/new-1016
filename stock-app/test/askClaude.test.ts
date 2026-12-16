import { describe, it, expect } from "vitest";
import { askClaudePrompt, claudeAppUrl } from "../src/ai/claude";

describe("askClaudePrompt", () => {
  it("個股：只帶股名代號，問題材、未來、新聞", () => {
    const p = askClaudePrompt({ name: "台積電", code: "2330", market: "TWSE" }, "20261216");
    expect(p).toContain("2026/12/16");
    expect(p).toContain("「台積電」（代號 2330）");
    expect(p).toMatch(/題材/); expect(p).toMatch(/未來展望/); expect(p).toMatch(/近一週新聞/);
    expect(p).not.toMatch(/成本|股數|分數|評等/);
  });
  it("ETF：問成分股、配息、費用", () => {
    const p = askClaudePrompt({ name: "元大台灣50", code: "0050", market: "TWSE", refOnly: true }, "20261216");
    expect(p).toContain("台灣上市 ETF");
    expect(p).toMatch(/成分股/); expect(p).toMatch(/配息/); expect(p).toMatch(/費用率/);
  });
  it("美股與上櫃標示", () => {
    expect(askClaudePrompt({ name: "Apple", code: "AAPL", market: "US" }, "20261216")).toContain("美股股票");
    expect(askClaudePrompt({ name: "力旺", code: "3529", market: "TPEX" }, "20261216")).toContain("台灣上櫃股票");
  });
  it("連結帶入 q=", () => {
    const p = askClaudePrompt({ name: "台積電", code: "2330", market: "TWSE" }, "20261216");
    expect(decodeURIComponent(claudeAppUrl(p).split("?q=")[1])).toBe(p);
  });
});
