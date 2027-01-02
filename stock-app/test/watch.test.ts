import { describe, expect, it } from "vitest";
import type { BtDay } from "../src/engine/backtest";
import { defensiveReport } from "../src/engine/defReport";
import { buildAutoSig } from "../src/engine/autoSig";
import { runWatch, WATCH } from "../src/engine/watch";
import { aPicks, buildCtx, DUAL, DUALPLUS, GROWTH, growthPicks } from "../src/engine/steady";
import { aPicksLB, growthPicksLB } from "../src/engine/longbtGrowth";
import { prevYm, revTable, type RevEntry } from "../src/engine/revHist";
import { valuate } from "../src/engine/aiEtf";
import { weekdaysBack } from "../src/lib/dates";
import type { FRow, QRow } from "../src/data/twLoader";

// 合成資料：2001～2010 每天穩定上漲，2011～2020 每天 ±5% 亂跳，2021～2030 下跌，0050 緩漲
function makeDays(n = 200): BtDay[] {
  const dates = weekdaysBack("20261023", n);
  const codes = [...Array.from({ length: 30 }, (_, k) => String(2001 + k)), "0050"];
  const price = new Map(codes.map((c) => [c, 100]));
  const days: BtDay[] = [];
  for (let t = dates.length - 1, step = 0; t >= 0; t--, step++) {
    const quotes: QRow[] = [], flows: FRow[] = [];
    for (const [k, c] of codes.entries()) {
      const p0 = price.get(c)!;
      const r = c === "0050" ? 0.001 : k < 10 ? 0.002 + (k % 3) * 0.0003 : k < 20 ? 0.002 + (step % 2 ? 0.05 : -0.05) : -0.004;
      const p = +(p0 * (1 + r)).toFixed(4);
      price.set(c, p);
      quotes.push([c, `股${c}`, p, +(p - p0).toFixed(4), 5e8, 1e6]);
      flows.push([c, 0, 0, 0]);
    }
    days.push({ date: dates[t], quotes, flows, tpexCodes: new Set() });
  }
  return days.reverse();
}
const companies = Array.from({ length: 30 }, (_, k) => ({ code: String(2001 + k), name: "", industry: `產業${k % 6}` }));
const days = makeDays();
const startAt = days[40].date; // 新到舊，索引 40 ＝ 倒數第 41 個交易日

