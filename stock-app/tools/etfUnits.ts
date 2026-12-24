// 每天存下全部 ETF 的單位數 → etf-units-hist.json（長期累積）、etf-units.json（App 下載，只留最近的）。
// 用法：node .eu-build/etfUnits.js <歷史檔> <輸出>；說明見 src/lib/etfUnits.ts
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { closedOnly, parseMisUnits, parseOfficialUnits, parseSplits, unitsText, unitsView, moveText, type EtfUnitsFile } from "../src/lib/etfUnits";
import { addDays, isWeekday, taipeiToday } from "../src/lib/dates";

const UA = { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36", Accept: "application/json, text/plain, */*" };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function json(url: string, h: Record<string, string> = {}): Promise<any> {
  for (let i = 0; i < 4; i++) {
    try { const r = await fetch(url, { headers: { ...UA, ...h }, signal: AbortSignal.timeout(30000) }); if (r.ok) return JSON.parse(await r.text()); } catch { /* 重試 */ }
    await sleep(3000 * (i + 1));
  }
  console.log("抓不到", url); return null;
}
const slash = (d: string) => `${d.slice(0, 4)}/${d.slice(4, 6)}/${d.slice(6)}`;

const [histPath = "etf-units-hist.json", outPath = "etf-units.json"] = process.argv.slice(2);
const today = taipeiToday(), hhmm = new Date(Date.now() + 8 * 3600_000).toISOString().slice(11, 16);
let h: EtfUnitsFile = { version: 1, updatedAt: "", days: [], mis: {}, off: {}, splits: [] };
if (existsSync(histPath)) h = JSON.parse(readFileSync(histPath, "utf8")); // 壞檔就停下來，不要蓋掉累積的資料
if (h.version !== 1) throw new Error("歷史檔版本不對");

// 1) MIS：今日單位數與較前日增減（上市、上櫃都有）
const mis = parseMisUnits(await json("https://mis.twse.com.tw/stock/data/all_etf.txt", { Referer: "https://mis.twse.com.tw/stock/etf_nav.jsp" }));
const closed = closedOnly(mis, today, hhmm);
for (const [c, v] of Object.entries(closed)) (h.mis[c] ??= {})[v.date] = [v.c, v.d];
console.log("MIS", Object.keys(mis).length, "檔，存下", Object.keys(closed).length, "檔，0050 日期", mis["0050"]?.date);

// 2) 官方日報：補最近 25 個平日裡還沒有的（證交所、櫃買各自抓，同時跑）
const want: string[] = []; for (let d = today; want.length < 25; d = addDays(d, -1)) if (isWeekday(d)) want.unshift(d);
const seen: Record<string, Set<string>> = { t: new Set(), o: new Set() };
const isOtc = new Set(h.otc ?? []);
for (const [c, m] of Object.entries(h.off)) for (const d of Object.keys(m)) seen[isOtc.has(c) ? "o" : "t"].add(d);
const pull = async (k: "t" | "o") => {
  const t0 = Date.now();
  for (const d of [...want].reverse()) { // 從最近的補起；櫃買常很慢，最多補 10 分鐘，剩下的明天再補
    if (seen[k].has(d)) continue;
    if (Date.now() - t0 > 600_000) { console.log(k === "t" ? "證交所" : "櫃買", "時間到，剩下的下次再補，從", d); break; }
    const j = await json(k === "t" ? `https://www.twse.com.tw/rwd/zh/fund/MI_QFIIS?date=${d}&selectType=ALLBUT0999&response=json` : `https://www.tpex.org.tw/www/zh-tw/afterTrading/dailyQuotes?date=${encodeURIComponent(slash(d))}&response=json`);
    const got = parseOfficialUnits(j, d), n = Object.keys(got).length;
    for (const [c, v] of Object.entries(got)) { (h.off[c] ??= {})[d] = v; if (k === "o") isOtc.add(c); }
    if (n) seen[k].add(d);
    console.log(k === "t" ? "證交所" : "櫃買", d, n);
    await sleep(2000);
  }
};
// 3) 分割／反分割（證交所：已恢復買賣＋預告；櫃買：分割、反分割結果）
const range = [addDays(today, -400), addDays(today, 60)];
const splits = async () => {
  const [a, b, c, d] = await Promise.all([
    json(`https://www.twse.com.tw/rwd/zh/split/TWTCAU?startDate=${range[0]}&endDate=${range[1]}&response=json`),
    json(`https://www.twse.com.tw/rwd/zh/split/TWTC9U?startDate=${range[0]}&endDate=${range[1]}&response=json`),
    ...["etfSplitRslt", "etfRvsRslt"].map((x) => json(`https://www.tpex.org.tw/www/zh-tw/bulletin/${x}?startDate=${encodeURIComponent(slash(range[0]))}&endDate=${encodeURIComponent(slash(range[1]))}&response=json`)),
  ]);
  for (const s of [a, b, c, d].flatMap(parseSplits)) if (!h.splits.some((x) => x.code === s.code && x.resume === s.resume)) h.splits.push(s);
  h.splits.sort((x, y) => x.resume.localeCompare(y.resume));
  console.log("分割", JSON.stringify(h.splits));
};
await Promise.all([pull("t"), pull("o"), splits()]);

