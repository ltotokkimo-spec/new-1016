import { describe, expect, it } from "vitest";
import { turnRealPlan, TURN_REAL } from "../src/engine/turnReal";

const px: Record<string, number> = { A: 100, B: 50, C: 210, D: 92, E: 30 };
const price = (c: string) => px[c];

describe("剛轉強實單試算（12/1）", () => {
  it("新訊號優先、持有中只買還沒漲遠的；每檔 9%、股數無條件捨去", () => {
    const p = turnRealPlan({ capital: 200_000, newBuys: [{ code: "A", name: "甲" }], held: [{ code: "B", name: "乙", entry: 49 }, { code: "C", name: "丙", entry: 180 }, { code: "D", name: "丁", entry: 100 }], price, weak: false });
    expect(p.items.map((x) => x.code)).toEqual(["A", "B"]);
    expect(p.items[0].shares).toBe(Math.floor(18_000 / 100));
    expect(p.items[0].stop).toBe(92);
    expect(p.skipped.find((s) => s.code === "C")?.why).toMatch(/不追/); // +16.7%
    expect(p.skipped.find((s) => s.code === "D")?.why).toMatch(/停損/); // -8%
    expect(p.used + p.cash).toBeCloseTo(200_000, 0);
  });

  it("0050 在 40 日線下：每檔只買一半", () => {
    const p = turnRealPlan({ capital: 200_000, newBuys: [{ code: "A", name: "甲" }], held: [], price, weak: true });
    expect(p.perStock).toBe(Math.round(200_000 * TURN_REAL.weight / 2));
    expect(p.items[0].shares).toBe(90);
  });

  it("最多 10 檔，錢不夠就停", () => {
    const many = Array.from({ length: 12 }, (_, i) => ({ code: "E" + i, name: "x" + i }));
    const p = turnRealPlan({ capital: 100_000, newBuys: many, held: [], price: () => 30, weak: false });
    expect(p.items).toHaveLength(10);
    expect(p.skipped.filter((s) => /已滿/.test(s.why))).toHaveLength(2);
    expect(p.used).toBeLessThanOrEqual(100_000);
  });
});