describe("N5 觀察組合", () => {
  it("開始日還沒到（資料裡沒有）：回傳空的組合，不報錯", () => {
    const v = runWatch(days, companies, { start: "29990101", now: 0 });
    expect(v.trades).toEqual([]);
    expect(v.asOf).toBe("");
    expect(v.budget).toBe(WATCH.budget);
  });

  const v = runWatch(days, companies, { start: startAt, now: 0 });
  it("第一次決定隔天才成交；0050 約五成、方案 A 約五成；不放空、現金不為負", () => {
    expect(v.trades.length).toBeGreaterThan(0);
    const dates = [...new Set(v.trades.map((t) => t.date))].sort();
    expect(dates[0] > startAt).toBe(true);
    const val = valuate(v, (c) => v.last[c]?.close);
    expect(val.cash).toBeGreaterThanOrEqual(0);
    expect(val.missing).toEqual([]);
    const b = v.trades.filter((t) => t.code === "0050" && t.side === "buy").reduce((s, t) => s + t.shares * t.price, 0);
    expect(b / val.nav).toBeGreaterThan(0.35);
    expect(b / val.nav).toBeLessThan(0.65);
    expect(v.trades.every((t) => t.shares > 0 && Number.isInteger(t.shares) && t.price > 0 && t.benchPrice > 0)).toBe(true);
    // 方案 A 只挑平滑上漲的 2001～2010，不挑亂跳與下跌的
    const picks = new Set(v.trades.filter((t) => t.code !== "0050").map((t) => +t.code));
    expect(picks.size).toBeGreaterThan(0);
    expect([...picks].every((c) => c >= 2001 && c <= 2010)).toBe(true);
  });

  it("淨值逐日記錄、報酬為正（資料是上漲的）；說明有寫本日選股", () => {
    expect(v.nav.length).toBeGreaterThan(10);
    expect(v.nav.at(-1)!.nav).toBeGreaterThan(WATCH.budget);
    expect(v.asOf).toBe(days[0].date);
    expect(v.notes.some((n) => n.text.includes("重新選股"))).toBe(true);
  });

  it("明天要調整的股票 pending：最後一個資料日有判斷就有，數量為整數、買賣方向與目標一致；plan.nextStock 是目標比重合計", () => {
    expect(v.plan?.nextStock).toBeGreaterThan(0);
    expect(v.plan!.nextStock!).toBeLessThanOrEqual(1.0001);
    for (const o of v.pending) {
      expect(Number.isInteger(o.shares) && o.shares > 0).toBe(true);
      expect(o.placed).toBe(v.asOf);
      expect(["buy", "sell"]).toContain(o.side);
    }
  });
  it("每天重新選股（不是每 5 天）：每個資料日都有「重新選股」說明", () => {
    const n = v.notes.filter((x) => x.text.includes("重新選股")).length;
    expect(n).toBeGreaterThanOrEqual(v.nav.length - 1);
  });

  it("輸出調整時程 plan：N5 每天（1）、最近判斷日是最後一個資料日；攻守輪動 5、AI 20", () => {
    expect(v.plan).toMatchObject({ every: 1, lastDecision: v.asOf });
    expect(runWatch(days, companies, { start: startAt, now: 0, mode: "lead" }).plan?.every).toBe(1);
    expect(runWatch(days, companies, { start: startAt, now: 0, mode: "wide" }).plan?.every).toBe(1);
    const rg = runWatch(days, companies, { start: startAt, now: 0, mode: "regime" }).plan!;
    expect(rg.every).toBe(5);
    expect(rg.lastDecision && rg.lastDecision <= v.asOf).toBe(true);
    expect(runWatch(days, companies, { start: startAt, now: 0, mode: "ai" }).plan?.every).toBe(20);
  });

  it("剛轉強＋Claude 否決（11/30）：沒有否決時和剛轉強一樣；否決剛轉強買過的股票後就不會買它", () => {
    const t = runWatch(days, companies, { start: startAt, now: 0, mode: "turn" });
    const p0 = runWatch(days, companies, { start: startAt, now: 0, mode: "turnplus", vetoes: [] });
    expect(p0.trades).toEqual(t.trades);
    const bought = t.trades.find((x) => x.side === "buy");
    if (bought) {
      const p1 = runWatch(days, companies, { start: startAt, now: 0, mode: "turnplus", vetoes: [{ code: bought.code, from: startAt, reason: "測試" }] });
      expect(p1.trades.some((x) => x.code === bought.code && x.side === "buy")).toBe(false);
      expect(p1.vetoes?.map((x) => x.code)).toContain(bought.code);
    }
  });

  it("實單規則＋續抱（11/30）：和實單規則一樣每 5 日判斷，可以算出結果、重算一樣", () => {
    const k = runWatch(days, companies, { start: startAt, now: 0, mode: "realkeep" });
    expect(k.plan?.every).toBe(5);
    expect(k.asOf).toBe(v.asOf);
    expect(runWatch(days, companies, { start: startAt, now: 0, mode: "realkeep" }).trades).toEqual(k.trades);
  });

  it("結果是穩定的：用同樣資料重算，結果一樣（不需要保存狀態）", () => {
    const again = runWatch(days, companies, { start: startAt, now: 0 });
    expect(again.trades).toEqual(v.trades);
    expect(again.nav).toEqual(v.nav);
  });

  describe("全個股（不限檔數、每天局部修正）", () => {
    const w = runWatch(days, companies, { start: startAt, now: 0, mode: "wide" });
    it("沒有 0050 部位；只持有平滑上漲的個股，不挑亂跳與下跌的；現金不為負", () => {
      expect(w.trades.length).toBeGreaterThan(0);
      expect(w.trades.some((t) => t.code === "0050")).toBe(false);
      const codes = new Set(w.trades.map((t) => +t.code));
      expect([...codes].every((c) => c >= 2001 && c <= 2010)).toBe(true);
      const val = valuate(w, (c) => w.last[c]?.close);
      expect(val.cash).toBeGreaterThanOrEqual(0);
      expect(val.marketValue / val.nav).toBeGreaterThan(0.5);
    });
    it("檔數不設上限：所有通過的都持有（合成資料裡 10 檔都在）", () => {
      const held = new Set<string>();
      for (const t of w.trades) { if (t.side === "buy") held.add(t.code); }
      expect(held.size).toBeGreaterThanOrEqual(8);
    });
    it("每天重新判斷、只做局部修正：不是每天都換一堆（交易日數遠少於每檔每天都交易）", () => {
      const days = new Set(w.trades.map((t) => t.date)).size;
      const perDay = w.trades.length / Math.max(1, days);
      expect(w.nav.length).toBeGreaterThan(10);
      expect(w.trades.length).toBeLessThan(w.nav.length * 3);
      expect(perDay).toBeLessThan(10);
    });
    it("結果穩定：同樣資料重算一樣；說明有寫本日判斷", () => {
      const again = runWatch(days, companies, { start: startAt, now: 0, mode: "wide" });
      expect(again.trades).toEqual(w.trades);
      expect(w.notes.at(-1)!.text).toContain("本日判斷");
    });
  });

  describe("攻守輪動 R1", () => {
    const r = runWatch(days, companies, { start: startAt, now: 0, mode: "regime" });
    it("有 0050 也有個股；多頭（0050 站上 60 日線）時 0050 約七成；現金不為負", () => {
      expect(r.trades.length).toBeGreaterThan(0);
      const val = valuate(r, (c) => r.last[c]?.close);
      expect(val.cash).toBeGreaterThanOrEqual(0);
      const b = r.trades.filter((t) => t.code === "0050" && t.side === "buy").reduce((s, t) => s + t.shares * t.price, 0);
      expect(b / val.nav).toBeGreaterThan(0.55);
      expect(b / val.nav).toBeLessThan(0.85);
      expect(r.trades.some((t) => t.code !== "0050")).toBe(true);
    });
    it("說明寫出市場狀態；結果穩定", () => {
      expect(r.notes.some((n) => n.text.includes("市場狀態：進攻"))).toBe(true);
      const again = runWatch(days, companies, { start: startAt, now: 0, mode: "regime" });
      expect(again.trades).toEqual(r.trades);
    });
  });

  describe("權值強化", () => {
    const r = runWatch(days, companies, { start: startAt, now: 0, mode: "lead" });
    it("每天重新判斷：每個資料日都有「本日判斷」說明", () => {
      expect(r.notes.filter((x) => x.text.includes("本日判斷")).length).toBeGreaterThanOrEqual(r.nav.length - 1);
    });
    it("全部是個股、不買 0050；下跌的股票不持有；現金不為負", () => {
      expect(r.trades.length).toBeGreaterThan(0);
      expect(r.trades.some((t) => t.code === "0050")).toBe(false);
      const val = valuate(r, (c) => r.last[c]?.close);
      expect(val.cash).toBeGreaterThanOrEqual(0);
      const held = new Map<string, number>();
      for (const t of r.trades) held.set(t.code, (held.get(t.code) ?? 0) + (t.side === "buy" ? t.shares : -t.shares));
      for (let k = 20; k < 30; k++) expect(held.get(String(2001 + k)) ?? 0).toBe(0); // 2021～2030 一路下跌
      expect([...held.values()].filter((x) => x > 0).length).toBeGreaterThan(5);
    });
    it("永遠滿倉：股票市值約佔淨值 9 成以上", () => {
      const val = valuate(r, (c) => r.last[c]?.close);
      expect(val.marketValue / val.nav).toBeGreaterThan(0.9);
    });
    it("說明寫出目標持股；結果穩定", () => {
      expect(r.notes.some((n) => n.text.includes("目標持股"))).toBe(true);
      const again = runWatch(days, companies, { start: startAt, now: 0, mode: "lead" });
      expect(again.trades).toEqual(r.trades);
    });
  });

  describe("AI 供應鏈", () => {
    // 合成資料裡沒有 AI 清單的代號：改用一份含 2330、2317、2454 的資料
    const dates = weekdaysBack("20261023", 200);
    const codes = ["2330", "2317", "2454", "2001", "0050"];
    const px = (i: number, k: number) => +(100 * (1 + 0.002 * (dates.length - i) * (k === 4 ? 0.5 : 1))).toFixed(4);
    const aiDays: BtDay[] = dates.map((d, i) => ({
      date: d, tpexCodes: new Set<string>(), flows: [],
      quotes: codes.map((code, k): QRow => [code, `股${code}`, px(i, k), i + 1 < dates.length ? +(px(i, k) - px(i + 1, k)).toFixed(4) : 0, 5e8, 1e6]),
    })); // weekdaysBack 是新到舊，和 BtDay[] 的順序相同
    const aiCompanies = [
      { code: "2330", name: "台積電", industry: "半導體", capital: 2.6e11 }, { code: "2317", name: "鴻海", industry: "其他電子", capital: 1.4e11 },
      { code: "2454", name: "聯發科", industry: "半導體", capital: 1.6e10 }, { code: "2001", name: "非AI", industry: "鋼鐵", capital: 1e10 },
    ];
    const start = aiDays[60].date;
    const r = runWatch(aiDays, aiCompanies, { start, now: 0, mode: "ai" });
    it("只買 AI 清單內的股票（不買 0050、不買清單外的），台積電不超過上限、現金不為負", () => {
      expect(r.trades.length).toBeGreaterThan(0);
      expect(r.trades.every((t) => ["2330", "2317", "2454"].includes(t.code))).toBe(true);
      const val = valuate(r, (c) => r.last[c]?.close);
      expect(val.cash).toBeGreaterThanOrEqual(0);
      const tsmc = r.trades.filter((t) => t.code === "2330" && t.side === "buy").reduce((a, t) => a + t.shares * t.price, 0);
      expect(tsmc / val.nav).toBeLessThan(0.4);
    });
    it("說明寫出配置；結果穩定", () => {
      expect(r.notes.some((n) => n.text.includes("AI 供應鏈清單依市值配置"))).toBe(true);
      expect(runWatch(aiDays, aiCompanies, { start, now: 0, mode: "ai" }).trades).toEqual(r.trades);
    });
  });
});

