import { describe, expect, it } from "vitest";
import { emptyBench50, fillBench50, needMonths, type Bench50 } from "../src/data/bench50";

const at = (m: number, d: number, h: number) => Date.UTC(2027, m - 1, d, h - 8); // 台北時間
const row = (d: string, c: string) => [d, "1", "1", c, c, c, c, "0", "1"];
const ok = (...rows: string[][]) => ({ stat: "OK", fields: ["日期", "成交股數", "成交金額", "開盤價", "最高價", "最低價", "收盤價", "漲跌價差", "成交筆數"], data: rows });
const EMPTY = { stat: "很抱歉，沒有符合條件的資料!" };
const DATA: Record<string, unknown> = { "202611": ok(row("115/11/05", "97.15")), "202612": ok(row("115/12/31", "90.90")), "202701": EMPTY };
const rig = (data = DATA, kv: Record<string, unknown> = {}) => {
  let b: Bench50 = emptyBench50(); const urls: string[] = []; let fail = false;
  const fetch = async (u: string) => { const ym = /date=(\d{6})/.exec(u)![1]; urls.push(ym); if (fail) throw new Error("斷網"); return data[ym]; };
  const run = (now: number, trading = false) => fillBench50(fetch as any, { get: async (k: string) => kv[k] } as any, () => b, (x) => { b = x; }, "20261105", trading, now);
  return { run, urls, get b() { return b; }, set fail(x: boolean) { fail = x; } };
};

describe("0050 收盤價長期快取", () => {
  it("第一次抓齊；同一天再開不連線；隔天與收盤後只查本月", async () => {
    const r = rig();
    await r.run(at(1, 2, 10));
    expect(r.urls).toEqual(["202701", "202612", "202611"]);
    expect(r.b.c).toEqual({ "20261105": 97.15, "20261231": 90.9 });
    await r.run(at(1, 2, 11)); expect(r.urls.length).toBe(3);
    await r.run(at(1, 2, 16)); await r.run(at(1, 2, 20)); expect(r.urls.slice(3)).toEqual(["202701"]);
    await r.run(at(1, 3, 9)); expect(r.urls.slice(4)).toEqual(["202701"]);
  });
  it("斷網或證交所回錯誤：不算查過、已有的留著，下次會再抓", async () => {
    const r = rig();
    await r.run(at(1, 2, 10)); r.fail = true;
    await expect(r.run(at(1, 3, 10))).rejects.toThrow("斷網");
    expect(r.b.c["20261231"]).toBe(90.9); expect(r.b.chk).toBe("20270102");
    const bad = rig({ ...DATA, "202701": { stat: "查詢過於頻繁" } });
    await expect(bad.run(at(1, 2, 10))).rejects.toThrow("讀不到");
    expect(bad.b.chk).toBeUndefined();
  });
  it("開市日收盤後當天那根還沒出來：隔 1 小時再查；出來就不查", () => {
    const b: Bench50 = { c: {}, full: ["202611", "202612"], chk: "20270104c", at: at(1, 4, 15) };
    expect(needMonths(b, "20261105", at(1, 4, 15) + 600_000, true)).toEqual([]);
    expect(needMonths(b, "20261105", at(1, 4, 17), true)).toEqual(["202701"]);
    expect(needMonths(b, "20261105", at(1, 4, 17), false)).toEqual([]);
    expect(needMonths({ ...b, c: { "20270104": 91 } }, "20261105", at(1, 4, 17), true)).toEqual([]);
  });
  it("換月：上個月要完整抓一次；K 線抓過的月份直接用", async () => {
    const b: Bench50 = { c: { "20270129": 1 }, full: ["202611", "202612"], chk: "20270129c" };
    expect(needMonths(b, "20261105", at(2, 1, 10), true)).toEqual(["202702", "202701"]);
    const r = rig(DATA, { "tw:h:TWSE:0050:202611": [{ date: "20261105", close: 97.15 }], "tw:h:TWSE:0050:202612": [{ date: "20261231", close: 90.9 }] });
    r.fail = true;
    await expect(r.run(at(1, 2, 10))).rejects.toThrow("斷網"); // 只差本月，手機裡有的先拿出來
    expect(r.b.c).toEqual({ "20261105": 97.15, "20261231": 90.9 }); expect(r.urls).toEqual(["202701"]);
  });
});
