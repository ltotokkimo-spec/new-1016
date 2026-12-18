import { describe, expect, it } from "vitest";
import { usFacts } from "../src/engine/score";

describe("usFacts 美股事實標示", () => {
  it("200 日線與 3 月相對大盤", () => {
    expect(usFacts({ aboveMa200: true, rsVsIndex3m: 0.052 })).toEqual([
      { text: "站上200日線", up: true }, { text: "3月強於大盤 5.2%", up: true },
    ]);
    expect(usFacts({ aboveMa200: false, rsVsIndex3m: -0.031 })).toEqual([
      { text: "跌破200日線", up: false }, { text: "3月弱於大盤 3.1%", up: false },
    ]);
  });
  it("資料不足就不標", () => {
    expect(usFacts({})).toEqual([]);
    expect(usFacts({ rsVsIndex3m: NaN })).toEqual([]);
  });
});
