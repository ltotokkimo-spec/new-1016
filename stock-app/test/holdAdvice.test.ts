import { describe, expect, it } from "vitest";
import { cardDays, cellSize, shortAdvice } from "../src/engine/holdAdvice";
import { reviewHolding } from "../src/engine/score";

const S = (x: object) => ({ code: "1101", name: "測試", market: "TWSE", close: 80, score: 40, rating: "離場", ret1w: 0.03, ret1m: -0.12, ...x }) as any;
const H = { id: "1", code: "1101", name: "測試", market: "TWSE", shares: 1000, cost: 100 } as any;
describe("持股卡片的短提示（用 reviewHolding 真正產生的文字）", () => {
  it("虧損達停損線＋反彈中：不重複寫訊號轉弱與虧損 %", () => {
    expect(shortAdvice(reviewHolding(H, S({})).advice)).toBe("虧損已達 10% 停損線・反彈中（近1週 +3.0%、近1月 -12.0%），離場訊號未解除");
  });
  it("停損那行已寫跌破時，不再寫虧損達停損線", () => {
    expect(shortAdvice(reviewHolding(H, S({})).advice, true)).toBe("反彈中（近1週 +3.0%、近1月 -12.0%），離場訊號未解除");
  });
  it("美股反彈但在 50 日線下仍寫出來", () => {
    expect(shortAdvice(reviewHolding({ ...H, cost: 82 }, S({ market: "US", aboveMa50: false })).advice)).toBe("反彈中（近1週 +3.0%、近1月 -12.0%、還在 50 日均線下），離場訊號未解除");
  });
  it("沒有反彈、續抱、未評分、興櫃照原文", () => {
    expect(shortAdvice(reviewHolding({ ...H, cost: 82 }, S({ ret1w: -0.01 })).advice)).toBe("訊號轉弱，考慮減碼或出場");
    expect(shortAdvice(reviewHolding({ ...H, cost: 82 }, S({ rating: "買入" })).advice)).toBe("動能與籌碼仍強，可續抱");
    expect(shortAdvice(reviewHolding(H, undefined, 100).advice)).toBe("成交金額低於門檻，只計算損益、不評分");
    expect(shortAdvice(reviewHolding(H, undefined, 100, { esb: true }).advice)).toMatch(/^興櫃股票沒有三大法人資料/);
  });
});
it("持有天數小字：一年內不寫年份", () => {
  expect(["今天買", "持有 43 天（2026/11/19 買）", "持有至少 11 天（12/21 加入）", "持有 400 天（2025/11/27 買）"].map(cardDays)).toEqual(["今天買", "43 天（11/19 買）", "至少 11 天（12/21 加入）", "400 天（2025/11/27 買）"]);
});
it("金額越長字越小", () => { expect(["+1,234", "-NT$172,345", "NT$12,345,678", "NT$123,456,789"].map(cellSize)).toEqual(["", "s", "xs", "xs"]); });
