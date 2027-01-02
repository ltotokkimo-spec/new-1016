// GitHub Actions 每天跑：下載約 2 年的證交所／櫃買資料（有快取，之後只補新的一天），
// 用 App 的評分規則做回測，輸出 backtest.json 給 App 下載。
// 執行：npx vite build --ssr tools/backtest.ts --outDir .bt-build && node .bt-build/backtest.js <快取資料夾> <輸出檔>
import fs from "node:fs";
import path from "node:path";
import { TwLoader } from "../src/data/twLoader";
import { runBacktest, type BtDay } from "../src/engine/backtest";
import { formatFactors, runFactors } from "../src/engine/factors";
import { formatCompare, runScoreCompare } from "../src/engine/scoreCompare";
import { AI_CODES, aiTargets, buildCtx, formatSteady, runSteady } from "../src/engine/steady";
import { defensiveReport } from "../src/engine/defReport";
import { buildAutoSig } from "../src/engine/autoSig";
import { runWatch, WATCH } from "../src/engine/watch";
import { runActiveTrack } from "../src/engine/activeTrack";
import { tiltDays, type TiltCount } from "../src/lib/activeEtf";
import { runQuad } from "../src/engine/quad";
import { buildMaGap } from "../src/engine/maGap";
import { buildCandFile } from "../src/engine/candFile";
import { knownYm, parseRevHtml, prevYm, revTable, type RevEntry, type RevTable } from "../src/engine/revHist";
import { adjustedSeries, indicators } from "../src/engine/turning";
import { addDays, taipeiToday, usLatestSession, weekdaysBack } from "../src/lib/dates";
import { buildTwInputs } from "../src/data/twLoader";
import { isCommonStock, isEtf } from "../src/data/tw";
import { MIN_VALUE, scoreStocks } from "../src/engine/score";
import { adjustReturns, exEventsFromDays, exRefOn, mergeEx, parseTpexExright, parseTwt49u, type ExMap } from "../src/engine/exdiv";
import { appendPicks, applyFinal, baselineOf, type BaseStat, type PickH, assertAppendOnly, assertFinalAppendOnly, BOOK_INFO, emptyFinal, emptyLog, freezeResults, freshTagSource, compare10, type PickPerf, pickTagsOf, type TagSources, type FinalLog, ETF_TOP_N, evaluatePick, PICK_NOTIONAL, PICK_STOP, FEE_RATE, FEE_MIN_LOT, FEE_MIN_ODD, sortPerfRows, TAX_STOCK, TAX_ETF, toCsv, US_FEE_RATE, US_NOTIONAL, type PathPoint, type PickBook, type PickLog, type PickPerfFile } from "../src/engine/pickLog";
import { UsLoader } from "../src/data/usLoader";
import type { KV } from "../src/lib/kv";

const [cacheDir = ".bt-cache", outFile = "backtest.json", factorsFile = "factors.json", compareFile = "scorecompare.json", steadyFile = "steady.json", watchFile = "n5.json", wideFile = "wide.json", regimeFile = "regime.json", leadFile = "lead.json", aiFile = "ai.json", realFile = "real.json", turnFile = "turn.json", dualFile = "dual.json", quadFile = "quad.json", dualPlusFile = "dualplus.json", consFile = "consensus.json", momFile = "mom.json", activeHistFile = "active-etf-hist.json", activeTrackFile = "active-track.json", fiiFile = "fii.json", bigFile = "big.json", realKeepFile = "realkeep.json", turnPlusFile = "turnplus.json", turnV2File = "turnv2.json", turnRevFile = "turnrev.json", turnPlusRevFile = "turnplusrev.json", maGapFile = "magap.json", candFile = "candidates.json"] = process.argv.slice(2);
fs.mkdirSync(cacheDir, { recursive: true });

const fileKV = (dir: string): KV => {
  const f = (k: string) => path.join(dir, encodeURIComponent(k) + ".json");
  return {
    async get(k) { try { return JSON.parse(fs.readFileSync(f(k), "utf8")); } catch { return undefined; } },
    async set(k, v) { fs.writeFileSync(f(k), JSON.stringify(v)); },
    async del(k) { fs.rmSync(f(k), { force: true }); },
    async keys() { return fs.readdirSync(dir).map((x) => decodeURIComponent(x.replace(/\.json$/, ""))); },
  };
};

// 證交所 5 秒超過 3 次會封鎖，間隔 2 秒；櫃買 1 秒
const GAP: Record<string, number> = { "www.twse.com.tw": 2100, "www.tpex.org.tw": 1100, "openapi.twse.com.tw": 800 };
const last = new Map<string, Promise<void>>();
let requests = 0;
async function fetcher(url: string): Promise<any> {
  const host = new URL(url).host;
  const prev = last.get(host) ?? Promise.resolve();
  const mine = prev.then(() => new Promise<void>((r) => setTimeout(r, GAP[host] ?? 500)));
  last.set(host, mine);
  await prev;
  for (let a = 0; ; a++) {
    try {
      requests++;
      const r = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0", Accept: "application/json" }, signal: AbortSignal.timeout(60_000) });
      if (!r.ok) throw new Error(`HTTP ${r.status} ${url}`);
      return await r.json();
    } catch (e) {
      if (a >= 5) throw e;
      // 證交所連續請求太多會暫時重置連線：等久一點再試（10、20、40、60、60 秒）
      await new Promise((r) => setTimeout(r, Math.min(60_000, 10_000 * 2 ** a)));
    }
  }
}

