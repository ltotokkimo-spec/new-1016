import { describe, expect, it } from "vitest";
import { emptyEtf, valuate, type AiEtf, type EtfTrade } from "../src/engine/aiEtf";
import { asOfDay, closeFor, fixBench } from "../src/engine/benchFix";

const C = new Map([["20261217", 100], ["20261218", 90], ["20261221", 99], ["20261222", 110]]);
const T = (date: string, benchPrice: number, x: Partial<EtfTrade> = {}): EtfTrade => ({ id: `${Date.UTC(2026, 11, +date.slice(6))}-0-9999`, date, code: "9999", name: "測試", side: "buy", shares: 1000, price: 50, benchPrice, ...x });

describe("0050 對照價校正", () => {
  it("開盤後記的成交用到前一天的 0050 收盤：改成成交當天收盤，對照報酬跟著改", () => {
    const etf: AiEtf = { ...emptyEtf(100_000), trades: [T("20261221", 90)], nav: [{ date: "20261221", nav: 99_929, bench: 104_929 }, { date: "20261222", nav: 100_929, bench: 111_040 }] };
    const r = fixBench(etf, C);
    expect(r.trades[0].benchPrice).toBe(99);
    expect(r.nav[0].bench).toBe(99_929); // 當天收盤買、當天收盤算：只差手續費
    expect(r.nav[1].bench).toBe(Math.round(99_928.75 - 50_000 + (50_000 / 99) * 110));
    expect(r.nav.map((x) => x.nav)).toEqual([99_929, 100_929]); // 自己的淨值不動
    expect(valuate(r, (c) => (c === "0050" ? 110 : 51)).bench).toBeCloseTo(r.nav[1].bench, 0);
    expect(fixBench(r, C)).toBe(r); // 重跑不變
  });
  it("休市日用前一個交易日；當天收盤還沒出來、或那個月沒下載到就不動", () => {
    expect(closeFor(C, "20261219")).toBe(90);
    expect(closeFor(C, "20261223")).toBeUndefined();
    expect(closeFor(new Map([["20261130", 95], ["20270104", 96]]), "20261202")).toBeUndefined();
    const etf: AiEtf = { ...emptyEtf(100_000), trades: [T("20261223", 88)], nav: [] };
    expect(fixBench(etf, C)).toBe(etf);
  });
  it("前一天的淨值混進隔天的成交：那天沒有持股就還原成現金", () => {
    const etf: AiEtf = { ...emptyEtf(100_000), trades: [T("20261221", 90)], nav: [{ date: "20261218", nav: 95_000, bench: 99_929 }] };
    expect(fixBench(etf, C).nav[0]).toEqual({ date: "20261218", nav: 100_000, bench: 100_000 });
    expect(asOfDay(etf, "20261218").trades).toEqual([]);
    expect(asOfDay(etf, "20261221").trades).toHaveLength(1);
  });
  it("存提款：前一刻的對照淨值只補換價的差額；存入當天不會變成大漲大跌", () => {
    const at = Date.UTC(2026, 11, 22);
    const etf: AiEtf = { ...emptyEtf(100_000), trades: [T("20261221", 90)], flows: [{ id: `f${at}`, date: "20261222", amount: 50_000, navBefore: 101_000, benchBefore: 111_040 }], nav: [{ date: "20261221", nav: 99_929, bench: 104_929 }, { date: "20261222", nav: 151_000, bench: 161_040 }] };
    const r = fixBench(etf, C);
    expect(r.flows![0].benchBefore! + 50_000).toBeCloseTo(r.nav[1].bench, -1);
    expect(r.flows![0].navBefore).toBe(101_000);
    expect(fixBench(r, C)).toBe(r);
  });
  it("沒有對照價（NaN／null）的舊成交也補上", () => {
    const etf: AiEtf = { ...emptyEtf(100_000), trades: [T("20261221", NaN)], nav: [] };
    expect(fixBench(etf, C).trades[0].benchPrice).toBe(99);
  });
});
