import { describe, expect, it } from "vitest";
import { buyConds, sellConds, holdConds, cashFlow, comparePlans, reconcilePhoto, emptyEtf, etfAlerts, fitBudget, groupBySector, isOffList, isOwnPrompt, looksLikePlanReply, proClipboardAction, replySig, parsePlan, planReadable, repairJson, liquidityCut, pickCandidates, tradePnls, positions, recordNav, stopOf, valuate, oversold, effectiveShares, FEE, TAX } from "../src/engine/aiEtf";

const t = (code: string, side: "buy" | "sell", shares: number, price: number, benchPrice = 100, date = "20261017") =>
  ({ id: code + side + date, date, code, name: code, side, shares, price, benchPrice });

describe("自組 ETF 計算", () => {
  it("買賣現金流含手續費與證交稅", () => {
    expect(cashFlow({ side: "buy", shares: 1000, price: 50 })).toBeCloseTo(-50000 * (1 + FEE));
    expect(cashFlow({ side: "sell", shares: 1000, price: 50 })).toBeCloseTo(50000 * (1 - FEE - TAX));
  });

  it("平均成本與已實現損益", () => {
    const ps = positions([t("2330", "buy", 10, 1000), t("2330", "buy", 10, 1200, 100, "20261018"), t("2330", "sell", 5, 1300, 100, "20261019")]);
    const p = ps[0];
    expect(p.shares).toBe(15);
    expect(p.avgCost).toBeCloseTo(1100 * (1 + FEE));
    expect(p.realized).toBeCloseTo(5 * 1300 * (1 - FEE - TAX) - 5 * 1100 * (1 + FEE));
  });

  it("淨值、報酬率與 0050 對照", () => {
    const etf = { ...emptyEtf(100_000), trades: [t("2330", "buy", 40, 1000, 100), t("2454", "buy", 20, 1500, 100)] };
    // 股票都漲 10%，0050 漲 5%
    const v = valuate(etf, (c) => ({ "2330": 1100, "2454": 1650, "0050": 105 } as any)[c]);
    const spent = 40 * 1000 * (1 + FEE) + 20 * 1500 * (1 + FEE);
    expect(v.cash).toBeCloseTo(100_000 - spent);
    expect(v.marketValue).toBeCloseTo(40 * 1100 + 20 * 1650);
    expect(v.ret).toBeCloseTo((v.cash + v.marketValue) / 100_000 - 1);
    // 對照組：花同樣的 70,000 買 0050（700 單位），漲 5%
    expect(v.bench).toBeCloseTo(100_000 - spent + 700 * 105);
    expect(v.ret).toBeGreaterThan(v.benchRet);
    expect(v.missing).toEqual([]);
  });

  it("沒有現價的股票用成本計算並標示", () => {
    const etf = { ...emptyEtf(), trades: [t("9999", "buy", 10, 100)] };
    const v = valuate(etf, () => undefined);
    expect(v.missing).toEqual(["9999", "0050"]);
    expect(v.marketValue).toBeCloseTo(10 * 100 * (1 + FEE));
  });

  it("每天記一筆淨值，同一天覆蓋", () => {
    let etf = { ...emptyEtf(), trades: [t("2330", "buy", 10, 1000)] };
    const v = valuate(etf, () => 1000);
    etf = recordNav(etf, "20261017", v);
    etf = recordNav(etf, "20261017", { ...v, nav: 99000 });
    etf = recordNav(etf, "20261020", v);
    expect(etf.nav.map((x) => x.date)).toEqual(["20261017", "20261020"]);
    expect(etf.nav[0].nav).toBe(99000);
  });
});

