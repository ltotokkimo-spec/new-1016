import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fmtE8, parseIntradayFlow } from "../src/data/intradayFlow";

const sample = {
  updated: "2026-12-16 11:20", date: "20261216", session: "盤中", interval_min: 15,
  market: { value_e8: 4200, avg20_e8: 8321, up: 600, down: 300, tracked: 966 },
  views: {
    theme: [{ name: "記憶體", n: 8, value_e8: 500, share: 5.2, normal_share: 3.1, vol_ratio: 1.7, up_ratio: 90, down_ratio: 5, chg_med: 7.7, heat: 1.45, int_delta: 0.4, d5_delta: 1.0, ret5: 3, stocks: [{ code: "2408", name: "南亞科", price: 300, chg: 7.72, value_e8: 186.08, core: true }], now_stocks: [], related: [{ code: "2344", name: "華邦電", chg: 9.6, core: false }] }],
    industry: [{ name: "半導體業", stocks: [], bogus: 1 }, { nope: true }],
  },
  rotation: { theme: { headline: "資金從 A 轉向 B", now_in: [{ name: "B", delta: 0.5, chg_med: 2, stocks: [{ code: "1101", name: "台泥", chg: 1 }] }], now_out: [], d5_in: [], d5_out: [] } },
  explain: { note: "推估不是精確資金流" },
};

describe("parseIntradayFlow", () => {
  it("整理欄位、丟掉不合格的項目", () => {
    const f = parseIntradayFlow(sample);
    expect(f.date).toBe("20261216");
    expect(f.views.theme[0].stocks[0].name).toBe("南亞科");
    expect(f.views.industry).toHaveLength(1);
    expect(f.rotation.theme.headline).toContain("轉向");
    expect(f.rotation.industry.now_in).toEqual([]); // 缺的部分給空的
    expect(f.explain.note).toContain("推估");
    expect(f.views.theme[0].stocks[0].core).toBe(true);
    expect(f.views.theme[0].related?.[0].name).toBe("華邦電");
    expect(f.views.theme[0].related?.[0].core).toBe(false);
    expect(f.views.industry[0].related).toEqual([]); // 官方產業別沒有相關股
  });
  it("格式不對就丟錯", () => {
    expect(() => parseIntradayFlow({})).toThrow();
    expect(() => parseIntradayFlow({ date: "x", views: {} })).toThrow();
  });
  it("成交金額格式", () => {
    expect(fmtE8(9168)).toBe("9,168 億");
    expect(fmtE8(5.25)).toBe("5.3 億");
    expect(fmtE8(0.15)).toBe("0.15 億");
    expect(fmtE8(undefined)).toBe("—");
  });
  it("實際下載的檔案也能解析", () => {
    let raw: any;
    try { raw = JSON.parse(readFileSync(process.env.INTRADAY_SAMPLE ?? "/nonexistent", "utf8")); } catch { return; }
    const f = parseIntradayFlow(raw);
    expect(f.views.theme.length).toBeGreaterThan(0);
  });
});
