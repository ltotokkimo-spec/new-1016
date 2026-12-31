import { describe, expect, it } from "vitest";
import { activeMoves, activeRank, sortMoves, byPct, addSnap, buildActiveData, buildActiveDays, mergeLive, parseMoneyDjHoldings, etfBreakdown, etfHoldings, pickDays, activeCoverage, isSoldOut, soldOutDate, expectedHoldingDate, liveNeeded, type ActiveHist } from "../src/lib/activeEtf";

// MoneyDJ「全部持股」頁的實際結構（10/27 從 GitHub Actions 探測取得，節錄）
const html = `<div>首頁 / ETF介紹 / 個別ETF-全部持股</div><h3>主動統一台股增長(00981A.TW)-全部持股</h3><div>資料日期：2026/10/22</div>
<table class="datalist" id="ctl00_ctl00_MainContent_MainContent_stable3"><thead><tr><th scope="col">個股名稱</th><th scope="col">投資比例(%)</th><th scope="col">持有股數 / 口數</th></tr></thead><tbody>
<tr class="even"><td class="col05"><a href='/etf/ea/ETZCW.djhtm?c=1&etfid=2330.TW&back=00981A.TW'>台積電(2330.TW)</a></td><td class="col06">11.34</td><td class="col07">12,671,000</td></tr>
<tr class="odd"><td class="col05"><a href='x'>國巨*(2327.TW)</a></td><td class="col06">4.47</td><td class="col07">23,519,000</td></tr>
<tr class="even"><td class="col05">台指期貨 2026/11(FITXN*1.TF)</td><td class="col06">2.36</td><td class="col07">679</td></tr>
<tr class="odd"><td class="col05"><a href='x'>貿聯-KY(3665.TW)</a></td><td class="col06">2.03</td><td class="col07">2,887,848</td></tr>
</tbody></table>`;

describe("主動式 ETF 持股解析", () => {
  it("解析代號、名稱、資料日與台股股數，期貨不算", () => {
    const p = parseMoneyDjHoldings(html)!;
    expect(p.code).toBe("00981A");
    expect(p.name).toBe("主動統一台股增長");
    expect(p.date).toBe("20261022");
    expect(p.shares).toEqual({ "2330": 12_671_000, "2327": 23_519_000, "3665": 2_887_848 });
  });
  it("頁面沒有資料日或代號就回傳 undefined", () => {
    expect(parseMoneyDjHoldings("<html>查無資料</html>")).toBeUndefined();
  });
});

