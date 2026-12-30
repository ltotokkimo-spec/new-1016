import { describe, expect, it } from "vitest";
import { nameLookup, ocrFailReason, parseOcrHoldings, type OcrLine } from "../src/engine/ocrHoldings";
import { prepareRows, rowIssues, rowKeep } from "../src/engine/importRows";
import type { CodeBook } from "../src/engine/codeCheck";

// 12/30 使用者：元大「庫存」截圖整張認不出來。版面照元大深色畫面，股票、數字都是虛構的
const L = (text: string, x: number, y: number, w: number, h = 34): OcrLine => ({ text, x, y, w, h });
const top = [L("含息", 340, 280, 60, 30), L("不含息", 422, 280, 90, 30), L("股票市值", 330, 365, 150), L("123,456", 712, 365, 135), L("總成本", 357, 430, 113), L("120,000", 712, 430, 135), L("報酬", 357, 495, 70), L("+2.88%", 720, 495, 127)];
const head = [L("名稱", 45, 722, 80, 40), L("市價", 350, 705, 60, 30), L("均價", 350, 748, 60, 30), L("股數", 540, 705, 60, 30), L("可下單數", 485, 748, 115, 30), L("損益", 735, 722, 80, 40)];
const body = [
  // 「息」小標籤、名稱換兩行、今天剛買（可下單數 0）
  L("息", 18, 797, 20, 20), L("測試高股息台", 45, 793, 155, 26), L("灣", 45, 830, 30, 26), L("21.30", 330, 805, 78), L("3,000", 500, 805, 100), L("450", 750, 805, 65),
  L("現股", 45, 880, 78, 40), L("21.15", 330, 880, 78), L("0", 580, 880, 20), L("0.71%", 710, 880, 105),
  // 沒有均價
  L("測試台灣50正", 45, 945, 160, 26), L("2", 45, 980, 12, 26), L("25.10", 305, 955, 103), L("1,000", 500, 955, 100), L("--", 783, 955, 33),
  L("現股", 45, 1030, 78, 40), L("--", 375, 1030, 33), L("1,000", 500, 1030, 100), L("--", 783, 1030, 33),
  L("台積電", 45, 1105, 78, 40), L("1000.00", 285, 1105, 123), L("40", 558, 1105, 42), L("2,000", 737, 1105, 79),
  L("現股", 45, 1180, 78, 40), L("950.00", 285, 1180, 123), L("15", 558, 1180, 42), L("5.26%", 697, 1180, 119),
  L("鴻海", 45, 1255, 78, 40), L("200.00", 285, 1255, 123), L("50", 558, 1255, 42), L("-500", 737, 1255, 79),
  L("現股", 45, 1330, 78, 40), L("210.00", 285, 1330, 123), L("50", 558, 1330, 42), L("-4.76%", 697, 1330, 119),
];
const nav = [L("首頁", 40, 1800, 70), L("自選", 240, 1800, 70), L("帳務", 640, 1800, 70)];
const look = nameLookup([{ code: "00999A", name: "測試高股息台灣" }, { code: "00998L", name: "測試台灣50正2" }, { code: "2330", name: "台積電" }, { code: "2317", name: "鴻海" }]);
const want = ["00999A|3000|21.15|", "00998L|1000|0|cost", "2330|40|950|", "2317|50|210|"];
const run = (ls: OcrLine[]) => parseOcrHoldings(ls, look, true).map((h) => `${h.code}|${h.shares}|${h.cost}|${h.miss ?? ""}`);
const no = (ls: OcrLine[], ...t: string[]) => ls.filter((l) => !t.includes(l.text));

describe("元大庫存（12/30）：表頭讀壞也認得出來", () => {
  const cases: [string, OcrLine[]][] = [
    ["正常：「息」標籤不算名稱、可下單數 0 不影響股數、「--」標示缺均價", [...top, ...head, ...body, ...nav]],
    ["表頭上方另有含「均價」的字", [L("含息均價", 600, 640, 110, 28), ...top, ...head, ...body, ...nav]],
    ["「均價」沒讀到", [...top, ...no(head, "均價"), ...body, ...nav]],
    ["「股數」沒讀到", [...top, ...no(head, "股數"), ...body, ...nav]],
    ["表頭全沒讀到", [...top, ...body, ...nav]],
    ["「市價均價」被讀成一行：不會把市價當均價", [...top, ...no(head, "市價", "均價"), L("市價均價", 350, 705, 60, 70), ...body, ...nav]],
    ["「息」和名稱黏在一起", [...top, ...head, ...body.filter((l) => l.text !== "息").map((l) => (l.text === "測試高股息台" ? { ...l, text: "息測試高股息台", x: 18, w: 182 } : l)), ...nav]],
    ["「息」被讀成別的字", [...top, ...body.map((l) => (l.text === "息" ? { ...l, text: "思" } : l)), ...nav]],
    ["「息」在兩行名稱中間的高度", [...top, ...body.map((l) => (l.text === "息" ? { ...l, y: 812 } : l)), ...nav]],
    ["其中一檔的「現股」沒讀到", [...top, ...body.filter((l) => !(l.text === "現股" && l.y === 1180)), ...nav]],
    ["「--」整格都沒讀到", [...top, ...no(body, "--"), ...nav]],
  ];
  for (const [n, ls] of cases) it(n, () => expect(run(ls)).toEqual(want));
  it("英文股名（〇〇-KY）中間多讀到空格：不會整張被當成美股", () => {
    const ls = [...top, ...head, ...body.map((l) => (l.text === "鴻海" ? { ...l, text: "ABC -KY", w: 120 } : l)), ...nav];
    const lk = (n: string) => (n === "ABC-KY" ? "9999" : look(n));
    expect(parseOcrHoldings(ls, lk, true).map((h) => `${h.code}|${h.market}|${h.shares}|${h.cost}`)).toEqual(["00999A|TW|3000|21.15", "00998L|TW|1000|0", "2330|TW|40|950", "9999|TW|50|210"]);
  });
  it("單獨一檔讀不到股數：只有那一檔標示要補，其他照常", () => {
    expect(run([...top, ...body.filter((l) => !(l.text === "40" && l.y === 1105)), ...nav])).toEqual([want[0], want[1], "2330|0|0|shares", want[3]]);
  });
  it("名稱對不到代號：仍列出來讓使用者補代號", () => {
    expect(run([...top, ...body.map((l) => (l.text === "鴻海" ? { ...l, text: "嗚每" } : l)), ...nav])).toEqual([...want.slice(0, 3), "|50|210|"]);
  });
  it("名稱換行剩下的「息」不會被當成小標籤", () => {
    const r = parseOcrHoldings([...top, ...head, ...body.map((l) => (l.text === "測試高股息台" ? { ...l, text: "測試長名稱高股" } : l.text === "灣" ? { ...l, text: "息" } : l)).filter((l) => !(l.text === "息" && l.x === 18))], look, true);
    expect(r[0].name).toBe("測試長名稱高股息");
  });
});