describe("實單規則（我的實單的選股規則）", () => {
  const r = runWatch(days, companies, { start: startAt, now: 0, mode: "real" });
  it("每 5 個交易日重新判斷，說明寫出規則；不買 0050；現金不為負；結果穩定", () => {
    expect(r.plan?.every).toBe(5);
    expect(r.notes.some((n) => n.text.includes("本日判斷（每 5 個交易日）"))).toBe(true);
    expect(r.trades.some((t) => t.code === "0050")).toBe(false);
    const val = valuate(r, (c) => r.last[c]?.close);
    expect(val.cash).toBeGreaterThanOrEqual(-1);
    expect(runWatch(days, companies, { start: startAt, now: 0, mode: "real" }).trades).toEqual(r.trades);
  });
  it("最多 8 檔、單檔不超過淨值 25%（含成交後的價格變動，放寬到 30%）", () => {
    const held = new Map<string, number>();
    for (const t of r.trades) held.set(t.code, (held.get(t.code) ?? 0) + (t.side === "buy" ? t.shares : -t.shares));
    const pos = [...held].filter(([, n]) => n > 0);
    expect(pos.length).toBeLessThanOrEqual(8);
    const val = valuate(r, (c) => r.last[c]?.close);
    for (const [code, n] of pos) expect((n * (r.last[code]?.close ?? 0)) / val.nav).toBeLessThan(0.3);
  });
});