describe("主動式 ETF 個股買賣超", () => {
  let h: ActiveHist = { version: 1, etfs: {} };
  h = addSnap(h, "A1", "甲", { date: "20261021", shares: { "2330": 1000, "2454": 5000 } });
  h = addSnap(h, "A1", "甲", { date: "20261022", shares: { "2330": 3000, "3037": 2000 } }); // 2330 +2000、2454 全賣 -5000、3037 新買 +2000
  h = addSnap(h, "A2", "乙", { date: "20261022", shares: { "2330": 9000 } }); // 只有一份，不能比對
  h = addSnap(h, "A2", "乙", { date: "20261027", shares: { "2330": 8000 } }); // 10/27 -1000
  it("同一天重抓會覆蓋，不重複", () => {
    const h2 = addSnap(h, "A1", "甲", { date: "20261022", shares: { "2330": 3000, "3037": 2000 } });
    expect(h2.etfs.A1.snaps).toHaveLength(2);
  });
  it("相鄰兩份持股相減，算在後一份的日期；新買、全部賣出都算", () => {
    const days = buildActiveDays(h);
    expect(days.map((d) => d.date)).toEqual(["20261027", "20261022"]);
    const d22 = days[1];
    expect(d22.flows["2330"]).toEqual({ s: 2000, b: [["A1", 2000]] });
    expect(d22.flows["2454"].s).toBe(-5000);
    expect(d22.flows["3037"].s).toBe(2000);
    expect(d22.prev).toEqual({ A1: "20261021" });
    expect(days[0].flows["2330"]).toEqual({ s: -1000, b: [["A2", -1000]] });
  });
  it("排名：近 N 天合計、依金額，列出是哪幾檔 ETF 買的", () => {
    const data = buildActiveData(h, "t");
    expect(data.etfs.map((e) => [e.code, e.date, e.n])).toEqual([["A1", "20261022", 2], ["A2", "20261027", 1]]);
    const px: Record<string, number> = { "2330": 1000, "2454": 1500, "3037": 200 };
    const look = (c: string) => (px[c] ? { code: c, close: px[c] } : undefined);
    const r1 = activeRank(data, 1, look);
    expect(r1.used.map((d) => d.date)).toEqual(["20261027"]);
    expect(r1.sell.map((x) => [x.item.code, x.amount])).toEqual([["2330", -1_000_000]]);
    const r5 = activeRank(data, 5, look);
    expect(r5.buy.map((x) => [x.item.code, x.shares, x.amount])).toEqual([["3037", 2000, 400_000], ["2330", 1000, 1_000_000]].sort((a, b) => (b[2] as number) - (a[2] as number)));
    expect(r5.buy.find((x) => x.item.code === "2330")!.buyers).toEqual([["A1", 2000], ["A2", -1000]]);
    expect(r5.sell.map((x) => x.item.code)).toEqual(["2454"]);
    expect(activeRank(undefined, 1, look).buy).toEqual([]);
  });
  it("加碼幅度：期間開始前的持股、增減百分比；新建倉為無限大、清倉為 −100%", () => {
    const data = buildActiveData(h, "t");
    const px: Record<string, number> = { "2330": 1000, "2454": 1500, "3037": 200 };
    const r5 = activeRank(data, 5, (c: string) => (px[c] ? { code: c, close: px[c] } : undefined));
    const g = (c: string) => [...r5.buy, ...r5.sell].find((x) => x.item.code === c)!;
    expect([g("2330").before, g("2330").pct]).toEqual([10000, 0.1]); // 甲 1000＋乙 9000 → 合計 +1000
    expect(g("3037").pct).toBe(Infinity);
    expect([g("2454").before, g("2454").pct]).toEqual([5000, -1]);
  });
  it("依幅度排序：新建倉最前、其餘幅度大到小；金額低於 1,000 萬的不列", () => {
    const rows = [{ k: "a", pct: 0.05, amount: 5e8 }, { k: "b", pct: 0.8, amount: 2e7 }, { k: "c", pct: Infinity, amount: 3e7 }, { k: "d", pct: 2, amount: 5e6 }];
    expect(byPct(rows, 1).map((x) => x.k)).toEqual(["c", "b", "a"]);
    expect(byPct([{ k: "x", pct: -0.2, amount: -2e7 }, { k: "y", pct: -1, amount: -1.5e7 }], -1).map((x) => x.k)).toEqual(["y", "x"]);
  });
});

describe("App 自己補抓最新持股", () => {
  let h: ActiveHist = { version: 1, etfs: {} };
  h = addSnap(h, "A1", "甲", { date: "20261021", shares: { "2330": 1000 } });
  h = addSnap(h, "A1", "甲", { date: "20261022", shares: { "2330": 3000 } });
  h = addSnap(h, "A2", "乙", { date: "20261022", shares: { "2454": 500 } });
  const data = buildActiveData(h, "t");
  it("GitHub 資料帶各 ETF 最新一份持股", () => {
    expect(data.latest).toEqual({ A1: { date: "20261022", shares: { "2330": 3000 } }, A2: { date: "20261022", shares: { "2454": 500 } } });
  });
  it("抓到較新的持股就算出新的一天；舊的或同一天不重複", () => {
    const m = mergeLive(data, [
      { code: "A1", name: "甲", date: "20261027", shares: { "2330": 2000, "3037": 100 } },
      { code: "A2", name: "乙", date: "20261022", shares: { "2454": 9999 } }, // 同一天，不算
    ]);
    expect(m.days.map((d) => d.date)).toEqual(["20261027", "20261022"]);
    expect(m.days[0].flows).toEqual({ "2330": { s: -1000, b: [["A1", -1000]] }, "3037": { s: 100, b: [["A1", 100]] } });
    expect(m.days[0].prev).toEqual({ A1: "20261022" });
    expect(m.latest!.A1.date).toBe("20261027");
    expect(m.etfs.find((e) => e.code === "A1")!.date).toBe("20261027");
    expect(m.live).toBe("20261027");
    // 再補 A2 的 10/27：併進同一天，A1 不重算
    const m2 = mergeLive(m, [{ code: "A1", name: "甲", date: "20261027", shares: { "2330": 2000, "3037": 100 } }, { code: "A2", name: "乙", date: "20261027", shares: { "2454": 700 } }]);
    expect(m2.days[0].flows["2330"].s).toBe(-1000);
    expect(m2.days[0].flows["2454"]).toEqual({ s: 200, b: [["A2", 200]] });
    expect(Object.keys(m2.days[0].prev).sort()).toEqual(["A1", "A2"]);
    expect(mergeLive(data, [])).toBe(data);
  });
});