/** 美股（Nasdaq、CNBC）：用瀏覽器的 User-Agent；失敗只重試 2 次，不要像證交所那樣等很久（美股失敗不影響台股） */
async function usFetcher(url: string): Promise<any> {
  for (let a = 0; ; a++) {
    try {
      requests++;
      const r = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36", Accept: "application/json, text/plain, */*", "Accept-Language": "en-US,en;q=0.9" }, signal: AbortSignal.timeout(25_000) });
      if (!r.ok) throw new Error(`HTTP ${r.status} ${url}`);
      return await r.json();
    } catch (e) {
      if (a >= 2) throw e;
      await new Promise((r) => setTimeout(r, 3000 * (a + 1)));
    }
  }
}

const t0 = Date.now();
const log = (...a: unknown[]) => console.log(`[${Math.round((Date.now() - t0) / 1000)}s]`, ...a);

async function main() {
const loader = new TwLoader(fetcher, fileKV(cacheDir));
const companies = await loader.companies();
log("公司產業別", companies.length);

const today = taipeiToday();
const weekdays = weekdaysBack(today, 520); // 約 2 年；從最新往回下載，已下載的有快取
// 第一次要下載很多天：超過時間預算就先用已有的天數算（新到舊連續），進度已存在快取，下一次接著下載
const budgetMs = Number(process.env.BT_BUDGET_MIN ?? 80) * 60_000;
const days: BtDay[] = [];
const taiexClose = new Map<string, number>(); // 加權指數每日收盤（推薦績效的對照）
let k = 0;
for (const d of weekdays) {
  k++;
  if (Date.now() - t0 > budgetMs) { log(`超過下載時間預算，先用已下載的 ${days.length} 個交易日（其餘下次接著下載）`); break; }
  let qa, qb, fa, fb;
  try {
    [qa, qb] = await Promise.all([loader.twseQuotes(d), loader.tpexQuotes(d)]);
    if (!qa) continue; // 休市或今天還沒公布
    [fa, fb] = await Promise.all([loader.twseFlows(d), loader.tpexFlows(d)]);
  } catch (e) {
    // 單日下載失敗（證交所連線被重置）：最新的日子一定要成功，更舊的就先用已下載的（新到舊連續），進度已存快取，下次接著下載
    if (days.length < 60) throw e;
    log(`${d} 下載失敗，先用已下載的 ${days.length} 個交易日（其餘下次接著下載）：`, e);
    break;
  }
  days.push({ date: d, quotes: [...qa.rows, ...(qb?.rows ?? [])], tpexCodes: new Set((qb?.rows ?? []).map((r) => r[0])), flows: [...(fa ?? []), ...(fb ?? [])] });
  const tw = qa.indices?.find((x) => x.name === "發行量加權股價指數");
  if (tw && tw.close > 0) taiexClose.set(d, tw.close);
  if (k % 10 === 0) log(`已處理 ${k}/${weekdays.length} 個平日，交易日 ${days.length}，網路請求 ${requests}`);
}
log("交易日", days.length, "最新", days[0]?.date, "最舊", days[days.length - 1]?.date);
if (days.length < 60) throw new Error("交易日太少，資料可能下載失敗");

// 除權息還原（11/9）：從每日行情找出除權息事件；評分用還原後的漲跌幅（App 下載 exdiv.json 用同一份事件）
// 上市：證交所官方「除權除息計算結果表」（行情在除權息當天漲跌欄只標 X，推算不可靠）；上櫃：櫃買官方計算結果表（抓不到才用推算）
const exInferred = exEventsFromDays(days);
let exTwse: ExMap = {}, twseOk = false;
{
  const fmt = (d: Date) => d.toISOString().slice(0, 10).replace(/-/g, "");
  const end = new Date(`${days[0].date.slice(0, 4)}-${days[0].date.slice(4, 6)}-${days[0].date.slice(6)}T00:00:00Z`);
  for (let k = 0; k < 5; k++) { // 近 15 個月，每段 3 個月
    const e = new Date(end.getTime() - k * 92 * 864e5), st = new Date(e.getTime() - 91 * 864e5);
    const urls = [`https://www.twse.com.tw/rwd/zh/exRight/TWT49U?response=json&startDate=${fmt(st)}&endDate=${fmt(e)}`, `https://www.twse.com.tw/exchangeReport/TWT49U?response=json&strDate=${fmt(st)}&endDate=${fmt(e)}`];
    for (const u of urls) {
      try {
        const j = await fetcher(u);
        const part = parseTwt49u(j);
        const n = Object.values(part).reduce((a, v) => a + v.length, 0);
        log(`證交所除權除息 ${fmt(st)}～${fmt(e)}：${n} 筆（${u.includes("/rwd/") ? "rwd" : "exchangeReport"}）`);
        if (n > 0 || j?.stat === "OK") { exTwse = mergeEx(part, exTwse); twseOk = true; break; }
      } catch (err) { log(`證交所除權除息下載失敗：${String(err).slice(0, 120)}`); }
    }
  }
}
// 上櫃：櫃買中心「除權除息計算結果表」（上櫃行情除權息當天漲跌欄不是數字，推算抓不到）
let exTpex: ExMap = {}, tpexOk = false;
{
  const end = new Date(`${days[0].date.slice(0, 4)}-${days[0].date.slice(4, 6)}-${days[0].date.slice(6)}T00:00:00Z`);
  const ymd = (d: Date, roc: boolean) => { const [y, m, dd] = d.toISOString().slice(0, 10).split("-"); return `${roc ? Number(y) - 1911 : y}/${m}/${dd}`; };
  for (let k = 0; k < 5; k++) {
    const e = new Date(end.getTime() - k * 92 * 864e5), st = new Date(e.getTime() - 91 * 864e5);
    const urls = [
      `https://www.tpex.org.tw/www/zh-tw/bulletin/exDailyQ?startDate=${encodeURIComponent(ymd(st, false))}&endDate=${encodeURIComponent(ymd(e, false))}&response=json`,
      `https://www.tpex.org.tw/web/stock/exright/dailyquo/exDailyQ_result.php?l=zh-tw&d=${encodeURIComponent(ymd(st, true))}&ed=${encodeURIComponent(ymd(e, true))}&o=json`,
    ];
    for (const u of urls) {
      try {
        const j = await fetcher(u);
        const part = parseTpexExright(j);
        const n = Object.values(part).reduce((a, v) => a + v.length, 0);
        log(`櫃買除權除息 ${ymd(st, false)}～${ymd(e, false)}：${n} 筆（${u.includes("/www/") ? "www" : "web"}）` + (n ? "" : ` 欄位 ${JSON.stringify(j?.tables?.[0]?.fields ?? j?.fields ?? Object.keys(j ?? {})).slice(0, 300)} 首列 ${JSON.stringify((j?.tables?.[0]?.data ?? j?.aaData ?? [])[0] ?? null).slice(0, 300)}`));
        if (n > 0) { exTpex = mergeEx(part, exTpex); tpexOk = true; break; }
      } catch (err) { log(`櫃買除權除息下載失敗：${String(err).slice(0, 120)}`); }
    }
  }
}
const twseCodes = new Set(days[0].quotes.map((q) => q[0]).filter((c) => !days[0].tpexCodes.has(c)));
// 證交所資料抓不到時，上市的不還原（不用不可靠的推算）；櫃買抓得到時上櫃也只用官方
const skip = new Set([...twseCodes, ...(tpexOk ? days[0].tpexCodes : [])]);
const exAll = mergeEx(mergeEx(exTpex, exTwse), exInferred, skip);
log(`除權息來源：上市 ${twseOk ? "證交所官方" : "抓不到，上市不還原"}；上櫃 ${tpexOk ? "櫃買官方" : "行情推算"}。樣本：` + ["00406A", "0056", "00878", "2330", "00679B", "00687B", "6488"].map((c) => `${c} ${JSON.stringify((exAll[c] ?? []).slice(-2))}`).join("；"));
{
  const cut = days[Math.min(days.length - 1, 260)].date; // App 只需要約一年（配息資訊）＋三個月（評分還原）
  const ev: ExMap = {};
  let n = 0;
  for (const [code, list] of Object.entries(exAll)) { const l = list.filter((e) => e[0] > cut); if (l.length) { ev[code] = l; n += l.length; } }
  fs.writeFileSync("exdiv.json", JSON.stringify({ version: 1, asOf: days[0].date, from: cut, source: "證交所、櫃買中心每日收盤行情（參考價與前一日收盤的差）", ev }));
  log(`除權息事件：${Object.keys(ev).length} 檔、${n} 次（${cut} 之後）；00406A：${JSON.stringify(ev["00406A"]?.slice(-3) ?? [])}`);
}
const r = runBacktest(days, companies, { ex: exAll });
// 驗證還原有沒有讓評分變差：同一段期間，還原前（原始收盤）vs 還原後
try {
  const raw = runBacktest(days, companies);
  const line = (name: string, x: typeof r) => (["stocks", "etf"] as const).map((k) => { const b = x[k].groups["買入"], a = x[k].groups["全部"]; return `${k === "stocks" ? "個股" : "ETF"} 買入 5日 ${(b[5]!.avg * 100).toFixed(2)}%（贏過一半 ${(b[5]!.beat * 100).toFixed(1)}%、n=${b[5]!.n}）20日 ${(b[20]!.avg * 100).toFixed(2)}%（贏過一半 ${(b[20]!.beat * 100).toFixed(1)}%）｜全部 20日 ${(a[20]!.avg * 100).toFixed(2)}%`; }).map((t) => `${name}｜${t}`);
  for (const t of [...line("除權息還原前", raw), ...line("除權息還原後", r)]) log(t);
} catch (e) { log("除權息還原比較失敗（不影響回測）：", e); }
fs.writeFileSync(outFile, JSON.stringify(r));
// 因子分析（研究用，不影響 App 的評分）：失敗也不能讓回測失敗
try {
  const fr = runFactors(days, companies);
  fs.writeFileSync(factorsFile, JSON.stringify(fr));
  for (const line of formatFactors(fr)) log(line);
} catch (e) { log("因子分析失敗（不影響回測）：", e); }
// 新舊評分對照（研究用）：同樣失敗也不能讓回測失敗
try {
  const cr = runScoreCompare(days, companies);
  fs.writeFileSync(compareFile, JSON.stringify(cr));
  for (const line of formatCompare(cr)) log(line);
} catch (e) { log("評分對照失敗（不影響回測）：", e); }
// 歷史月營收（雙引擎的成長組用，使用者 11/14 同意上線）：公開資訊觀測站每月一頁（Big5），已公布滿一段時間的月份存快取。
// 下載失敗不影響其他回測：少了營收，雙引擎的成長組那一半會先放現金，說明裡會寫。
let rev: RevTable | undefined;
try {
  const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36";
  const dec = new TextDecoder("big5");
  const latestYm = knownYm(days[0].date), firstYm = prevYm(days[days.length - 1].date.slice(0, 6), 8);
  const todayYmd = taipeiToday();
  const months: { ym: string; rows: RevEntry[] }[] = [];
  let hit = 0, got = 0, bad = 0;
  for (let ym = firstYm; ym <= latestYm; ym = prevYm(ym, -1)) {
    for (const mk of ["sii", "otc"] as const) {
      const file = path.join(cacheDir, `rev-${mk}-${ym}.json`);
      let rows: RevEntry[] | undefined;
      try { rows = JSON.parse(fs.readFileSync(file, "utf8")); hit++; } catch { /* 沒有快取 */ }
      if (!rows) {
        const roc = `${Number(ym.slice(0, 4)) - 1911}_${Number(ym.slice(4))}`;
        for (const host of ["mopsov.twse.com.tw", "mops.twse.com.tw"]) {
          try {
            requests++;
            const r = await fetch(`https://${host}/nas/t21/${mk}/t21sc03_${roc}_0.html`, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(40_000) });
            if (!r.ok) throw new Error(`HTTP ${r.status}`);
            const parsed = parseRevHtml(dec.decode(await r.arrayBuffer()));
            if (parsed.length < 300) throw new Error(`只解析到 ${parsed.length} 家`);
            rows = parsed;
            break;
          } catch (e) { log(`月營收 ${mk} ${ym}（${host}）下載失敗：${String(e).slice(0, 100)}`); }
          await new Promise((r) => setTimeout(r, 2000));
        }
        await new Promise((r) => setTimeout(r, 1500));
        if (rows) {
          got++;
          // 公布月（下個月）15 日以後才存快取：10 日的期限前後還有公司陸續補申報
          if (todayYmd >= `${prevYm(ym, -1)}15`) fs.writeFileSync(file, JSON.stringify(rows));
        } else bad++;
      }
      if (rows) months.push({ ym, rows });
    }
  }
  rev = revTable(months);
  const chk = rev.get(latestYm)?.get("2330");
  log(`歷史月營收：${firstYm}～${latestYm}，快取 ${hit}、下載 ${got}、失敗 ${bad}；最新月份家數 ${rev.get(latestYm)?.size ?? 0}；台積電 ${latestYm} 營收 ${chk?.rev ?? "無"}（千元）、去年同月 ${chk?.lastYear ?? "無"}`);
  if (!(rev.get(latestYm)?.size! > 1000)) { log("最新月份的營收家數太少，雙引擎的成長組這次不選股"); rev = undefined; }
} catch (e) { log("歷史月營收下載失敗（雙引擎的成長組先放現金）：", e); rev = undefined; }
// 穩健選股（研究用）：逐日模擬組合，和現行買入、0050 比較；失敗也不能讓回測失敗
try {
  const sr = runSteady(days, companies, { rev });
  fs.writeFileSync(steadyFile, JSON.stringify(sr));
  for (const line of formatSteady(sr)) log(line);
  // AI 清單檢查：最新資料日有行情的檔數，與依市值配置的權重（確認代號都對得上）
  const cx = buildCtx(days, companies), jl = cx.N - 1;
  const have = AI_CODES.filter((k) => cx.rows[jl].has(k));
  log(`AI 清單 ${AI_CODES.length} 檔，最新資料日有行情 ${have.length} 檔；沒有的：${AI_CODES.filter((k) => !cx.rows[jl].has(k)).join("、") || "無"}`);
  const aw = [...aiTargets(cx, jl, { weight: "cap" })].sort((a, b) => b[1] - a[1]);
  log("AI2 最新權重：" + aw.slice(0, 12).map(([k, w]) => `${cx.rows[jl].get(k)?.[1]}${k} ${(w * 100).toFixed(1)}%`).join("、") + `（共 ${aw.length} 檔）`);
} catch (e) { log("穩健選股回測失敗（不影響回測）：", e); }
// N5 觀察組合（0050 五成＋方案 A 五成）：從 WATCH.start 起每天重算，輸出給 App 顯示；失敗也不能讓回測失敗
try {
  const w = runWatch(days, companies);
  fs.writeFileSync(watchFile, JSON.stringify(w));
  log(`N5 觀察組合：${w.start} 起，資料日 ${w.asOf || "（尚未開始）"}，成交 ${w.trades.length} 筆，淨值 ${w.nav.at(-1)?.nav ?? WATCH.budget}（0050 對照 ${w.nav.at(-1)?.bench ?? WATCH.budget}）`);
  // 試跑（不發布）：從 30 個交易日前開始，確認規則在真實資料上跑得動
  const trial = runWatch(days, companies, { start: days[Math.min(days.length - 1, 30)].date });
  const tv = trial.nav.at(-1);
  log(`N5 試跑（${trial.start} 起）：成交 ${trial.trades.length} 筆，淨值 ${tv?.nav}（${tv ? ((tv.nav / trial.budget - 1) * 100).toFixed(2) : "—"}%）0050 對照 ${tv?.bench}（${tv ? ((tv.bench / trial.budget - 1) * 100).toFixed(2) : "—"}%）`);
  log("N5 試跑最後說明：", trial.notes.at(-1)?.text);
} catch (e) { log("N5 觀察組合失敗（不影響回測）：", e); }
// 攻守輪動 R1 觀察組合
try {
  const w = runWatch(days, companies, { mode: "regime" });
  fs.writeFileSync(regimeFile, JSON.stringify(w));
  log(`攻守輪動觀察組合：${w.start} 起，資料日 ${w.asOf || "（尚未開始）"}，成交 ${w.trades.length} 筆，淨值 ${w.nav.at(-1)?.nav ?? WATCH.budget}（0050 對照 ${w.nav.at(-1)?.bench ?? WATCH.budget}）`);
  const trial = runWatch(days, companies, { mode: "regime", start: days[Math.min(days.length - 1, 30)].date });
  const tv = trial.nav.at(-1);
  log(`攻守輪動試跑（${trial.start} 起）：成交 ${trial.trades.length} 筆，淨值 ${tv?.nav}（${tv ? ((tv.nav / trial.budget - 1) * 100).toFixed(2) : "—"}%）0050 對照 ${tv?.bench}（${tv ? ((tv.bench / trial.budget - 1) * 100).toFixed(2) : "—"}%）`);
  log("攻守輪動試跑最後說明：", trial.notes.at(-1)?.text);
} catch (e) { log("攻守輪動觀察組合失敗（不影響回測）：", e); }
// 權值強化觀察組合（Claude 設計，不放 0050）
try {
  log(`公司資料有實收資本額：${companies.filter((x) => (x.capital ?? 0) > 0).length}/${companies.length}（台積電 ${companies.find((x) => x.code === "2330")?.capital ?? "無"}）`);
  const w = runWatch(days, companies, { mode: "lead" });
  fs.writeFileSync(leadFile, JSON.stringify(w));
  log(`權值強化觀察組合：${w.start} 起，資料日 ${w.asOf || "（尚未開始）"}，成交 ${w.trades.length} 筆，淨值 ${w.nav.at(-1)?.nav ?? WATCH.budget}（0050 對照 ${w.nav.at(-1)?.bench ?? WATCH.budget}）`);
  const trial = runWatch(days, companies, { mode: "lead", start: days[Math.min(days.length - 1, 30)].date });
  const tv = trial.nav.at(-1);
  log(`權值強化試跑（${trial.start} 起）：成交 ${trial.trades.length} 筆，淨值 ${tv?.nav}（${tv ? ((tv.nav / trial.budget - 1) * 100).toFixed(2) : "—"}%）0050 對照 ${tv?.bench}（${tv ? ((tv.bench / trial.budget - 1) * 100).toFixed(2) : "—"}%）`);
  log("權值強化試跑最後說明：", trial.notes.at(-1)?.text);
} catch (e) { log("權值強化觀察組合失敗（不影響回測）：", e); }
// AI 供應鏈觀察組合（Claude 設計；使用者 10/26 指定，2 年回測 AI2 通過事先訂的標準）
try {
  const w = runWatch(days, companies, { mode: "ai" });
  fs.writeFileSync(aiFile, JSON.stringify(w));
  log(`AI 供應鏈觀察組合：${w.start} 起，資料日 ${w.asOf || "（尚未開始）"}，成交 ${w.trades.length} 筆，淨值 ${w.nav.at(-1)?.nav ?? WATCH.budget}（0050 對照 ${w.nav.at(-1)?.bench ?? WATCH.budget}）`);
  const trial = runWatch(days, companies, { mode: "ai", start: days[Math.min(days.length - 1, 30)].date });
  const tv = trial.nav.at(-1);
  log(`AI 供應鏈試跑（${trial.start} 起）：成交 ${trial.trades.length} 筆，淨值 ${tv?.nav}（${tv ? ((tv.nav / trial.budget - 1) * 100).toFixed(2) : "—"}%）0050 對照 ${tv?.bench}（${tv ? ((tv.bench / trial.budget - 1) * 100).toFixed(2) : "—"}%）`);
  log("AI 供應鏈試跑最後說明：", trial.notes.at(-1)?.text);
} catch (e) { log("AI 供應鏈觀察組合失敗（不影響回測）：", e); }
// 剛轉強觀察組合（使用者 11/04 看完回測選 T1-混合：剛轉強訊號、每檔 9%、跌 8% 停損、滿 20 天後還在 20 日線上就續抱；和其他組一樣 10/23 起算）
try {
  const w = runWatch(days, companies, { mode: "turn" });
  fs.writeFileSync(turnFile, JSON.stringify(w));
  log(`剛轉強觀察組合：${w.start} 起，資料日 ${w.asOf || "（尚未開始）"}，成交 ${w.trades.length} 筆，淨值 ${w.nav.at(-1)?.nav ?? WATCH.budget}（0050 對照 ${w.nav.at(-1)?.bench ?? WATCH.budget}）`);
  log("剛轉強最後說明：", w.notes.at(-1)?.text);
} catch (e) { log("剛轉強觀察組合失敗（不影響回測）：", e); }
// 雙引擎＋（使用者 11/15 起）：12/19 使用者停用，不再每天記帳；不寫 dualplus.json，雲端上的檔案停在停用前的最後一天（App 當歷史紀錄顯示）。
// 原版「雙引擎」與「雙引擎實單」不受影響。要恢復就把這段改回 runWatch(days, companies, { mode: "dualplus", rev, vetoes })（git 歷史 ae86170 之前）。
log("雙引擎＋觀察組合：12/19 使用者停用，不再更新（dualplus.json 保留停用前的歷史）");
// 剛轉強＋Claude 否決（使用者 11/30）：剛轉強同一套規則，Claude 每天 16:40 查明天要買的新股票，有明確重大利空就寫進 virtual/turn-veto.json，被否決的不買新的
try {
  let vetoes: any[] = [], checks: any[] = [];
  try {
    const j = JSON.parse(fs.readFileSync("virtual/turn-veto.json", "utf8"));
    vetoes = Array.isArray(j?.vetoes) ? j.vetoes.filter((x: any) => /^\d{4,6}[A-Z]?$/.test(String(x?.code ?? "")) && /^\d{8}$/.test(String(x?.from ?? "")) && x?.reason) : [];
    // 12/1 使用者：剛轉強＋看起來和剛轉強一樣 → 把 Claude 每天檢查了什麼也放進資料檔，畫面上看得到
    checks = Array.isArray(j?.checks) ? j.checks.filter((c: any) => /^\d{8}$/.test(String(c?.date ?? "")) && Array.isArray(c?.items)).map((c: any) => ({ date: c.date, items: c.items.filter((x: any) => /^\d{4,6}[A-Z]?$/.test(String(x?.code ?? ""))).map((x: any) => ({ code: String(x.code), name: x.name ? String(x.name) : undefined, veto: !!x.veto, why: String(x.why ?? "") })), ...(c.note ? { note: String(c.note) } : {}) })).sort((a: any, b: any) => (a.date < b.date ? -1 : 1)).slice(-10) : [];
  } catch (e) { log("剛轉強＋否決清單讀取失敗（當作沒有否決）：", e); }
  const w = { ...runWatch(days, companies, { mode: "turnplus", vetoes }), vetoChecks: checks, vetoEver: vetoes.length };
  fs.writeFileSync(turnPlusFile, JSON.stringify(w));
  log(`剛轉強＋觀察組合：${w.start} 起，資料日 ${w.asOf || "（尚未開始）"}，成交 ${w.trades.length} 筆，淨值 ${w.nav.at(-1)?.nav ?? WATCH.budget}，否決清單 ${vetoes.length} 筆（有效 ${w.vetoes?.length ?? 0}），明天委託 ${w.pending.length} 筆`);
  // 剛轉強實單 TURN+（使用者 12/6 同意把剛轉強實單改成 TURN+，附一鍵退回）：剛轉強 v2（0050 跌破 40 日線不買新的、移動停損 12%）＋近 3 個月營收年增 > 0＋每天最多新增 2 檔，同樣套用 Claude 否決；
  // 另存 turnplusrev.json，App 的「剛轉強實單」選到 TURN+ 時用它的 pending／fill；退回舊規則就讀 turnplus.json。營收資料沒載入時 watch 會標 revMissing，App 顯示「營收資料缺漏，暫停買新的」
  const wr = { ...runWatch(days, companies, { mode: "turnplusrev", vetoes, ...(rev ? { rev } : {}) }), vetoChecks: checks, vetoEver: vetoes.length };
  fs.writeFileSync(turnPlusRevFile, JSON.stringify(wr));
  log(`剛轉強實單 TURN+：${wr.start} 起，資料日 ${wr.asOf || "（尚未開始）"}，成交 ${wr.trades.length} 筆，待買 ${wr.pending.length} 筆，補位 ${wr.fill?.length ?? 0} 檔，營收缺漏 ${wr.revMissing ? "是" : "否"}`);
} catch (e) { log("剛轉強＋觀察組合失敗（不影響回測）：", e); }
// 三本實單自動買賣的名單（使用者 1/2）：每天的判斷＋近 30 個交易日收盤價；只有公開資料，手機自己依持股補算
try {
  let vetoes: any[] = [];
  try { const j = JSON.parse(fs.readFileSync("virtual/turn-veto.json", "utf8")); vetoes = Array.isArray(j?.vetoes) ? j.vetoes.filter((x: any) => /^\d{4,6}[A-Z]?$/.test(String(x?.code ?? "")) && /^\d{8}$/.test(String(x?.from ?? "")) && x?.reason) : []; } catch { /* 當作沒有否決 */ }
  const a = buildAutoSig(days, companies, { vetoes, ...(rev ? { rev } : {}) }), s = JSON.stringify(a);
  fs.writeFileSync("autosig.json", s);
  const rk = Object.keys(a.real).sort().at(-1), nm = (k: string) => a.names[a.codes.indexOf(k)] ?? k;
  log(`自動買賣名單：資料日 ${a.asOf}，${a.dates.length} 天 × ${a.codes.length} 檔，${(s.length / 1024).toFixed(0)} KB；雙引擎判斷 ${Object.keys(a.dual).join("、")}；我的實單 ${rk ?? "無"}：${rk ? Object.keys(a.real[rk]).map(nm).join("、") : "—"}；剛轉強新訊號 ${a.turn[a.asOf]?.buy.length ?? 0} 檔、營收缺漏 ${a.revMissing ? "是" : "否"}`);
} catch (e) { log("自動買賣名單失敗（不影響回測）：", e); }
// 候選股裡的防禦股（金融、電信等）近一個月漲跌（使用者 1/2：排除之前先看回測）。只印在紀錄
try { for (const l of defensiveReport(days, companies)) log("防禦股回測：", l); } catch (e) { log("防禦股回測失敗（不影響其他）：", e); }
// 離月線太遠的追高提醒（使用者 12/23）：只做顯示
try {
  const g = buildMaGap(buildCtx(days, companies));
  fs.writeFileSync(maGapFile, JSON.stringify(g));
  const top = Object.entries(g.stocks).sort((a, b) => b[1] - a[1]);
  log(`離月線 ≥ 20%：${g.asOf} 收盤 ${top.length} 檔，前 10：${top.slice(0, 10).map(([c, x]) => `${c} +${(x * 100).toFixed(1)}%`).join("、") || "無"}`);
} catch (e) { log("離月線提醒失敗（不影響回測）：", e); }
// 四因子選股名單（使用者 11/15：和現有「買入」並列顯示、一起追蹤）：需要歷史月營收；沒有營收就不產生名單（App 會顯示沒有資料）
try {
  const q = runQuad(days, companies, rev);
  fs.writeFileSync(quadFile, JSON.stringify(q));
  const f = (s?: { days: number; win: number; ex: number }) => (s ? `${s.days} 天 勝率 ${(s.win * 100).toFixed(1)}% 超額 ${(s.ex * 100).toFixed(1)}%` : "尚無");
  log(`四因子名單：${q.asOf} 收盤 ${q.picks.length} 檔（現有買入 ${q.k} 檔），前 8：${q.picks.slice(0, 8).map((p) => `${p.name}${p.code}`).join("、") || "無"}`);
  log(`四因子回測（${q.hist.from}～${q.hist.to}，20 日）：現有 ${f(q.hist.stats.old[20])}；影子C ${f(q.hist.stats.c[20])}；四因子 ${f(q.hist.stats.quad[20])}`);
  log(`四因子追蹤（${q.track.start} 起）：5 日 現有 ${f(q.track.stats.old[5])}；影子C ${f(q.track.stats.c[5])}；四因子 ${f(q.track.stats.quad[5])}｜20 日 四因子 ${f(q.track.stats.quad[20])}`);
} catch (e) { log("四因子名單失敗（不影響回測）：", e); }
// 雙引擎觀察組合（使用者 11/14 同意上線）：成長組五成（營收年增＋營收創高＋外資買超）＋低波動方案 A 五成；11/13 起算（規則定案前最後一個資料日）
try {
  const w = runWatch(days, companies, { mode: "dual", rev });
  fs.writeFileSync(dualFile, JSON.stringify(w));
  log(`雙引擎觀察組合：${w.start} 起，資料日 ${w.asOf || "（尚未開始）"}，成交 ${w.trades.length} 筆，淨值 ${w.nav.at(-1)?.nav ?? WATCH.budget}（0050 對照 ${w.nav.at(-1)?.bench ?? WATCH.budget}），明天委託 ${w.pending.length} 筆`);
  log("雙引擎最後說明：", w.notes.at(-1)?.text);
  const trial = runWatch(days, companies, { mode: "dual", rev, start: days[Math.min(days.length - 1, 30)].date });
  const tv = trial.nav.at(-1);
  log(`雙引擎試跑（${trial.start} 起，不發布）：成交 ${trial.trades.length} 筆，淨值 ${tv?.nav}（${tv ? ((tv.nav / trial.budget - 1) * 100).toFixed(2) : "—"}%）0050 對照 ${tv?.bench}（${tv ? ((tv.bench / trial.budget - 1) * 100).toFixed(2) : "—"}%）`);
} catch (e) { log("雙引擎觀察組合失敗（不影響回測）：", e); }
// 實單規則觀察組合（使用者 11/03 要求：「我的實單」的選股規則沒比較過，和其他組同一天 10/23 起算同場比）
try {
  const w = runWatch(days, companies, { mode: "real" });
  fs.writeFileSync(realFile, JSON.stringify(w));
  log(`實單規則觀察組合：${w.start} 起，資料日 ${w.asOf || "（尚未開始）"}，成交 ${w.trades.length} 筆，淨值 ${w.nav.at(-1)?.nav ?? WATCH.budget}（0050 對照 ${w.nav.at(-1)?.bench ?? WATCH.budget}）`);
  log("實單規則最後說明：", w.notes.at(-1)?.text);
} catch (e) { log("實單規則觀察組合失敗（不影響回測）：", e); }
// 全個股觀察組合（不限檔數、每天局部修正）
try {
  const w = runWatch(days, companies, { mode: "wide" });
  fs.writeFileSync(wideFile, JSON.stringify(w));
  log(`全個股觀察組合：${w.start} 起，資料日 ${w.asOf || "（尚未開始）"}，成交 ${w.trades.length} 筆，淨值 ${w.nav.at(-1)?.nav ?? WATCH.budget}（0050 對照 ${w.nav.at(-1)?.bench ?? WATCH.budget}）`);
  const trial = runWatch(days, companies, { mode: "wide", start: days[Math.min(days.length - 1, 30)].date });
  const tv = trial.nav.at(-1);
  log(`全個股試跑（${trial.start} 起）：成交 ${trial.trades.length} 筆，淨值 ${tv?.nav}（${tv ? ((tv.nav / trial.budget - 1) * 100).toFixed(2) : "—"}%）0050 對照 ${tv?.bench}（${tv ? ((tv.bench / trial.budget - 1) * 100).toFixed(2) : "—"}%）`);
  log("全個股試跑最後說明：", trial.notes.at(-1)?.text);
} catch (e) { log("全個股觀察組合失敗（不影響回測）：", e); }
// 主動式 ETF 主動加碼（11/27 使用者：當參考）：歷史持股由工作流程從 Releases 下載；沒有就略過
let tilts: TiltCount[] = [];
try {
  if (fs.existsSync(activeHistFile)) tilts = tiltDays(JSON.parse(fs.readFileSync(activeHistFile, "utf8")));
  const tr = runActiveTrack(days, tilts);
  fs.writeFileSync(activeTrackFile, JSON.stringify(tr));
  const f = (x?: { n: number; avg: number; win: number }) => (x && x.n ? `${(x.avg * 100).toFixed(2)}%（贏 ${(x.win * 100).toFixed(0)}%、n=${x.n}）` : "尚無");
  log(`主動式 ETF 主動加碼追蹤：${tr.from || "—"} 起 ${tr.signalDays} 個訊號日｜加碼組 5 日超額 ${f(tr.buy[5])} 20 日 ${f(tr.buy[20])}｜減碼組 5 日 ${f(tr.sell[5])} 20 日 ${f(tr.sell[20])}`);
} catch (e) { log("主動式 ETF 追蹤失敗（不影響回測）：", e); }
const activeAt = (d: string) => { const t = tilts.find((x) => x.date === d); return new Map(Object.entries(t?.buy ?? {}).map(([k, v]) => [k, v.length])); };
// 強勢股觀察組合（使用者 11/27：強勢股、移動停損 8%、每天重新評估；和其他組一樣 10/23 起算，11/27 以前是回填）
try {
  const w = runWatch(days, companies, { mode: "mom", activeAt });
  fs.writeFileSync(momFile, JSON.stringify(w));
  log(`強勢股觀察組合：${w.start} 起，資料日 ${w.asOf || "（尚未開始）"}，成交 ${w.trades.length} 筆，淨值 ${w.nav.at(-1)?.nav ?? WATCH.budget}（0050 對照 ${w.nav.at(-1)?.bench ?? WATCH.budget}），明天委託 ${w.pending.length} 筆`);
  log("強勢股最後說明：", w.notes.at(-1)?.text);
} catch (e) { log("強勢股觀察組合失敗（不影響回測）：", e); }
// 外資買超組、大型股組（使用者 11/28 看完 685 種規則回測後加；和其他組一樣 10/23 起算，11/28 以前是回填）
for (const [mode, file, label] of [["fii", fiiFile, "外資買超組"], ["big", bigFile, "大型股組"], ["realkeep", realKeepFile, "實單規則＋續抱"], ["turnv2", turnV2File, "剛轉強 v2"], ["turnrev", turnRevFile, "剛轉強 TURN+"]] as const) {
  try {
    const w = runWatch(days, companies, { mode, ...(mode === "turnrev" ? { rev } : {}) });
    fs.writeFileSync(file, JSON.stringify(w));
    log(`${label}：${w.start} 起，資料日 ${w.asOf || "（尚未開始）"}，成交 ${w.trades.length} 筆，淨值 ${w.nav.at(-1)?.nav ?? WATCH.budget}（0050 對照 ${w.nav.at(-1)?.bench ?? WATCH.budget}），明天委託 ${w.pending.length} 筆`);
    log(`${label}最後說明：`, w.notes.at(-1)?.text);
  } catch (e) { log(`${label}失敗（不影響回測）：`, e); }
}
// 共識股觀察組合：使用者 11/30 拿掉（沒有自己的選股邏輯、和攻守輪動持股重疊一半）
const pct = (x?: number) => (x === undefined || !Number.isFinite(x) ? "—" : `${(x * 100).toFixed(2)}%`);
for (const u of ["stocks", "etf"] as const) {
  log(`== ${u}：${r[u].signals} 個評等日（${r.from} ~ ${r.to}）`);
  for (const g of ["買入", "觀望", "離場", "全部"] as const) {
    const s5 = r[u].groups[g][5], s20 = r[u].groups[g][20];
    log(`${g}  5日 n=${s5?.n ?? 0} 平均 ${pct(s5?.avg)} 上漲 ${pct(s5?.win)} 贏過一半 ${pct(s5?.beat)} | 20日 n=${s20?.n ?? 0} 平均 ${pct(s20?.avg)} 中位數 ${pct(s20?.median)} 上漲 ${pct(s20?.win)} 贏過一半 ${pct(s20?.beat)}`);
  }
}
const t = r.turning;
if (t) {
  log(`== 剛轉強 ${t.asOf}：${t.picks.length} 檔`, t.picks.map((p) => `${p.code}${p.name} 離20日線${pct(p.gap20)} RSI${p.rsi.toFixed(0)} 翻正${p.turnedAgo}天 停損${p.stop}`).join("；"));
  for (const h of [5, 20] as const) { const x = t.stat[h]; log(`剛轉強 ${h}日 n=${x?.n ?? 0} 平均 ${pct(x?.avg)} 上漲 ${pct(x?.win)} 贏過一半 ${pct(x?.beat)}（${t.signals} 個評等日有訊號）`); }
  // 和證交所 MCP 的技術指標對照用（還原價，數值應接近）
  const ser = adjustedSeries(days);
  for (const code of ["9945", "2002", "2409", "2330"]) {
    const s = ser.get(code); if (!s) continue;
    const x = indicators(s.adj), p = s.adj.length - 1, f = days[0].quotes.find((q) => q[0] === code)?.[2] ?? NaN;
    const k = f / s.adj[p];
    log(`指標 ${code} 收${f} MA20 ${(x.ma20[p] * k).toFixed(2)} MA60 ${(x.ma60[p] * k).toFixed(2)} RSI ${x.rsi[p].toFixed(2)} OSC ${(x.osc[p] * k).toFixed(3)} 上軌 ${(x.upper[p] * k).toFixed(2)}`);
  }
}
// 推薦績效追蹤（使用者 11/7 要求）：PICKLOG 指到 stock-radar-log 分支裡的 picks.json（同一個資料夾還有 picks-etf.json、picks-us.json）；
// 只新增當天的名單，不改舊紀錄。三本各自 try，一本失敗不影響其他本與回測。
const pickLogFile = process.env.PICKLOG;
if (pickLogFile) {
  const logDir = path.dirname(pickLogFile);
  /** 一本紀錄：讀舊檔 → 加今天的名單 → 確認只新增 → 寫回；再算每筆績效寫 perf／csv */
  const runBook = (book: PickBook, today: { date: string; picks: Parameters<typeof appendPicks>[2] } | string, pathOf: (code: string, from: string) => PathPoint[], benchOf: (from: string) => { tai: Map<string, number>; b: Map<string, number> }, dataTo: string, source: string, cost: PickPerfFile["cost"], baseOf?: (date: string) => Partial<Record<PickH, BaseStat>>, extra?: (rows: PickPerf[], baseline: PickPerfFile["baseline"]) => Partial<PickPerfFile>) => {
    const info = BOOK_INFO[book];
    const file = path.join(logDir, info.files.log);
    const before: PickLog = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : emptyLog(book);
    let logNow = before;
    if (typeof today === "string") log(`推薦績效（${info.label}）：${today}`);
    else {
      const res = appendPicks(before, today.date, today.picks, info.source);
      logNow = res.log;
      log(`推薦績效（${info.label}）：${today.date} ${info.source === "分數前10" ? "分數前 10 名" : info.source} ${today.picks.length} 檔，新增 ${res.added} 筆（累計 ${logNow.picks.length} 筆，${logNow.start || "—"} 起）`);
    }
    assertAppendOnly(before, logNow);
    fs.writeFileSync(file, JSON.stringify(logNow, null, 1));
    const benchCache = new Map<string, ReturnType<typeof benchOf>>();
    // 已定案的持有期間沿用定案值；剛滿天數的這次定案（只新增，舊的不改）
    const finalFile = path.join(logDir, info.files.final);
    const finalBefore: FinalLog = fs.existsSync(finalFile) ? JSON.parse(fs.readFileSync(finalFile, "utf8")) : emptyFinal();
    const rows = sortPerfRows(logNow.picks.map((p) => { let bm = benchCache.get(p.date); if (!bm) benchCache.set(p.date, (bm = benchOf(p.date))); return applyFinal(evaluatePick(p, pathOf(p.code, p.date), bm.tai, bm.b), finalBefore); }));
    const fz = freezeResults(finalBefore, rows);
    assertFinalAppendOnly(finalBefore, fz.final);
    fs.writeFileSync(finalFile, JSON.stringify(fz.final, null, 1));
    if (fz.added) log(`推薦績效（${info.label}）：新定案 ${fz.added} 個持有期間結果（之後不再重算）`);
    let baseline: PickPerfFile["baseline"];
    if (baseOf) { try { baseline = {}; for (const d of [...new Set(rows.map((r) => r.date))]) baseline[d] = baseOf(d); } catch (e) { baseline = undefined; log(`推薦績效（${info.label}）全部股票對照失敗（不影響其他）：`, e); } }
    let more: Partial<PickPerfFile> = {};
    if (extra) { try { more = extra(rows, baseline); } catch (e) { log(`推薦績效（${info.label}）附加比較失敗（不影響其他）：`, e); } }
    const perf: PickPerfFile = { version: 1, generatedAt: Date.now(), start: logNow.start, dataTo, rule: logNow.rule, source, book, bench: info.bench, currency: info.currency, cost, rows, ...(baseline ? { baseline } : {}), ...more };
    fs.writeFileSync(info.files.perf, JSON.stringify(perf));
    fs.writeFileSync(info.files.csv, toCsv(perf));
    log(`推薦績效（${info.label}）：${rows.length} 筆，已滿 5／10／20 日 ${[5, 10, 20].map((h) => rows.filter((r) => r.h[h as 5]).length).join("／")} 筆`);
  };
  const twCost: PickPerfFile["cost"] = { notional: PICK_NOTIONAL, feeRate: FEE_RATE, feeMinLot: FEE_MIN_LOT, feeMinOdd: FEE_MIN_ODD, taxStock: TAX_STOCK, taxEtf: TAX_ETF, stop: PICK_STOP };
  const twSource = "證交所、櫃買中心每日收盤行情與三大法人；加權指數為證交所每日收盤；報酬以每日漲跌連乘（已排除除權息）。由 GitHub Actions 每個交易日收盤後計算。";

  // 台股個股與 ETF：同一份行情
  try {
    const d0 = days[0];
    const dateIdx = new Map(days.map((d, i) => [d.date, i]));
    const onOrBefore = (ymd: string) => { for (let x = 0; x < 10; x++) { const i = dateIdx.get(addDays(ymd, -x)); if (i !== undefined) return i; } return undefined; };
    const m1 = onOrBefore(addDays(d0.date, -28)), m3 = onOrBefore(addDays(d0.date, -88));
    let todayTw: Parameters<typeof runBook>[1] = `${d0.date} 三大法人還沒公布，今天先不記錄`, todayEtf: Parameters<typeof runBook>[1] = todayTw, todayTurn: Parameters<typeof runBook>[1] = todayTw;
    if (d0.flows.length && (m1 === undefined || m3 === undefined)) todayTw = todayEtf = todayTurn = "歷史資料不足，今天先不記錄";
    else if (d0.flows.length) {
      // 和 App 一樣：個股和 ETF 分開評分
      const all = adjustReturns(buildTwInputs({ latest: d0.quotes, week: days[5].quotes, month: days[m1!].quotes, quarter: days[m3!].quotes, flows: days.slice(0, 10).map((d) => d.flows), companies, tpexCodes: d0.tpexCodes }), exAll, { w1: days[5].date, m1: days[m1!].date, m3: days[m3!].date }, d0.date); // 和 App 一樣用還原除權息後的漲跌幅
      // 候選股清單（使用者 12/23：放進 LINE 晨報）：和選股頁同一份評分，只有公開行情
      try {
        const c = buildCandFile(scoreStocks(all.filter((x) => !isEtf(x.code))).scored, d0.date);
        fs.writeFileSync(candFile, JSON.stringify(c));
        log(`候選股清單：${c.asOf} 收盤，成交金額門檻 ${(c.cut / 1e8).toFixed(2)} 億，買入 ${c.list.filter((x) => x.rating === "買入").length} 檔、觀望 ${c.list.filter((x) => x.rating === "觀望").length} 檔，前 5：${c.list.slice(0, 5).map((x) => `${x.name}${x.code} ${x.score}`).join("、")}`);
      } catch (e) { log("候選股清單失敗（不影響推薦紀錄與回測）：", e); }
      const rec = (x: { code: string; name: string; close: number; score: number; reasons: string[] }) => ({ code: x.code, name: x.name, market: d0.tpexCodes.has(x.code) ? "TPEX" as const : "TWSE" as const, price: x.close, score: x.score, reasons: x.reasons.slice(0, 2), dataDate: d0.date });
      // 12/19 使用者同意：買入與剛轉強的每筆新推薦記下當時的標籤（模型票數、處置／注意、外資賣投信買、0050 在 40 日線上下、近 1 週漲幅），只記錄、不改評等
      const tagSrc: TagSources = {};
      try {
        const get = async (u: string) => { try { return await fetcher(u); } catch (e) { log(`推薦標籤資料下載失敗（這欄留空）：${u}`, e); return undefined; } };
        const base = "https://raw.githubusercontent.com/ltotokkimo-spec/gold-radar-compute/main/app/";
        const [mv, dw, ft] = await Promise.all([get(`${base}model-views.json`), get(`${base}disposal-watch.json`), get(`${base}flow-tags.json`)]);
        const m = freshTagSource(mv, d0.date), dd = freshTagSource(dw, d0.date), f = freshTagSource(ft, d0.date);
        if (m && m.views && typeof m.views === "object") tagSrc.model = m;
        if (dd && dd.stocks && typeof dd.stocks === "object") tagSrc.disposal = dd;
        if (f && f.stocks && typeof f.stocks === "object") tagSrc.flow = f;
        // 0050 還原除權息後的收盤和 40 日均線（最近 40 個交易日）
        const adj: number[] = []; let lv = 1;
        for (const d of [...days].reverse()) { const q = d.quotes.find((r) => r[0] === "0050"); if (!q || !(q[2] > 0)) continue; const prev = exRefOn(exAll, "0050", d.date) ?? q[2] - q[3]; if (adj.length && prev > 0) lv *= q[2] / prev; adj.push(lv); }
        if (adj.length >= 40 && days[0].quotes.some((r) => r[0] === "0050")) { const ma = adj.slice(-40).reduce((a, b) => a + b, 0) / 40; tagSrc.above40 = adj[adj.length - 1] > ma; }
        log(`推薦標籤資料：模型票數 ${tagSrc.model?.asOf ?? "無（缺或過期）"}、處置注意 ${tagSrc.disposal?.asOf ?? "無"}、外資賣投信買 ${tagSrc.flow?.asOf ?? "無"}、0050 ${tagSrc.above40 === undefined ? "資料不足" : tagSrc.above40 ? "在 40 日線上" : "在 40 日線下"}`);
      } catch (e) { log("推薦標籤失敗（這次不記標籤，不影響推薦紀錄）：", e); }
      const r1w = new Map(all.map((x) => [x.code, x.ret1w]));
      const tagOf = (code: string) => pickTagsOf(code, r1w.get(code), tagSrc);
      todayTw = { date: d0.date, picks: scoreStocks(all.filter((x) => !isEtf(x.code))).scored.filter((x) => x.rating === "買入").map((x) => ({ ...rec(x), tags: tagOf(x.code) })) };
      todayEtf = { date: d0.date, picks: scoreStocks(all.filter((x) => isEtf(x.code))).scored.slice(0, ETF_TOP_N).map(rec) };
      // 剛轉強名單（12/3 使用者要求追蹤）：和 App「剛轉強」分頁同一份（turningAt），推薦價＝當日收盤
      if (r.turning && r.turning.asOf === d0.date) {
        todayTurn = { date: d0.date, picks: r.turning.picks.filter((x) => !isEtf(x.code)).map((x) => ({ code: x.code, name: x.name, market: d0.tpexCodes.has(x.code) ? "TPEX" as const : "TWSE" as const, price: x.close, score: 0, reasons: [`離 20 日線 ${(x.gap20 * 100).toFixed(1)}%、RSI ${x.rsi.toFixed(0)}、MACD 翻正 ${x.turnedAgo === 0 ? "今天" : `${x.turnedAgo} 天`}`, `外資＋投信近 5 日 ${x.flow5 >= 0 ? "買超" : "賣超"} ${Math.round(Math.abs(x.flow5) / 1000).toLocaleString()} 張`], dataDate: d0.date, tags: tagOf(x.code) })) };
      } else todayTurn = `${d0.date} 剛轉強名單還沒算出來，今天先不記錄`;
    }
    // 每檔每天的漲跌倍數（對除權息後的參考價）、0050 同理；加權指數用收盤
    const asc = [...days].reverse();
    const factor = new Map<string, Map<string, number>>(); // code → date → 當天倍數
    for (const d of asc) for (const r of d.quotes) { const c = r[2], ch = r[3], prev = exRefOn(exAll, r[0], d.date) ?? c - ch; if (c > 0 && prev > 0) { /* 除權息當天用官方參考價（行情漲跌欄只標 X） */ let m = factor.get(r[0]); if (!m) factor.set(r[0], (m = new Map())); m.set(d.date, c / prev); } }
    const pathOf = (code: string, from: string): PathPoint[] => { const m = factor.get(code); let f = 1; const out: PathPoint[] = []; for (const d of asc) { if (d.date <= from) continue; f *= m?.get(d.date) ?? 1; out.push({ date: d.date, f }); } return out; };
    const benchOf = (from: string) => {
      const t0 = taiexClose.get(from), tai = new Map<string, number>(), b = new Map<string, number>();
      for (const x of pathOf("0050", from)) { b.set(x.date, x.f - 1); const tc = taiexClose.get(x.date); if (t0 && tc) tai.set(x.date, tc / t0 - 1); }
      return { tai, b };
    };
    // 12/19 全部股票對照：推薦日當天成交金額 ≥ 5 千萬的一般股票（和評分同一群），同一套算法；台股與剛轉強共用快取
    const baseCache = new Map<string, Partial<Record<PickH, BaseStat>>>();
    const baseOf = (date: string) => {
      let b = baseCache.get(date);
      if (!b) {
        const day = days[dateIdx.get(date) ?? -1];
        const uni = day ? day.quotes.filter((q) => isCommonStock(q[0]) && q[4] >= MIN_VALUE.TW && q[2] > 0).map((q) => ({ code: q[0], close: q[2] })) : [];
        baseCache.set(date, (b = uni.length ? baselineOf(date, uni, pathOf) : {}));
      }
      return b;
    };
    // 12/19 試驗 59：買入（10% 版）／被排除組比較；前週漲幅＝推薦日收盤 ÷ 5 個交易日前收盤 − 1（還原價，用同一份逐日倍數連乘）
    const ascIdx = new Map(asc.map((d, i) => [d.date, i]));
    const r1wOf = (r: PickPerf): number | undefined => {
      const i = ascIdx.get(r.date), m = factor.get(r.code);
      if (i === undefined || i < 5 || !m) return undefined;
      let f = 1;
      for (let k = i - 4; k <= i; k++) { const x = m.get(asc[k].date); if (x === undefined) return undefined; f *= x; }
      return f - 1;
    };
    const cmp10Of = (rows: PickPerf[], baseline: PickPerfFile["baseline"]) => {
      const c = compare10(rows, r1wOf, baseline);
      const fmt = (p: typeof c.forward) => (["cur", "v10", "ex"] as const).map((g) => `${g} ${p.groups[g].picks} 筆（20 日已結算 ${p.groups[g][20]?.n ?? 0} 筆）`).join("、");
      log(`買入（10% 版）比較：回補 ${c.backfill.from}～${c.backfill.to} ${c.backfill.days} 天：${fmt(c.backfill)}；前瞻 ${c.forward.days} 天：${fmt(c.forward)}；算不出前週漲幅 ${c.unknown} 筆；${c.verdict.text}`);
      return { cmp10: c };
    };
    try { runBook("TW", todayTw, pathOf, benchOf, d0.date, twSource, twCost, baseOf, cmp10Of); } catch (e) { log("推薦績效（台股）失敗（不影響回測）：", e); }
    try { runBook("ETF", todayEtf, pathOf, benchOf, d0.date, twSource, twCost); } catch (e) { log("推薦績效（ETF）失敗（不影響回測）：", e); }
    try { runBook("TURN", todayTurn, pathOf, benchOf, d0.date, twSource, twCost, baseOf); } catch (e) { log("推薦績效（剛轉強）失敗（不影響回測）：", e); }
  } catch (e) { log("推薦績效（台股／ETF）失敗（不影響回測）：", e); }

  // 美股：Nasdaq 日 K（和 App 同一個來源與評分），只用已收盤的交易日
  try {
    const memKV = (): KV => { const m = new Map<string, unknown>(); return { async get(k) { return m.get(k) as any; }, async set(k, v) { m.set(k, v); }, async del(k) { m.delete(k); }, async keys() { return [...m.keys()]; } }; };
    const ul = new UsLoader(usFetcher, memKV());
    const snap = await ul.load();
    const closed = usLatestSession();
    const [qqq] = await Promise.all([ul.history("QQQ", true).catch(() => [])]);
    const barsOf = (sym: string) => (sym === "QQQ" ? qqq : snap.bars[sym] ?? []).filter((b) => b.date <= closed);
    const asOf = barsOf("SPY").at(-1)?.date ?? "";
    let today: Parameters<typeof runBook>[1];
    if (!asOf) today = "美股資料下載失敗，今天先不記錄";
    else if (snap.asOf > closed) today = `美股 ${snap.asOf} 還沒收盤，今天先不記錄`;
    else if (snap.failed.length > 10) today = `美股有 ${snap.failed.length} 檔下載失敗，今天先不記錄（避免名單不完整）`;
    else today = { date: asOf, picks: scoreStocks(snap.stocks).scored.filter((x) => x.rating === "買入").map((x) => ({ code: x.code, name: x.name, market: "US" as const, price: x.close, score: x.score, reasons: x.reasons.slice(0, 2), dataDate: asOf })) };
    if (snap.failed.length) log(`美股下載失敗：${snap.failed.join("、")}`);
    const closeMap = (sym: string) => new Map(barsOf(sym).map((b) => [b.date, b.close]));
    const cache = new Map<string, Map<string, number>>();
    const cm = (sym: string) => { let m = cache.get(sym); if (!m) cache.set(sym, (m = closeMap(sym))); return m; };
    const pathOf = (code: string, from: string): PathPoint[] => {
      const bars = barsOf(code), base = cm(code).get(from);
      if (!base) return [];
      return bars.filter((b) => b.date > from && b.close > 0).map((b) => ({ date: b.date, f: b.close / base }));
    };
    const benchOf = (from: string) => {
      const ret = (sym: string) => { const m = cm(sym), b0 = m.get(from), out = new Map<string, number>(); if (b0) for (const [d, c] of m) if (d > from) out.set(d, c / b0 - 1); return out; };
      return { tai: ret("SPY"), b: ret("QQQ") };
    };
    const usCost: PickPerfFile["cost"] = { notional: US_NOTIONAL, feeRate: US_FEE_RATE, feeMinLot: 0, feeMinOdd: 0, taxStock: 0, taxEtf: 0, stop: PICK_STOP };
    runBook("US", today, pathOf, benchOf, asOf || closed, "Nasdaq 每日收盤（日 K）、收盤後未更新時用 CNBC 正式收盤補上；S&P 500 用 SPY、那斯達克 100 用 QQQ 的收盤；報酬未含股利。由 GitHub Actions 每天計算前一個美股交易日。", usCost);
  } catch (e) { log("推薦績效（美股）失敗（不影響回測）：", e); }
}
log("完成", outFile, fs.statSync(outFile).size, "bytes，網路請求", requests);
}

main().catch((e) => { console.error("回測失敗：", e); process.exit(1); });