describe("剛轉強觀察組合（11/04 使用者選 T1-混合）", () => {
  const r = runWatch(days, companies, { start: startAt, now: 0, mode: "turn" });
  it("每天判斷、說明寫出規則；不買 0050；現金不為負；最多 10 檔；結果穩定", () => {
    expect(r.plan?.every).toBe(1);
    expect(r.notes.some((n) => n.text.includes("剛轉強訊號"))).toBe(true);
    expect(r.trades.some((t) => t.code === "0050")).toBe(false);
    const val = valuate(r, (c) => r.last[c]?.close);
    expect(val.cash).toBeGreaterThanOrEqual(-1);
    const held = new Map<string, number>();
    for (const t of r.trades) held.set(t.code, (held.get(t.code) ?? 0) + (t.side === "buy" ? t.shares : -t.shares));
    expect([...held].filter(([, n]) => n > 0).length).toBeLessThanOrEqual(10);
    expect(runWatch(days, companies, { start: startAt, now: 0, mode: "turn" }).trades).toEqual(r.trades);
  });
});


// 剛轉強會產生訊號的合成資料：每檔股價做週期擺盪（含法人買超），回檔後翻正才會觸發站上 20 日線＋MACD 翻正
function makeSwingDays(n = 260): BtDay[] {
  const dates = weekdaysBack("20261023", n);
  const codes = [...Array.from({ length: 30 }, (_, k) => String(2001 + k)), "0050"];
  const price = new Map(codes.map((c) => [c, 100]));
  const out: BtDay[] = [];
  for (let t = dates.length - 1, step = 0; t >= 0; t--, step++) {
    const quotes: QRow[] = [], flows: FRow[] = [];
    for (const [k, c] of codes.entries()) {
      const p0 = price.get(c)!;
      const r = c === "0050" ? 0.002 : 0.003 + 0.02 * Math.sin((2 * Math.PI * step) / 30 + k * 0.7);
      const p = +(p0 * (1 + r)).toFixed(4);
      price.set(c, p);
      quotes.push([c, `股${c}`, p, +(p - p0).toFixed(4), 5e8, 1e6]);
      flows.push([c, 2e5, 1e5, 0]);
    }
    out.push({ date: dates[t], quotes, flows, tpexCodes: new Set() });
  }
  return out.reverse();
}
describe("剛轉強 營收版 TURN+（12/6：剛轉強 v2＋近 3 月營收年增 > 0＋每天最多 2 檔）", () => {
  const sd = makeSwingDays(), st = sd[60].date;
  const mk = (bad: (i: number) => boolean) => {
    const months: { ym: string; rows: RevEntry[] }[] = [];
    for (let k = 0; k < 26; k++) months.push({ ym: prevYm("202610", k), rows: companies.map((c, i) => [c.code, bad(i) ? 400 : 1000 + (26 - k) * (40 - i), 500 + i * 20] as RevEntry) });
    return revTable(months);
  };
  it("沒有營收資料就一檔都不買新的；說明寫出營收條件", () => {
    const r0 = runWatch(sd, companies, { start: st, now: 0, mode: "turnrev" });
    expect(r0.trades.length).toBe(0);
    expect(r0.notes.some((n) => n.text.includes("剛轉強 TURN+"))).toBe(true);
    expect(runWatch(sd, companies, { start: st, now: 0, mode: "turnv2" }).trades.length).toBeGreaterThan(0); // 對照：同一份資料 v2 會買，所以上面是營收條件擋掉的
  });
  it("營收年增 ≤ 0 的股票不買；有成交；不買 0050；現金不為負；結果穩定", () => {
    const bad = (i: number) => i % 3 === 0;
    const rev = mk(bad);
    const r = runWatch(sd, companies, { start: st, now: 0, mode: "turnrev", rev });
    expect(r.trades.length).toBeGreaterThan(0);
    const badCodes = new Set(companies.filter((_, i) => bad(i)).map((c) => c.code));
    expect(r.trades.some((t) => badCodes.has(t.code))).toBe(false);
    expect(r.trades.some((t) => t.code === "0050")).toBe(false);
    expect(valuate(r, (c) => r.last[c]?.close).cash).toBeGreaterThanOrEqual(-1);
    expect(runWatch(sd, companies, { start: st, now: 0, mode: "turnrev", rev }).trades).toEqual(r.trades);
  });
  it("每天最多新增 2 檔（v2 是 4 檔）", () => {
    const rev = mk(() => false);
    const newPerDay = (v: ReturnType<typeof runWatch>) => { const held = new Set<string>(), m = new Map<string, number>(); for (const t of [...v.trades].sort((a, b) => a.date.localeCompare(b.date))) { if (t.side === "buy" && !held.has(t.code)) m.set(t.date, (m.get(t.date) ?? 0) + 1); if (t.side === "buy") held.add(t.code); else held.delete(t.code); } return Math.max(0, ...m.values()); };
    expect(newPerDay(runWatch(sd, companies, { start: st, now: 0, mode: "turnrev", rev }))).toBeLessThanOrEqual(2);
  });
});