describe("點進個股看是哪幾檔主動式 ETF 買賣", () => {
  let h: ActiveHist = { version: 1, etfs: {} };
  h = addSnap(h, "A1", "主動甲", { date: "20261021", shares: { "2330": 1000, "2454": 5000 } });
  h = addSnap(h, "A1", "主動甲", { date: "20261022", shares: { "2330": 3000, "3037": 2000 } });
  h = addSnap(h, "A1", "主動甲", { date: "20261027", shares: { "2330": 2500, "3037": 2000 } });
  h = addSnap(h, "A2", "主動乙", { date: "20261022", shares: { "2330": 9000 } });
  h = addSnap(h, "A2", "主動乙", { date: "20261027", shares: { "2330": 9800 } });
  const data = buildActiveData(h, "t");
  it("最新一天：每檔 ETF 的增減與持股前後", () => {
    const r = etfBreakdown(data, "2330", 1);
    expect(r.used.map((d) => d.date)).toEqual(["20261027"]);
    expect(r.rows.map((x) => [x.etf, x.name, x.delta, x.before, x.after])).toEqual([["A2", "主動乙", 800, 9000, 9800], ["A1", "主動甲", -500, 3000, 2500]]);
  });
  it("多天合計並保留每天明細；新增與清倉也看得出來", () => {
    const r = etfBreakdown(data, "2330", 5);
    const a1 = r.rows.find((x) => x.etf === "A1")!;
    expect(a1.delta).toBe(1500); // +2000（10/22）−500（10/27）
    expect(a1.perDay).toEqual([["20261027", -500], ["20261022", 2000]]);
    expect(a1.before).toBe(1000);
    const n = etfBreakdown(data, "3037", 5).rows[0];
    expect([n.delta, n.before, n.after]).toEqual([2000, 0, 2000]); // 新增
    const out = etfBreakdown(data, "2454", 5).rows[0];
    expect([out.delta, out.after]).toEqual([-5000, 0]); // 清倉
    expect(etfBreakdown(undefined, "2330", 1).rows).toEqual([]);
  });
});

describe("點進主動式 ETF 看買賣的成份", () => {
  let h: ActiveHist = { version: 1, etfs: {} };
  h = addSnap(h, "A1", "主動甲", { date: "20261022", shares: { "2330": 3000, "2454": 5000, "1101": 700 } });
  h = addSnap(h, "A1", "主動甲", { date: "20261027", shares: { "2330": 2500, "3037": 2000, "1101": 700 } });
  const data = buildActiveData(h, "t");
  it("列出買進、賣出（含新增、清倉）與完整持股，持股依股數大到小", () => {
    const r = etfHoldings(data, "A1", 1)!;
    expect(r.date).toBe("20261027");
    expect(r.moves.map((m) => [m.code, m.delta, m.before, m.after])).toEqual([["2454", -5000, 5000, 0], ["2330", -500, 3000, 2500], ["3037", 2000, 0, 2000]].sort((a, b) => Math.abs(b[1] as number) - Math.abs(a[1] as number)));
    expect(r.hold.map((x) => [x.code, x.shares, x.delta])).toEqual([["2330", 2500, -500], ["3037", 2000, 2000], ["1101", 700, 0]]);
    expect(r.n).toBe(3);
  });
  it("沒有這檔或沒有資料就回傳 undefined；只有一份持股時沒有買賣、仍列出持股", () => {
    expect(etfHoldings(data, "ZZ", 1)).toBeUndefined();
    expect(etfHoldings(undefined, "A1", 1)).toBeUndefined();
    const one = buildActiveData(addSnap({ version: 1, etfs: {} }, "B1", "主動丙", { date: "20261027", shares: { "2330": 100 } }), "t");
    const r = etfHoldings(one, "B1", 1)!;
    expect([r.moves.length, r.hold.length, r.used.length]).toEqual([0, 1, 0]);
  });
});

