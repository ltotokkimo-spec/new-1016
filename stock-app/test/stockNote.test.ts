import { describe, expect, it } from "vitest";
import { stockNote, stockNoteText } from "../src/engine/stockNote";
import type { Scored } from "../src/engine/score";

const S = (x: Partial<Scored> = {}): Scored => ({ code: "9999", name: "測試", market: "TWSE", sector: "半導體", close: 100, value: 1e9, ret1w: 0.03, ret1m: 0.1, ret3m: 0.2, foreign5: 5_000_000, foreignStreak: 5, trust5: 300_000, score: 85, momentum: 0.92, flow: 0.9, sectorScore: 0.8, rating: "買入", reasons: [], ...x });

describe("選股清單逐檔評語", () => {
  it("買入、條件都好：偏正面，寫出優點", () => {
    const n = stockNote(S(), { votes: 2 })!;
    expect(n.view).toBe("偏正面");
    expect(stockNoteText(n)).toBe("優點：動能贏過 92% 股票、外資連買 5 天、投信也買、模型 2 票看好");
  });
  it("漲多、題材過熱、模型 0 票要列在留意，不會寫偏正面", () => {
    const n = stockNote(S({ ret1w: 0.18 }), { votes: 0, theme: { name: "網通", kind: "hot" } })!;
    expect(n.view).toBe("有利有弊");
    expect(n.minus).toEqual(["近1週已漲 18%，別追高", "模型 0 票", "網通題材過熱"]);
  });
  it("離月線太遠：和近1週漲多合併成一則，不寫偏正面", () => {
    const n = stockNote(S({ ret1w: 0.18 }), { votes: 2, maGap: 0.273 })!;
    expect(n.minus.filter((x) => /追高/.test(x))).toEqual(["漲離月線太遠（+27%、近1週漲 18%），追高要小心"]);
    expect(stockNote(S(), { votes: 2, maGap: 0.2 })!).toMatchObject({ view: "有利有弊", minus: ["漲離月線太遠（+20%），追高要小心"] });
  });
  it("優點再多，近1週漲 10% 以上或有兩項留意就不寫偏正面", () => {
    expect(stockNote(S({ ret1w: 0.12 }), { votes: 2 })!.view).toBe("有利有弊");
    expect(stockNote(S({ ret3m: -0.05 }), { votes: 2, theme: { name: "網通", kind: "cool" } })!.view).toBe("有利有弊");
  });
  it("處置中的不寫偏正面，且排在留意第一個", () => {
    const n = stockNote(S(), { votes: 2, disposal: "處置中" })!;
    expect(n.view).not.toBe("偏正面");
    expect(n.minus[0]).toContain("處置中");
  });
  it("不和評等打架：離場一律偏負面，觀望不會是偏正面", () => {
    expect(stockNote(S({ rating: "離場" }), { votes: 2 })!.view).toBe("偏負面");
    expect(stockNote(S({ rating: "觀望" }), { votes: 2 })!.view).toBe("有利有弊");
  });
  it("外資賣、還在跌：偏負面；小跌幅保留一位小數", () => {
    const n = stockNote(S({ rating: "觀望", foreign5: -1e6, foreignStreak: -4, trust5: 0, ret1m: -0.004, momentum: 0.2, sectorScore: 0.2 }))!;
    expect(n.view).toBe("偏負面");
    expect(n.minus).toEqual(["近1月跌 0.4%", "外資連賣 4 天", "族群偏弱", "動能弱"]);
  });
  it("模型未評不算 0 票；沒有特別訊號時也有文字", () => {
    const n = stockNote(S({ foreign5: 0, foreignStreak: 0, trust5: 0, momentum: 0.5, sectorScore: 0.5 }))!;
    expect(stockNoteText(n)).toBe("沒有明顯的優點或警訊");
  });
  it("美股、ETF、沒評分的不寫", () => {
    expect(stockNote(S({ market: "US" }))).toBeUndefined();
    expect(stockNote(S({ refOnly: true }))).toBeUndefined();
    expect(stockNote(S({ noScore: true }))).toBeUndefined();
  });
});
