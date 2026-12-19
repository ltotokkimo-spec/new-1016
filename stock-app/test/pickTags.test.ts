import { describe, expect, it } from "vitest";
import { appendPicks, assertAppendOnly, emptyLog, freshTagSource, pickTagsOf, toCsv, type PickPerfFile } from "../src/engine/pickLog";

describe("推薦當時的標籤（12/19）", () => {
  const src = {
    model: { asOf: "20261218", views: { "2330": { votes: 3, of: 4, vol_pct: 0.5 }, "3008": { votes: 2, of: 4, vol_pct: 0.95 }, "1101": { votes: 0, of: 4, vol_pct: 0.99 } } },
    disposal: { asOf: "20261218", stocks: { "3008": { status: "處置中" }, "2603": { status: "注意" } } },
    flow: { asOf: "20261218", stocks: { "2330": { tag: "外資賣投信買" } } },
    above40: false,
  };
  it("票數和 App 一樣扣高波動，其他標籤照資料", () => {
    expect(pickTagsOf("2330", 0.0512345, src)).toEqual({ votes: 3, votesOrig: 3, of: 4, disposal: "無", flowSellBuy: true, above40: false, ret1w: 0.0512, asOf: { model: "20261218", disposal: "20261218", flow: "20261218" } });
    const t = pickTagsOf("3008", -0.02, src);
    expect([t.votes, t.votesOrig, t.disposal, t.flowSellBuy]).toEqual([1, 2, "處置中", false]);
    expect(pickTagsOf("1101", 0, src).votes).toBe(0); // 0 票不扣
  });
  it("模型池沒有的不填票數；缺資料的欄位留空", () => {
    const t = pickTagsOf("9999", undefined, {});
    expect(t).toEqual({});
    expect(pickTagsOf("9999", NaN, { above40: true })).toEqual({ above40: true });
  });
  it("標籤資料太舊或比推薦日新就不用", () => {
    expect(freshTagSource({ asOf: "20261218" }, "20261221")).toBeTruthy();
    expect(freshTagSource({ asOf: "20261210" }, "20261221")).toBeUndefined();
    expect(freshTagSource({ asOf: "20261222" }, "20261221")).toBeUndefined();
    expect(freshTagSource({ asOf: 123 } as any, "20261221")).toBeUndefined();
    expect(freshTagSource(undefined, "20261221")).toBeUndefined();
  });
  it("舊紀錄沒有標籤、新紀錄有標籤，仍然只新增；CSV 多五欄", () => {
    const a = appendPicks(emptyLog(), "20261218", [{ code: "2330", name: "台積電", market: "TWSE", price: 1000, score: 80, reasons: [], dataDate: "20261218" }]).log;
    const b = appendPicks(a, "20261221", [{ code: "2330", name: "台積電", market: "TWSE", price: 1010, score: 80, reasons: [], dataDate: "20261221", tags: pickTagsOf("2330", 0.05, src) }]).log;
    expect(() => assertAppendOnly(a, b)).not.toThrow();
    expect(b.picks[0].tags).toBeUndefined();
    expect(b.picks[1].tags?.votes).toBe(3);
    const f: PickPerfFile = { version: 1, generatedAt: 0, start: "20261218", dataTo: "20261221", rule: "", source: "", cost: { notional: 10000, feeRate: 0.001425, feeMinLot: 20, feeMinOdd: 1, taxStock: 0.003, taxEtf: 0.001, stop: 0.08 }, rows: b.picks.map((p) => ({ ...p, elapsed: 0, h: {} })) };
    const lines = toCsv(f).trim().split("\n");
    expect(lines[0]).toContain("模型票數(扣高波動後),處置注意,外資賣投信買,0050在40日線上,推薦時近1週漲幅%");
    const row = lines.find((l) => l.startsWith("20261221"))!;
    expect(row.endsWith(",3,無,是,否,5.00")).toBe(true);
    expect(lines.find((l) => l.startsWith("20261218"))!.endsWith(",,,,,")).toBe(true);
  });
});