describe("最新一天只取公布過半的那天", () => {
  const mk = (date: string, n: number) => ({ date, prev: Object.fromEntries(Array.from({ length: n }, (_, i) => [`E${i}`, "x"])), flows: { "2330": { s: 1000, b: [["E0", 1000]] as [string, number][] } } });
  const data = { version: 1 as const, updatedAt: "t", etfs: Array.from({ length: 10 }, (_, i) => ({ code: `E${i}`, name: `E${i}`, date: "20261028", n: 5 })), days: [mk("20261028", 1), mk("20261027", 8), mk("20261022", 3)] };
  it("最新那天只有 1/10 檔公布時，改用前一個完整的日子並回報 partial", () => {
    const r = pickDays(data, 1);
    expect(r.used.map((d) => d.date)).toEqual(["20261027"]);
    expect(r.partial).toEqual({ date: "20261028", n: 1, of: 10 });
  });
  it("公布過半就用最新那天；近 5 日照舊全取", () => {
    const d2 = { ...data, days: [mk("20261028", 6), ...data.days.slice(1)] };
    expect(pickDays(d2, 1).used[0].date).toBe("20261028");
    expect(pickDays(d2, 1).partial).toBeUndefined();
    expect(pickDays(data, 5).used.map((d) => d.date)).toEqual(["20261028", "20261027", "20261022"]);
  });
  it("排名「最新一天」不再因為最新那天沒有變動而變空", () => {
    const r = activeRank(data, 1, (c) => (c === "2330" ? { close: 2400 } : undefined), 20);
    expect(r.buy.length).toBe(1);
    expect(r.used[0].date).toBe("20261027");
  });
});

describe("持股公布進度", () => {
  it("算最新持股日已公布幾檔／共幾檔", () => {
    let h: ActiveHist = { version: 1, etfs: {} };
    h = addSnap(h, "A1", "甲", { date: "20261028", shares: { "2330": 1 } });
    h = addSnap(h, "A2", "乙", { date: "20261027", shares: { "2330": 1 } });
    h = addSnap(h, "A3", "丙", { date: "20261028", shares: { "2330": 1 } });
    expect(activeCoverage(buildActiveData(h, "t"))).toEqual({ date: "20261028", n: 2, of: 3 });
    expect(activeCoverage(undefined)).toBeUndefined();
  });
});