describe("失敗時說明原因", () => {
  it("分得出沒文字、少均價、少股數、只有表頭", () => {
    const pad = ["甲", "乙", "丙", "丁", "戊"].map((t, i) => L(t, 10, i * 50, 20));
    expect(ocrFailReason([L("abc", 1, 1, 10)])).toMatch(/幾乎沒有讀到文字/);
    expect(ocrFailReason(pad)).toMatch(/「均價」和「股數」/);
    expect(ocrFailReason([...pad, L("股數", 1, 400, 60)])).toMatch(/沒有讀到「均價」/);
    expect(ocrFailReason([...pad, L("均價", 1, 400, 60)])).toMatch(/沒有讀到「股數」/);
    expect(ocrFailReason([...pad, ...head])).toMatch(/有讀到欄位名稱/);
  });
});

describe("股數沒變、只有均價不同（可能選到「含息」）", () => {
  const book = { names: { "2330": "台積電" }, codes: { 台積電: "2330" }, ready: true } as unknown as CodeBook;
  const R = (shares: number, cost: number) => [{ code: "2330", name: "台積電", market: "TW" as const, shares, cost }];
  const M = (shares: number, cost: number, costUnknown = false) => [{ code: "2330", name: "台積電", shares, cost, costUnknown }];
  it("先保留 App 的均價，並留下截圖的均價供改用", () => expect(prepareRows(R(10, 940), M(10, 950), book)[0]).toMatchObject({ costText: "950", avgShot: "940", avgMine: "950" }));
  it("股數有變、均價一樣（或只差進位）、原本成本未知：照截圖，不提醒", () => {
    for (const p of [prepareRows(R(12, 940), M(10, 950), book)[0], prepareRows(R(10, 950.4), M(10, 950), book)[0], prepareRows(R(10, 940), M(10, 950, true), book)[0], prepareRows(R(10, 940), [], book)[0]]) { expect(p.avgShot).toBeUndefined(); expect(p.costText).not.toBe(""); }
    expect(prepareRows(R(12, 940), M(10, 950), book)[0].costText).toBe("940");
  });
  it("這種提醒不算有疑問：仍預設勾選（存下去均價不變）", () => {
    const p = prepareRows(R(10, 940), M(10, 950), book);
    const iss = rowIssues(p, 0, M(10, 950), book).filter((x) => x.kind !== "code");
    expect(iss).toEqual([]); expect(rowKeep(p[0], iss)).toBe(true);
  });
});

describe("模擬器 ML Kit 實際讀到的名稱：「息」標籤外框被讀成符號或數字（12/30）", () => {
  const lk = nameLookup([{ code: "00981A", name: "主動統一台股增長" }, { code: "00980A", name: "主動野村臺灣優選" }, { code: "0050", name: "元大台灣50" }]);
  const page = (a: string, b: string): OcrLine[] => [
    L(a, 56, 975, 188, 32), L(b, 55, 1017, 62, 32), L("24.02", 384, 993, 111, 40), L("3,000", 620, 993, 115, 40), L("-3,240", 868, 993, 130, 40),
    L("現股", 55, 1080, 89, 44), L("25.10", 384, 1085, 112, 40), L("3,000", 620, 1085, 115, 40), L("-4.30%", 852, 1085, 146, 40),
    L("|元大台灣50", 30, 1350, 274, 48), L("61.00", 383, 1363, 112, 40), L("15", 686, 1363, 50, 40), L("915", 922, 1363, 76, 40),
    L("现股", 53, 1447, 89, 44), L("--", 470, 1455, 28, 10), L("15", 686, 1455, 50, 40), L("--", 970, 1455, 28, 10),
  ];
  for (const [a, b] of [["|主動統一台股", "-増長"], ["1主動統一台股", "-増長"], ["|主動統一台股", "增長"]]) it(`${a}／${b}`, () => {
    expect(parseOcrHoldings(page(a, b), lk, true).map((h) => `${h.code}|${h.shares}|${h.cost}`)).toEqual(["00981A|3000|25.1", "0050|15|0"]);
  });
});
