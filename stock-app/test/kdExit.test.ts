import { describe, expect, it } from "vitest";
import { kdFromCloses, kdHighCross, STOP_VARIANTS } from "../src/engine/steady";

describe("KD 出場變體", () => {
  it("收盤版 KD：一路上漲 K、D 往 100 靠；高檔反轉時 K 先下穿 D", () => {
    const up = Array.from({ length: 30 }, (_, i) => 100 + i);
    const down = Array.from({ length: 6 }, (_, i) => 129 - (i + 1) * 3);
    const cl = [...up, ...down];
    const kd = kdFromCloses(cl);
    expect(kd.k[29]).toBeGreaterThan(80);
    const crosses = cl.map((_, p) => kdHighCross(kd, p));
    expect(crosses.slice(0, 30).some(Boolean)).toBe(false);
    expect(crosses.slice(30).filter(Boolean)).toHaveLength(1);
  });
  it("低檔死叉（前一天 K、D 都在 80 以下）不算", () => {
    const kd = { k: [50, 40], d: [45, 42] };
    expect(kdHighCross(kd, 1)).toBe(false);
    expect(kdHighCross({ k: [85, 75], d: [82, 79] }, 1)).toBe(true);
    expect(kdHighCross({ k: [NaN, 75], d: [NaN, 79] }, 1)).toBe(false);
  });
  it("新增的出場變體都有登記", () => {
    const keys = STOP_VARIANTS.map((v) => v.key);
    for (const k of ["S4_kd", "S5_kd5", "S6_ma10", "S7_trail12_kd", "S8_trail12_kd5", "S9_trail12_ma10", "S10_half20", "S13_halfKd"]) expect(keys).toContain(k);
    expect(new Set(keys).size).toBe(keys.length);
  });
});