describe("剛轉強實單 TURN+（12/6：實單用的 turnplusrev 模式＝TURN+＋Claude 否決）", () => {
  const sd = makeSwingDays(), st = sd[60].date;
  const mk = (bad: (i: number) => boolean) => {
    const months: { ym: string; rows: RevEntry[] }[] = [];
    for (let k = 0; k < 26; k++) months.push({ ym: prevYm("202610", k), rows: companies.map((c, i) => [c.code, bad(i) ? 400 : 1000 + (26 - k) * (40 - i), 500 + i * 20] as RevEntry) });
    return revTable(months);
  };
  it("營收年增 ≤ 0 的股票不買、補位名單也不列；其餘規則和 TURN+ 觀察組一致（沒有否決時成交完全相同）", () => {
    const bad = (i: number) => i % 3 === 0;
    const rev = mk(bad);
    const badCodes = new Set(companies.filter((_, i) => bad(i)).map((c) => c.code));
    const r = runWatch(sd, companies, { start: st, now: 0, mode: "turnplusrev", rev, vetoes: [] });
    expect(r.trades.length).toBeGreaterThan(0);
    expect(r.trades.some((t) => badCodes.has(t.code))).toBe(false);
    expect((r.fill ?? []).some((x) => badCodes.has(x.code))).toBe(false);
    expect(r.revMissing).toBeUndefined();
    expect(r.notes.some((n) => n.text.includes("剛轉強實單 TURN+"))).toBe(true);
    expect(r.trades).toEqual(runWatch(sd, companies, { start: st, now: 0, mode: "turnrev", rev }).trades);
  });
  it("缺營收資料：不能默默變成「全部不買」，資料要標 revMissing（App 顯示暫停買新的），而且一檔都不買", () => {
    const r = runWatch(sd, companies, { start: st, now: 0, mode: "turnplusrev", vetoes: [] });
    expect(r.trades.length).toBe(0);
    expect(r.revMissing).toBe(true);
    expect(runWatch(sd, companies, { start: st, now: 0, mode: "turnv2" }).trades.length).toBeGreaterThan(0);
  });
  it("Claude 否決的照樣不買：被否決的股票不出現在成交與補位名單", () => {
    const rev = mk(() => false);
    const base = runWatch(sd, companies, { start: st, now: 0, mode: "turnplusrev", rev, vetoes: [] });
    const first = base.trades.find((t) => t.side === "buy")!.code;
    const vetoes = [{ code: first, from: sd[sd.length - 1].date, reason: "測試否決" }]; // sd 是新到舊，最舊的一天起整段都否決
    const r = runWatch(sd, companies, { start: st, now: 0, mode: "turnplusrev", rev, vetoes });
    expect(r.trades.some((t) => t.code === first)).toBe(false);
    expect((r.fill ?? []).some((x) => x.code === first)).toBe(false);
  });
});

