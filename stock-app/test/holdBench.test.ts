import { describe, expect, it } from "vitest";
import { holdBench, spreadLabels } from "../src/engine/holdBench";

// 0050 真實收盤價（證交所，公開資料）
const C = new Map([["20261105", 97.15], ["20261117", 94], ["20261202", 97.3], ["20261230", 91.5], ["20261231", 90.9]]);

describe("一直抱著元大台灣50", () => {
  it("三個起始日算到 12/31 收盤", () => {
    expect(holdBench(["20261105", "20261231"], C)[1]).toBeCloseTo(-0.0643, 4);
    expect(holdBench(["20261117", "20261231"], C)[1]).toBeCloseTo(-0.033, 4);
    expect(holdBench(["20261202", "20261231"], C)[1]).toBeCloseTo(-0.0658, 4);
    expect(holdBench(["20261105", "20261231"], C)[0]).toBe(0);
  });
  it("配息加回、分割還原", () => {
    const c = new Map([["20270104", 100], ["20270105", 99], ["20270106", 24.75]]);
    const r = holdBench(["20270104", "20270105", "20270106"], c, [["20270105", 0.99, 1, 100], ["20270106", 0.25, 74.25, 99]]);
    expect(r[1]).toBeCloseTo(0, 10);
    expect(r[2]).toBeCloseTo(0, 10);
    // 起始日當天除息：當天收盤才買進，不能再加回
    expect(holdBench(["20270105", "20270105"], c, [["20270105", 0.99, 1, 100]])[1]).toBe(0);
  });
  it("當天還沒有收盤價、或起始日沒有收盤價：沒有數字，不是 0", () => {
    expect(holdBench(["20261230", "20270104"], C)).toEqual([0, undefined]);
    expect(holdBench(["20260101", "20261231"], C)).toEqual([undefined, undefined]);
    expect(holdBench([], C)).toEqual([]);
  });
});

it("標籤不重疊、不超出範圍、上下順序不變", () => {
  for (const ys of [[50, 51, 52], [10, 10, 10], [168, 169, 167], [20, 90, 21]]) {
    const o = spreadLabels(ys, 12, 14, 170), s = [...o].sort((a, b) => a - b);
    expect(s[1] - s[0]).toBeGreaterThanOrEqual(12); expect(s[2] - s[1]).toBeGreaterThanOrEqual(12);
    expect(s[0]).toBeGreaterThanOrEqual(14); expect(s[2]).toBeLessThanOrEqual(170);
  }
  const o = spreadLabels([20, 90, 21], 12, 14, 170);
  expect(o[0] < o[2] && o[2] < o[1]).toBe(true);
});