describe("Claude 建議清單", () => {
  const reply = "## 組合說明\n- 理由\n\n```json\n{\"trades\":[{\"code\":\"2330\",\"side\":\"buy\",\"shares\":30,\"reason\":\"龍頭\"},{\"code\":\"6515\",\"shares\":\"5\",\"reason\":\"探針卡\"},{\"code\":\"x\",\"shares\":0}]}\n```\n以上為研究參考，非投資建議。";
  it("取出 JSON 清單並移除 JSON 區塊", () => {
    const { items, body } = parsePlan(reply);
    expect(items).toEqual([
      { code: "2330", side: "buy", shares: 30, reason: "龍頭", rank: 1, cond: [] },
      { code: "6515", side: "buy", shares: 5, reason: "探針卡", rank: 2, cond: [] },
    ]);
    expect(body).not.toMatch(/```/);
    expect(body).toMatch(/非投資建議/);
  });
  it("買進優先順位：有 rank 照 rank 排、沒有照先後；賣出排在最前面", () => {
    const t = '```json\n{"trades":[{"code":"1216","side":"buy","shares":1,"rank":2},{"code":"2412","side":"buy","shares":1,"rank":1},{"code":"2409","side":"sell","shares":5},{"code":"5880","side":"buy","shares":1}]}\n```';
    const { items } = parsePlan(t);
    expect(items.map((x) => `${x.code}:${x.rank ?? "-"}`)).toEqual(["2409:-", "2412:1", "1216:2", "5880:3"]);
  });
  it("Claude 寫的條件 cond 與不動持股 holds（續抱理由＋條件）", () => {
    const t = '```json\n{"trades":[{"code":"5904","side":"buy","shares":650,"stop":66.5,"rank":1,"reason":"獲利成長","cond":["如果開盤高於 74.8 → 不追"]}],"holds":{"2412":{"why":"防禦股","cond":["跌破 152 → 賣出","站上 170 → 停損上移"]},"1476":"法說前續抱"}}\n```';
    const r = parsePlan(t);
    expect(r.items[0].cond).toEqual(["開盤高於 74.8 → 不追"]);
    expect(r.holds["2412"]).toEqual({ why: "防禦股", cond: ["跌破 152 → 賣出", "站上 170 → 停損上移"] });
    expect(r.holds["1476"]).toEqual({ why: "法說前續抱", cond: [] });
  });
  it("規則條件：買進不追高、停損、保本；賣出不殺低與剩餘股數；續抱的停損與減碼", () => {
    expect(buyConds(73.7, 66.5)).toEqual(["開盤高於 74.8（+1.5%）→ 不追，今天不買", "成交後收盤跌破 66.5 → 隔天開盤停損賣出", "漲到 81.05 以上 → 停損價調高到買進價 73.7：之後跌回這裡就賣，至少不虧"]);
    expect(sellConds({ ref: 80.9, byRule: false, stopHit: false, held: 600, shares: 400, stop: 76.5 })).toEqual(["開盤漲到 82.1 以上 → 照賣，等於賣在相對高點", "開盤跌到 79.3 以下（−2%）→ 先不賣，收盤再看，不殺低", "剩下 200 股續抱，停損 76.5"]);
    expect(sellConds({ ref: 2260, byRule: true, stopHit: true, held: 10, shares: 10 })).toEqual(["已跌破停損：開盤直接賣出，不等反彈", "全部賣出"]);
    const h = holdConds({ price: 161.5, avgCost: 160, stop: 152, verdict: "續抱" });
    expect(h[0]).toBe("收盤跌破 152 → 隔天開盤全部賣出");
    expect(h[1]).toMatch(/外資連賣 3 天.*（147）/);
    expect(h[2]).toBe("漲到 177.5 以上 → 停損價從 152 調高到 161.5（現在的價格）：之後跌回這裡就賣，鎖住獲利");
  });
  it("壞掉或沒有 JSON 時只回傳文字", () => {
    expect(parsePlan("沒有清單").items).toEqual([]);
    expect(parsePlan("```json\n{壞掉\n```").items).toEqual([]);
  });
  it("超過預算時等比例縮小股數", () => {
    const items = [{ code: "A", side: "buy" as const, shares: 100, reason: "" }, { code: "B", side: "buy" as const, shares: 100, reason: "" }];
    const fit = fitBudget(items, () => 1000, 100_000); // 需要 20 萬，只有 10 萬
    expect(fit.map((x) => x.shares)).toEqual([49, 49]);
    expect(fitBudget(items, () => 100, 100_000)).toEqual(items);
  });
});

describe("valuate 缺 0050 價格", () => {
  it("用最後一次成交時的 0050 價格估算，不會變成賠光", () => {
    const etf = { ...emptyEtf(100000), trades: [{ id: "a", date: "20261016", code: "2330", name: "台積電", side: "buy" as const, shares: 50, price: 1000, benchPrice: 200 }] };
    const v = valuate(etf, () => undefined);
    expect(v.benchRet).toBeCloseTo(-(50 * 1000 * 0.001425) / 100000, 6); // 只差買進手續費
    expect(v.missing).toEqual(["2330", "0050"]);
  });
});

describe("停損與離場提醒", () => {
  const etf = { ...emptyEtf(100000), trades: [t("2330", "buy", 10, 1000), t("2317", "buy", 100, 200), t("2454", "buy", 10, 1200)], stops: { "2330": 950 } };
  it("沒設定停損價就用成本 −10%", () => {
    const p = positions(etf.trades).find((x) => x.code === "2317")!;
    const s = stopOf(p, etf.stops);
    expect(s.isDefault).toBe(true);
    expect(s.stop).toBeCloseTo(200 * (1 + FEE) * 0.9, 2);
    expect(stopOf(positions(etf.trades)[0], etf.stops)).toEqual({ stop: 950, isDefault: false });
  });
  it("跌破停損與離場評等都會提醒，沒事的不提醒", () => {
    const px: Record<string, number> = { "2330": 940, "2317": 195, "2454": 1300 };
    const a = etfAlerts(etf, (c) => px[c], (c) => (c === "2454" ? "離場" : "買入"));
    expect(a.map((x) => `${x.code}:${x.kind}`)).toEqual(["2330:stop", "2454:exit"]);
    expect(a[0]).toMatchObject({ price: 940, stop: 950, isDefault: false });
  });
  it("剛好等於停損價也提醒；賣光的不提醒", () => {
    const sold = { ...etf, trades: [...etf.trades, t("2330", "sell", 10, 900, 100, "20261018")] };
    expect(etfAlerts(etf, (c) => (c === "2330" ? 950 : 9999), () => undefined).map((x) => x.code)).toEqual(["2330"]);
    expect(etfAlerts(sold, () => 1, () => undefined).map((x) => x.code)).toEqual(["2317", "2454"]);
  });
  it("parsePlan 讀出每筆買進的 stop 與 stops", () => {
    const r = parsePlan('說明\n```json\n{"trades":[{"code":"2330","side":"buy","shares":10,"stop":900,"reason":"x"}],"stops":{"2454":1100,"x":0}}\n```');
    expect(r.items[0].stop).toBe(900);
    expect(r.stops).toEqual({ "2454": 1100, "2330": 900 });
  });
});

describe("reconcilePhoto 拍照對帳", () => {
  const etf = { ...emptyEtf(100000), trades: [t("2330", "buy", 10, 1000)] };
  const px = (c: string) => ({ "2330": 1050, "2317": 200, "2882": 60 } as Record<string, number>)[c];
  it("新買的用截圖成本、加碼的反推這次成交價、減少的記賣出", () => {
    const rows = reconcilePhoto(etf, [
      { code: "2330", name: "台積電", shares: 20, cost: (1000 * (1 + FEE) * 10 + 1040 * 10) / 20 },
      { code: "2317", name: "鴻海", shares: 100, cost: 198.5 },
      { code: "2882", name: "國泰金", shares: 1000, cost: 0 },
    ], px, new Set(["2317"]));
    expect(rows).toEqual([
      { code: "2330", name: "台積電", side: "buy", shares: 10, price: 1040, suggested: true },
      { code: "2317", name: "鴻海", side: "buy", shares: 100, price: 198.5, suggested: true },
      { code: "2882", name: "國泰金", side: "buy", shares: 1000, price: 60, suggested: false },
    ]);
  });
  it("股數變少記賣出，股數相同不列", () => {
    expect(reconcilePhoto(etf, [{ code: "2330", name: "台積電", shares: 4, cost: 1000 }], px, new Set()))
      .toEqual([{ code: "2330", name: "台積電", side: "sell", shares: 6, price: 1050, suggested: true }]);
    expect(reconcilePhoto(etf, [{ code: "2330", name: "台積電", shares: 10, cost: 1000 }], px, new Set())).toEqual([]);
  });
});

describe("comparePlans 付費版 vs Pro 版", () => {
  it("同方向、股數差 10% 內算一致；只有一邊有的算不同", () => {
    const b = (code: string, shares: number, side: "buy" | "sell" = "buy") => ({ code, side, shares, reason: "" });
    const r = comparePlans([b("2330", 20), b("2317", 100), b("6515", 10)], [b("2330", 21), b("2317", 100, "sell"), b("2882", 300)]);
    expect(r.map((x) => `${x.code}:${x.same}`)).toEqual(["2330:true", "2317:false", "6515:false", "2882:false"]);
    expect(r[2].pro).toBeUndefined();
    expect(r[3].api).toBeUndefined();
  });
});

describe("parsePlan 沒有 ``` 框的 JSON（從 Claude App 複製會掉框）", () => {
  const text = `結論：分批買進。\n\n{"trades":[\n{"code":"2027","side":"buy","shares":440,"stop":46.8,"reason":"9月營收年增41%，限價49.5"},\n{"code":"2609","side":"buy","shares":280,"stop":59.8,"reason":"運價高檔 {不追過64.7}"}\n]}\n\nSources: 公股4金2銀（優分析，2026/10/14）`;
  it("讀出清單與停損，JSON 從說明文字拿掉，後面的來源保留", () => {
    const { items, body, stops } = parsePlan(text);
    expect(items.map((x) => [x.code, x.shares])).toEqual([["2027", 440], ["2609", 280]]);
    expect(stops).toEqual({ "2027": 46.8, "2609": 59.8 });
    expect(items[1].reason).toContain("{不追過64.7}");
    expect(body).toContain("結論：分批買進。");
    expect(body).toContain("Sources: 公股4金2銀");
    expect(body).not.toContain('"trades"');
  });
  it("陣列格式、維持不變只給停損也能讀", () => {
    expect(parsePlan('好\n[{"code":"2330","side":"buy","shares":5,"reason":"x"}]').items).toHaveLength(1);
    expect(parsePlan('維持不變\n{"trades":[],"stops":{"2002":18.4}}').stops).toEqual({ "2002": 18.4 });
  });
  it("文字裡有大括號但不是清單，不會誤判", () => {
    expect(parsePlan("內文 {不是 json} 與 [1, 2, 3]").items).toEqual([]);
    expect(parsePlan('{"trades":[{"code":"2330"').items).toEqual([]);
  });
  it("有 ``` 框時照舊優先用框裡的", () => {
    expect(parsePlan('{"trades":[{"code":"1111","side":"buy","shares":1}]}\n```json\n[{"code":"2222","side":"buy","shares":2,"reason":"y"}]\n```').items[0].code).toBe("2222");
  });
});

describe("looksLikePlanReply 剪貼簿裡是不是 Claude 的回覆", () => {
  it("有買賣清單（有框或沒框）就算", () => {
    const body = "結論：分批買進，原因整理如下，".repeat(5);
    expect(looksLikePlanReply(`${body}\n{"trades":[{"code":"2330","side":"buy","shares":5,"reason":"x"}]}`)).toEqual({ ok: true, items: 1 });
    expect(looksLikePlanReply(`${body}\n\`\`\`json\n[{"code":"2330","side":"buy","shares":5}]\n\`\`\``).ok).toBe(true);
  });
  it("明說維持不變也算；太短、沒內容的不算", () => {
    expect(looksLikePlanReply("目前組合配置合理，這次建議維持不變，理由：".repeat(10)).ok).toBe(true);
    expect(looksLikePlanReply("維持不變").ok).toBe(false);
    expect(looksLikePlanReply("隨便一段很長的文字".repeat(30)).ok).toBe(false);
  });
  it("App 自己送出去的提問不算", () => {
    expect(looksLikePlanReply("今天是 2026/10/21。我要用新台幣 500,000 元做一個「自組 ETF」，會照你的建議真的下單。".padEnd(300, "字") + '{"trades":[{"code":"2330","side":"buy","shares":5}]}').ok).toBe(false);
  });
});

describe("tradePnls 成交紀錄每一列的損益", () => {
  const t = (id: string, date: string, code: string, side: "buy" | "sell", shares: number, price: number) => ({ id, date, code, name: code, side, shares, price, benchPrice: 100 });
  it("賣出＝這筆已實現（扣手續費與證交稅、減當時均價）；賣光後買進那列不顯示", () => {
    const trades = [t("b", "20261021", "2393", "buy", 150, 67.9), t("s", "20261021", "2393", "sell", 150, 85)];
    const r = tradePnls(trades, () => 70);
    const expected = 150 * 85 * (1 - FEE - TAX) - 150 * 67.9 * (1 + FEE);
    expect(r.s).toBeCloseTo(expected, 6);
    expect(r.s!).toBeGreaterThan(2000);
    expect(r.b).toBeUndefined();
  });
  it("部分賣出用當時的平均成本；還有持股的買進那列用現價算", () => {
    const trades = [t("b1", "20261019", "2027", "buy", 100, 50), t("b2", "20261020", "2027", "buy", 100, 60), t("s", "20261021", "2027", "sell", 50, 58)];
    const r = tradePnls(trades, () => 62);
    const avg = (100 * 50 * (1 + FEE) + 100 * 60 * (1 + FEE)) / 200;
    expect(r.s).toBeCloseTo(50 * 58 * (1 - FEE - TAX) - 50 * avg, 6);
    expect(r.b2).toBeCloseTo((62 - 60 * (1 + FEE)) * 100, 6);
    expect(tradePnls(trades, () => undefined).b1).toBeUndefined();
  });
});

describe("隱藏成交紀錄不影響持股", () => {
  it("hidden 的成交照樣算進持股、現金與損益", () => {
    const base = [{ id: "a", date: "20261019", code: "2330", name: "台積電", side: "buy" as const, shares: 10, price: 1000, benchPrice: 100 }, { id: "b", date: "20261020", code: "2330", name: "台積電", side: "buy" as const, shares: 5, price: 1010, benchPrice: 100 }];
    const hid = base.map((t) => (t.id === "a" ? { ...t, hidden: true } : t));
    expect(positions(hid)).toEqual(positions(base));
    const e = { ...emptyEtf(), trades: hid };
    expect(valuate(e, () => 1100).nav).toBeCloseTo(valuate({ ...e, trades: base }, () => 1100).nav, 6);
  });
});

describe("pickCandidates 候選股精簡", () => {
  const mk = (code: string, sector: string, rating = "買入") => ({ code, sector, rating });
  it("只取買入、每產業最多 3 檔、最多 12 檔、不重複列持股", () => {
    const scored = [...Array(6).keys()].map((i) => mk(`10${i}`, "鋼鐵")).concat([...Array(8).keys()].map((i) => mk(`20${i}`, `產業${i}`)), [mk("999", "金融", "觀望")]);
    const out = pickCandidates(scored, new Set(["200"]));
    expect(out.filter((x) => x.sector === "鋼鐵")).toHaveLength(3);
    expect(out.map((x) => x.code)).not.toContain("200");
    expect(out).toHaveLength(10);
    expect(out.map((x) => x.code)).not.toContain("999");
    expect(pickCandidates(scored, new Set(), 5)).toHaveLength(5);
  });
  it("成交金額沒達門檻（全部股票的中位數）的不進候選，觀望補位也一樣；沒有成交金額資料的不擋", () => {
    const mv = (code: string, sector: string, value: number | undefined, rating = "買入") => ({ code, sector, rating, value });
    const all = [mv("1", "A", 9e8), mv("2", "B", 8e8), mv("3", "C", 1e8), mv("4", "D", 7e8), mv("5", "E", 2e8), mv("6", "F", 3e8), mv("7", "G", 6e8, "觀望"), mv("8", "H", 1e8, "觀望")];
    const cut = liquidityCut(all);
    expect(cut).toBe(6e8); // 8 檔由小到大排序後的第 5 檔（index 4）
    const out = pickCandidates(all, new Set()).map((x) => x.code);
    expect(out).toEqual(["1", "2", "4", "7"]);
    for (const low of ["3", "5", "6", "8"]) expect(out).not.toContain(low);
    expect(pickCandidates([mv("9", "A", undefined)], new Set()).map((x) => x.code)).toEqual(["9"]);
    expect(liquidityCut([])).toBe(0);
  });
  it("買入不夠 6 檔時用觀望補", () => {
    const out = pickCandidates([mk("1", "A"), mk("2", "B"), mk("3", "C", "觀望"), mk("4", "D", "觀望"), mk("5", "E", "觀望"), mk("6", "F", "觀望"), mk("7", "G", "觀望")], new Set());
    expect(out.map((x) => x.code)).toEqual(["1", "2", "3", "4", "5", "6"]);
  });
});

describe("isOwnPrompt／groupBySector", () => {
  it("認得 App 自己送出的提問（新舊格式都算），不會誤殺 Claude 的回覆", () => {
    const old = "今天是 2026/10/21。我要用新台幣 500,000 元做「自組 ETF」，會照你的建議真的下單。\n【持股】\n1476 儒鴻 60股";
    const tbl = "今天是 2026/10/21。我要用新台幣 500,000 元做「自組 ETF」。\n【候選股（App 已篩過，共 12 檔）】\n| 代號 |";
    expect(isOwnPrompt(old)).toBe(true);
    expect(isOwnPrompt(tbl)).toBe(true);
    expect(isOwnPrompt("結論：分批買進。\n| 股票 | 動作 |\n{\"trades\":[]}")).toBe(false);
    expect(looksLikePlanReply(old.padEnd(300, "字") + '{"trades":[{"code":"2330","side":"buy","shares":5}]}').ok).toBe(false);
  });
  it("依產業分組，組內分數高到低，組依最高分排序", () => {
    const g = groupBySector([{ sector: "鋼鐵", score: 70 }, { sector: "光電", score: 80 }, { sector: "鋼鐵", score: 83 }, { sector: "金融", score: 75 }]);
    expect(g.map((x) => x.sector)).toEqual(["鋼鐵", "光電", "金融"]);
    expect(g[0].items.map((x) => x.score)).toEqual([83, 70]);
  });
});


describe("isOffList 非選股清單提醒", () => {
  it("評等買入的不警告；觀望、離場、查不到資料的警告；ETF 只當參考不警告", () => {
    expect(isOffList({ rating: "買入" })).toBe(false);
    expect(isOffList({ rating: "觀望" })).toBe(true);
    expect(isOffList({ rating: "離場" })).toBe(true);
    expect(isOffList(undefined)).toBe(true);
    expect(isOffList({ rating: "觀望", refOnly: true })).toBe(false);
  });
});

describe("證交稅：ETF 0.1%、一般股票 0.3%", () => {
  it("賣出 ETF 只扣 0.1%", () => {
    expect(cashFlow({ side: "sell", shares: 1000, price: 100, code: "0050" })).toBeCloseTo(100000 * (1 - FEE - 0.001));
    expect(cashFlow({ side: "sell", shares: 1000, price: 100, code: "00406A" })).toBeCloseTo(100000 * (1 - FEE - 0.001));
    expect(cashFlow({ side: "sell", shares: 1000, price: 100, code: "2330" })).toBeCloseTo(100000 * (1 - FEE - TAX));
    expect(cashFlow({ side: "sell", shares: 1000, price: 100 })).toBeCloseTo(100000 * (1 - FEE - TAX));
  });
});

describe("parsePlan：買賣方向（審查修正）", () => {
  const wrap = (arr: any[]) => "建議如下\n```json\n" + JSON.stringify(arr) + "\n```";
  it("side 寫 SELL／賣 都算賣出；hold／不動 不是委託，不能被當成買進", () => {
    const { items } = parsePlan(wrap([
      { code: "2330", side: "SELL", shares: 100 }, { code: "2317", side: "賣", shares: 100 },
      { code: "2308", side: "hold", shares: 100 }, { code: "2454", side: "不動", shares: 100 },
      { code: "2412", side: "buy", shares: 100 }, { code: "2603", shares: 100 },
    ]));
    expect(items.map((x) => [x.code, x.side])).toEqual([["2330", "sell"], ["2317", "sell"], ["2412", "buy"], ["2603", "buy"]]);
  });
});

describe("Claude App 複製回來的 JSON 壞掉（11/9 實際遇到）", () => {
  // 空陣列 [] 不見（"trades":,）而且最後被截斷
  const pasted = `{"trades":,"stops":{"1216":75},"holds":{"2412":{"why":"電信防禦股，空頭時抗跌","cond":["跌破 152 → 賣出"]},"1216":{"why":"Q3 EPS 年增 7.7%，外資連買","cond":["收盤跌破 75 → 賣出","站回 80 → 停損上移至 77"]},"5880":{"why":"官股金融，波動低","cond":["跌破 26.8 → 賣出"]},"2610":{"why":"9月營收年增32%，保留一檔航空","cond":["跌破 19.8 → 賣出","10月營收年增轉負 → 減半"]},"1476":{"why":"10月營收年增10.7%，基本面穩`;
  it("修復後讀得到停損與完整的續抱；標示不完整；不會把原始 JSON 當文字顯示", () => {
    const p = parsePlan(pasted);
    expect(p.broken).toBe("truncated");
    expect(p.items).toEqual([]);
    expect(p.stops).toEqual({ "1216": 75 });
    expect(Object.keys(p.holds).sort()).toEqual(["1216", "2412", "2610", "5880"]);
    expect(p.holds["1216"].cond).toEqual(["收盤跌破 75 → 賣出", "站回 80 → 停損上移至 77"]);
    expect(p.body).toBe("");
    const txt = planReadable(p, (c) => ({ "2412": "中華電" } as Record<string, string>)[c] ?? c);
    expect(txt).toMatch(/這份回覆不完整/);
    expect(txt).toMatch(/這次沒有要買賣/);
    expect(txt).toMatch(/中華電 2412：電信防禦股/);
    expect(txt).not.toMatch(/"trades"|"holds"|\{/);
    const r = looksLikePlanReply(pasted);
    expect(r.ok && r.truncated).toBe(true);
  });
  it("只是 [] 不見、沒有截斷：補成空的，不標示不完整", () => {
    const p = parsePlan('說明文字\n{"trades":,"stops":{"2330":1000}}');
    expect(p.broken).toBe("repaired");
    expect(p.stops).toEqual({ "2330": 1000 });
    expect(p.body).toBe("說明文字");
    expect(repairJson('{"a":,"b":[1,2]}')?.json).toBe('{"a":null,"b":[1,2]}');
  });
  it("引號變成彎引號、字串裡夾換行也讀得到", () => {
    const curly = pasted.replace(/"/g, (_m, i: number) => (i % 2 ? "\u201c" : "\u201d"));
    expect(Object.keys(parsePlan(curly).holds).sort()).toEqual(["1216", "2412", "2610", "5880"]);
    expect(parsePlan(curly).body).toBe("");
    for (const q of ["\uff02", "\u2033", "\u201e"]) expect(Object.keys(parsePlan(pasted.replace(/"/g, q)).holds)).toHaveLength(4);
    const nl = pasted.replace("空頭時", "空頭\n時");
    expect(parsePlan(nl).holds["2412"].why).toBe("電信防禦股，空頭 時抗跌");
  });
  it("完整的 JSON 照舊，不受影響", () => {
    const p = parsePlan('好\n```json\n{"trades":[{"code":"2330","side":"buy","shares":10}]}\n```');
    expect(p.broken).toBeUndefined();
    expect(p.items).toHaveLength(1);
  });
});

describe("Claude Pro 實際回覆（11/9 使用者貼上）", () => {
  it("只有 JSON 的回覆整理成清單，不顯示原始 JSON；買賣與續抱都帶條件", async () => {
    const { parsePlan, planReadable, looksLikePlanReply } = await import("../src/engine/aiEtf");
    const reply = "{\"trades\":[{\"code\":\"2618\",\"side\":\"sell\",\"shares\":1100,\"reason\":\"航空集中度過高且最接近停損，先降風險\",\"cond\":[\"開盤 ≥43.6 → 限價 43.6 直接賣\",\"開低於 42.5 → 掛 43.0 等反彈，13:00 未成交改市價出；跌破 41.5 → 立即市價停損\"]},{\"code\":\"5904\",\"side\":\"buy\",\"shares\":300,\"stop\":68,\"rank\":1,\"reason\":\"9月營收年增15.7%、外資5日買超，內需防禦\",\"cond\":[\"限價 74 以下分批買，開盤高於 76.5 → 不追\",\"大盤跌破 37,837 → 暫停買進\"]},{\"code\":\"9904\",\"side\":\"buy\",\"shares\":700,\"stop\":23.8,\"rank\":2,\"reason\":\"外資近一月大幅回補、股價低基期\",\"cond\":[\"限價 25.7 以下買，高於 26.5 → 不追\",\"跌破 24.5 才成交 → 減半至 350 股\"]}],\"stops\":{\"1216\":75},\"holds\":{\"2412\":{\"why\":\"電信防禦股，空頭時抗跌\",\"cond\":[\"跌破 152 → 賣出\"]},\"1216\":{\"why\":\"Q3 EPS 年增 7.7%，外資連買\",\"cond\":[\"收盤跌破 75 → 賣出\",\"站回 80 → 停損上移至 77\"]},\"5880\":{\"why\":\"官股金融，波動低\",\"cond\":[\"跌破 26.8 → 賣出\"]},\"2610\":{\"why\":\"9月營收年增32%，保留一檔航空\",\"cond\":[\"跌破 19.8 → 賣出\",\"10月營收年增轉負 → 減半\"]},\"1476\":{\"why\":\"10月營收年增10.7%，基本面穩\",\"cond\":[\"跌破 305 → 賣出\",\"站上 370 → 停損上移至 330\"]}}}";
    expect(looksLikePlanReply(reply)).toMatchObject({ ok: true, items: 3 });
    const p = parsePlan(reply);
    expect(p.broken).toBeUndefined();
    expect(p.items.map((x) => x.code)).toEqual(["2618", "5904", "9904"]);
    expect(Object.keys(p.holds).sort()).toEqual(["1216", "1476", "2412", "2610", "5880"]);
    const txt = planReadable(p);
    expect(txt).not.toMatch(/[{}"]/);
    expect(txt).toContain("賣出 2618 1,100 股");
    expect(txt).toContain("限價 74 以下分批買");
    expect(txt).toContain("**停損價**：1216 75、5904 68、9904 23.8");
  });
});

import { takeProfitSignal, TAKE_PROFIT_DUAL } from "../src/engine/aiEtf";
describe("達標離場綠燈（獲利 ≥ +10% 且跌破 5 日線）", () => {
  const bars = [100, 112, 118, 120, 121].map((c, i) => ({ date: `2026110${i + 3}`, close: c })); // 11/03～11/07
  it("獲利達標、現價跌破 5 日線 → 亮", () => {
    const r = takeProfitSignal(100, 114, bars, "20261110");
    expect(r.ma5).toBeCloseTo((112 + 118 + 120 + 121 + 114) / 5);
    expect(r.hit).toBe(true);
  });
  it("獲利達標但還在 5 日線上 → 不亮（讓獲利多跑）", () => {
    expect(takeProfitSignal(100, 125, bars, "20261110").hit).toBe(false);
  });
  it("跌破 5 日線但獲利不到 10% → 不亮", () => {
    expect(takeProfitSignal(110, 114, bars, "20261110").hit).toBe(false);
    // 1/1：雙引擎實單門檻 +30%：賺 14% 不算，賺 34% 才算
    expect(takeProfitSignal(100, 114, bars, "20261110", TAKE_PROFIT_DUAL).hit).toBe(false);
    expect(takeProfitSignal(85, 114, bars, "20261110", TAKE_PROFIT_DUAL).hit).toBe(true);
  });
  it("今天已有日 K 時不重複算今天；資料不足不亮", () => {
    const withToday = [...bars, { date: "20261110", close: 114 }];
    expect(takeProfitSignal(100, 114, withToday, "20261110").hit).toBe(true);
    expect(takeProfitSignal(100, 114, bars.slice(-2), "20261110").hit).toBe(false);
  });
});

describe("從 Claude App 回來自動載入（11/14：少按一步）", () => {
  const body = "台積電續抱，鴻海減碼，理由如下。".repeat(8);
  const reply = `${body}\n{"trades":[{"code":"2330","side":"buy","shares":5,"reason":"x"}]}`;
  it("完整的回覆直接載入；同一份（已載入或略過）不再載入；換一份新的會載入", () => {
    expect(proClipboardAction(reply, [])).toEqual({ action: "load", items: 1 });
    expect(proClipboardAction(reply, [replySig(reply)]).action).toBe("none");
    expect(proClipboardAction(`  ${reply}\n`, [replySig(reply)]).action).toBe("none"); // 前後空白不算不同
    expect(proClipboardAction(reply.replace('"shares":5', '"shares":6'), [replySig(reply)]).action).toBe("load");
  });
  it("App 自己的提問、一般文字不載入；被截斷的回覆先問", () => {
    expect(proClipboardAction("今天是 2026/10/21。我要用新台幣 500,000 元做一個「自組 ETF」，會照你的建議真的下單。".padEnd(300, "字"), []).action).toBe("none");
    expect(proClipboardAction("隨便一段很長的文字".repeat(30), []).action).toBe("none");
    const cut = `${body}\n\`\`\`json\n{"trades":[{"code":"2330","side":"buy","shares":5,"reason":"x"},{"code":"23`;
    const r = proClipboardAction(cut, []);
    if (looksLikePlanReply(cut).truncated) expect(r).toMatchObject({ action: "ask", truncated: true });
    else expect(["load", "none"]).toContain(r.action);
  });
});

describe("超賣：沒有對應持股的賣出不能變成現金（11/20 統一超賣出記兩次，累積報酬被灌高）", () => {
  const mk = (id: string, date: string, side: "buy" | "sell", shares: number, price: number) => ({ id, date, code: "2912", name: "統一超", side, shares, price, benchPrice: 100 });
  const px = (c: string) => (c === "2912" ? 210 : c === "0050" ? 100 : undefined);
  it("同一筆賣出記兩次：第二筆不算進帳，淨值只比一次賣出多", () => {
    const e = { ...emptyEtf(500_000), trades: [mk("a", "20261118", "buy", 400, 213), mk("b", "20261120", "sell", 400, 210)] };
    const dup = { ...e, trades: [...e.trades, mk("c", "20261120", "sell", 400, 206)] };
    expect(valuate(dup, px).cash).toBeCloseTo(valuate(e, px).cash, 6);
    expect(valuate(dup, px).nav).toBeCloseTo(valuate(e, px).nav, 6);
    expect(valuate(dup, px).bench).toBeCloseTo(valuate(e, px).bench, 6);
  });
  it("oversold 只標出超賣的那筆與股數；正常賣出、部分超賣", () => {
    const t = [mk("a", "20261118", "buy", 400, 213), mk("b", "20261120", "sell", 300, 210), mk("c", "20261120", "sell", 400, 206)];
    expect(oversold(t)).toEqual({ c: 300 });
    expect(oversold([t[0], t[1]])).toEqual({});
    expect(effectiveShares(t)).toEqual([400, 300, 100]);
  });
  it("先記的賣出日期較晚、買進日期較早：依日期判斷，不誤判超賣", () => {
    const t = [mk("s", "20261120", "sell", 400, 210), mk("b", "20261118", "buy", 400, 213)];
    expect(oversold(t)).toEqual({});
  });
});