describe("打開 ETF 排行不要每次重抓", () => {
  let h: ActiveHist = { version: 1, etfs: {} };
  h = addSnap(h, "A1", "甲", { date: "20261028", shares: { "2330": 1000 } });
  h = addSnap(h, "A2", "乙", { date: "20261028", shares: { "2454": 500 } });
  const gh = buildActiveData(h, "t");
  const fresh: { code: string; name: string; date: string; shares: Record<string, number> }[] = [{ code: "A1", name: "甲", date: "20261029", shares: { "2330": 2000 } }, { code: "A2", name: "乙", date: "20261029", shares: { "2454": 600 } }];
  const tpe = (ymd: string, hh: number, mm = 0) => Date.UTC(+ymd.slice(0, 4), +ymd.slice(4, 6) - 1, +ymd.slice(6, 8), hh - 8, mm);
  it("GitHub 舊資料下載後，把上次自己抓到的新持股重新套上去，不會退回舊的", () => {
    const merged = mergeLive(gh, fresh);
    expect(merged.days[0].date).toBe("20261029");
    const again = mergeLive(gh, fresh); // 重新下載的 GitHub 資料（還是舊的）＋保存的新持股
    expect(again.days[0].date).toBe("20261029");
    expect(activeCoverage(again)).toEqual({ date: "20261029", n: 2, of: 2 });
    // GitHub 之後追上了：同一天不重複算
    const caughtUp = mergeLive(mergeLive(gh, fresh), fresh);
    expect(caughtUp.days.filter((d) => d.date === "20261029").length).toBe(1);
  });
  it("應該已公布的最新持股日：平日 15:30 後是今天，其餘是前一個平日", () => {
    expect(expectedHoldingDate(tpe("20261029", 16))).toBe("20261029"); // 週四傍晚
    expect(expectedHoldingDate(tpe("20261029", 9))).toBe("20261028"); // 週四早上
    expect(expectedHoldingDate(tpe("20261030", 9))).toBe("20261029");
    expect(expectedHoldingDate(tpe("20261031", 12))).toBe("20261030"); // 週六
    expect(expectedHoldingDate(tpe("20261102", 9))).toBe("20261030"); // 週一早上
  });
  it("全部公布到應有日期就不重抓；還沒公布完或落後才抓", () => {
    const merged = mergeLive(gh, fresh);
    expect(liveNeeded(merged, tpe("20261029", 17))).toBe(false); // 10/29 全部公布、傍晚
    expect(liveNeeded(merged, tpe("20261030", 9))).toBe(false); // 隔天早上也還是最新
    expect(liveNeeded(gh, tpe("20261029", 17))).toBe(true); // 只有 10/28，傍晚該有 10/29
    expect(liveNeeded(gh, tpe("20261029", 10))).toBe(false); // 早上，10/28 已是最新
    expect(liveNeeded(mergeLive(gh, [fresh[0]]), tpe("20261029", 17))).toBe(true); // 只公布一檔
    expect(liveNeeded(undefined)).toBe(true);
  });
});

describe("買賣超明細（12/29）", () => {
  let h: ActiveHist = { version: 1, etfs: {} };
  h = addSnap(h, "A1", "甲", { date: "20261224", shares: { "1111": 1000, "2222": 5000, "4444": 100 } });
  h = addSnap(h, "A1", "甲", { date: "20261228", shares: { "1111": 3000, "3333": 2000, "4444": 200 } });
  h = addSnap(h, "A2", "乙", { date: "20261224", shares: { "1111": 9000, "2222": 4000 } });
  h = addSnap(h, "A2", "乙", { date: "20261228", shares: { "1111": 8000, "2222": 1000 } });
  const px: Record<string, number> = { "1111": 100, "2222": 50, "3333": 10 };
  const look = (c: string) => (px[c] ? { code: c, close: px[c] } : undefined);
  it("分類、買賣家數與 ETF排行一致；查不到股價的算進 missing", () => {
    const data = buildActiveData(h, "t"), r = activeMoves(data, 1, look), k = activeRank(data, 1, look);
    expect(r.rows.map((x) => [x.item.code, x.kind, x.amount, x.nBuy, x.nSell])).toEqual([["1111", "加碼", 100000, 1, 1], ["3333", "新增", 20000, 1, 0], ["2222", "減碼", -400000, 0, 2]]);
    expect(r.rows[0]).toMatchObject({ amount: k.buy[0].amount, pct: k.buy[0].pct });
    expect(r.missing).toBe(1);
  });
  it("全部賣光才是清倉", () => {
    const h2 = addSnap(h, "A2", "乙", { date: "20261228", shares: { "1111": 8000 } });
    expect(activeMoves(buildActiveData(h2, "t"), 1, look).rows.find((x) => x.item.code === "2222")).toMatchObject({ kind: "清倉", pct: -1 });
  });
  it("沒有資料不會壞", () => { expect(activeMoves(undefined, 1, look)).toMatchObject({ rows: [], missing: 0 }); });
  it("排序：新增幅度最大、沒數字排最後、只看賣出用絕對值", () => {
    const rs = [{ n: "a", amount: 1, pct: 0.5, chg: undefined }, { n: "b", amount: 3, pct: Infinity, chg: 0.01 }, { n: "c", amount: -9, pct: -1, chg: -0.02 }];
    const o = (...a: [any, boolean, boolean]) => sortMoves(rs, ...a).map((x) => x.n).join("");
    expect(o("amount", true, false)).toBe("bac");
    expect(o("amount", false, false)).toBe("cab");
    expect(o("pct", true, false)).toBe("bac");
    expect(o("chg", true, false)).toBe("bca");
    expect(o("chg", false, false)).toBe("cba");
    expect(sortMoves([{ n: "x", amount: -1, pct: -0.1 }, { n: "y", amount: -5, pct: -0.9 }], "amount", true, true)[0].n).toBe("y");
  });
});

