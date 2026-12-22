import { describe, expect, it } from "vitest";
import { checkTrade, codeByName, insertTrades } from "../src/engine/tradeCheck";
import { positions, type EtfTrade } from "../src/engine/aiEtf";

const P = { "2330": { name: "台積電", close: 1000 }, "2409": { name: "友達", close: 20 }, "1101": { name: "台泥", close: 30 }, "1102": { name: "台泥二", close: 30 }, AAPL: { name: "蘋果", close: 200 } };
const T = "20261223"; // 週三
const X = (o = {}) => ({ code: "2330", side: "buy" as const, shares: "10", price: "1000", date: T, ...o });
const tr = (o: Partial<EtfTrade>): EtfTrade => ({ id: "x", date: "20261221", code: "2330", name: "台積電", side: "buy", shares: 10, price: 1000, benchPrice: 100, ...o });
const err = (o = {}, trades: EtfTrade[] = []) => { const r = checkTrade(X(o), P, trades, T); return r.ok ? "" : r.err; };

describe("手動新增成交檢查", () => {
  it("正常買進", () => expect(checkTrade(X(), P, [], T)).toEqual({ ok: true, code: "2330", name: "台積電", shares: 10, price: 1000, date: T }));
  it("中文股名：提示正確代號；完全相同優先；對不到唯一一檔就只提示填代號", () => {
    expect(checkTrade(X({ code: "友達" }), P, [], T)).toMatchObject({ ok: false, suggest: { code: "2409", name: "友達" } });
    expect(codeByName("台泥", P)).toEqual({ code: "1101", name: "台泥" });
    expect(err({ code: "不存在" })).toMatch(/代號要填台股代號/);
    expect(err({ code: "9998" })).toMatch(/找不到代號/);
    expect(err({ code: "AAPL" })).toMatch(/代號/);
  });
  it("股數與成交價填反：小數股數、或整數但很像現價", () => {
    expect(err({ shares: "1000.5", price: "10" })).toMatch(/填反/);
    expect(err({ shares: "1000", price: "10" })).toMatch(/填反/);
    expect(err({ code: "2409", shares: "20", price: "20" })).toBe(""); // 價格合理就不擋
    expect(err({ shares: "1", price: "980" })).toBe("");
  });
  it("日期：未來、週末擋下；可以補登過去", () => {
    expect(err({ date: "20261224" })).toMatch(/未來/);
    expect(err({ date: "20261219" })).toMatch(/週末/);
    expect(err({ date: "" })).toMatch(/日期/);
    expect(err({ date: "20261221" })).toBe("");
  });
  it("賣出：既有的錯誤紀錄（中文代號、小數股數）也賣得掉", () => {
    const bad = [tr({ code: "友達", name: "友達", shares: 20.5, price: 100 })];
    expect(checkTrade(X({ code: "友達", side: "sell", shares: "20.5", price: "20" }), P, bad, T)).toMatchObject({ ok: true, code: "友達", shares: 20.5 });
  });
  it("賣出：超過持股、沒有持股、那天還沒買", () => {
    expect(err({ side: "sell", shares: "11" }, [tr({})])).toMatch(/只有 10 股/);
    expect(err({ side: "sell" })).toMatch(/沒有這檔/);
    expect(err({ side: "sell", date: "20261218" }, [tr({})])).toMatch(/那天還沒有/);
    expect(err({ side: "sell", shares: "1.5" }, [tr({})])).toMatch(/整數/);
    expect(checkTrade(X({ side: "sell", code: "台積電" }), P, [tr({})], T)).toMatchObject({ ok: false, suggest: { code: "2330" } });
  });
  it("補登的成交插到正確日期；同一天排後面；持股計算正確", () => {
    const old = [tr({ id: "a", date: "20261218" }), tr({ id: "b", date: "20261222", side: "sell", shares: 5 })];
    const r = insertTrades(old, [tr({ id: "c", date: "20261221", price: 1200 }), tr({ id: "d", date: "20261222" })]);
    expect(r.map((t) => t.id)).toEqual(["a", "c", "b", "d"]);
    expect(positions(r)[0].shares).toBe(25);
  });
});
