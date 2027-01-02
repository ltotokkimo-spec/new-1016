import { describe, expect, it } from "vitest";
import { pickCandidates, positions, valuate, type AiEtf, type EtfTrade } from "../src/engine/aiEtf";
import { autoPreview, needSig, parseSig, realNext, runAutoBook, type AutoSig } from "../src/engine/autoBook";
import { buildCandFile } from "../src/engine/candFile";
import { heldBrokers } from "../src/engine/score";
import { isDefensive } from "../src/engine/defensive";

const D = ["20261231", "20270104", "20270105", "20270106", "20270107", "20270108"];
const codes = ["0050", "1111", "2222", "3333", "4444"];
const mk = (px: number[][], o: Partial<AutoSig> = {}): AutoSig => ({ version: 1, asOf: D[px.length - 1], generatedAt: 0, dates: D.slice(0, px.length), codes, names: codes.map((c) => `股${c}`), px, sectors: {}, dual: {}, turn: {}, real: {}, realEvery: 5, ...o });
const T = (code: string, shares: number, price: number, date = "20261230"): EtfTrade => ({ id: `1780000000000-0-${code}`, date, code, name: `股${code}`, side: "buy", shares, price, benchPrice: 50 });
const book = (trades: EtfTrade[], o: Partial<AiEtf> = {}): AiEtf => ({ budget: 100_000, trades, nav: [], auto: { on: true, since: "20270104", done: "20261231" }, ...o });
const sh = (e: AiEtf) => Object.fromEntries(positions(e.trades).filter((p) => p.shares > 0).map((p) => [p.code, p.shares]));