describe("台股賣光的主動式 ETF（12/31：00998A 停在 12/10）", () => {
  const row = (n: string, sh: string) => `<tr><td>${n}</td><td>1.0</td><td>${sh}</td></tr>`;
  const page = (rows: string) => `<h3>主動復華金融股息(00998A.TW)-全部持股</h3><div>資料日期：2026/12/31</div><table>${rows}</table>`;
  const foreign = ["UNICREDIT SPA(UCG.IM)", "ALPHA BANK SA(ALPHA.GA)", "BANCO BPM(BAMI.IM)", "INTESA(ISP.IM)", "AVIVA(AV.LN)"].map((x) => row(x, "1,000")).join("");
  const p = parseMoneyDjHoldings(page(foreign))!;
  let h: ActiveHist = { version: 1, etfs: {} };
  h = addSnap(h, "00998A", "主動復華金融股息", { date: "20261209", shares: { "2882": 500 } });
  h = addSnap(h, "00998A", "主動復華金融股息", { date: "20261210", shares: { "2882": 200 } });
  h = addSnap(h, "A1", "甲", { date: "20261210", shares: { "2330": 1 } });
  const prev = h.etfs["00998A"].snaps.at(-1)!;
  it("頁面有海外持股、沒有台股才算賣光；讀不到幾列、或原本有很多台股就不算", () => {
    expect(p).toMatchObject({ date: "20261231", rows: 5, shares: {} });
    expect(isSoldOut(p, prev)).toBe(true);
    expect(isSoldOut(parseMoneyDjHoldings(page(""))!, prev)).toBe(false);
    expect(isSoldOut(p, { date: "20261210", shares: { "1": 1, "2": 1, "3": 1, "4": 1, "5": 1, "6": 1 } })).toBe(false);
    expect(isSoldOut(p, undefined)).toBe(false);
    expect(isSoldOut(p, { date: "20261211", shares: {} })).toBe(false);
  });
  it("漏記多天時算在上一份的下一個交易日，否則用頁面資料日", () => {
    expect(soldOutDate("20261210", "20261231")).toBe("20261211");
    expect(soldOutDate("20261224", "20261228")).toBe("20261228");
  });
  it("補上賣出，不算進應公布檔數；買回台股自動加回", () => {
    const h2 = addSnap(h, "00998A", "主動復華金融股息", { date: "20261211", shares: {} });
    const d = buildActiveData(h2, "t");
    expect(d.days[0].flows["2882"]).toEqual({ s: -200, b: [["00998A", -200]] });
    expect(d.etfs.map((e) => e.code)).toEqual(["A1"]);
    expect(activeCoverage(d)).toEqual({ date: "20261210", n: 1, of: 1 });
    expect(d.sold).toEqual([{ code: "00998A", name: "主動復華金融股息", date: "20261211" }]);
    expect(etfBreakdown(d, "2882", 1).rows[0]).toMatchObject({ name: "主動復華金融股息", delta: -200, before: 200, after: 0 });
    expect(etfHoldings(d, "00998A", 1)).toMatchObject({ n: 0, hold: [], moves: [{ code: "2882", delta: -200 }] });
    const d3 = buildActiveData(addSnap(h2, "00998A", "主動復華金融股息", { date: "20270104", shares: { "2881": 100 } }), "t");
    expect(d3.sold).toBeUndefined();
    expect(d3.days[0].flows["2881"].s).toBe(100);
    expect(d3.etfs.map((e) => e.code)).toEqual(["00998A", "A1"]);
  });
  it("App 自己抓到賣光時也一樣處理，重複套用不會重算", () => {
    const m = mergeLive(buildActiveData(h, "t"), [p]);
    expect(m.latest!["00998A"]).toBeUndefined();
    expect(m.sold?.[0].date).toBe("20261211");
    expect(m.days[0].flows["2882"].s).toBe(-200);
    expect(mergeLive(m, [p])).toBe(m);
  });
});
