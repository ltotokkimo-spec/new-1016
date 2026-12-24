import dash from "./ocrDash.json";
import { describe, expect, it } from "vitest";
import { likelySame, resolveCode, type CodeBook } from "../src/engine/codeCheck";
import { onShot, prepareRows, rowBlock, rowIssues, rowKeep, type ImportIn } from "../src/engine/importRows";
import { nameLookup, parseOcrHoldings, soldByOmission, type OcrLine } from "../src/engine/ocrHoldings";

// 股數與均價都是虛構的
const names = { "0050": "元大台灣50", "006208": "富邦台50", "00406A": "主動中信台灣收益", "00981A": "主動統一台股增長", "2330": "台積電", "2317": "鴻海", "1101": "台泥", "0056": "元大高股息", "2603": "長榮" };
const book: CodeBook = { ready: true, names };
const R = (code: string, name: string, shares = 100, cost = 50, market: "TW" | "US" = "TW"): ImportIn => ({ code, name, market, shares, cost });
const M = (code: string, shares: number, cost: number) => ({ id: code, code, name: (names as any)[code] ?? code, shares, cost });
const view = (rows: ImportIn[], mine: ReturnType<typeof M>[] = [], b = book) => { const p = prepareRows(rows, mine, b); const iss = p.map((_, i) => rowIssues(p, i, mine, b)); return p.map((r, i) => ({ code: r.code, fixed: r.fixedFrom, kinds: iss[i].map((x) => x.kind), keep: rowKeep(r, iss[i]), block: rowBlock(r, iss[i]) })); };

describe("代號檢查與校正", () => {
  it("少了字尾英文、名稱前面黏數字：唯一對得到才校正，並保留原本讀到的", () => {
    expect(resolveCode("00406", "6台灣收益", book)).toEqual({ status: "fixed", code: "00406A", name: "主動中信台灣收益", was: "6台灣收益 00406" });
    expect(resolveCode("005089", "89元大台灣50", book)).toMatchObject({ status: "fixed", code: "0050" });
  });
  it("不只一檔符合、或沒有把握時不猜", () => {
    const two: CodeBook = { ready: true, names: { ...names, "00406B": "測試台灣收益" } };
    expect(resolveCode("00406", "6台灣收益", two).status).toBe("unknown");
    expect(resolveCode("9988", "台灣", book).status).toBe("unknown");
    expect(resolveCode("9988", "", book).status).toBe("unknown");
  });
  it("正常代號照舊；代號和名稱是不同兩檔要標出來；清單沒下載完不說查無此代號；美股不檢查", () => {
    expect(resolveCode("2330", "台積電", book).status).toBe("ok");
    expect(resolveCode("2330", "台積", book).status).toBe("ok");
    expect(resolveCode("2330", "鴻海", book).status).toBe("mismatch");
    expect(resolveCode("9988", "某某", { ready: false, names: {} }).status).toBe("unready");
    expect(resolveCode("AAPL", "蘋果", book).status).toBe("ok");
  });
  it("股數與均價都相同但代號不同 → 可能是同一檔；自己本來就有的不算", () => {
    expect(likelySame({ code: "1101", shares: 7, cost: 33.3 }, [M("2317", 7, 33.3)])?.code).toBe("2317");
    expect(likelySame({ code: "2317", shares: 7, cost: 33.3 }, [M("2317", 7, 33.3)])).toBeUndefined();
    expect(likelySame({ code: "1101", shares: 8, cost: 33.3 }, [M("2317", 7, 33.3)])).toBeUndefined();
  });
});

describe("匯入確認清單", () => {
  it("正常截圖：全部預設勾選、沒有提示", () => expect(view([R("2330", "台積電"), R("2317", "鴻海")])).toEqual([{ code: "2330", fixed: undefined, kinds: [], keep: true, block: undefined }, { code: "2317", fixed: undefined, kinds: [], keep: true, block: undefined }]));
  it("查無此代號：不勾選、不能存；使用者確認後可以存", () => {
    expect(view([R("9988", "某某")])[0]).toMatchObject({ kinds: ["code"], keep: false, block: "查無此代號" });
    const p = [{ ...prepareRows([R("9988", "某某")], [], book)[0], force: true, pick: true }];
    expect(rowBlock(p[0], rowIssues(p, 0, [], book))).toBeUndefined();
    const e = [{ ...p[0], code: "" }];
    expect(rowBlock(e[0], rowIssues(e, 0, [], book))).toMatch(/沒有讀到代號/);
  });
  it("校正後和另一列同代號：後面那列不勾選也不能存", () => expect(view([R("00406A", "主動中信台灣收益"), R("00406", "6台灣收益")])[1]).toMatchObject({ code: "00406A", kinds: ["dup"], keep: false, block: "和上面某一檔代號重複" }));
  it("可能是同一檔：預設不新增，使用者勾選就能存", () => expect(view([R("1101", "台泥", 7, 33.3)], [M("2317", 7, 33.3)])[0]).toMatchObject({ kinds: ["same"], keep: false, block: undefined }));
  it("沒有均價：要補起算價；原本就有這檔就帶原本的均價", () => {
    expect(view([R("2330", "台積電", 10, 0)])[0]).toMatchObject({ kinds: ["cost"], keep: false });
    expect(prepareRows([R("2330", "台積電", 10, 0)], [], book)[0]).toMatchObject({ costText: "", costUnknown: true });
    expect(prepareRows([R("2330", "台積電", 10, 0)], [M("2330", 5, 900)], book)[0]).toMatchObject({ costText: "900", costUnknown: false });
  });
  it("有疑問的列、可能同一檔的那一檔，都不會被當成截圖上沒有", () => {
    const mine = [M("2317", 7, 33.3), M("1101", 1, 1), M("0050", 9, 9)];
    const p = prepareRows([R("9988", "某某", 7, 33.3), R("1101", "台泥", 0, 0)], mine, book);
    expect(soldByOmission(mine, onShot(p, mine), () => undefined).map((x) => x.code)).toEqual(["0050"]);
  });
});