describe("三本實單自動買賣", () => {
  it("我的實單：判斷日的下一個交易日用收盤價換股，其他日子不動；0050 對照價用當天收盤", () => {
    const s = mk([[50, 100, 100, 100, 100], [51, 110, 100, 200, 100], [52, 110, 90.5, 210, 100]], { real: { "20261231": { "2222": 0.48, "3333": 0.48 } } });
    const r = runAutoBook("real", book([T("1111", 500, 100)]), s);
    const add = r.trades.filter((t) => t.auto);
    expect(add.map((t) => [t.date, t.side, t.code, t.price, t.benchPrice])).toEqual([["20270104", "sell", "1111", 110, 51], ["20270104", "buy", "2222", 100, 51], ["20270104", "buy", "3333", 200, 51]]);
    expect(add[0].auto).toContain("候選前 8 名");
    expect(r.auto!.done).toBe("20270105");
    expect(r.nav.map((x) => x.date)).toEqual(["20270104", "20270105"]);
    expect(valuate(r, (c) => s.px[2][codes.indexOf(c)]).cash).toBeGreaterThanOrEqual(0);
  });
  it("重跑、分次補算都和一次補算相同，不會重複成交", () => {
    const px = [[50, 100, 100, 100, 100], [51, 110, 100, 200, 100], [52, 85, 80, 210, 100], [52, 85, 79, 210, 100]];
    const real = { "20261231": { "2222": 0.48, "3333": 0.48 } };
    const all = runAutoBook("real", book([T("1111", 500, 100)]), mk(px, { real }));
    let step = book([T("1111", 500, 100)]);
    for (let n = 2; n <= 4; n++) step = runAutoBook("real", step, mk(px.slice(0, n), { real }));
    expect(step).toEqual(all);
    expect(runAutoBook("real", all, mk(px, { real }))).toBe(all);
  });
  it("收盤跌破停損，隔天收盤賣出；到下次判斷前不買回", () => {
    const s = mk([[50, 100, 100, 100, 100], [51, 89, 100, 100, 100], [52, 95, 100, 100, 100], [52, 96, 100, 100, 100]], { dual: { "20261231": { t: { "1111": 0.5, "2222": 0.5 } } } });
    const r = runAutoBook("dual", book([T("1111", 500, 100), T("2222", 490, 100)]), s);
    expect(r.trades.filter((t) => t.code === "1111" && t.side === "sell").map((t) => [t.date, t.price, t.shares])).toEqual([["20270105", 95, 529]]);
    expect(sh(r)["1111"]).toBeUndefined();
    expect(r.trades.find((t) => t.code === "1111" && t.side === "sell")!.auto).toMatch(/^1\/4 收盤跌破停損價 89/);
  });
  it("移動停損只用收盤價往上拉，賣掉後清掉；停牌那天不成交、用前一個收盤估值", () => {
    const s = mk([[50, 100, 100, 100, 100], [51, 150, 100, 100, 100], [52, 130, 100, 100, 100], [52, 0, 100, 100, 100], [53, 120, 100, 100, 100]]);
    const a = runAutoBook("real", book([T("1111", 500, 100)]), mk(s.px.slice(0, 2)));
    expect(a.stops!["1111"]).toBe(132);
    const b = runAutoBook("real", a, mk(s.px.slice(0, 4)));
    expect(sh(b)).toEqual({ "1111": 500 });
    expect(b.nav.at(-1)!.nav).toBe(Math.round(100_000 - 50_000 * 1.001425 + 500 * 130));
    const c = runAutoBook("real", b, s);
    expect(c.trades.at(-1)).toMatchObject({ date: "20270107", side: "sell", price: 120 });
    expect(c.stops?.["1111"]).toBeUndefined();
  });
  it("剛轉強：買新訊號、補到目標分 3 天；營收缺漏時不買新的；同產業補位最多 3 檔", () => {
    const px = Array.from({ length: 5 }, () => [50, 100, 100, 100, 100]);
    const turn = { "20261231": { buy: ["2222"], fill: [["3333", "甲"]] as [string, string][] } };
    const e = book([T("1111", 30, 100)]);
    const r = runAutoBook("turn", e, mk(px, { turn }));
    const buys = (c: string) => r.trades.filter((t) => t.auto && t.code === c).map((t) => [t.date, t.shares]);
    expect(buys("2222")[0]).toEqual(["20270104", 89]);
    expect(buys("3333")[0][0]).toBe("20270104");
    expect(buys("1111").map((x) => x[0])).toEqual(["20270104", "20270105", "20270106"]);
    expect(sh(r)["1111"]).toBeGreaterThanOrEqual(85);
    const halt = runAutoBook("turn", e, mk(px, { turn, revMissing: true }));
    expect(Object.keys(sh(halt))).toEqual(["1111"]);
    const full = runAutoBook("turn", book(["1111", "2222", "4444"].map((c) => T(c, 90, 100))), mk(px, { turn: { "20261231": { buy: [], fill: [["3333", "甲"]] } }, sectors: { "1111": "甲", "2222": "甲", "4444": "甲" } }));
    expect(sh(full)["3333"]).toBeUndefined();
  });
  it("手動的帳、開始日以前、0050 沒收盤價：都不動", () => {
    const s = mk([[50, 100, 100, 100, 100], [0, 110, 100, 200, 100]], { real: { "20261231": { "2222": 0.96 } } });
    const e = book([T("1111", 500, 100)]);
    s.px[0][0] = 0;
    expect(runAutoBook("real", e, s)).toBe(e);
    s.px[0][0] = 50; s.px[1][0] = 51;
    const off = { ...e, auto: { ...e.auto!, on: false } }, later = { ...e, auto: { ...e.auto!, since: "20270105" } };
    expect(runAutoBook("real", off, s)).toBe(off);
    expect(runAutoBook("real", later, s)).toBe(later);
  });
  it("預告下一個交易日；換股倒數；格式檢查", () => {
    const s = mk([[50, 100, 100, 100, 100]], { real: { "20261231": { "2222": 0.96 } } });
    expect(autoPreview("real", book([T("1111", 500, 100)]), s, "20270104").map((o) => o.side + o.code)).toEqual(["sell1111", "buy2222"]);
    expect(realNext(s)).toBe(5);
    expect(needSig(s, "20261231")).toBe(false);
    expect(needSig(s, "20270104")).toBe(true);
    expect(() => parseSig({ ...s, px: [[1]] })).toThrow();
  });
});
describe("候選股避開防禦股", () => {
  it("金融、電信、食品等排除；鋼鐵和網通設備保留", () => {
    const x = (code: string, sector: string) => ({ code, sector });
    expect([x("2881", "金融保險"), x("2412", "通信網路"), x("3045", "通信網路"), x("4904", "通信網路"), x("1216", "食品"), x("2912", "貿易百貨")].every(isDefensive)).toBe(true);
    expect([x("2002", "鋼鐵"), x("5388", "通信網路"), x("2603", "航運")].some(isDefensive)).toBe(false);
  });
  it("防禦股是最後備用：「買入」加「觀望」還不到 6 檔才補最強的、最多 3 檔，放最後；觀望的防禦股不補", () => {
    const r = (code: string, sector: string, score = 80, rating = "買入") => ({ code, name: code, sector, close: 10, score, rating, value: 1e9, reasons: [] }) as any;
    const def = [r("2881", "金融保險", 99), r("2882", "金融保險", 98), r("2412", "通信網路", 97), r("1216", "食品", 96), r("2891", "金融保險", 95, "觀望")];
    const main = (n: number) => Array.from({ length: n }, (_, i) => r(String(3001 + i), `業${i}`));
    const codes = (n: number) => buildCandFile([...def, ...main(n)], "20261231").list.map((z) => z.code);
    expect(codes(6)).toEqual(["3001", "3002", "3003", "3004", "3005", "3006"]);
    expect(codes(5)).toEqual(["3001", "3002", "3003", "3004", "3005", "2881"]);
    expect(codes(1)).toEqual(["3001", "2881", "2882", "2412"]);
    // 觀望夠補到 6 檔，就不用防禦股；觀望也不夠才補差額
    const watch = (n: number) => Array.from({ length: n }, (_, i) => r(String(4001 + i), `觀${i}`, 60, "觀望"));
    const pick = (b: number, w: number) => pickCandidates(buildCandFile([...def, ...main(b), ...watch(w)], "20261231").list as any[], new Set(), 12).map((z: any) => z.code);
    expect(pick(4, 3)).toEqual(["3001", "3002", "3003", "3004", "4001", "4002"]);
    expect(pick(3, 1).sort()).toEqual(["2881", "2882", "3001", "3002", "3003", "4001"]);
    // 同產業已有 3 檔一般候選股：電信不會擠掉它們
    expect(buildCandFile([def[2], ...["5388", "3596", "6285"].map((c) => r(c, "通信網路"))], "20261231").list.map((z) => z.code)).toEqual(["5388", "3596", "6285"]);
  });
});
describe("候選股「已持有」標籤", () => {
  it("兩家都有一起寫、沒寫券商算口袋、股數 0 不標", () => {
    const h = (code: string, shares: number, broker?: "pocket" | "yuanta") => ({ id: code, code, name: code, market: "TWSE" as const, shares, cost: 1, broker });
    expect([...heldBrokers([h("1", 5, "yuanta"), h("1", 5), h("2", 5, "yuanta"), h("3", 0, "pocket")])]).toEqual([["1", "口袋、元大"], ["2", "元大"]]);
  });
});