// 交易日：官方日報有資料的日子，加上 0050 收盤後的日期
h.days = [...new Set([...h.days, ...seen.t, ...seen.o, ...(closed["0050"] ? [closed["0050"].date] : [])])].sort().slice(-500);
h.otc = [...isOtc].sort();
h.updatedAt = new Date().toISOString();
const keep = (m: Record<string, any>, n: number) => Object.fromEntries(Object.entries(m).sort(([a], [b]) => a.localeCompare(b)).slice(-n));
const trim = (x: Record<string, Record<string, any>>, n: number) => Object.fromEntries(Object.entries(x).map(([c, m]) => [c, keep(m, n)]));
const hist = { ...h, mis: trim(h.mis, 500), off: trim(h.off, 500) };
const from = h.days.at(-16) ?? "";
const recent = <T,>(x: Record<string, Record<string, T>>) => Object.fromEntries(Object.entries(x).map(([c, m]) => [c, Object.fromEntries(Object.entries(m).filter(([d]) => d >= from))]).filter(([, m]) => Object.keys(m as object).length)) as Record<string, Record<string, T>>;
const out: EtfUnitsFile = { version: 1, updatedAt: h.updatedAt, days: h.days.slice(-16), mis: recent(h.mis), off: recent(h.off), splits: h.splits.filter((s) => s.resume >= addDays(from || today, -15)) };
if (Object.keys(out.mis).length < 200 || out.days.length < 6) throw new Error(`資料太少（${Object.keys(out.mis).length} 檔、${out.days.length} 天），不更新`);
writeFileSync(histPath, JSON.stringify(hist));
writeFileSync(outPath, JSON.stringify(out));

const all = Object.keys(out.mis).map((c) => [c, unitsView(c, out)!] as const);
const line = (c: string) => { const v = unitsView(c, out); return v ? `${c} ${v.date} ${unitsText(v.units)} ${v.day === undefined ? "—" : moveText(v.day).t}｜5日 ${v.d5 === undefined ? "累積中" : moveText(v.d5).t}` : `${c} —`; };
console.log("輸出", all.length, "檔，5 日有數字", all.filter(([, v]) => v.d5 !== undefined).length, "交易日", out.days.join(","), "大小", JSON.stringify(out).length);
for (const c of ["00406A", "0050", "00631L", "00632R", "00981A", "0056", "00679B", "006201", "0053"]) console.log("  ", line(c));
console.log("單日變動最大", all.filter(([, v]) => v.day).sort((a, b) => Math.abs(b[1].day!) - Math.abs(a[1].day!)).slice(0, 8).map(([c]) => line(c)).join(" / "));
console.log("5日變動最大", all.filter(([, v]) => v.d5).sort((a, b) => Math.abs(b[1].d5!) - Math.abs(a[1].d5!)).slice(0, 8).map(([c]) => line(c)).join(" / "));
console.log("0053 官方序列", JSON.stringify(h.off["0053"]));