describe("截圖辨識：黏字與沒有均價", () => {
  const L = (text: string, x: number, y: number, w: number, h = 34): OcrLine => ({ text, x, y, w, h });
  const head = [L("庫存股", 40, 577, 75, 30), L("股價", 222, 560, 50, 28), L("漲跌幅", 200, 597, 72, 28), L("成交均價", 343, 560, 100, 28), L("持有股數", 343, 597, 100, 28), L("市值", 537, 560, 50, 28), L("總成本", 513, 597, 73, 28)];
  const row = (y: number, code: string, n1: string, n2: string, cost: string, shares: string) => [L(code, 47, y, 105, 30), L(n1, 48, y + 40, 130, 38), L(n2, 48, y + 85, 130, 38), L("21.30", 244, y + 33, 62, 30), L("1.10%", 240, y + 69, 66, 24), L(cost, 404, y + 33, 62, 30), L(shares, 394, y + 69, 72, 24), L("99,999", 530, y + 27, 113, 30), L("88,888", 530, y + 65, 113, 30)];
  const lk = nameLookup(Object.entries(names).map(([code, name]) => ({ code, name })));
  it("名稱前面多讀到數字，不會黏進代號", () => {
    const r = parseOcrHoldings([...head, ...row(655, "0050", "89元大台灣", "50", "20.50", "40"), ...row(903, "00406A", "6台灣收", "益", "10.10", "30"), ...row(1150, "2330", "台積電", "現股", "900", "3")], lk, true);
    expect(r.map((h) => [h.code, h.shares, h.cost])).toEqual([["0050", 40, 20.5], ["00406A", 30, 10.1], ["2330", 3, 900]]);
  });
  it("均價是「--」：列出來、均價留空、股數不會跑到均價；一般呼叫（實單對帳）不列", () => {
    const ls = [...head, ...row(655, "0050", "元大台灣", "50", "--", "40"), ...row(903, "2330", "台積電", "現股", "900", "3")];
    expect(parseOcrHoldings(ls, lk, true).map((h) => [h.code, h.shares, h.cost, h.miss])).toEqual([["0050", 40, 0, "cost"], ["2330", 3, 900, undefined]]);
    expect(parseOcrHoldings(ls, lk).map((h) => h.code)).toEqual(["2330"]);
    // 「--」整格沒讀到：股數一樣要在股數、均價留空
    expect(parseOcrHoldings(ls.filter((l) => l.text !== "--"), lk, true).map((h) => [h.code, h.shares, h.cost, h.miss])).toEqual([["0050", 40, 0, "cost"], ["2330", 3, 900, undefined]]);
  });
  it("模擬器 ML Kit 實際讀到的（元大深色）：0050 的名稱讀成 LAA50、均價「--」沒讀到，也要列出來讓使用者補", () => {
    const t = (dash as string[]).map((r) => { const [text, p] = r.split("@"); const [x, y, w] = p.split(",").map(Number); return L(text, x, y, w, 40); });
    expect(parseOcrHoldings(t, lk, true).map((h) => [h.code, h.shares, h.cost])).toEqual([["00981A", 3000, 25.1], ["0056", 5000, 36.2], ["", 15, 0], ["1101", 2000, 25.5], ["2603", 1000, 210]]);
    expect(parseOcrHoldings(t, lk)).toHaveLength(4);
  });
  it("元大版面（均價在下層）是「--」也列得出來", () => {
    const y = (y0: number, name: string, px: string, cost: string, sh: string) => [L(name, 45, y0, 78, 40), L(px, 285, y0, 123), L(sh, 558, y0, 42), L("20", 750, y0, 65), L("現股", 45, y0 + 75, 78, 40), L(cost, 285, y0 + 75, 123), L(sh, 558, y0 + 75, 42), L("--", 710, y0 + 75, 105)];
    const ls = [L("名稱", 45, 722, 80, 40), L("市價", 350, 705, 60, 30), L("均價", 350, 748, 60, 30), L("股數", 540, 705, 60, 30), L("可下單數", 485, 748, 115, 30), L("損益", 735, 722, 80, 40), ...y(805, "台積電", "1000", "--", "15"), ...y(955, "鴻海", "200", "210", "5")];
    expect(parseOcrHoldings(ls, lk, true).map((h) => [h.code, h.shares, h.cost])).toEqual([["2330", 15, 0], ["2317", 5, 210]]);
  });
});
