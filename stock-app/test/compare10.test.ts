import { describe, expect, it } from "vitest";
import { BUY10, compare10, type PickPerf } from "../src/engine/pickLog";

const row = (date: string, code: string, net: number, ex0050: number): PickPerf => ({ id: `${date}-${code}`, date, code, name: code, market: "TWSE", price: 100, stop: 92, score: 80, reasons: [], dataDate: date, source: "買入", elapsed: 20, h: { 5: { ret: net, net, ex0050, stopHit: false }, 20: { ret: net, net, ex0050, stopHit: false } } });

describe("買入（10% 版）比較（試驗 59）", () => {
  it("依前週漲幅分組，回補與前瞻分開，附全部股票對照", () => {
    const rows = [row("20261210", "A", 0.05, 0.02), row("20261210", "B", -0.04, -0.03), row("20261222", "A", 0.01, 0.01), row("20261222", "C", 0.02, 0.0)];
    const w: Record<string, number> = { A: 0.02, B: 0.15, C: 0.1 };
    const c = compare10(rows, (r) => w[r.code], { "20261210": { 5: { n: 900, win: 0.4, avg: -0.01, ret: 0, stop: 0.1 } } });
    expect(c.backfill.groups.cur.picks).toBe(2);
    expect(c.backfill.groups.v10[5]).toMatchObject({ n: 1, win: 1, avg: 0.05, baseWin: 0.4 });
    expect(c.backfill.groups.ex[5]).toMatchObject({ n: 1, win: 0, avg: -0.04, medEx0050: -0.03 });
    expect(c.forward.groups.ex.picks).toBe(1); // 剛好 10% 算被排除
    expect(c.forward.groups.v10[5]?.baseWin).toBeUndefined(); // 沒有對照就不填
    expect(c.verdict.status).toBe("資料不足");
    expect(c.unknown).toBe(0);
  });
  it("判定：被排除組 20 日 ≥100 筆、≥60 天，中位數 <0 且 10% 版超額高於現行才建議改", () => {
    const rows: PickPerf[] = [];
    for (let d = 0; d < 60; d++) {
      const date = String(20270101 + d * 1); // 只要日期不同、在前瞻期間
      for (let k = 0; k < 2; k++) rows.push(row(date, `E${k}`, -0.02, -0.02));
      rows.push(row(date, "K", 0.03, 0.02));
    }
    const c = compare10(rows, (r) => (r.code.startsWith("E") ? 0.12 : 0.01));
    expect(c.forward.days).toBe(60);
    expect(c.forward.groups.ex[20]?.n).toBe(120);
    expect(c.verdict.status).toBe("建議改用 10% 版");
    const c2 = compare10(rows, () => 0.2);
    expect(c2.verdict.status).toBe("不建議改");
    expect(compare10(rows, () => undefined).unknown).toBe(rows.length);
    expect(BUY10.limit).toBe(0.1);
  });
});
