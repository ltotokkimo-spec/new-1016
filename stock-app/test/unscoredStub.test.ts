import { describe, expect, it } from "vitest";
import { unscoredStub } from "../src/engine/score";

describe("沒有評分的持股也能打開個股頁（12/18 貝爾威勒轉上市點不進去）", () => {
  it("有價格就做未評分資料，帶市場與產業；沒價格不做", () => {
    const s = unscoredStub("7861", "貝爾威勒", 465.5, { name: "貝爾威勒", market: "TWSE", sector: "其他" })!;
    expect(s).toMatchObject({ code: "7861", name: "貝爾威勒", market: "TWSE", sector: "其他", close: 465.5, noScore: true });
    expect(s.reasons[0]).toMatch(/沒有評分/);
    expect(unscoredStub("6789", "X", 50, { market: "TPEX" })!.market).toBe("TPEX");
    expect(unscoredStub("6789", "X", NaN)).toBeUndefined();
  });
});