describe("雙引擎觀察組合（11/14 使用者同意上線：成長組五成＋低波動組五成）", () => {
  // 合成月營收：代號越小年增率越高，全部每月創高
  const months: { ym: string; rows: RevEntry[] }[] = [];
  for (let k = 0; k < 26; k++) months.push({ ym: prevYm("202610", k), rows: companies.map((c, i) => [c.code, 1000 + (26 - k) * (40 - i), 500 + i * 20] as RevEntry) });
  const rev = revTable(months);
  const r = runWatch(days, companies, { start: startAt, now: 0, mode: "dual", rev });
  const held = (v: typeof r) => { const m = new Map<string, number>(); for (const t of v.trades) m.set(t.code, (m.get(t.code) ?? 0) + (t.side === "buy" ? t.shares : -t.shares)); return [...m].filter(([, n]) => n > 0); };
  it("每 5 個交易日判斷、成長組每 20 個交易日重選；不買 0050；現金不為負；結果穩定", () => {
    expect(r.plan?.every).toBe(5);
    expect(r.plan?.band).toBe(DUAL.band);
    expect(r.notes.some((n) => n.text.includes("【成長組】重新選股"))).toBe(true);
    expect(r.notes.some((n) => n.text.includes("【成長組】沿用上次選股"))).toBe(true);
    expect(r.trades.length).toBeGreaterThan(0);
    expect(r.trades.some((t) => t.code === "0050")).toBe(false);
    expect(valuate(r, (c) => r.last[c]?.close).cash).toBeGreaterThanOrEqual(-1);
    expect(runWatch(days, companies, { start: startAt, now: 0, mode: "dual", rev }).trades).toEqual(r.trades);
    // 雙引擎實單用：最近一次判斷的目標權重與判斷日（11/15）
    expect(r.targets && Object.keys(r.targets).length).toBeGreaterThan(0);
    expect(Object.values(r.targets!).reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(1.0001);
    expect(r.targetsDate).toBe(r.plan?.lastDecision);
    // 分類標籤（11/15）：目標名單每一檔都有分類，成長組選到的是 growth（或兩組都有）
    expect(Object.keys(r.groups ?? {}).sort()).toEqual(Object.keys(r.targets!).sort());
    const g = growthPicks(buildCtx(days, companies, rev), days.length - 1);
    expect(Object.values(r.groups!).every((x) => ["growth", "steady", "both"].includes(x))).toBe(true);
    expect(Object.entries(r.groups!).some(([, x]) => x !== "steady")).toBe(g.length > 0);
  });
  it("成長組最多 20 檔、每個產業最多 6 檔，合計約五成", () => {
    const g = growthPicks(buildCtx(days, companies, rev), days.length - 1);
    expect(g.length).toBeGreaterThan(0);
    expect(g.length).toBeLessThanOrEqual(GROWTH.top);
    expect(g.reduce((a, x) => a + x.weight, 0)).toBeCloseTo(1, 6);
    const per = new Map<string, number>();
    for (const x of g) { const s = companies.find((c) => c.code === x.code)!.industry; per.set(s, (per.get(s) ?? 0) + 1); }
    expect(Math.max(...per.values())).toBeLessThanOrEqual(GROWTH.perSector);
    for (const x of g) expect(x.weight).toBeLessThanOrEqual(GROWTH.maxWeight + 1e-9);
    const val = valuate(r, (c) => r.last[c]?.close);
    expect(val.marketValue / val.nav).toBeLessThanOrEqual(1.001);
  });
  it("沒有月營收資料：成長組不選股（那一半放現金），說明寫出原因，低波動組照常", () => {
    const n = runWatch(days, companies, { start: startAt, now: 0, mode: "dual" });
    expect(n.notes.some((x) => x.text.includes("沒有下載到月營收資料"))).toBe(true);
    const val = valuate(n, (c) => n.last[c]?.close);
    expect(val.marketValue / val.nav).toBeLessThan(0.56);
    expect(held(n).length).toBeLessThanOrEqual(10);
  });
  it("預設從 DUAL.start 起算（規則定案日），不是其他組的 10/23", () => {
    expect(DUAL.start > WATCH.start).toBe(true);
    expect(runWatch(days, companies, { now: 0, mode: "dual", rev }).start).toBe(DUAL.start);
  });
});

describe("雙引擎＋（11/15：低波動組也看外資、Claude 新聞否決）", () => {
  const months: { ym: string; rows: RevEntry[] }[] = [];
  for (let k = 0; k < 26; k++) months.push({ ym: prevYm("202610", k), rows: companies.map((c, i) => [c.code, 1000 + (26 - k) * (40 - i), 500 + i * 20] as RevEntry) });
  const rev = revTable(months);
  const base = runWatch(days, companies, { start: startAt, now: 0, mode: "dualplus", rev });
  const held = (v: typeof base) => { const m = new Map<string, number>(); for (const t of v.trades) m.set(t.code, (m.get(t.code) ?? 0) + (t.side === "buy" ? t.shares : -t.shares)); return new Set([...m].filter(([, n]) => n > 0).map(([c]) => c)); };
  it("沒有否決時：和雙引擎一樣每 5 個交易日判斷、結果穩定、不輸出否決", () => {
    expect(base.plan?.every).toBe(5);
    expect(base.trades.length).toBeGreaterThan(0);
    expect(base.vetoes).toEqual([]);
    expect(runWatch(days, companies, { start: startAt, now: 0, mode: "dualplus", rev }).trades).toEqual(base.trades);
  });
  it("否決：從 from 那天起不買，已持有的那天收盤後排賣出（非判斷日也會）；until 後失效", () => {
    const code = [...held(base)][0];
    expect(code).toBeTruthy();
    const from = days[10].date; // 新到舊：倒數第 11 個交易日
    const v = runWatch(days, companies, { start: startAt, now: 0, mode: "dualplus", rev, vetoes: [{ code, from, reason: "測試：重大利空" }] });
    expect(held(v).has(code)).toBe(false);
    expect(v.trades.some((t) => t.code === code && t.side === "sell" && t.date > from)).toBe(true);
    expect(v.trades.some((t) => t.code === code && t.side === "buy" && t.date > from)).toBe(false);
    expect(v.vetoes?.map((x) => x.code)).toEqual([code]);
    expect(v.notes.some((n) => n.text.includes("新聞否決") && n.text.includes("測試：重大利空"))).toBe(true);
    expect(v.targets?.[code]).toBeUndefined();
    const ended = runWatch(days, companies, { start: startAt, now: 0, mode: "dualplus", rev, vetoes: [{ code, from: days[40].date, until: days[30].date, reason: "已過期" }] });
    expect(ended.vetoes).toEqual([]); // 最後一天已經過了 until
  });
  it("原版雙引擎不受否決清單影響", () => {
    const d = runWatch(days, companies, { start: startAt, now: 0, mode: "dual", rev, vetoes: [{ code: "2001", from: days[50].date, reason: "x" }] });
    expect(d.trades).toEqual(runWatch(days, companies, { start: startAt, now: 0, mode: "dual", rev }).trades);
    expect(d.vetoes).toBeUndefined();
  });
});

describe("雙引擎＋ 11/17：候選限定選股頁「買入」（從 rankFrom 起）", () => {
  const months: { ym: string; rows: RevEntry[] }[] = [];
  for (let k = 0; k < 26; k++) months.push({ ym: prevYm("202610", k), rows: companies.map((c, i) => [c.code, 1000 + (26 - k) * (40 - i), 500 + i * 20] as RevEntry) });
  const rev = revTable(months);
  const base = runWatch(days, companies, { start: startAt, now: 0, mode: "dualplus", rev });
  const allowSet = new Set(["2001", "2002", "2003", "2004", "2005", "2006"]);
  const switchDate = days[20].date; // 新到舊：倒數第 21 個交易日起用新規則
  const run = (extra: object = {}) => runWatch(days, companies, { start: startAt, now: 0, mode: "dualplus", rev, rankFrom: switchDate, buyAt: () => allowSet, ...extra });
  it("預設的生效日（11/17）還沒到（合成資料只到 10/23）：結果和舊規則完全一樣", () => {
    expect(DUALPLUS.rankFrom).toBe("20261117");
    expect(runWatch(days, companies, { start: startAt, now: 0, mode: "dualplus", rev, rankFrom: DUALPLUS.rankFrom }).trades).toEqual(base.trades);
  });
  it("12/3 方案 C：營收年增門檻——growthPicks 帶 minYoy 時只留年增 ≥ 門檻的；門檻很高就沒有成長組", () => {
    const c = buildCtx(days, companies, rev), j = days.length - 1;
    const all = growthPicks(c, j);
    const strict = growthPicks(c, j, new Set(), undefined, 0.2);
    expect(strict.every((x) => x.yoy3 >= 0.2)).toBe(true);
    expect(strict.length).toBeLessThanOrEqual(all.length);
    expect(growthPicks(c, j, new Set(), undefined, 1e9)).toEqual([]);
  });
  it("12/3 方案 C：yoyFrom 預設是 12/4；生效日之前結果和不加門檻一樣，之後成長組只選年增 ≥ 門檻", () => {
    expect(DUALPLUS.yoyFrom).toBe("20261204");
    expect(DUALPLUS.minYoy).toBe(0.2);
    expect(run({ yoyFrom: "20991231" }).trades).toEqual(run().trades); // 生效日還沒到＝完全沒影響
    const v = run({ yoyFrom: days[10].date, minYoy: 1e9 }); // 門檻極高：生效日起成長組變空，只剩低波動組
    const before = (t: { date: string }) => t.date <= days[10].date;
    expect(v.trades.filter(before)).toEqual(run().trades.filter(before));
    expect(v.notes.some((n) => n.text.includes("營收年增 ≥"))).toBe(true);
  });
  it("雙引擎＋預設從 DUALPLUS.rankFrom 起算（乾淨重新開始）；原版雙引擎仍從 DUAL.start", () => {
    expect(runWatch(days, companies, { now: 0, mode: "dualplus", rev }).start).toBe(DUALPLUS.rankFrom);
    expect(runWatch(days, companies, { now: 0, mode: "dual", rev }).start).toBe(DUAL.start);
    expect(DUALPLUS.rankFrom > DUAL.start).toBe(true);
  });
  it("生效日之前的成交和舊規則一樣，之後買進的都在名單內", () => {
    const v = run();
    const before = (t: { date: string }) => t.date <= switchDate; // 生效日當天收盤後才決定，隔天成交，所以 ≤ 生效日的成交都來自舊規則
    expect(v.trades.filter(before)).toEqual(base.trades.filter(before));
    const after = v.trades.filter((t) => !before(t));
    expect(after.some((t) => t.side === "buy")).toBe(true);
    for (const t of after.filter((x) => x.side === "buy")) expect(allowSet.has(t.code)).toBe(true);
    expect(Object.keys(v.targets ?? {}).every((code) => allowSet.has(code))).toBe(true);
  });
  it("生效日當天成長組多重選一次（兩組同一天換完），說明寫出候選限定", () => {
    const v = run();
    const n = v.notes.find((x) => x.date === switchDate)!;
    expect(n.text).toContain("候選限定當天選股頁「買入」");
    expect(n.text).toMatch(/【成長組】重新選股（候選限定/);
  });
  it("新規則從生效日重新算節奏：生效日做第一次判斷，之後每 5 個交易日判斷（原本的節奏只用到生效日之前）", () => {
    const v = run();
    const dates = [...days].reverse().map((d) => d.date), i0 = dates.indexOf(switchDate);
    const decisionNotes = v.notes.filter((n) => n.date >= switchDate && n.text.includes("【成長組】")).map((n) => n.date);
    expect(decisionNotes[0]).toBe(switchDate);
    expect(decisionNotes.every((d) => (dates.indexOf(d) - i0) % DUAL.every === 0)).toBe(true);
    expect(decisionNotes.length).toBeGreaterThan(2);
    // 成長組從生效日起每 20 個交易日重選
    const reselect = v.notes.filter((n) => n.date >= switchDate && /【成長組】重新選股/.test(n.text)).map((n) => n.date);
    expect(reselect.every((d) => (dates.indexOf(d) - i0) % GROWTH.every === 0)).toBe(true);
    expect(reselect[0]).toBe(switchDate);
  });
  it("名單是空的：新規則下目標全部放現金（舊持股在生效日後被賣出）", () => {
    const v = run({ buyAt: () => new Set<string>() });
    expect(Object.keys(v.targets ?? {})).toEqual([]);
    const m = new Map<string, number>();
    for (const t of v.trades) m.set(t.code, (m.get(t.code) ?? 0) + (t.side === "buy" ? t.shares : -t.shares));
    expect([...m.values()].every((n) => n <= 0)).toBe(true);
  });
  it("原版雙引擎不受影響（沒有新規則）", () => {
    const a = runWatch(days, companies, { start: startAt, now: 0, mode: "dual", rev, rankFrom: switchDate, buyAt: () => allowSet });
    expect(a.trades).toEqual(runWatch(days, companies, { start: startAt, now: 0, mode: "dual", rev }).trades);
  });
  it("選股函式：allow 限定候選；和長期回測（DB）用的複製版結果完全一致", () => {
    const c = buildCtx(days, companies, rev), j = c.N - 1;
    const g = growthPicks(c, j, new Set(), allowSet), a = aPicks(c, j, { allow: allowSet });
    expect(g.every((x) => allowSet.has(x.code))).toBe(true);
    expect([...a.keys()].every((code) => allowSet.has(code))).toBe(true);
    const gl = growthPicksLB(c, j, new Set(), false, allowSet), al = aPicksLB(c, j, allowSet);
    expect(gl.map((x) => [x.code, +x.weight.toFixed(9)])).toEqual(g.map((x) => [x.code, +x.weight.toFixed(9)]));
    expect([...al].map(([k, w]) => [k, +w.toFixed(9)])).toEqual([...a].map(([k, w]) => [k, +w.toFixed(9)]));
    // 不限定時和原本一樣
    expect(growthPicks(c, j).map((x) => x.code)).toEqual(growthPicksLB(c, j, new Set(), false).map((x) => x.code));
  });
});

describe("共識股觀察組合（11/27）", () => {
  // 2001 三組都持有、2002 兩組、2003 只有一組、0050 兩組（ETF 不買）
  const votes = () => new Map([["2001", ["N5", "全個股", "剛轉強"]], ["2002", ["N5", "雙引擎"]], ["2003", ["N5"]], ["0050", ["N5", "攻守輪動"]]]);
  const v = runWatch(days, companies, { start: startAt, now: 0, mode: "consensus", votes });
  it("只買 2 組以上同時持有的個股，不買 ETF；不到 5 檔每檔 20%、其餘現金", () => {
    const codes = new Set(v.trades.filter((t) => t.side === "buy").map((t) => t.code));
    expect([...codes].sort()).toEqual(["2001", "2002"]);
    const val = valuate(v, (c) => v.last[c]?.close);
    expect(val.cash).toBeGreaterThanOrEqual(0);
    expect(val.marketValue / val.nav).toBeGreaterThan(0.35);
    expect(val.marketValue / val.nav).toBeLessThan(0.45);
    expect(v.notes.at(-1)?.text).toContain("3 組：N5、全個股、剛轉強");
  });
  it("holdingsAt：依成交累計出某天收盤後的持股", async () => {
    const { holdingsAt } = await import("../src/engine/watch");
    const at = holdingsAt(v);
    const first = [...new Set(v.trades.map((t) => t.date))].sort()[0];
    expect(at(first).size).toBe(2);
    expect(at("19990101").size).toBe(0);
  });
});

describe("自動買賣名單 autosig", () => {
  it("最後一天的判斷和各組的 targets／pending 一致，收盤價對得上，不含其他資料", () => {
    const rev = undefined;
    const a = buildAutoSig(days, companies, { now: 0, anchor: days[3].date, keep: 30, rev });
    const d = runWatch(days, companies, { mode: "dual", now: 0 });
    expect(a.asOf).toBe(days[0].date);
    expect(a.dates).toHaveLength(30);
    const i = a.codes.indexOf("2001");
    expect(a.px.at(-1)![i]).toBeCloseTo(days[0].quotes.find((q) => q[0] === "2001")![2], 1);
    if (d.targetsDate) expect(Object.keys(a.dual[d.targetsDate]?.t ?? {}).sort()).toEqual(Object.keys(d.targets!).sort());
    expect(Object.keys(a.real)).toEqual([days[3].date]);
    expect(Object.keys(a.turn)).toEqual([days[0].date]); // 觀察組 10/23 起算，合成資料只有最後一天
    expect(Object.keys(a).sort()).toEqual(["asOf", "codes", "dates", "dual", "generatedAt", "names", "px", "real", "realEvery", "revMissing", "sectors", "turn", "version"]);
  });
});
describe("防禦股回測", () => {
  it("分開統計，報酬和收盤價算的一致", () => {
    const cs = companies.map((c) => ({ ...c, industry: +c.code <= 2005 ? "金融保險" : c.industry }));
    const r = defensiveReport(days, cs, 22);
    expect(r[0]).toContain(`算到 ${days[0].date}`);
    expect(r.find((x) => x.startsWith("全部大型股・防禦股"))).toMatch(/1日 105筆 平均\+0\.2\d% .*上漲100%/);
  });
});
