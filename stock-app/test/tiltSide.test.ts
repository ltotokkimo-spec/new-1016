import { describe, expect, it } from "vitest";
import { tiltSide } from "../src/ui/activeTag";

describe("主動ETF加碼／減碼（標籤與篩選共用）", () => {
  const t = { date: "20261228", buy: { a: ["1", "2"], b: ["1"], c: ["1", "2"], d: ["1", "2", "3"] }, sell: { c: ["3", "4"], d: ["4", "5"], e: ["1", "2"] } };
  it("至少 2 檔，而且比反方多", () => {
    expect(tiltSide(t, "a")).toEqual({ side: "buy", n: 2 });
    expect(tiltSide(t, "b")).toBeUndefined();
    expect(tiltSide(t, "c")).toBeUndefined();
    expect(tiltSide(t, "d")).toEqual({ side: "buy", n: 3 });
    expect(tiltSide(t, "e")).toEqual({ side: "sell", n: 2 });
    expect(tiltSide(undefined, "a")).toBeUndefined();
  });
});
