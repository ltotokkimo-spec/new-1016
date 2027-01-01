import { NewsPane } from "./news";
import { IntradayMoney, SectorRotation } from "./intradayFlow";
import { ActiveTag, tiltNow, tiltSide, ACTIVE_TAG_MIN } from "./activeTag";
import { activeCoverage } from "../lib/activeEtf";
import { DayTradeRank } from "./dayTrade";
import { ProfilePanel } from "./profile";
import { nameLookup, ocrFailReason, parseOcrShots, soldByOmission, type OcrLine } from "../engine/ocrHoldings";
import { fileToBase64, recognizeText } from "../lib/ocr";
import { onAppResume, readClipboard, sendToClaude } from "../lib/clip";
import { replySig } from "../engine/aiEtf";
import { DisposalTag } from "./disposalTag";
import { EtfFlowView } from "./etfFlow";
import { HighWinInfo, HighWinView } from "./highWin";
import { highWinCount, type HighWinStock } from "../engine/highWin";
import { dashDate, holdDaysText, readBuyDate } from "../engine/holdDays";
import { cardDays, cellSize, shortAdvice } from "../engine/holdAdvice";
import { StockNoteLine } from "./stockNote";
import { holdRefStop } from "../engine/holdStop";
import { holdWeights, recommendedWeight } from "../engine/holdWeight";
import { FlowTag, IndexPosLine } from "./refTags";
import { holdingDetailText, ModelIcon, ModelAnalysisButton, ModelCaveat, ModelNoteText, ModelTag, ShapLine, VoteTag, voteOf, voteClass, UNRATED_WHY } from "./modelView";
import { useEffect, useMemo, useState } from "preact/hooks";
import {
  LIVE_MS,
  codeBook, twMarketOf, findScored, unscoredStock, getFetcher, getKv, getState, holdingViews, syncHoldPeaks, refreshEsb, refreshMacro, refreshTw, refreshUs, saveHoldings, saveReport,
  saveSettings, clearCache, useStore, usBars, recordSpend, estimatedBalance, checkForUpdate, installUpdate, reopenInstaller,
  addUsSymbol, removeUsSymbol, adoptChart, refreshLive, rescueQuotes, refreshUsLive, refreshTwIndex, refreshFutures, refreshTurnover, refreshTurnoverLive, refreshEtfNav, refreshEtfUnits, refreshQuad, refreshHighWin, refreshBacktest, refreshActiveEtf, refreshModelViews, refreshSizing, ensureMarketRegime, revenueOf, startAiJob, dismissAiJob, type AiJob, type Market,
} from "../store";
import { HoldSyncCard } from "./holdSync";
import { PnlBookView } from "./pnlBook";
import { PendingBanner } from "./holdPending";
import { resolveCode } from "../engine/codeCheck";
import { isUs, onShot, prepareRows, rowBlock, rowIssues, rowKeep, type ImportRow } from "../engine/importRows";
import { alertStatus, setLine, lineTest, type LineInfo } from "../lib/alerts";
import { BROKERS, brokerOf, mergeHoldings, usFacts, type Broker, type Holding, type Rating, type Scored, type SectorStat } from "../engine/score";
import { type AiReport, askClaudePrompt, claudeAppPrompt, claudeAppUrl, client, explainError, holdingsAppPrompt, holdingsReviewPrompt, parseHoldingsReply, marketBrief, MODEL, type ImportedHolding } from "../ai/claude";
import { twHistory } from "../data/history";
import { esbHistory } from "../data/esb";
import { indexHistory, isCryptoSymbol, isUsIndexSymbol, type IndexHist } from "../data/indexHistory";
import { fngLabel, type Fng } from "../data/fng";
import type { EtfNav } from "../data/etfNav";
import { findXStock, OKX_BARS, okxCandlesUrl, okxInstrumentsUrl, okxTickerUrl, parseOkxCandles, parseOkxTicker, type OkxBar, type OkxTicker } from "../data/okx";
import { CandleChart, type CandleBar } from "./candles";
import { IntradayChart } from "./intraday";
import { dividendInfo } from "../engine/exdiv";
import { QuoteBar, StaleNote, useAgeTick } from "./staleNote";
import { liveWhy, quoteAge, quoteLabel, staleText, usableQuote } from "../engine/quoteAge";
import { esbOpen, loadIntraday } from "../data/intraday";
import { Buy10Card, PicksPerfCard } from "./picksPerf";
import { BUY10 } from "../engine/pickLog";
import { DataStamp } from "./dataStamp";
import { UsIntradayChart } from "./usIntraday";
import { FlowsPanel, useRecentFlows } from "./flows";
import { futMissText, futWhen } from "../data/taifexLive";
import { isTradingDay } from "../lib/marketDays";
import { flowCell, noScoreWhy, RET_DAYS, retCell, streakOf, type Cell, type LoadState } from "../engine/unscored";
import { EtfHoldingsPanel, isActiveEtf } from "./etfHoldings";
import { isEtf } from "../data/tw";
import { freeReport } from "../engine/freeReport";
import { DisclaimerText } from "./disclaimer";
import { levelsOf, recoveryPlan, type Levels, type RecoveryItem } from "../engine/recovery";
import { withLiveBar } from "../engine/liveBar";
import { isUsSymbol, MACRO_SYMBOLS, macroDelta, retN, sma, type MacroQuote } from "../data/us";
import { isLiveNow, livePolling, marketOpen, trialLabel, type LiveQuote } from "../data/twLive";
import { INDEX_CH } from "../data/twIndexLive";
// 數據頁可點進去看日 K 與詳細報價的國際指標（CNBC 代號）：美股指數、亞洲大盤、原物料期貨
const US_INDEX_SYMBOLS = [".SPX", ".IXIC", ".SOX", ".DJI", ".VIX"];
const CHART_SYMBOLS = new Set([...US_INDEX_SYMBOLS, ...MACRO_SYMBOLS.filter((m) => m.group === "亞洲" || m.group === "原物料" || m.group === "虛擬幣").map((m) => m.symbol)]);
import { addDays, nyParts, pretty, prettyW, taipeiHour, taipeiToday, usQuoteHours, usSession } from "../lib/dates";
import { latestNotes } from "../lib/notes";
import { fmtNtd, ntd, usdTwdRate } from "../lib/fx";
import type { BacktestResult } from "../engine/backtest";
import type { QuadPick, QuadResult } from "../engine/quad";
import type { TurnPick } from "../engine/turning";
import { cls, fmtMoney, fmtPct, fmtPrice, fmtSigned, LimitPx, lots, Markdown, Progress, RatingPill, Sheet } from "./common";
import { limitFromChg } from "../lib/limit";
import { StockHeat, ThemeHeatTab, ThemeTags } from "./themeTags";
import { EtfUnitsLine } from "./etfUnits";
import { StockNewsPanel } from "./stockNews";

// 盤前提示（11/24 使用者：早上參考美股走勢與夜盤台指期）：選股名單仍以台股收盤資料為準（美股影響開盤就反映了），
// 這裡只提醒「今天開盤可能大跌／大漲，買進要不要等、要不要追」。平日 05:00～13:30 顯示。
function PreMarket() {
  const macro = useStore((s) => s.macro);
  const fut = useStore((s) => s.futures);
  const d8 = new Date(Date.now() + 8 * 3600_000), m = d8.getUTCHours() * 60 + d8.getUTCMinutes();
  const show = isTradingDay(taipeiToday()) && m >= 5 * 60 && m < 13 * 60 + 30;
  useEffect(() => {
    if (!show) return;
    if (!macro.at || Date.now() - macro.at > 10 * 60_000) void refreshMacro();
    if (!fut.at || Date.now() - fut.at > 10 * 60_000) void refreshFutures();
  }, [show]);
  if (!show) return null;
  const q = (sym: string) => macro.quotes.find((x) => x.symbol === sym);
  const ixic = q(".IXIC"), sox = q(".SOX"), night = fut.night && !fut.night.stale && fut.night.date < taipeiToday() && fut.night.date >= addDays(taipeiToday(), -4) ? fut.night : undefined; // 夜盤的 date 是昨天（或上週五）15:00 開盤那天
  if (!ixic && !sox && !night) return null;
  const pc = (x?: number) => (x === undefined || !Number.isFinite(x) ? "—" : `${x > 0 ? "+" : ""}${x.toFixed(2)}%`);
  // 11/25 依回測調整（2018～2021，前一晚美股 vs 隔天照「買入」名單買）：
  // 那斯達克跌 ≥2%：隔天 0050 −1.1%、推薦 5 天 −0.6%（20 天 +1.8%）→ 避開開盤急殺；漲 ≥2%：追買 5 天 −0.4% → 別追價
  // 費半跌 ≥2%：隔天 0050 −1.0%，但推薦 5 天 +0.1%、20 天 +1.8% 沒變差 → 只提醒開盤會跟著跌；漲 ≥2%：推薦 20 天 +2.35%，唯一長期贏 0050 的一組
  const p = (x?: { changePct: number }) => x?.changePct;
  const nqDown = (p(ixic) ?? 0) <= -2, nqUp = (p(ixic) ?? 0) >= 2;
  const soxDown = (p(sox) ?? 0) <= -2, soxUp = (p(sox) ?? 0) >= 2;
  const nightDown = (p(night) ?? 0) <= -2;
  const down = nqDown || soxDown || nightDown;
  const warn = down || nqUp;
  return (
    <div class={warn ? "warn-box" : "notice"} style={{ fontSize: "13px", lineHeight: 1.7, marginBottom: "8px" }} data-testid="premarket">
      <b>🌙 盤前參考</b>　
      <span class="num">那斯達克 <span class={cls(ixic?.changePct ?? 0)}>{pc(ixic?.changePct)}</span>・費半 <span class={cls(sox?.changePct ?? 0)}>{pc(sox?.changePct)}</span>・夜盤台指 <span class={cls(night?.changePct ?? 0)}>{pc(night?.changePct)}</span></span>
      {down && <div data-testid="premarket-down"><b>開盤可能跟著跌</b>：建議等開盤後 30 分鐘、價格穩定再下單。
        <div class="muted" style={{ fontSize: "12px" }}>{nqDown
          ? "回測 2018～2021：那斯達克前一晚跌 ≥2% 時，隔天 0050 平均 −1.1%；當天照名單買，持有 5 天平均 −0.6%（一般日子 −0.1%），但持有 20 天平均 +1.8%（一般 +0.9%）。不用整天不買，只要避開開盤急殺。"
          : soxDown ? "回測 2018～2021：費半前一晚跌 ≥2% 時，隔天 0050 平均 −1.0%，但照名單買的表現沒有變差（5 天 +0.1%、20 天 +1.8%）。只是開盤會跟著跌，名單照常參考。"
          : "夜盤台指大跌，開盤多半跟著反映；名單照常參考，只是不要一開盤就買。"}</div></div>}
      {nqUp && <div data-testid="premarket-up"><b>那斯達克大漲，開盤可能跳空</b>：不要追價，用限價單（推薦價 +1.5% 以內），買不到就算了。<div class="muted" style={{ fontSize: "12px" }}>回測 2018～2021：那斯達克前一晚漲 ≥2% 時，隔天照名單追買，持有 5 天平均 −0.4%、輸 0050 0.8%。</div></div>}
      {soxUp && <div data-testid="premarket-sox-up"><b>費半大漲</b>：回測 2018～2021，費半前一晚漲 ≥2% 的日子，照名單買持有 20 天平均 +2.35%，是唯一長期贏 0050 的一組（+0.3%）；追買短期也不吃虧（5 天 +0.1%）。</div>}
      {!down && !nqUp && !soxUp && <div class="muted" style={{ fontSize: "12px" }}>美股與夜盤沒有大波動。名單依台股昨天收盤算好，美股的影響開盤時就會反映在價格上。</div>}
    </div>
  );
}

// ---------------- 選股 ----------------
export function PicksScreen({ market, setMarket, sector, setSector, open }: {
  market: Market; setMarket: (m: Market) => void; sector: string; setSector: (s: string) => void; open: (s: Scored, list?: Scored[]) => void;
}) {
  const ms = useStore((s) => (market === "TW" ? s.tw : market === "ETF" ? s.etf : s.us));
  const [filter0, setFilter] = useState<Rating | "全部" | "剛轉強" | "四因子" | "買入10" | "高勝率">("買入");
  const highWin = useStore((s) => s.highWin?.data);
  useEffect(() => { if (market === "TW") void refreshHighWin(); }, [market]);
  // 四因子（11/15）：追蹤中的候選名單，雲端每天算好；只有台股。不是正式評等，現有買入／觀望／離場不變
  const quad = useStore((s) => (market === "TW" ? s.quad?.data : undefined));
  const quadMap = useMemo(() => new Map((quad?.picks ?? []).map((p) => [p.code, p])), [quad]);
  // 「主動ETF 加減碼」標記用的資料（11/27）：打開選股頁 5 秒後才在背景抓（3 小時內抓過就不抓），不和開 App 的其他下載搶
  useEffect(() => { const t = setTimeout(() => { const a = getState().activeEtf; if (!a || Date.now() - a.fetchedAt > 3 * 3600_000) void refreshActiveEtf(); }, 5000); return () => clearTimeout(t); }, []);
  useEffect(() => { const x = getState().quad; if (!x || Date.now() - x.fetchedAt > 10 * 60_000) void refreshQuad(); }, []); // 進選股頁時順便更新（名單每天傍晚才變，10 分鐘內不重抓）
  // 剛轉強：每天回測時一起算好（需要 3 個月以上的日K），只有台股
  const turn = useStore((s) => (market === "TW" ? s.backtest?.data.turning : undefined));
  const turnMap = useMemo(() => new Map((turn?.picks ?? []).map((p) => [p.code, p])), [turn]);
  // 大盤弱勢標註（11/24）：0050 收盤跌破 20 日線時，在台股「買入」清單上方提醒
  const regime = useStore((s) => s.mktRegime);
  useEffect(() => { if (market === "TW") void ensureMarketRegime(); }, [market, ms.asOf]);
  const refOnly = market === "ETF";
  // 12/19 使用者決定（研究對話試驗）：美股模型回測未通過，美股頁不給買入／觀望／離場，改成觀察清單，只顯示事實標籤；推薦績效照常追蹤（只看不推薦）
  const usObs = market === "US";
  const filter = refOnly || usObs ? "全部" : (filter0 === "剛轉強" && !turn) || (filter0 === "四因子" && !quad) || ((filter0 === "買入10" || filter0 === "高勝率") && market !== "TW") ? "買入" : filter0; // ETF 不分評等；美股沒有「剛轉強」，從台股切過來時改回「買入」
  const [q, setQ] = useState("");
  const hwOn = filter === "高勝率" && !q.trim(); // 有輸入搜尋字時照樣搜尋全部股票
  // ETF 清單排序：成交量（預設）或參考分數；記在手機裡，下次打開維持
  const [etfSort, setEtfSortS] = useState<"vol" | "score" | "flow">(() => { try { const v = localStorage.getItem("etfSort"); return v === "score" || v === "flow" ? v : "vol"; } catch { return "vol"; } });
  const setEtfSort = (v: "vol" | "score" | "flow") => { setEtfSortS(v); try { localStorage.setItem("etfSort", v); } catch { /* 不記也沒關係 */ } };
  const live = useStore((s) => s.live);
  // 模型票數（12/10 研究對話）：只台股；顯示用，篩選／排序不影響買賣規則。記在手機裡
  const mvData = useStore((s) => (market !== "US" ? s.modelViews?.data : undefined));
  useEffect(() => { if (market !== "US") void refreshModelViews(); }, [market]);
  useEffect(() => { if (market === "ETF") { void refreshEtfUnits(); void refreshEtfNav(); } }, [market]);
  const [mvSel, setMvSelS] = useState<"全部" | "buy" | "watch" | "sell" | "none">("全部");
  const [mvSort, setMvSortS] = useState(() => { try { return localStorage.getItem("picksMvSort") === "1"; } catch { return false; } });
  const setMvSort = (v: boolean) => { setMvSortS(v); try { localStorage.setItem("picksMvSort", v ? "1" : "0"); } catch { /* 不記也沒關係 */ } };
  const etfMv = market === "ETF" && !!mvData && ms.scored.some((x) => voteOf(mvData, x.code)); // 12/24：ETF 只顯示票數，不加票數篩選與排序
  const hasMv = market === "TW" && !!mvData && ms.scored.some((x) => voteOf(mvData, x.code));
  // 「當沖」分頁（11/12 使用者）：盤中成交量即時排名；記在手機裡，下次打開維持
  const [dt, setDtS] = useState(() => { try { return localStorage.getItem("picksDT") === "1"; } catch { return false; } });
  const setDt = (v: boolean) => { setDtS(v); try { localStorage.setItem("picksDT", v ? "1" : "0"); } catch { /* 不記也沒關係 */ } };
  // 清單前 60 檔用即時價（台股：證交所；美股：CNBC，盤中每 30 秒更新），其餘顯示最近收盤的漲跌
  const freshLive = (s: Scored): LiveQuote | undefined => {
    const lq = live[s.code];
    return lq && lq.date && lq.date >= (ms.asOf ?? "") ? lq : undefined;
  };
  // 12/29 使用者：主動ETF加碼／減碼篩選，和卡片標籤同一個判斷；按下時涵蓋全部評等，搜尋時不套用
  const aeData = useStore((s) => s.activeEtf?.data);
  const tilt = useMemo(() => (market === "TW" ? tiltNow(aeData) : undefined), [aeData, market]);
  const [tiltSel, setTiltSel] = useState<"buy" | "sell" | null>(null);
  const tiltOn = tilt && !q.trim() ? tiltSel : null;
  const tiltN = useMemo(() => { const n = { buy: 0, sell: 0 }; if (tilt) for (const s of ms.scored) if (!isEtf(s.code) && (!sector || s.sector === sector)) { const x = tiltSide(tilt, s.code); if (x) n[x.side]++; } return n; }, [tilt, ms.scored, sector]);
  const tiltCov = activeCoverage(aeData);
  // 從「族群」分頁點進來時只看該族群，評等檔數也跟著只算該族群
  const counts = useMemo(() => {
    const c: Record<string, number> = { 全部: 0, 買入: 0, 觀望: 0, 離場: 0, 剛轉強: 0, 四因子: 0, 買入10: 0 };
    for (const s of ms.scored) if (!sector || s.sector === sector) { c["全部"]++; c[s.rating]++; if (turnMap.has(s.code)) c["剛轉強"]++; if (quadMap.has(s.code)) c["四因子"]++; if (inBuy10(s)) c["買入10"]++; }
    return c;
  }, [ms.scored, sector, turnMap, quadMap]);
  const list = useMemo(() => {
    const t = q.trim().toUpperCase();
    return ms.scored.filter((s) =>
      // 有輸入搜尋字時不限評等與族群：想查哪一檔都找得到（例如在「買入」頁查聯電）
      (!tiltOn || tiltSide(tilt, s.code)?.side === tiltOn) && (t || tiltOn || filter === "全部" || (filter === "剛轉強" ? turnMap.has(s.code) : filter === "四因子" ? quadMap.has(s.code) : filter === "買入10" ? inBuy10(s) : s.rating === filter)) && (t || !sector || s.sector === sector) &&
      (!t || s.code.toUpperCase().includes(t) || s.name.toUpperCase().includes(t)))
      // ETF 依最近一個交易日的成交量排序（其他市場維持依分數）；用固定的收盤量，盤中不會一直重新排列
      // 參考分數：scored 本來就是分數高到低，維持原順序
      .filter((s) => !hasMv || mvSel === "全部" || (mvSel === "none" ? !isEtf(s.code) && voteClass(mvData, s.code) === "none" : voteOf(mvData, s.code)?.stance === mvSel))
      .sort(market === "US" && !t ? (a, b) => (b.rsVsIndex3m ?? -1e9) - (a.rsVsIndex3m ?? -1e9) : market === "ETF" && etfSort === "vol" ? (a, b) => (b.volume ?? 0) - (a.volume ?? 0) : filter === "四因子" && !t ? (a, b) => (quadMap.get(a.code)?.rank ?? 1e9) - (quadMap.get(b.code)?.rank ?? 1e9) : () => 0);
  }, [ms.scored, filter, q, sector, turnMap, quadMap, market, etfSort, hasMv, mvSel, mvData, tilt, tiltOn]);
  const shownList = useMemo(() => tiltOn
    // 主動ETF篩選：家數多的在前；一樣多時，有開「依票數排序」就比票數，否則維持原本順序
    ? list.map((x, i) => ({ x, i, n: tiltSide(tilt, x.code)?.n ?? 0, v: hasMv && mvSort ? voteOf(mvData, x.code)?.shown ?? -1 : 0 })).sort((a, b) => b.n - a.n || b.v - a.v || a.i - b.i).map((o) => o.x)
    : (hasMv && mvSort ? list.map((x, i) => ({ x, i, v: voteOf(mvData, x.code)?.shown ?? -1 })).sort((a, b) => b.v - a.v || a.i - b.i).map((o) => o.x) : list), [list, hasMv, mvSort, mvData, tilt, tiltOn]);
  const flowOn = market === "ETF" && etfSort === "flow" && !q.trim(); // 12/29：主動式 ETF 買賣超（即時價由它自己抓）
  const liveCodes = flowOn ? [] : hwOn ? (highWin?.groups.flatMap((g) => g.stocks.map((x) => x.code)) ?? []).slice(0, 60) : (tiltOn ? shownList : list).slice(0, 60).map((x) => x.code);
  const liveKey = (dt ? "dt" : market) + liveCodes.join(",");
  useEffect(() => {
    if (!liveCodes.length || dt) return;
    const us = market === "US";
    const pull = () => (us ? refreshUsLive(liveCodes) : refreshLive(liveCodes));
    pull();
    const t = setInterval(() => { if (us ? usQuoteHours() : livePolling()) pull(); }, LIVE_MS);
    return () => clearInterval(t);
  }, [liveKey]);

  // 12/16：盤中現價太久沒更新要明說（以前抓不到時畫面停在舊價格、沒有任何提示）
  const liveErr = useStore((s) => s.liveError);
  const [, setTick] = useState(0);
  useEffect(() => { const t = setInterval(() => setTick((n) => n + 1), 30_000); return () => clearInterval(t); }, []);
  const staleMin = (() => {
    if (market === "US" || dt || !marketOpen()) return 0;
    const today = taipeiToday();
    const newest = liveCodes.map((c) => live[c]).filter((x) => x && x.date === today && !x.trial).map((x) => x!.time).sort().at(-1);
    if (!newest) return 0;
    const d = new Date(Date.now() + 8 * 3600_000), nowM = d.getUTCHours() * 60 + d.getUTCMinutes();
    const lag = nowM - (Number(newest.slice(0, 2)) * 60 + Number(newest.slice(3, 5)));
    return lag >= 5 ? lag : 0;
  })();

  return (
    <div>
      <div class="row" style={{ justifyContent: "space-between" }}>
        <MarketSeg market={market} setMarket={(m) => { setDt(false); setMarket(m); }} dt={dt} setDt={() => { setDt(true); if (market === "US") setMarket("TW"); }} />
        {!dt && <input class="search" type="search" placeholder="代號或名稱" value={q} onInput={(e) => setQ((e.target as HTMLInputElement).value)} aria-label="搜尋股票" />}
      </div>
      {market !== "US" && !dt && <IndexPosLine />}
      {dt ? <div style={{ marginTop: "10px" }}><DayTradeRank open={open} /></div> : <>
      <div class="chips rate-chips" style={{ marginTop: "10px" }} role="group" aria-label="評等篩選">
        {refOnly || usObs
          ? <button class="chip" aria-pressed="true" data-testid={usObs ? "us-watch-chip" : undefined}>{usObs ? "觀察清單" : "全部"} {counts["全部"]} 檔</button>
          : (["買入", ...(market === "TW" ? ["買入10"] as const : []), ...(quad ? ["四因子"] as const : []), ...(turn ? ["剛轉強"] as const : []), ...(market === "TW" ? ["高勝率"] as const : []), "觀望", "離場", "全部"] as const).map((f) => (
            <button class="chip" aria-pressed={filter === f && !tiltOn} onClick={() => { setTiltSel(null); setFilter(f); }} data-testid={f === "剛轉強" ? "turn-chip" : f === "四因子" ? "quad-chip" : f === "買入10" ? "buy10-chip" : f === "高勝率" ? "highwin-chip" : undefined}>{f === "買入10" ? "買入10%版" : f === "高勝率" ? "高勝率組合" : f} {f === "高勝率" ? (highWin ? highWinCount(highWin) : "—") : counts[f] ?? 0} 檔</button>
          ))}
      </div>
      {sector && (
        <div class="notice row" data-testid="sector-filter" style={{ marginTop: "10px", justifyContent: "space-between", gap: "8px" }}>
          <span>只看「<b style={{ color: "var(--fg)" }}>{sector}</b>」族群（從族群分頁點進來）</span>
          <button class="chip" aria-pressed="true" onClick={() => setSector("")}>看全部族群 ✕</button>
        </div>
      )}
      {usObs && <div class="notice" style={{ marginTop: "10px", fontSize: "12.5px", lineHeight: 1.6 }} data-testid="us-no-rating">美股模型回測未通過（試驗，2026-12），不給買入評等：這裡只是觀察清單，標出站上／跌破 200 日線、近 3 個月比 S&P 500（SPY）強或弱等事實，依近 3 月相對 SPY 強弱排序，不是買賣建議。下面的推薦績效照常追蹤原本會評「買入」的美股（只看不推薦）。</div>}
      {hwOn && <HighWinView row={(x: HighWinStock) => {
        const all = highWin?.groups.flatMap((g) => g.stocks) ?? [];
        const find = (y: HighWinStock) => findScored(y.code, "TW") ?? unscoredStock(y.code, y.name, y.close ?? NaN);
        const s = find(x);
        return s ? <StockRow s={s} q={freshLive(s)} hw={x} onClick={() => open(s, all.map(find).filter((y): y is Scored => !!y))} /> : null;
      }} />}
      {!hwOn && <>
      {filter === "四因子" && quad ? <QuadCard quad={quad} /> : filter === "剛轉強" && turn ? <TurnCard turn={turn} /> : usObs ? null : <BacktestCard market={market} />}
      {filter === "買入10" && <div class="notice" style={{ marginTop: "10px", fontSize: "12.5px", lineHeight: 1.6 }} data-testid="buy10-note"><b>試驗中、只比較不取代</b>：「買入（10% 版）」的條件和現行「買入」完全相同，另外排除「推薦日收盤比 5 個交易日前收盤（還原除權息）漲 10% 以上」的股票。被排除的股票列在清單最下面「被排除組」，繼續追蹤。現行「買入」評等不變；等前瞻資料夠了（被排除組 20 日已結算 ≥ 100 筆、累計 ≥ 60 個交易日）再依固定標準判讀。</div>}
      {filter === "買入10" && <Buy10Card />}
      {!flowOn && filter !== "剛轉強" && filter !== "四因子" && filter !== "買入10" && <PicksPerfCard book={market} open={open} />}
      {filter === "剛轉強" && turn && <PicksPerfCard book="TURN" open={open} />}
      {ms.error && <div class="error" style={{ marginTop: "10px" }}>{ms.error}</div>}
      {ms.warning && <div class="notice" style={{ marginTop: "10px" }}>{ms.warning}</div>}
      {ms.status === "loading" && <Progress p={ms.progress} />}
      {ms.status === "error" && <div class="empty">資料下載失敗，請檢查網路後按右上角重新整理</div>}
      {ms.status === "ready" && (
        <>
          {!flowOn && <div class="section-title">
            <span>{tiltOn ? `${sector ? `${sector}・` : ""}主動ETF${tiltOn === "buy" ? "加碼" : "減碼"}・全部評等（依家數排序）` : q.trim() ? `搜尋「${q.trim()}」・全部評等` : <>{sector ? `${sector}・` : ""}{filter === "全部" ? (market === "ETF" ? "全部 ETF" : usObs ? "美股觀察清單" : "全部股票") : filter === "剛轉強" ? "剛轉強" : filter === "四因子" ? "四因子名單（依四因子分數排序）" : filter === "買入10" ? "買入（10% 版）" : `評等「${filter}」`}・{market === "ETF" ? (etfSort === "vol" ? `依成交量排序${ms.asOf ? `（${prettyW(ms.asOf)}）` : ""}` : "依參考分數排序") : usObs ? "依近 3 月相對 SPY 強弱排序" : "依分數排序"}</>}</span>
            <span>{list.length} 檔</span>
          </div>}
          {market === "ETF" && (
            <div class="seg" role="group" aria-label="ETF 排序" style={{ marginBottom: "8px", marginTop: flowOn ? "10px" : undefined }}>
              <button aria-pressed={etfSort === "vol"} onClick={() => setEtfSort("vol")} data-testid="etf-sort-vol">成交量</button>
              <button aria-pressed={etfSort === "score"} onClick={() => setEtfSort("score")} data-testid="etf-sort-score">參考分數</button>
              <button aria-pressed={etfSort === "flow"} onClick={() => setEtfSort("flow")} data-testid="etf-sort-flow">買賣超</button>
            </div>
          )}
          {flowOn && <EtfFlowView open={open} />}
          {!flowOn && <>
          {market === "TW" && hasMv && (
            <div style={{ marginBottom: "8px" }} data-testid="vote-controls">
              <div class="chips" role="group" aria-label="模型票數篩選">
                {([["全部", "全部"], ["buy", "看好（2票）"], ["watch", "觀望（1票）"], ["sell", "不看好（0票）"], ["none", "模型未評"]] as const).map(([k, l]) => <button class="chip" aria-pressed={mvSel === k} onClick={() => setMvSelS(k)} data-testid={`vote-filter-${k}`}>{l}</button>)}
                <button class="chip" aria-pressed={mvSort} onClick={() => setMvSort(!mvSort)} data-testid="vote-sort">依票數排序</button>
              </div>
              <div class="muted" style={{ fontSize: "11.5px", lineHeight: 1.6 }} data-testid="vote-caveat"><ModelIcon />模型票數：參考用，未通過交易驗證，不是買賣建議；與原本的買入／觀望／離場評等分開。高波動（20 日波動百分位 ≥ 90%）已扣 1 票。「模型未評」＝{UNRATED_WHY}；依票數排序時排在 0 票後面。</div>
            </div>
          )}
          {tilt && !q.trim() && (
            <div style={{ marginBottom: "8px" }} data-testid="tilt-controls">
              <div class="chips" role="group" aria-label="主動ETF加減碼篩選">
                {(["buy", "sell"] as const).map((k) => <button class="chip" aria-pressed={tiltOn === k} onClick={() => setTiltSel(tiltOn === k ? null : k)} data-testid={`tilt-${k}`}>主動ETF{k === "buy" ? "加碼" : "減碼"}（{tiltN[k]}）</button>)}
              </div>
              <div class="muted" style={{ fontSize: "11.5px", lineHeight: 1.6 }} data-testid="tilt-note">
                持股資料日 {prettyW(tilt.date)}{tiltCov ? `，已公布 ${tiltCov.n}／共 ${tiltCov.of} 檔` : ""}{tiltCov && tiltCov.n * 2 < tiltCov.of ? <b style={{ color: "var(--warn, #b45309)" }}>（資料還不完整）</b> : null}。只是參考，不是買賣建議，尚未驗證有效。
                {tiltOn && <> 至少 {ACTIVE_TAG_MIN} 檔主動式 ETF 同時{tiltOn === "buy" ? "加碼，且比減碼的多" : "減碼，且比加碼的多"}才列入；已扣掉申購、贖回造成的同比例買賣，所以檔數和「ETF → 買賣超」（只看股數增減）不同。從全部評等裡找，再按一次按鈕取消。</>}
              </div>
            </div>
          )}
          {etfMv && <div class="muted" style={{ fontSize: "11.5px", lineHeight: 1.6, marginBottom: "8px" }} data-testid="etf-vote-caveat"><ModelIcon />模型票數：參考用，未通過交易驗證，不是買賣建議，也不影響參考分數與排序。0 票＝兩個模型都沒排進前 30%，不是賣出訊號。「模型未評」＝不在模型池：槓桿、反向、期貨型 ETF 都沒有收錄，其他多半是近 20 日平均成交金額未達 5,000 萬。</div>}
          {market === "TW" && filter === "買入" && !q.trim() && !tiltOn && <PreMarket />}
          {market === "TW" && filter === "買入" && !q.trim() && !tiltOn && regime?.weak && (
            <div class="warn-box" style={{ fontSize: "13px", lineHeight: 1.7, marginBottom: "8px" }} data-testid="weak-market">
              <b>⚠ 大盤弱勢：建議先觀察或減量</b>
              <div>0050 {prettyW(regime.asOf)} 收盤 {fmtPrice(regime.close)}，跌破 20 日線（{fmtPrice(regime.ma20)}）。2018～2021 回測：這種日子的「買入」推薦，持有 10 天平均 −0.4%、輸 0050 約 0.9%；大盤在 20 日線上時平均 +1.0%。等 0050 站回 20 日線再買比較好。</div>
            </div>
          )}
          {market === "TW" && !q.trim() && list.length > 0 && (
            <details style={{ margin: "0 0 8px", fontSize: "12.5px", lineHeight: 1.6 }} data-testid="note-tools">
              <summary class="muted">評語怎麼來的／請模型看新聞寫評語</summary>
              <div class="stack" style={{ gap: "6px", marginTop: "4px" }}>
                <div class="muted" data-testid="note-caveat">每檔的「評語」是 App 依收盤資料自動整理（動能、外資、投信、模型票數、題材、處置），沒有看新聞、沒有回測驗證，只供參考，不影響評等與分數。想要看過新聞的評語：按下面按鈕，把目前清單的前 {Math.min(NOTE_ASK_MAX, shownList.length)} 檔交給研究對話，再把回覆貼回來，會顯示在每檔下面 5 天。</div>
                <ModelAnalysisButton codes={shownList.slice(0, NOTE_ASK_MAX).map((x) => x.code)} name={(c) => shownList.find((x) => x.code === c)?.name ?? c} tid="model-analysis-picks" kind={`選股頁・${tiltOn ? `主動ETF${tiltOn === "buy" ? "加碼" : "減碼"}` : filter === "買入10" ? "買入（10% 版）" : filter}`} label="請模型寫評語" suffix={NOTE_ASK} paste />
              </div>
            </details>
          )}
          {market === "US" && <UsLookup q={q} found={list.length > 0} />}
          {list.length === 0 ? (
            <div class="empty">
              {tiltOn ? `今天沒有${mvSel !== "全部" ? "同時符合模型票數與" : ""}主動ETF${tiltOn === "buy" ? "加碼" : "減碼"}的股票` : filter === "四因子" && !q && !sector ? `${prettyW(quad?.asOf ?? "")}收盤沒有四因子名單（當天沒有「買入」檔數可對照，或月營收資料沒下載到）。` : filter === "剛轉強" && !q && !sector ? `${prettyW(turn?.asOf ?? "")}收盤沒有股票同時符合「剛轉強」的條件。` : filter === "買入" && !q && !sector ? <>今天沒有股票同時符合「分數 70 以上、外資買超、一週漲幅未過熱」。<br /><button class="chip" style={{ marginTop: "10px" }} onClick={() => setFilter("觀望")}>看「觀望」名單</button></> : q.trim() ? `找不到「${q.trim()}」。這裡只列當日成交金額 5 千萬以上的股票，冷門股可能不在清單；也可以試試股票代號。` : "沒有符合的股票"}
            </div>
          ) : (
            <div class="list">
              {staleMin > 0 && <div class="muted" style={{ fontSize: "12px", padding: "6px 10px" }} data-testid="live-stale">⚠ 現價已 {staleMin} 分鐘沒更新{liveErr ? `（${liveErr}）` : ""}，自動重試中；可以按右上角重新整理</div>}
              {shownList.slice(0, 150).map((s) => <StockRow s={s} q={freshLive(s)} turn={filter === "剛轉強" ? turnMap.get(s.code) : undefined} quad={filter === "四因子" ? quadMap.get(s.code) : undefined} onClick={() => open(s, shownList.slice(0, 150))} />)}
            </div>
          )}
          {filter === "買入10" && !q.trim() && !tiltOn && (() => {
            const exl = ms.scored.filter((s) => s.rating === "買入" && !isEtf(s.code) && (!sector || s.sector === sector) && !inBuy10(s));
            return <>
              <div class="section-title"><span>被排除組（前週漲 ≥ 10%，繼續追蹤）</span><span>{exl.length} 檔</span></div>
              {exl.length ? <div class="list" data-testid="buy10-excluded">{exl.map((s) => <StockRow s={s} q={freshLive(s)} onClick={() => open(s, exl)} />)}</div> : <div class="empty" data-testid="buy10-excluded-empty">今天現行「買入」裡沒有前週漲 10% 以上的股票</div>}
            </>;
          })()}
          <p class="muted" style={{ fontSize: "12px", lineHeight: 1.6 }}>
            {market === "ETF"
              ? "ETF 只給分數當參考、不給買入／觀望／離場：回測顯示這套短線規則對 ETF 分辨不出好壞。分數 = 動能 40% ＋ 外資籌碼 40% ＋ 同類 ETF 強弱 20%，只列當日成交金額 5 千萬以上的 ETF；槓桿反向型波動大，請特別留意。"
              : market === "TW"
              ? "分數 = 動能 40%（近1週/1月/3月漲幅排名）＋ 外資籌碼 40%（5 日買超佔成交比重、連買天數、投信）＋ 族群強弱 20%。只列當日成交金額 5 千萬以上的股票。"
              : "美股只列事實，不給評等：「站上／跌破200日線」看收盤是否在 200 日均線之上；「3月強於／弱於大盤」是近 3 個月報酬減 S&P 500（SPY）同期報酬。美股沒有外資資料。"}
          </p>
          </>}
        </>
      )}
      </>}
      </>}
    </div>
  );
}

/** 12/23 選股清單的「請模型寫評語」：一次最多 10 檔（太多檔會很花額度）；格式和實單的「貼上模型評語」相同 */
const NOTE_ASK_MAX = 10;
const NOTE_ASK = '請逐檔查近 7 天新聞、重大訊息與法人買賣，各寫 2～3 句白話評語（含一個風險），傾向用 buy／watch／sell。回覆最後附 json：{"type":"model-notes","date":"YYYYMMDD","notes":{"代號":{"stance":"buy","text":"評語"}}}';

/** 12/19 試驗 59：買入（10% 版）＝現行買入，但排除近 1 週（5 個交易日，還原除權息）漲 ≥ 10% 的；前週漲幅算不出來的照現行買入 */
function inBuy10(s: Scored): boolean { return s.rating === "買入" && !isEtf(s.code) && !(Number.isFinite(s.ret1w) && s.ret1w >= BUY10.limit); }

function MarketSeg({ market, setMarket, dt, setDt }: { market: Market; setMarket: (m: Market) => void; dt?: boolean; setDt?: () => void }) {
  return (
    <div class="seg" role="group" aria-label="市場">
      <button aria-pressed={!dt && market === "TW"} onClick={() => setMarket("TW")}>台股</button>
      <button aria-pressed={!dt && market === "ETF"} onClick={() => setMarket("ETF")}>ETF</button>
      <button aria-pressed={!dt && market === "US"} onClick={() => setMarket("US")}>美股</button>
      {setDt && <button aria-pressed={!!dt} onClick={setDt} data-testid="picks-tab-dt">當沖</button>}
    </div>
  );
}

function StockRow({ s, q, turn, quad, hw, onClick }: { s: Scored; q?: LiveQuote; turn?: TurnPick; quad?: QuadPick; hw?: HighWinStock; onClick: () => void }) {
  const price = q?.price ?? s.close;
  const chg = q && Number.isFinite(q.prevClose) ? q.price / q.prevClose - 1 : s.chg1d;
  const intraday = !!q && !q.final && (s.market === "US" || q.date === taipeiToday());
  return (
    <button class="item" onClick={onClick} data-live={q ? "1" : undefined}>
      <div style={{ minWidth: 0 }}>
        {/* 1/1 使用者：標籤多時票數會被「…」蓋住 → 票數排最前面，放不下的標籤換到下一行，不裁掉 */}
        <div class={`name${s.market !== "US" && !isEtf(s.code) ? " name-tags" : ""}`}>{s.name} <span class="muted num" style={{ fontWeight: 400, fontSize: "13px" }}>{s.code}</span>{s.market !== "US" && !isEtf(s.code) && <VoteTag code={s.code} />}{s.market !== "US" && <ActiveTag code={s.code} />}{s.market !== "US" && !isEtf(s.code) && <FlowTag code={s.code} compact />}{s.market === "US" && <ModelTag code={s.code} quiet />}</div>
        {/* 12/24 使用者：ETF 也顯示票數；ETF 名稱長、名稱那行不換行，放裡面會被裁掉，所以放下面一行 */}
        {s.market !== "US" && isEtf(s.code) && <div class="ttline etf-vote"><VoteTag code={s.code} /></div>}
        {s.market === "US" && <div class="ttline"><UsFactTags s={s} /></div>}
        <div class="sub" style={{ whiteSpace: "normal" }}>
          {hw && s.sector === "—" ? "" : s.sector}
          {isEtf(s.code) && s.volume ? <>・量 <b class="num">{Math.round(s.volume / 1000).toLocaleString("zh-TW")}</b> 張</> : null}
          {hw ? <DisposalTag code={s.code} /> : s.market !== "US" ? <>・外資5日 <span class={cls(s.foreign5)}>{lots(s.foreign5)}</span><DisposalTag code={s.code} /></> : <>・相對大盤 <span class={cls(s.rsVsIndex1m)}>{fmtPct(s.rsVsIndex1m)}</span></>}
        </div>
        {s.blocked?.length && !s.refOnly && s.market !== "US" ? <div class="sub" style={{ whiteSpace: "normal", color: "var(--warn, #b45309)" }} data-testid="blocked-why">未列買入：{s.blocked.join("、")}</div> : null}
        {quad && <div class="sub" style={{ whiteSpace: "normal", display: "flex", flexWrap: "wrap", gap: "1px 10px" }} data-testid="quad-info">
          <span style={{ whiteSpace: "nowrap" }}>外資60日 <span class={cls(quad.flow60)}>{(quad.flow60 * 100).toFixed(1)}%</span></span>
          <span style={{ whiteSpace: "nowrap" }}>近5日 <span class={cls(quad.flow5)} data-testid={quad.flow5 < 0 ? "quad-sell5" : undefined}>{quad.flow5 < 0 ? "⚠賣超 " : "買超 "}{(Math.abs(quad.flow5) * 100).toFixed(0)}%</span></span>
          <span style={{ whiteSpace: "nowrap" }}>成交 <b class="num">{quad.value20 >= 1e8 ? `${(quad.value20 / 1e8).toFixed(quad.value20 >= 1e10 ? 0 : 1)} 億` : `${Math.round(quad.value20 / 1e4).toLocaleString("zh-TW")} 萬`}</b></span>
          <span style={{ whiteSpace: "nowrap" }}>波動 {(quad.vol60 * 100).toFixed(1)}%</span>
          <span style={{ whiteSpace: "nowrap" }}>營收年增 <span class={cls(quad.yoy3)}>{fmtPct(quad.yoy3, 0)}</span></span>
        </div>}
        {hw && <HighWinInfo x={hw} />}
        {turn && <>
          <div class="sub" style={{ whiteSpace: "normal" }} data-testid="turn-info">離20日線 {fmtPct(turn.gap20)}・MACD {turn.turnedAgo ? `${turn.turnedAgo} 天前` : "今天"}翻正</div>
          <div class="sub" style={{ whiteSpace: "normal" }} data-testid="turn-stop">停損參考 <b class="num">{fmtPrice(turn.stop, s.market)}</b></div>
        </>}
      </div>
      <div class="px">
        <div class="p num"><span class="lbl">{q?.trial ? `${trialLabel()} ${q.time.slice(0, 5)}` : intraday ? `現價 ${q!.time.slice(0, 5)}` : "收盤"}</span><LimitPx s={s.market !== "US" ? q?.limit ?? limitFromChg(price, chg, isEtf(s.code)) : undefined}>{fmtPrice(price, s.market)}</LimitPx></div>
        {chg !== undefined && Number.isFinite(chg) && <div class={`c num ${cls(chg)}`} data-testid="pick-day"><span class="lbl">今日</span>{fmtPct(chg)}</div>}
        {q?.ext && <div class={`c num ${cls(q.ext.chg)}`} data-testid="pick-ext"><span class="lbl">{q.ext.label} {q.ext.time}</span>{fmtPrice(q.ext.price, s.market)} {fmtPct(q.ext.chg)}</div>}
        {!(hw && !Number.isFinite(s.ret1m)) && <div class={`c num ${cls(s.ret1m)}`}><span class="lbl">近1月</span>{fmtPct(s.ret1m)}</div>}
      </div>
      <div>
        <RatingPill rating={hw && !Number.isFinite(s.score) ? "無評等" : s.market === "US" ? "觀察" : s.refOnly ? "參考" : s.rating} rebound={s.market === "US" ? false : s.rebound} />
        {s.market === "US" || (hw && !Number.isFinite(s.score)) ? null : quad ? <div class="score num" data-testid="quad-rank" style={{ textAlign: "right", lineHeight: 1.5, marginTop: "4px" }}><b>四因子 第 {quad.rank} 名</b><div class="muted" style={{ fontSize: "11.5px", whiteSpace: "nowrap" }}>四因子評分 {Math.round(quad.score * 100)}</div><div class="muted" style={{ fontSize: "11.5px", whiteSpace: "nowrap" }}>買入評分 {s.score}</div></div> : <div class="score num">分數 {s.score}</div>}
      </div>
      {/* 12/24 使用者：ETF 加一行單位數（橫跨整列，不擠原本的欄位；放不下時 5 日折到第二行） */}
      {s.market !== "US" && isEtf(s.code) && <EtfUnitsLine code={s.code} />}
      {/* 12/24 使用者縮短題材標籤：橫跨整列（原本擠在左欄，常折成三行） */}
      {s.market !== "US" && !isEtf(s.code) && <div class="ttline tt-wide"><ThemeTags code={s.code} /><StockHeat code={s.code} /></div>}
      {s.market !== "US" && !isEtf(s.code) && <StockNoteLine s={s} />}
    </button>
  );
}

// ---------------- 搜尋不在清單裡的美股 ----------------
function UsLookup({ q, found }: { q: string; found: boolean }) {
  const lk = useStore((s) => s.usLookup);
  const sym = q.trim().toUpperCase();
  if (lk?.status === "loading") return <div class="notice" style={{ marginBottom: "10px" }}>正在從 Nasdaq 下載 {lk.symbol} 的資料並評分…</div>;
  if (found || !isUsSymbol(sym)) return null;
  return (
    <div class="card stack" style={{ marginBottom: "10px" }} data-testid="us-lookup">
      {lk?.symbol === sym && lk.status === "notfound" && <div class="error">Nasdaq 查不到 {sym}，請確認代號（例如 AAOI、BRK.B）</div>}
      {lk?.symbol === sym && lk.status === "error" && <div class="error">下載失敗：{lk.error}，請稍後再試</div>}
      <div style={{ fontSize: "14px", lineHeight: 1.6 }}>{sym} 不在預設的 55 檔大型股清單裡。要下載它的資料並評分嗎？加入後每天會一起更新。</div>
      <button class="btn block" onClick={() => addUsSymbol(sym)} data-testid="us-add">下載 {sym} 並評分</button>
    </div>
  );
}

// ---------------- 回測 ----------------
type BtGroup = "買入" | "觀望" | "離場" | "全部";

/** 選股頁上方的回測摘要：這套評等過去準不準 */
// 剛轉強的條件說明與過去表現
/** 四因子名單的說明與三組追蹤（11/15）：現有買入、影子 C、四因子並排；回測偏樂觀，重點看定案後的追蹤 */
function QuadCard({ quad }: { quad: QuadResult }) {
  const rows: [string, "old" | "c" | "quad" | "sell5" | "buy5" | "all"][] = [["現有買入", "old"], ["影子 C", "c"], ["四因子", "quad"], ["↳ 5日買超", "buy5"], ["↳ 5日賣超", "sell5"], ["全部股票", "all"]];
  const p0 = (x?: number) => (x === undefined || !Number.isFinite(x) ? "—" : `${Math.round(x * 100)}%`);
  const ymd = (d: string) => (d ? `${d.slice(0, 4)}/${Number(d.slice(4, 6))}/${Number(d.slice(6))}` : "—");
  const t20 = quad.track.stats.quad[20]?.days ?? 0, t5 = quad.track.stats.quad[5]?.days ?? 0;
  const td = { padding: "5px 4px", textAlign: "right" as const, whiteSpace: "nowrap" as const };
  return (
    <div class="card stack" style={{ marginTop: "10px" }} data-testid="quad-card">
      <div style={{ fontWeight: 700 }}>四因子名單（追蹤中的候選，不是正式評等）</div>
      <div style={{ fontSize: "13px", lineHeight: 1.7 }}>
        條件：近 1 週漲幅未過熱、股價站上且上彎 60 日線的個股裡，依「外資近 60 日買超佔成交量 30%、近 20 日成交金額 25%、近 60 日波動小 25%、近 3 個月營收年增 20%」排名，取和「買入」相同的檔數。下面名單是依這個四因子分數排序，每一列右邊是四因子名次，下面兩個數字是「買入評分」（選股頁原本的評分）和「四因子評分」（這份名單用的分數），兩套分數算法不同所以順序不同，中間一行是四項原始數字。現有的買入／觀望／離場評等沒有改。
      </div>
      <div class="scroll-x">
        <table class="cmp" style={{ fontSize: "12.5px" }} data-testid="quad-table">
          <thead><tr><th>之後 20 日</th><th style={td}>回測勝率</th><th style={td}>回測超額</th><th style={td}>追蹤勝率</th><th style={td}>追蹤超額</th></tr></thead>
          <tbody>
            {rows.map(([label, g]) => { const h = quad.hist.stats[g][20], t = quad.track.stats[g][20]; return (
              <tr class={g === "quad" ? "diff" : ""}>
                <td style={{ whiteSpace: "nowrap", ...(g === "sell5" || g === "buy5" ? { fontSize: "12px", color: "var(--muted)" } : {}) }}>{g === "quad" ? <b>{label}</b> : label}</td>
                <td class="num" style={td}>{p0(h?.win)}</td>
                <td class={`num ${g === "all" ? "" : cls(h?.ex ?? 0)}`} style={td}>{g === "all" ? "—" : h ? fmtPct(h.ex, 1) : "—"}</td>
                <td class="num" style={td}>{p0(t?.win)}</td>
                <td class={`num ${g === "all" ? "" : cls(t?.ex ?? 0)}`} style={td}>{g === "all" ? "—" : t ? fmtPct(t.ex, 1) : "—"}</td>
              </tr>
            ); })}
          </tbody>
        </table>
      </div>
      <div class="muted" style={{ fontSize: "12px", lineHeight: 1.6 }} data-testid="quad-note">
        「↳ 5日買超／賣超」是把四因子名單依外資近 5 日方向分開看：名單用外資近 60 日排名，近期才轉賣的股票（例如長榮）仍可能排前面，這兩列比較它們之後的表現，賣超那列比較差才代表近期轉賣值得避開。勝率＝隔天收盤買進、20 個交易日後是賺的比例；超額＝比當天全部股票的平均多多少。回測是 {ymd(quad.hist.from)}～{ymd(quad.hist.to)}，這段資料在訂規則前已經看過，數字偏樂觀，而且勝率有一大部分來自這段期間大型股領漲。
        追蹤從 {prettyW(quad.track.start)} 起每個交易日算一次，{t20 > 0 ? `20 日已有 ${t20} 天` : t5 > 0 ? `20 日還沒滿、5 日已有 ${t5} 天` : "還沒有滿 5 日的結果"}；要累積到約明年 1 月中才比較得出好壞，在那之前不要只看這份名單下單。根據 {prettyW(quad.asOf)} 收盤，每天傍晚更新。
      </div>
      <DataStamp label="四因子名單" asOf={quad.asOf} generatedAt={quad.generatedAt} fetchedAt={getState().quad?.fetchedAt} id="stamp-quad" refresh={refreshQuad} />
    </div>
  );
}

function TurnCard({ turn }: { turn: NonNullable<BacktestResult["turning"]> }) {
  const x = turn.stat[20];
  return (
    <div class="card" style={{ marginTop: "10px" }} data-testid="turn-card">
      <div style={{ fontWeight: 700 }}>剛轉強：剛站上 20 日線、還沒漲遠</div>
      <div style={{ fontSize: "13px", lineHeight: 1.7, marginTop: "6px" }}>
        條件：收盤在 20 日線上方 5% 以內、不低於 60 日線、MACD 最近 5 天內由負轉正、RSI 低於 70、沒有超過布林上軌、外資＋投信近 5 日買超、成交金額 5 千萬以上。
        停損參考設在 20／60 日線下方（約 −3%～−8%），跌破就出場。
      </div>
      {x && <div style={{ marginTop: "6px" }}>過去評等日符合的股票，之後 20 個交易日：平均 <b class={cls(x.avg)}>{fmtPct(x.avg)}</b>・上漲機率 {Math.round(x.win * 100)}%・贏過一半股票 {Math.round(x.beat * 100)}%（{x.n} 筆）</div>}
      <div class="muted" style={{ fontSize: "12px", marginTop: "4px" }}>根據 {prettyW(turn.asOf)} 收盤，每天傍晚更新。剛起漲的股票也常站不穩又跌回，一定要設停損；過去表現不代表未來。</div>
      <DataStamp label="剛轉強名單" asOf={turn.asOf} generatedAt={getState().backtest?.data.generatedAt} fetchedAt={getState().backtest?.fetchedAt} id="stamp-turn" refresh={refreshBacktest} />
    </div>
  );
}

/** ETF 配息資訊（11/9 使用者要求）：近一年配息次數與合計、年化殖利率、最近一次除息、填息狀況；資料是雲端由每日行情整理的除權息事件 */
function EtfDividend({ code, price }: { code: string; price: number }) {
  const ex = useStore((st) => st.exdiv);
  if (!ex) return null;
  const d = dividendInfo(ex.data.ev[code], price, ex.data.asOf);
  return (
    <div class="card stack" style={{ marginTop: "10px", fontSize: "13.5px", lineHeight: 1.7 }} data-testid="etf-div">
      <div class="row" style={{ justifyContent: "space-between" }}><b>配息</b><span class="muted" style={{ fontSize: "12px" }}>近一年（到 {prettyW(ex.data.asOf)}）</span></div>
      {!d ? <div class="muted" data-testid="etf-div-none">近一年沒有除息紀錄（不配息，或上市不到一年還沒配過）。</div> : <>
        <div class="grid2">
          <div class="metric"><div class="k">年化殖利率</div><div class="v num" data-testid="etf-div-yield">{(d.yieldPct * 100).toFixed(1)}%</div><div class="d muted">近一年配 {d.total.toFixed(3)} 元{d.annualized ? `（${d.count} 次；未滿一年，用平均每次 × 一年 ${d.perYear} 次估算）` : ""} ÷ 現價 {fmtPrice(price)}</div></div>
          <div class="metric"><div class="k">配息頻率</div><div class="v">{d.freq}</div><div class="d muted">近一年除息 {d.count} 次</div></div>
        </div>
        {d.last && <div data-testid="etf-div-last">最近一次：{prettyW(d.last.d)} 除息 <b class="num">{d.last.amt.toFixed(3)}</b> 元（除息前 {fmtPrice(d.last.pre)}）・
          {d.filled ? <span class="up">已填息</span> : <span>還沒填息，還差 <span class="num down">{fmtPrice(d.gap!)}</span> 元</span>}</div>}
        <div class="muted" style={{ fontSize: "12px" }}>殖利率用現價算，價格大跌時會偏高；高息與主動式 ETF 的配息可能含收益平準金或本金，要和淨值、價格走勢一起看。上面的近 1 週／1 月／3 月漲跌已把除息加回去（含息報酬）。</div>
      </>}
    </div>
  );
}

function BacktestCard({ market }: { market: Market }) {
  const bt = useStore((s) => s.backtest);
  const [open, setOpen] = useState(false);
  if (market !== "TW" || !bt) return null; // ETF 只當參考，不顯示評等回測
  const u = bt.data.stocks;
  const b = u.groups["買入"][20], a = u.groups["全部"][20];
  if (!u.signals || !b || !a) return null;
  const word = "股票";
  return (
    <>
      <button class="card" style={{ width: "100%", textAlign: "left", marginTop: "10px", cursor: "pointer", display: "block" }} onClick={() => setOpen(true)} data-testid="backtest-card">
        <div class="row" style={{ justifyContent: "space-between" }}>
          <b style={{ fontSize: "14px" }}>回測參考：評「買入」之後 20 個交易日</b>
          <span class="muted" style={{ fontSize: "12px" }}>詳情 ›</span>
        </div>
        <div class="num" style={{ marginTop: "6px", fontSize: "14px", lineHeight: 1.7 }}>
          平均 <span class={cls(b.avg)}>{fmtPct(b.avg)}</span>・上漲機率 {Math.round(b.win * 100)}%
          <span class="muted">（全部{word}平均 <span class={cls(a.avg)}>{fmtPct(a.avg)}</span>）</span>
        </div>
        <div class="muted" style={{ fontSize: "12px" }}>{pretty(bt.data.from)}～{pretty(bt.data.to)} 每週評等一次，共 {u.signals} 次・過去表現不代表未來</div>
      </button>
      <DataStamp label="回測與評等" asOf={bt.data.dataTo} generatedAt={bt.data.generatedAt} fetchedAt={bt.fetchedAt} id="stamp-backtest" refresh={refreshBacktest} />
      {open && <BacktestSheet market={market} onClose={() => setOpen(false)} />}
    </>
  );
}

function BacktestSheet({ market, onClose }: { market: Market; onClose: () => void }) {
  const bt = useStore((s) => s.backtest)!;
  const u = market === "ETF" ? bt.data.etf : bt.data.stocks;
  const word = market === "ETF" ? "ETF" : "股票";
  const row = (g: BtGroup, h: 5 | 20) => {
    const x = u.groups[g][h];
    return (
      <tr>
        <td>{g === "全部" ? `全部${word}` : <RatingPill rating={g} />}</td>
        <td class="num">{x ? x.n.toLocaleString() : "—"}</td>
        <td class={`num ${cls(x?.avg)}`}>{fmtPct(x?.avg)}</td>
        <td class={`num ${cls(x?.median)}`}>{fmtPct(x?.median)}</td>
        <td class="num">{x ? `${Math.round(x.win * 100)}%` : "—"}</td>
        <td class="num">{x && g !== "全部" ? `${Math.round(x.beat * 100)}%` : "—"}</td>
      </tr>
    );
  };
  return (
    <Sheet title={`回測：${market === "ETF" ? "ETF" : "台股"}評等準不準`} onClose={onClose}>
      <div class="notice" style={{ lineHeight: 1.7 }}>
        方法：從 {pretty(bt.data.from)} 到 {pretty(bt.data.to)}，每 5 個交易日用和 App 完全相同的規則重新評等一次，再看每檔{word}之後 5 天、20 天的實際漲跌（已還原除權息）。資料來自證交所與櫃買中心，每次更新 App 資料時會一起下載最新結果。
      </div>
      {([5, 20] as const).map((h) => (
        <>
          <div class="section-title"><span>之後 {h} 個交易日</span></div>
          <div class="scroll-x">
            <table class="sectors">
              <thead><tr><th>評等</th><th>樣本</th><th>平均</th><th>中位數</th><th>上漲機率</th><th>贏過一半</th></tr></thead>
              <tbody>{(["買入", "觀望", "離場", "全部"] as const).map((g) => row(g, h))}</tbody>
            </table>
          </div>
        </>
      ))}
      <div class="section-title"><span>每次評等的結果（買入 vs 全部平均）</span></div>
      <div class="scroll-x">
        <table class="sectors">
          <thead><tr><th>評等日</th><th>買入檔數</th><th>買入 5日</th><th>全部 5日</th><th>買入 20日</th><th>全部 20日</th></tr></thead>
          <tbody>
            {u.series.map((r) => (
              <tr>
                <td class="num">{pretty(r.date)}</td>
                <td class="num">{r.nBuy}</td>
                <td class={`num ${cls(r.buy[5])}`}>{fmtPct(r.buy[5])}</td>
                <td class={`num ${cls(r.all[5])}`}>{fmtPct(r.all[5])}</td>
                <td class={`num ${cls(r.buy[20])}`}>{fmtPct(r.buy[20])}</td>
                <td class={`num ${cls(r.all[20])}`}>{fmtPct(r.all[20])}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p class="muted" style={{ fontSize: "12px", lineHeight: 1.7 }}>
        怎麼看：「買入」的平均、中位數和上漲機率如果明顯高於「全部」，代表這套評等過去有參考價值；「贏過一半」是之後表現贏過同一天全部{word}中位數的比例，50% 等於亂選，高於 50% 才代表真的挑得比較好。平均比中位數高很多，表示有少數大漲股把平均拉高。
        注意：這份回測只涵蓋 {pretty(bt.data.from)} 到 {pretty(bt.data.dataTo)} 這一段，不同行情（多頭、空頭）結果可能差很多；沒有計算手續費與交易稅；最近 20 天內的評等還沒有 20 日結果。過去表現不代表未來，僅供參考。
      </p>
    </Sheet>
  );
}

// ---------------- 族群 ----------------
export function SectorsScreen({ market, setMarket, pick, open }: { market: Market; setMarket: (m: Market) => void; pick: (s: string) => void; open: (s: Scored) => void }) {
  const ms = useStore((s) => (market === "TW" ? s.tw : market === "ETF" ? s.etf : s.us));
  const rising = ms.sectors.filter((s) => s.rotation === "轉強");
  // 12/16：族群分頁多兩頁「盤中資金」「族群輪動」（並排切換，記住上次選的）
  const [sub, setSub0] = useState<"theme" | "strength" | "money" | "rotation">(() => { try { const v = localStorage.getItem("sectorSub"); return v === "money" || v === "rotation" || v === "theme" ? v : "strength"; } catch { return "strength"; } });
  const setSub = (v: "theme" | "strength" | "money" | "rotation") => { setSub0(v); try { localStorage.setItem("sectorSub", v); } catch { /* 不重要 */ } };
  const subSeg = (
    <div class="seg tight" role="group" aria-label="族群頁" data-testid="sector-sub" style={{ marginBottom: "10px", display: "grid", gridTemplateColumns: "repeat(4, 1fr)", width: "100%", boxSizing: "border-box" }}>
      <button aria-pressed={sub === "theme"} onClick={() => setSub("theme")} data-testid="sector-sub-theme">題材熱度</button>
      <button aria-pressed={sub === "strength"} onClick={() => setSub("strength")} data-testid="sector-sub-strength">族群強弱</button>
      <button aria-pressed={sub === "money"} onClick={() => setSub("money")} data-testid="sector-sub-money">盤中資金</button>
      <button aria-pressed={sub === "rotation"} onClick={() => setSub("rotation")} data-testid="sector-sub-rotation">族群輪動</button>
    </div>
  );
  if (sub === "theme") return <div>{subSeg}<ThemeHeatTab /></div>;
  if (sub === "money") return <div>{subSeg}<IntradayMoney open={open} /></div>;
  if (sub === "rotation") return <div>{subSeg}<SectorRotation open={open} /></div>;
  return (
    <div>
      {subSeg}
      <MarketSeg market={market} setMarket={setMarket} />
      {ms.status === "loading" && <Progress p={ms.progress} />}
      {ms.status === "ready" && (
        <>
          <div class="section-title"><span>輪動訊號</span></div>
          <div class="card" style={{ lineHeight: 1.7 }}>
            {rising.length
              ? <>資金轉進：{rising.map((s) => <b class="up">{s.sector} </b>)}（近 1 週排名前段，但近 1 月還在後段）</>
              : "目前沒有明顯轉強的族群"}
            <div class="muted" style={{ fontSize: "13px" }}>
              最強：{ms.sectors.slice(0, 3).map((s) => s.sector).join("、")}；最弱：{ms.sectors.slice(-3).reverse().map((s) => s.sector).join("、")}
            </div>
          </div>
          <div class="section-title"><span>{market === "TW" ? "產業強弱（中位數報酬）" : market === "ETF" ? "ETF 類型強弱（中位數報酬）" : "產業強弱"}</span><span>點一下看個股</span></div>
          <div class="card scroll-x" style={{ padding: "4px 8px" }}>
            <table class="sectors">
              <thead><tr><th>族群</th><th>訊號</th><th>近1週</th><th>近1月</th>{market !== "US" && <th>外資5日</th>}<th>上漲比</th></tr></thead>
              <tbody>
                {ms.sectors.map((s: SectorStat) => (
                  <tr onClick={() => pick(s.sector)}>
                    <td><b>{s.sector}</b> <span class="muted num" style={{ fontSize: "11px" }}>{s.count}</span></td>
                    <td><span class={`tag ${s.rotation}`}>{s.rotation}</span></td>
                    <td class={`num ${cls(s.ret1w)}`}>{fmtPct(s.ret1w)}</td>
                    <td class={`num ${cls(s.ret1m)}`}>{fmtPct(s.ret1m)}</td>
                    {market !== "US" && <td class={`num ${cls(s.foreignValue5)}`}>{fmtMoney(s.foreignValue5)}</td>}
                    <td class="num">{Math.round(s.breadth * 100)}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p class="muted" style={{ fontSize: "12px", lineHeight: 1.6 }}>
            轉強＝近1週排名前 1/3 但近1月不在前 1/3；強勢延續＝兩者都在前 1/3；轉弱＝近1週掉到後 1/3 但近1月在前 1/3。
          </p>
        </>
      )}
    </div>
  );
}

// ---------------- 個股詳細 ----------------
/** nav：切換到同一份清單的上一檔／下一檔（選股的台股、ETF、美股，持股，ETF 排行）；頭尾循環 */
export interface DetailNav { pos: number; total: number; prev: () => void; next: () => void; prevName: string; nextName: string; around?: { code: string; market: string }[] }
export function StockDetail({ s, onClose, nav }: { s: Scored; onClose: () => void; nav?: DetailNav }) {
  const { holdings } = useStore((st) => ({ holdings: st.holdings }));
  const [bars, setBars] = useState<CandleBar[] | null>(null);
  const [barsErr, setBarsErr] = useState("");
  const [barsMore, setBarsMore] = useState(true); // 更早的月份還在下載
  const [barsCut, setBarsCut] = useState(false); // 更早的月份下載失敗，資料不完整
  // 圖表分頁：台股預設「走勢」（當日分時），記住上次選的（美股只有 K 線）
  const hasProfile = s.market !== "US" && !isEtf(s.code);
  const [chartTab, setChartTab0] = useState<"intra" | "k" | "flow" | "profile" | "news">(() => { try { const v = localStorage.getItem("detailChart"); return v === "k" || (v === "flow" && s.market !== "US") || (v === "profile" && hasProfile) || (v === "news" && hasProfile) ? v : "intra"; } catch { return "intra"; } });
  const setChartTab = (t: "intra" | "k" | "flow" | "profile" | "news") => { setChartTab0(t); try { localStorage.setItem("detailChart", t); } catch { /* 不重要 */ } };
  // 點方塊看詳細：近 1 週／1 月／3 月、相對 S&P 500、折溢價開說明頁；法人的方塊直接切到下面的「法人」逐日表
  const [mx, setMx] = useState<null | "1w" | "1m" | "3m" | "rs" | "nav">(null);
  const goFlows = () => { setChartTab("flow"); setTimeout(() => document.querySelector('[data-testid="chart-tabs"]')?.scrollIntoView({ behavior: "smooth", block: "start" }), 50); };
  const [adding, setAdding] = useState(false);
  const [askCopied, setAskCopied] = useState("");
  useEffect(() => {
    const f = (e: Event) => setAskCopied((e as CustomEvent<boolean>).detail ? "已複製提問（題材・未來・新聞）。Claude 有帶入就按送出；沒帶入就長按輸入框「貼上」再送出。" : "沒辦法自動複製，請在 Claude 輸入股名後送出。");
    window.addEventListener("ask-claude-copied", f);
    return () => window.removeEventListener("ask-claude-copied", f);
  }, []);
  const [freeOpen, setFreeOpen0] = useState(() => { try { return localStorage.getItem("freeOpen") !== "0"; } catch { return true; } });
  const setFreeOpen = (v: boolean) => { setFreeOpen0(v); try { localStorage.setItem("freeOpen", v ? "1" : "0"); } catch { /* 不重要 */ } };
  const holding = holdings.find((h) => h.code === s.code);
  const isExtra = useStore((st) => st.usExtra.some((x) => x.symbol === s.code)) && !holding;
  const today = taipeiToday();
  // 現價與 ETF 即時折溢價：大字原本是最近一個「收盤價」（可能是昨天），開啟詳情頁就抓即時價，盤中每 30 秒更新
  const live = useStore((st) => st.live[s.code]);
  const snapAsOf = useStore((st) => (s.market === "US" ? st.us.asOf : st.tw.asOf));
  const etfNav = useStore((st) => st.etfNav[s.code]);
  const lq = (s.market === "US" ? live && live.date && live.date >= (snapAsOf ?? "") : usableQuote(live, snapAsOf)) ? live : undefined;
  useAgeTick(10_000);
  const old = s.market !== "US" && lq ? staleText(lq) : "";
  const dim = s.market !== "US" && !!lq && ["stale", "missed"].includes(quoteAge(lq).state);
  const etf = s.market !== "US" && isEtf(s.code);
  useEffect(() => {
    const pull = () => {
      if (s.market === "US") refreshUsLive([s.code]); else void refreshLive([s.code]).then(() => {
        // 證交所沒回應、報價停住了：改看分鐘線有沒有比較新的價格（K 線、法人分頁時走勢圖沒開也要看）
        const q = getState().live[s.code];
        if (marketOpen() && (!q || quoteAge(q).state === "stale")) loadIntraday(getFetcher(), s.code, s.market, 50_000).then((d) => adoptChart(s.code, d)).catch(() => {});
      });
      if (etf) { void refreshEtfNav(); void refreshEtfUnits(); }
    };
    pull();
    const t = setInterval(() => { if (s.market === "US" || livePolling()) pull(); }, LIVE_MS);
    return () => clearInterval(t);
  }, [s.code]);
  const price = lq ? lq.price : s.close;
  // K 線圖盤中即時：用即時報價拼今天那一根（台股：證交所；美股：CNBC，日期都是當地交易日）
  const shownBars = useMemo(() => (bars ? (withLiveBar(bars, lq) as CandleBar[]) : bars), [bars, lq]);
  const liveBar = shownBars?.at(-1)?.live ? lq : undefined;
  const dayChg = lq && lq.prevClose > 0 ? lq.price / lq.prevClose - 1 : undefined;

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        // 手機裡已有的月份馬上畫，其餘由最近的月份往回下載、每到一個月就更新圖（不用等全部下載完）
        const b = s.market === "US" ? await usBars(s.code) : await twHistory(getFetcher(), getKv(), s.code, s.market, 9, Date.now(), (part) => { if (alive && part.length) setBars(part.slice(-200)); }, false, () => { if (alive) setBarsCut(true); });
        if (alive) { setBars(b.slice(-200)); setBarsMore(false); }
      } catch (e: any) { if (alive) { setBarsMore(false); setBarsErr(`走勢圖下載失敗：${e?.message ?? e}`); } }
    })();
    return () => { alive = false; };
  }, [s.code]);

  // 12/31 使用者：沒評分的股票（剛上市、成交金額低於門檻）上方 6 格不要全是「—」，用這一頁的日 K 與法人每日資料直接算
  const stub = !!s.noScore && s.market !== "US";
  const barState: LoadState = barsErr || barsCut ? "failed" : barsMore ? "loading" : "done";
  const rf = useRecentFlows(s.code, s.market === "TPEX" ? "TPEX" : "TWSE", bars, stub && (barState !== "loading" || (bars?.length ?? 0) > 10));
  const exEv = useStore((st) => st.exdiv?.data.ev[s.code]);
  const priceInfo = useStore((st) => st.prices[s.code]);
  const cells = useMemo((): Record<"ret1w" | "ret1m" | "ret3m" | "foreign5" | "trust5" | "foreign10", Cell> | undefined => {
    if (!stub) return undefined;
    const b = bars ?? [];
    const r = (k: keyof typeof RET_DAYS) => retCell(b, RET_DAYS[k], barState, exEv);
    const f = (col: 0 | 1, n: number) => flowCell(rf.days, col, n, rf.state, b, barState);
    return { ret1w: r("ret1w"), ret1m: r("ret1m"), ret3m: r("ret3m"), foreign5: f(0, 5), trust5: f(1, 5), foreign10: f(0, 10) };
  }, [stub, bars, barState, exEv, rf]);
  const fStreak = cells ? streakOf(rf.days) : s.foreignStreak ?? 0;
  const why = !stub ? undefined : barState === "done" && bars && bars.length <= RET_DAYS.ret1m && cells?.ret1m.note?.startsWith("上市未滿") ? "剛上市，尚未評分" : noScoreWhy(priceInfo);
  const tile = (k: string, key: "ret1w" | "ret1m" | "ret3m" | "foreign5" | "trust5" | "foreign10", id: string, onClick: () => void, d = "") => {
    const x = cells ? cells[key].v : s[key];
    const note = cells?.[key].note;
    return <Metric k={k} v={note ?? (key.startsWith("ret") ? fmtPct(x) : lots(x))} small={!!note} c={note ? "muted" : cls(x)} d={d} onClick={onClick} id={id} />;
  };

  const [free, setFree] = useState("");
  const [freeBusy, setFreeBusy] = useState(false);
  const runFree = async () => {
    // 先用手上的資料馬上產生，營收下載完再補上（最多等 20 秒）
    setFree(freeReport({ s, bars: bars ?? [], holding, today }));
    if (s.market === "US" || s.refOnly) return;
    setFreeBusy(true);
    try {
      const revenue = await Promise.race([revenueOf(s.code, s.market), new Promise<undefined>((r) => setTimeout(() => r(undefined), 20000))]);
      if (revenue) setFree(freeReport({ s, bars: bars ?? [], revenue, holding, today }));
    } catch { /* 營收只是補充 */ } finally { setFreeBusy(false); }
  };


  return (
    <>
    <Sheet title={`${s.name} ${s.code}`} onClose={onClose} titleNav={nav && { ...nav, name: s.name, sub: s.code }}>
      <div class="hero">
        <div>
          <div class={`price num${dim ? " px-stale" : ""}`} data-testid="detail-price"><LimitPx s={s.market !== "US" ? lq?.limit ?? limitFromChg(price, dayChg ?? s.chg1d, isEtf(s.code)) : undefined}>{fmtPrice(price, s.market)}</LimitPx></div>
          <div class="num" style={{ marginTop: "4px", fontSize: "13px" }} data-testid="detail-price-note">
            {lq
              ? <><div class="muted" data-testid="detail-session">{s.market === "US" ? `${lq.session ?? "收盤"}${lq.date ? ` ${prettyW(lq.date)}` : ""}` : quoteLabel(lq)}</div>{old && <div class="px-old" data-testid="detail-stale">⚠ {old}</div>}<div data-testid="detail-chg" class={dim ? "px-stale" : ""}><span class={cls(dayChg)}>{fmtPct(dayChg)}</span></div></>
              : <span class="muted">收盤價 {snapAsOf ? pretty(snapAsOf) : ""}{s.market === "US" ? usSession() === "盤中" && "（還沒抓到即時價）" : (isTradingDay(today) && taipeiHour() >= 9 && (snapAsOf ?? "") < today) ? "（還沒抓到即時價）" : ""}</span>}
          </div>
          <div class="muted" data-testid="detail-market" style={{ marginTop: "6px", fontSize: "13px" }}>{s.sector}・{s.market === "US" ? "美股" : `${s.market === "TPEX" ? "上櫃" : "上市"}${isEtf(s.code) ? " ETF" : ""}`}{s.market !== "US" && <DisposalTag code={s.code} />}</div>
          {s.market !== "US" && !isEtf(s.code) && <div style={{ marginTop: "4px" }} data-testid="detail-themes"><ThemeTags code={s.code} /><StockHeat code={s.code} /></div>}
          {s.market === "US" && usFacts(s).length > 0 && <div data-testid="detail-usfacts" style={{ marginTop: "6px", fontSize: "12px" }}><UsFactTags s={s} /><div class="muted" style={{ marginTop: "3px" }}>事實標示，不是買賣判斷（美股模型驗證沒通過，所以只列事實）</div></div>}
        </div>
        <div style={{ textAlign: "right" }}>
          {s.noScore
            ? <div class="muted" data-testid="detail-noscore" style={{ fontSize: "13px", fontWeight: 600, maxWidth: "130px" }}>未評分{why && <div style={{ fontSize: "11.5px", fontWeight: 400, marginTop: "4px" }} data-testid="detail-noscore-why">{why}</div>}</div>
            : <>
              <RatingPill rating={s.market === "US" ? "觀察" : s.refOnly ? "參考" : s.rating} rebound={s.market === "US" ? false : s.rebound} />
              {s.market === "US" ? <div class="muted" style={{ fontSize: "11.5px", marginTop: "6px", maxWidth: "120px" }} data-testid="detail-us-norating">美股不給評等（模型回測未通過）</div> : <div class="num" style={{ fontSize: "26px", fontWeight: 800, marginTop: "6px" }}>{s.score}<span class="muted" style={{ fontSize: "13px" }}> / 100</span></div>}
            </>}
        </div>
      </div>

      <div class="grid2" style={{ marginTop: "14px" }}>
        {tile("近 1 週", "ret1w", "mx-1w", () => setMx("1w"))}
        {tile("近 1 月", "ret1m", "mx-1m", () => setMx("1m"))}
        {tile("近 3 月", "ret3m", "mx-3m", () => setMx("3m"))}
        {s.market === "US"
          ? <Metric k="相對 S&P 500（1月）" v={fmtPct(s.rsVsIndex1m)} c={cls(s.rsVsIndex1m)} onClick={() => setMx("rs")} id="mx-rs" />
          : tile("外資近 5 日", "foreign5", "mx-f5", goFlows, fStreak ? `${fStreak > 0 ? "連買" : "連賣"} ${Math.abs(fStreak)} 天` : "")}
        {s.market !== "US" && tile("投信近 5 日", "trust5", "mx-t5", goFlows)}
        {s.market !== "US" && tile("外資近 10 日", "foreign10", "mx-f10", goFlows)}
        {etf && etfNav && Number.isFinite(etfNav.premium) && (
          <Metric k="折溢價（即時）" onClick={() => setMx("nav")} id="mx-nav" v={`${etfNav.premium > 0 ? "+" : ""}${etfNav.premium.toFixed(2)}%`}
            d={`預估淨值 ${fmtPrice(etfNav.nav)}${Math.abs(etfNav.premium) >= 1 ? (etfNav.premium > 0 ? "・溢價偏高" : "・折價偏深") : ""}`} />
        )}
      </div>

      {etf && <EtfUnitsLine code={s.code} />}
      {etf && <EtfDividend code={s.code} price={price} />}
      {s.market === "US" && <UsOvernight code={s.code} close={s.close} />}

      <div class="section-title" style={{ alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
        <div class="seg" role="group" aria-label="圖表" data-testid="chart-tabs">
          <button aria-pressed={chartTab === "intra"} onClick={() => setChartTab("intra")} data-testid="tab-intra">{s.market === "US" ? "走勢（盤前後）" : "走勢"}</button>
          <button aria-pressed={chartTab === "k" || (chartTab === "flow" && s.market === "US")} onClick={() => setChartTab("k")} data-testid="tab-k">{s.market === "US" ? "K 線圖（日）" : "K 線圖"}</button>
          {s.market !== "US" && <button aria-pressed={chartTab === "flow"} onClick={() => setChartTab("flow")} data-testid="tab-flow">法人</button>}
          {hasProfile && <button aria-pressed={chartTab === "profile"} onClick={() => setChartTab("profile")} data-testid="tab-profile">公司</button>}
          {hasProfile && <button aria-pressed={chartTab === "news"} onClick={() => setChartTab("news")} data-testid="tab-news">新聞</button>}
        </div>
        <AskClaudeButton prompt={askClaudePrompt(s, today)} />
      </div>
      {askCopied && <div class="muted" style={{ fontSize: "12px", margin: "-4px 0 8px" }} data-testid="ask-claude-copied">{askCopied}</div>}
      <div class="card">
        {chartTab === "intra" && s.market === "US"
          ? <UsIntradayChart code={s.code} />
          : chartTab === "intra"
          ? <IntradayChart code={s.code} market={s.market} prefetch={nav?.around} />
          : chartTab === "news" && hasProfile
          ? <StockNewsPanel code={s.code} name={s.name} market={s.market === "TPEX" ? "TPEX" : "TWSE"} />
          : chartTab === "profile" && hasProfile
          ? <ProfilePanel code={s.code} market={s.market === "TPEX" ? "TPEX" : "TWSE"} price={lq?.price ?? s.close} />
          : chartTab === "flow" && s.market !== "US"
          ? (bars ? <><FlowTag code={s.code} /><FlowsPanel code={s.code} market={s.market === "TPEX" ? "TPEX" : "TWSE"} bars={bars} livePrice={lq?.price} /></> : barsErr ? <div class="error">{barsErr}</div> : <div class="empty">載入中…</div>)
          : shownBars ? (shownBars.length > 1 ? <>
              <CandleChart bars={shownBars} us={s.market === "US"} cost={holding?.cost} />
              {barsMore && s.market !== "US" && <div class="muted" style={{ fontSize: "12px" }} data-testid="kline-loading-more">更早的走勢下載中…（現有的已可以看）</div>}
              {liveBar && <div class="date-hint" data-testid="kbar-live">⏱ 最後一根是{liveBar.final ? "最新收盤" : "盤中"}的即時價（含成交量{liveBar.time ? `，台北 ${liveBar.time.slice(0, 5)}` : ""}），每 30 秒更新；{s.market === "US" ? "下次更新美股資料時換成正式日 K" : "證交所正式資料（約 15:00 後）出來後會換成正式的"}</div>}
            </> : barsMore ? <div class="empty" data-testid="kline-loading">載入中…（更早的走勢還在下載）</div> : <div class="empty">沒有走勢資料</div>) : barsErr ? <div class="error">{barsErr}</div> : <div class="empty">載入中…</div>}
      </div>

      {s.market !== "US" && isActiveEtf(s.code) && (
        <>
          <div class="section-title"><span>主動式 ETF 買賣的成份</span><span>經理人實際加減碼</span></div>
          <EtfHoldingsPanel code={s.code} />
        </>
      )}

      {s.noScore ? <div class="section-title"><span>為什麼沒有評分</span></div> : <div class="section-title"><span>{s.refOnly ? "分數說明（ETF 只供參考）" : s.market === "US" ? "分數說明（美股不給評等，只供參考）" : "評等理由"}</span><span>動能 {Math.round(s.momentum * 100)}・{s.market === "US" ? "趨勢" : "籌碼"} {Math.round(s.flow * 100)}・族群 {Math.round(s.sectorScore * 100)}</span></div>}
      <div class="card">{s.market !== "US" && !isEtf(s.code) && <StockNoteLine s={s} full />}<ul class="reasons">{s.reasons.map((r) => <li>{r}</li>)}</ul></div>

      {holding && (
        <>
          <div class="section-title"><span>我的持股</span></div>
          <div class="card num">{holding.shares.toLocaleString()} 股・成本 {fmtPrice(holding.cost, s.market)}・損益 <span class={cls(price - holding.cost)}>{fmtMoney((price - holding.cost) * holding.shares, s.market)}（{fmtPct(price / holding.cost - 1)}）</span></div>
        </>
      )}

      <div class="section-title"><span>免費解析（App 內建，不花錢）</span>{free && <button class="btn secondary mini" onClick={() => setFreeOpen(!freeOpen)} aria-expanded={freeOpen} data-testid="free-toggle">{freeOpen ? "收合 ▲" : "展開 ▼"}</button>}</div>
      {free ? <div class="card" data-testid="free-report" style={freeOpen ? undefined : { display: "none" }}><Markdown text={free.replace(/^評等：.*\n/, "")} />{freeBusy && <div class="muted" style={{ fontSize: "12px" }}>正在下載每月營收…</div>}</div> : (
        <div class="notice">用 App 已有的資料（走勢、均線、法人籌碼、族群、每月營收）依固定規則寫成解析，馬上產生、完全免費。不含新聞與國際經濟數據。</div>
      )}
      {!free && <button class="btn secondary block" style={{ marginTop: "10px" }} disabled={freeBusy || bars === null} onClick={runFree} data-testid="free-btn">
        {freeBusy ? "產生中…" : bars === null && !barsErr ? "等待走勢資料…" : "免費解析"}
      </button>}

      <div class="section-title"><span>用 Claude App 解析（用你的訂閱，不扣 API 額度）</span></div>
      <ClaudeAppButton prompt={claudeAppPrompt(s, today, holding)} />

      <div class="stack" style={{ marginTop: "12px" }}>
        {!holding && <button class="btn secondary block" onClick={() => setAdding(true)}>加入我的持股</button>}
        {isExtra && <button class="btn danger block" onClick={async () => { await removeUsSymbol(s.code); onClose(); }}>從美股清單移除 {s.code}</button>}
      </div>
      {adding && <HoldingForm initial={{ code: s.code, name: s.name, market: s.market, shares: 1000, cost: s.close }} onDone={() => setAdding(false)} />}
    </Sheet>
    {mx && <MetricDetail kind={mx} s={s} bars={bars} nav={etfNav} why={cells && (mx === "1w" || mx === "1m" || mx === "3m") ? cells[`ret${mx}`].note : undefined} onClose={() => setMx(null)} />}
    </>
  );
}

function Metric({ k, v, c = "", d = "", onClick, id, small }: { k: string; v: string; c?: string; d?: string; onClick?: () => void; id?: string; small?: boolean }) {
  return (
    <div class="metric" onClick={onClick} style={onClick ? { cursor: "pointer" } : undefined} data-testid={id} role={onClick ? "button" : undefined}>
      <div class="k" style={onClick ? { display: "flex", justifyContent: "space-between" } : undefined}>{k}{onClick && <span class="muted" aria-hidden="true">›</span>}</div>
      <div class={`v num ${c}`} style={small ? { fontSize: "13.5px", fontWeight: 600 } : undefined}>{v}</div>{d && <div class="d muted">{d}</div>}
    </div>
  );
}

export function AiReportView({ r }: { r: AiReport }) {
  const m = /^\s*\**評等\**\s*[:：]\s*\**\s*(買入|觀望|離場|參考)/.exec(r.text);
  const body = m ? r.text.slice(r.text.indexOf("\n") + 1) : r.text;
  return (
    <div class="card">
      {m && m[1] !== "參考" && <div class="ai-rating">Claude 評等 <RatingPill rating={m[1] as Rating} /></div>}
      <Markdown text={body} />
      {r.sources.length > 0 && (
        <>
          <div class="section-title" style={{ marginTop: "8px" }}><span>資料來源</span></div>
          <ol class="sources">{r.sources.map((x) => <li><a href={x.url} target="_blank" rel="noreferrer">{x.title}</a></li>)}</ol>
        </>
      )}
      {!!r.fetched?.length && (
        <div class="muted" style={{ fontSize: "12px", lineHeight: 1.6, marginTop: "8px" }}>Claude 讀過你貼的文章：{r.fetched.length} 篇</div>
      )}
      {!!r.queries?.length && (
        <div class="muted" style={{ fontSize: "12px", lineHeight: 1.6, marginTop: "8px" }} data-testid="ai-queries">
          Claude 搜尋過的關鍵字（{r.queries.length} 次）：{r.queries.map((q) => `「${q}」`).join("、")}
        </div>
      )}
      <div class="muted" style={{ fontSize: "11px", marginTop: "8px" }}>
        {new Date(r.at).toLocaleString("zh-TW", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })} 由 {r.model} 產生{r.costUsd !== undefined && Number.isFinite(r.costUsd) ? `・本次約 US$${r.costUsd.toFixed(2)}（約台幣 ${Math.round(r.costUsd * 32)} 元）` : ""}，僅供研究參考，非投資建議
      </div>
    </div>
  );
}

// ---------------- 持股 ----------------
// ---------------- 簡易個股頁（12/16）：盤中資金／族群輪動裡、App 評分名單沒有的股票（例如成交金額未達門檻）也要點得開 ----------------
export function SimpleStockDetail({ code, name, onClose }: { code: string; name: string; onClose: () => void }) {
  const lq = useStore((st) => st.live[code]);
  useEffect(() => {
    refreshLive([code]);
    const retry = setTimeout(() => { if (!getState().live[code]) refreshLive([code]); }, 5000);
    const t = setInterval(() => { if (livePolling()) refreshLive([code]); }, LIVE_MS);
    return () => { clearInterval(t); clearTimeout(retry); };
  }, [code]);
  const [askCopied, setAskCopied] = useState("");
  useEffect(() => {
    const f = (e: Event) => setAskCopied((e as CustomEvent<boolean>).detail ? "已複製提問（題材・未來・新聞）。Claude 有帶入就按送出；沒帶入就長按輸入框「貼上」再送出。" : "沒辦法自動複製，請在 Claude 輸入股名後送出。");
    window.addEventListener("ask-claude-copied", f);
    return () => window.removeEventListener("ask-claude-copied", f);
  }, []);
  const market = lq?.ex === "otc" ? "TPEX" : lq?.ex === "tse" ? "TWSE" : undefined;
  const chg = lq && lq.prevClose > 0 ? lq.price / lq.prevClose - 1 : NaN;
  useAgeTick(10_000);
  const old = lq ? staleText(lq) : "";
  const dim = !!lq && ["stale", "missed"].includes(quoteAge(lq).state);
  return (
    <Sheet title={`${lq?.name || name} ${code}`} onClose={onClose}>
      <div data-testid="simple-detail">
        <div class={`price num${dim ? " px-stale" : ""}`} data-testid="simple-price">{lq ? fmtPrice(lq.price) : "—"}</div>
        <div class="num" style={{ fontSize: "13px", marginTop: "4px" }}>
          {lq ? <><span class="muted">{quoteLabel(lq) === "收盤" ? `收盤 ${lq.date ? pretty(lq.date) : ""}` : quoteLabel(lq)}{old && <span class="px-old">　⚠ {old}</span>}</span>　<span class={cls(chg)} data-testid="simple-chg">{fmtPct(chg)}</span></> : <span class="muted">抓取現價中…</span>}
        </div>
        <div class="muted" style={{ fontSize: "13px", marginTop: "6px" }}>{market === "TPEX" ? "上櫃" : market === "TWSE" ? "上市" : ""}</div>
      </div>
      <div class="section-title" style={{ alignItems: "center" }}><span>走勢</span><AskClaudeButton prompt={askClaudePrompt({ name: lq?.name || name, code, market: market ?? "TWSE" }, taipeiToday())} /></div>
      {askCopied && <div class="muted" style={{ fontSize: "12px", margin: "-4px 0 8px" }} data-testid="ask-claude-copied">{askCopied}</div>}
      <div class="card">{market ? <IntradayChart code={code} market={market} /> : <div class="empty">載入中…</div>}</div>
      <div class="notice" style={{ marginTop: "10px" }} data-testid="simple-note">這檔不在 App 的評分名單裡（例如平常成交金額未達 5 千萬的門檻），所以沒有評等、分數與法人資料，只提供報價、走勢與「問 Claude」。</div>
    </Sheet>
  );
}

// ---------------- 興櫃個股詳細（沒有評等，只有報價、走勢、我的損益） ----------------
function EsbDetail({ h, onClose }: { h: { code: string; name: string; shares: number; cost: number }; onClose: () => void }) {
  // 和一般個股一樣用分頁切換「走勢／K 線圖」，記住上次看的（和一般個股共用同一個設定）
  const [tab, setTab0] = useState<"intra" | "k">(() => { try { return localStorage.getItem("detailChart") === "k" ? "k" : "intra"; } catch { return "intra"; } });
  const setTab = (t: "intra" | "k") => { setTab0(t); try { localStorage.setItem("detailChart", t); } catch { /* 不重要 */ } };
  const lq = useStore((st) => st.live[h.code]);
  const close = useStore((st) => st.prices[h.code]?.close);
  const [bars, setBars] = useState<CandleBar[] | null>(null);
  const [err, setErr] = useState("");
  const [part, setPart] = useState("");
  useEffect(() => {
    const pull = () => refreshLive([h.code], [h.code]);
    pull();
    const retry = setTimeout(() => { if (!getState().live[h.code]) pull(); }, 5000); // 第一次沒抓到就再試一次
    const t = setInterval(() => { if (esbOpen()) pull(); }, 60_000); // 櫃買的行情表每分鐘才更新一次；興櫃交易到 15:00
    return () => { clearInterval(t); clearTimeout(retry); };
  }, [h.code]);
  useEffect(() => {
    let alive = true;
    setBars(null); setErr(""); setPart("");
    // 1/1 使用者：興櫃走勢圖載入慢 → 最近的月份先到先畫，較早的月份在背景補
    esbHistory(getFetcher(), getKv(), h.code, 9, Date.now(), (b, done, total) => { if (alive && b.length >= 2) { setBars(b.slice(-200)); setPart(done < total ? `先顯示最近的走勢，較早的月份還在下載（${done}／${total}）` : ""); } })
      .then((b) => { if (alive) { setBars(b.slice(-200)); setPart(""); } }).catch((e) => { if (alive) setErr(`走勢圖下載失敗：${e?.message ?? e}`); });
    return () => { alive = false; };
  }, [h.code]);
  const shown = useMemo(() => (bars ? (withLiveBar(bars, lq) as CandleBar[]) : bars), [bars, lq]);
  const price = lq ? lq.price : close ?? NaN;
  useAgeTick(10_000);
  const old = lq ? staleText(lq, Date.now(), "15:00") : "";
  const live = !!lq && lq.date === taipeiToday() && esbOpen();
  const chg = lq && lq.prevClose > 0 ? lq.price / lq.prevClose - 1 : NaN;
  const pnl = (price - h.cost) * h.shares;
  return (
    <Sheet title={`${h.name} ${h.code}`} onClose={onClose}>
      <div class="row" style={{ justifyContent: "space-between", alignItems: "flex-end" }}>
        <div>
          <div class={`big num${old ? " px-stale" : ""}`} data-testid="esb-price">{fmtPrice(price)}</div>
          {Number.isFinite(chg) && <div class={`num ${cls(chg)}`} data-testid="esb-chg">今日 {fmtPct(chg)}</div>}
        </div>
        <div class="muted" style={{ fontSize: "12px", textAlign: "right" }} data-testid="esb-note">
          興櫃股票・{live ? `盤中 ${lq!.time.slice(0, 5)}` : "收盤"}<br />{old ? <span class="px-old">⚠ {old}</span> : "櫃買中心行情每分鐘更新"}
        </div>
      </div>
      {lq && (
        <div class="grid2" style={{ marginTop: "10px" }} data-testid="esb-stats">
          <div class="metric"><div class="k">今日高／低</div><div class="v num">{Number.isFinite(lq.high) ? fmtPrice(lq.high) : "—"} ／ {Number.isFinite(lq.low) ? fmtPrice(lq.low) : "—"}</div></div>
          <div class="metric"><div class="k">今日成交量</div><div class="v num">{lq.volume && lq.volume > 0 ? `${Math.round(lq.volume / 1000).toLocaleString()} 張` : "—"}</div></div>
        </div>
      )}
      <div class="section-title">
        <div class="seg" role="group" aria-label="圖表" data-testid="esb-chart-tabs">
          <button aria-pressed={tab === "intra"} onClick={() => setTab("intra")} data-testid="esb-tab-intra">走勢</button>
          <button aria-pressed={tab === "k"} onClick={() => setTab("k")} data-testid="esb-tab-k">K 線圖</button>
        </div>
        <span class="muted" style={{ fontSize: "12px", fontWeight: 400 }}>興櫃 09:00～15:00</span>
      </div>
      <div class="card">
        {tab === "intra"
          ? <div data-testid="esb-intra"><IntradayChart code={h.code} market="ESB" /></div>
          : <>
            {shown && shown.length >= 2 ? <CandleChart bars={shown} cost={h.cost} />
              : err ? <div class="notice">{err}</div>
              : shown ? <div class="notice">還沒有足夠的興櫃成交資料可以畫走勢圖。</div>
              : <div class="muted">下載走勢中…</div>}
            {part && <div class="muted" style={{ fontSize: "12px", marginTop: "6px" }} data-testid="esb-part">{part}</div>}
            <div class="muted" style={{ fontSize: "12px", lineHeight: 1.6, marginTop: "6px" }} data-testid="esb-kline-note">
              興櫃沒有開盤價與收盤價：K 線的開＝前一日均價、收＝當日均價（盤中那一根收盤用最新成交價）；影線是當天最高與最低成交價，若前日均價在範圍外，影線會延伸到前日均價。
            </div>
          </>}
      </div>
      <div class="section-title"><span>我的持股</span></div>
      <div class="card num" data-testid="esb-hold">{h.shares.toLocaleString()} 股・成本 {fmtPrice(h.cost)}・損益 <span class={cls(pnl)}>{fmtMoney(pnl)}（{fmtPct(price / h.cost - 1)}）</span></div>
      <div class="notice" style={{ marginTop: "10px" }}>興櫃股票沒有三大法人與族群資料，App 不評分、不給買賣建議，只提供報價、走勢與損益。</div>
    </Sheet>
  );
}

export function HoldingsScreen({ open }: { open: (s: Scored, list?: Scored[]) => void }) {
  useStore((s) => [s.holdings, s.tw.scored, s.etf.scored, s.us.scored, s.esb, s.prices]);
  const apiKey = useStore((s) => s.settings.apiKey);
  const fx = usdTwdRate(useStore((s) => s.macro.quotes)); // 美元兌台幣，美股損益換成台幣用
  const live = useStore((s) => s.live);
  const twAsOf = useStore((s) => s.tw.asOf);
  const usAsOf = useStore((s) => s.us.asOf);
  // 持股即時價：台股用證交所、美股用 CNBC（盤中每 30 秒更新）
  const hs = useStore((s) => s.holdings);
  useEffect(() => { void refreshModelViews(); void refreshSizing(); }, []);
  const hasEtf = hs.some((h) => h.market !== "US" && isEtf(h.code));
  useEffect(() => { if (hasEtf) { void refreshEtfUnits(); void refreshEtfNav(); } }, [hasEtf]);
  const sizing = useStore((s) => s.sizing?.data);
  const twCodes = hs.filter((h) => h.market !== "US").map((h) => h.code);
  // 12/15 持股移動停損：持股或即時價變動時，更新每檔加入後的最高價（只升不降）
  const peakKey = hs.map((h) => `${h.code}|${h.since ?? ""}|${live[h.code]?.price ?? ""}`).join(",");
  useEffect(() => { void syncHoldPeaks(); }, [peakKey]);
  const usCodes = hs.filter((h) => h.market === "US").map((h) => h.code);
  const codeKey = twCodes.join(",") + "|" + usCodes.join(",");
  useEffect(() => {
    const pull = () => { if (twCodes.length) void refreshLive(twCodes, [], true).then(() => rescueQuotes(twCodes)); }; // 持股優先；太舊的改看走勢圖分鐘價
    pull();
    if (usCodes.length) refreshUsLive(usCodes);
    const t = setInterval(() => {
      if (livePolling()) pull();
      if (usCodes.length && usQuoteHours()) refreshUsLive(usCodes);
    }, LIVE_MS);
    const back = () => { if (document.visibilityState === "visible" && livePolling()) pull(); }; // 12/29：切回 App 馬上抓，不等下一個 30 秒
    document.addEventListener("visibilitychange", back);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", back); };
  }, [codeKey]);
  // 還沒抓到即時價的那幾十秒，畫面上是上個交易日的收盤：明確標示「更新中」，不要讓人以為這就是最新的
  const [liveGiveUp, setLiveGiveUp] = useState(false);
  useEffect(() => { const t = setTimeout(() => setLiveGiveUp(true), 60_000); return () => clearTimeout(t); }, []);
  const today = taipeiToday();
  const liveError = useStore((s) => s.liveError);
  const liveMissing = livePolling() && twCodes.some((c) => live[c]?.date !== today);
  // 還沒抓到即時價：抓取中、抓取失敗、或超過 60 秒仍沒有，都要明確說，不能讓人以為畫面上的收盤價就是最新的
  const liveNote = !liveMissing ? "" : liveError ? `即時價抓取失敗（${liveWhy(liveError)}），目前是 ${twAsOf ? pretty(twAsOf) : "上次"} 收盤價，自動重試中` : liveGiveUp ? `即時價還沒抓到，目前是 ${twAsOf ? pretty(twAsOf) : "上次"} 收盤價` : "即時價更新中…";
  // 11/10 使用者：持股分成「口袋持股／元大持股／統計」三個分頁；統計把兩家合併（同一檔股數相加、成本加權）
  const [sel, setTabRaw] = useState<Broker | "stats" | "pnl">(() => { try { const t = localStorage.getItem("holdTab"); return t === "yuanta" || t === "stats" || t === "pnl" ? t : "pocket"; } catch { return "pocket"; } });
  const tab: Broker | "stats" = sel === "pnl" ? "stats" : sel; // 損益表是另一個畫面，持股計算沿用「統計」
  const setTab = (t: Broker | "stats" | "pnl") => { setTabRaw(t); try { localStorage.setItem("holdTab", t); } catch { /* 記不住分頁沒關係 */ } };
  const broker: Broker = tab === "stats" ? "pocket" : tab;
  const brokerLabel = BROKERS.find((b) => b.key === broker)!.label;
  const base = tab === "stats" ? mergeHoldings(hs) : hs.filter((h) => brokerOf(h) === tab);
  // 停損線（虧損 ≥ 10%）的判斷用盤中即時價（12/3 使用者）：和下面畫面上的現價、累計損益同一個價格
  const okQ = (h: { market: string }, q?: LiveQuote) => (h.market === "US" ? !!q && !!q.date && q.date >= (usAsOf ?? "") && q.price > 0 : usableQuote(q, twAsOf));
  const liveOf = (h: Holding) => { const q = live[h.code]; return okQ(h, q) ? q!.price : undefined; };
  const withLive = (list: Holding[]) => holdingViews(list, liveOf).map((v) => {
    const isUs = v.market === "US";
    const q = live[v.code];
    if (q && okQ(v, q)) {
      const price = q.price;
      return { ...v, price, qDate: q.date, pnl: (price - v.cost) * v.shares, pnlPct: v.cost > 0 ? price / v.cost - 1 : NaN,
        chg: Number.isFinite(q.prevClose) ? price / q.prevClose - 1 : NaN, liveLabel: isUs ? (q.session ?? "收盤") : q.trial && isLiveNow(q, today) ? "試搓" : (() => { const a = quoteAge(q, Date.now(), getState().esb[v.code] ? "15:00" : "13:30"); return a.state === "stale" ? `${a.min} 分前` : a.state === "missed" ? `${a.clock} 價` : a.state === "live" ? "盤中" : "收盤"; })(), ext: q.ext, limit: isUs || getState().esb[v.code] ? undefined : q.limit };
    }
    return { ...v, qDate: (isUs ? usAsOf : twAsOf) ?? "", chg: v.scored?.chg1d ?? NaN, liveLabel: "收盤", limit: isUs || getState().esb[v.code] ? undefined : limitFromChg(v.price, v.scored?.chg1d, isEtf(v.code)) };
  });
  const views = withLive(base);
  // 12/17 使用者：每檔卡片加「佔比」（佔這個分頁持股市值）與「推薦佔比」（依波動調整的建議部位）
  const weights = holdWeights(views as any[], fx);
  const recOf = (v: any) => recommendedWeight(sizing, v.code, v.market, today);
  const byBroker = tab === "stats" ? BROKERS.map((b) => ({ ...b, rows: withLive(hs.filter((h) => brokerOf(h) === b.key)) })) : [];
  const [adding, setAdding] = useState(false);
  const [esbOpen, setEsbOpen] = useState<any>(null);
  const [importing, setImporting] = useState<{ rows: ImportedHolding[]; note: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [ocrSeen, setOcrSeen] = useState<string[] | null>(null); // 辨識不到持股時，列出手機讀到的文字（使用者截圖給我們查原因）

  const total = (m: "TW" | "US") => {
    // 11/30 使用者：買進成本每次看都不一樣。原因是還沒抓到價格的持股被整檔排除，成本跟著少一塊。
    // 買進成本一律算全部持股；市值和損益只能算有價格的，損益％用有價格那幾檔的成本當分母。
    const all = views.filter((v) => (m === "US") === (v.market === "US"));
    const vs = all.filter((v) => Number.isFinite(v.price));
    // 今日損益：有今日漲跌的持股，現價 − 昨收
    const dv = vs.filter((v) => Number.isFinite(v.chg));
    const day = dv.reduce((a, v) => a + v.shares * (v.price - v.price / (1 + v.chg)), 0);
    const dayBase = dv.reduce((a, v) => a + v.shares * v.price / (1 + v.chg), 0);
    return { value: vs.reduce((a, v) => a + v.price * v.shares, 0), pnl: vs.reduce((a, v) => a + v.pnl, 0), cost: all.reduce((a, v) => a + v.cost * v.shares, 0), pcost: vs.reduce((a, v) => a + v.cost * v.shares, 0), missing: all.length - vs.length, day, dayPct: dayBase ? day / dayBase : NaN, hasDay: dv.length > 0 };
  };
  const tw = total("TW"), us = total("US");

  // 用 Claude App 辨識截圖（免費，11/12 使用者要求拿掉付費的照片匯入）：複製提問、打開 Claude App，回覆貼回來整理成持股
  // 手機內建辨識（11/12 使用者：不用 Claude App，截圖直接在手機上辨識；免費、離線）
  // 12/2 使用者：台股、美股要分開截圖，一次只能選一張太麻煩 → 可一次選多張，每張各自辨識，再合併成同一份確認清單
  // （各張分開解析：不同截圖的座標不能混在一起；同一檔出現在多張，例如捲動截圖重疊，只留第一張的）
  const ocrToHoldings = (shots: OcrLine[][]) => {
    const st = getState();
    const lookup = nameLookup([...st.holdings, ...st.tw.scored, ...st.etf.scored, ...Object.entries(st.prices).map(([code, p]) => ({ code, name: p?.name ?? "" }))]);
    const { rows, empty } = parseOcrShots(shots, lookup, true); // 少均價的也列出來，讓使用者補
    if (!rows.length) {
      const lines = shots.flat();
      setOcrSeen([...lines].sort((a, b) => a.y - b.y || a.x - b.x).filter((l) => l.text.trim()).map((l) => `${l.text.trim()}@${Math.round(l.x)},${Math.round(l.y)},${Math.round(l.w)}`));
      setErr(`截圖裡沒有辨識到持股。原因：${[...new Set(shots.map(ocrFailReason))].join("；")}。可以改用下面的「用 Claude App 辨識」。`);
      return;
    }
    const notes: string[] = [];
    if (shots.length > 1) notes.push(`${shots.length} 張截圖合併辨識出 ${rows.length} 檔`);
    if (empty.length) notes.push(`第 ${empty.join("、")} 張沒有辨識到持股（已略過）`);
    if (rows.some((r) => r.miss)) notes.push(`有 ${rows.filter((r) => r.miss).length} 檔少了股數或均價，請照截圖補上`);
    if (rows.some((r) => !r.code)) notes.push("有幾檔只辨識到名稱、對不到代號，請補上代號");
    setOcrSeen(null); setErr(""); setImporting({ rows, note: notes.join("；") });
  };
  const onOcr = async (e: Event) => {
    const input = e.target as HTMLInputElement;
    const files = [...(input.files ?? [])];
    input.value = "";
    if (!files.length) return;
    setBusy(true); setErr("");
    try {
      const shots: OcrLine[][] = [];
      for (const f of files) shots.push(await recognizeText(await fileToBase64(f)));
      ocrToHoldings(shots);
    }
    catch (e2: any) { setErr(`手機辨識失敗：${e2?.message ?? e2}。可以改用「用 Claude App 辨識」。`); }
    finally { setBusy(false); }
  };
  // 自動測試用：把合成的庫存截圖送進同一套手機辨識流程
  useEffect(() => {
    (window as any).__srOcrBase64 = async (b64: string) => { setBusy(true); try { ocrToHoldings([await recognizeText(b64)]); } catch (e2: any) { setErr(String(e2?.message ?? e2)); } finally { setBusy(false); } };
    (window as any).__srOcrBase64s = async (list: string[]) => { setBusy(true); try { const shots: OcrLine[][] = []; for (const b of list) shots.push(await recognizeText(b)); ocrToHoldings(shots); } catch (e2: any) { setErr(String(e2?.message ?? e2)); } finally { setBusy(false); } };
    return () => { delete (window as any).__srOcrBase64; delete (window as any).__srOcrBase64s; };
  }, [broker]);
  const [appOpen, setAppOpen] = useState(false);
  const [appText, setAppText] = useState("");
  const [appCopied, setAppCopied] = useState<"" | "ok" | "fail">("");
  const appPrompt = holdingsAppPrompt(brokerLabel);
  // 從 Claude App 回來自動載入（11/15 使用者）：按過「複製提問並打開 Claude App」後切回金雷達，剪貼簿是持股 JSON 就直接跳出確認畫面
  // （不直接套用：截圖上沒有的持股會被當作已賣出，一定要使用者確認）；同一份回覆不重複載入
  const [appStatus, setAppStatus] = useState("");
  useEffect(() => {
    const check = async () => {
      const p = holdImport.get();
      if (!p || holdImport.busy) return;
      holdImport.busy = true;
      try {
        const text = await readClipboard(true);
        const r = parseHoldingsReply(text);
        if (!r) { setAppStatus(/我附上一張.*庫存/.test(text) ? "剪貼簿裡還是金雷達的提問。請在 Claude 按「回覆」下方的「複製」再切回來。" : "剪貼簿裡還不是 Claude 的持股回覆（沒有找到持股 JSON）。請在 Claude 按回覆下方的「複製」再切回來。"); return; }
        if (holdImport.seen().includes(replySig(text))) { setAppStatus("剪貼簿裡是已經載入過的那份回覆，沒有重複載入。"); return; }
        holdImport.markSeen(text); holdImport.clear();
        if (p.broker !== tab) setTab(p.broker);
        setErr(""); setAppText(""); setAppOpen(false);
        setAppStatus(`已自動載入 Claude 的回覆（${r.holdings.length} 檔），請在確認畫面檢查後加入。`);
        setImporting({ rows: r.holdings, note: r.note });
      } catch (e) { setAppStatus(`讀不到剪貼簿（${String((e as Error)?.message ?? e).slice(0, 60)}），請把回覆貼到下面。`); }
      finally { holdImport.busy = false; }
    };
    check();
    const on = () => { if (document.visibilityState === "visible") void check(); };
    document.addEventListener("visibilitychange", on);
    window.addEventListener("focus", on);
    const offResume = onAppResume(() => { void check(); });
    return () => { document.removeEventListener("visibilitychange", on); window.removeEventListener("focus", on); offResume(); };
  }, [tab]);
  const loadAppReply = () => {
    const r = parseHoldingsReply(appText);
    if (!r) return setErr("回覆裡沒有找到持股 JSON：請在 Claude App 按回覆下方的「複製」，把整段貼上來");
    setErr(""); setImporting({ rows: r.holdings, note: r.note }); setAppText(""); setAppOpen(false);
  };

  const tabs = <div class="seg tight pnl-seg" role="tablist" style={{ marginBottom: "12px" }} data-testid="hold-tabs">
    {([["pocket", "口袋持股"], ["yuanta", "元大持股"], ["stats", "統計"], ["pnl", "損益表"]] as const).map(([k, l]) => (
      <button role="tab" aria-pressed={sel === k} onClick={() => setTab(k)} data-testid={`hold-tab-${k}`}>{l}</button>
    ))}
  </div>;
  if (sel === "pnl") return <div>{tabs}<PendingBanner /><PnlBookView /></div>;
  return (
    <div>
      {tabs}
      <PendingBanner />
      {tab === "stats" && <BrokerStats byBroker={byBroker} merged={views} fx={fx} />}
      <div class="summary">
        <div class="card"><div class="muted" style={{ fontSize: "12px" }}>{tab === "stats" ? "合計" : brokerLabel}台股市值</div>{tw.cost ? <><div class="big num">{fmtMoney(tw.value)}</div><div class="muted num" style={{ fontSize: "12px" }} data-testid="tw-cost">買進成本 {fmtMoney(tw.cost)}</div><div class={`num ${cls(tw.pnl)}`} style={{ fontSize: "13px" }} data-testid="tw-pnl">累計損益 {fmtMoney(tw.pnl)}（{fmtPct(tw.pnl / tw.pcost)}）</div>{tw.missing > 0 && <div class="muted" style={{ fontSize: "11.5px" }} data-testid="tw-missing">{tw.missing} 檔還沒抓到價格，市值和損益暫時不含</div>}{tw.hasDay && <div class={`num ${cls(tw.day)}`} style={{ fontSize: "12px" }} data-testid="tw-day">今日損益 {fmtMoney(tw.day)}（{fmtPct(tw.dayPct)}）</div>}</> : <div class="big muted">—</div>}</div>
        <div class="card"><div class="muted" style={{ fontSize: "12px" }}>{tab === "stats" ? "合計" : brokerLabel}美股市值</div>{us.cost ? <><div class="big num">{fx ? ntd(us.value, fx) : fmtMoney(us.value, "US")}</div><div class="muted num" style={{ fontSize: "12px" }} data-testid="us-cost">買進成本 {fx ? ntd(us.cost, fx) : fmtMoney(us.cost, "US")}</div><div class={`num ${cls(us.pnl)}`} style={{ fontSize: "13px" }} data-testid="us-pnl">累計損益 {fx ? fmtNtd(us.pnl, fx) : fmtMoney(us.pnl, "US")}（{fmtPct(us.pnl / us.pcost)}）</div>{us.missing > 0 && <div class="muted" style={{ fontSize: "11.5px" }} data-testid="us-missing">{us.missing} 檔還沒抓到價格，市值和損益暫時不含</div>}{us.hasDay && <div class={`num ${cls(us.day)}`} style={{ fontSize: "12px" }} data-testid="us-day">今日損益 {fx ? fmtNtd(us.day, fx) : fmtMoney(us.day, "US")}（{fmtPct(us.dayPct)}）</div>}</> : <div class="big muted">—</div>}</div>
      </div>
      {tab !== "stats" && <><div class="row" style={{ marginTop: "12px" }}>
        <label class="btn" style={{ flex: 1 }} aria-disabled={busy} data-testid="ocr-import">
          {busy ? "辨識中…" : <><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></svg>截圖匯入（免費）</>}
          <input type="file" accept="image/*" multiple hidden disabled={busy} onChange={onOcr} data-testid="ocr-input" />
        </label>
        <button class="btn secondary" onClick={() => setAdding(true)}>手動新增</button>
      </div>
      <div class="muted" style={{ fontSize: "12px", marginTop: "6px", lineHeight: 1.6 }}>選{brokerLabel}證券 App 的「庫存」截圖（台股、美股可以一次選好幾張），手機直接辨識（不用網路、不花錢）；截圖上沒有的{brokerLabel}持股會當作已賣出。辨識不準時可以
        <button class="linkbtn" style={{ fontSize: "12px" }} onClick={() => setAppOpen(!appOpen)} data-testid="app-import-toggle">改用 Claude App 辨識</button>。</div>
      {appOpen && (
        <div class="card stack" style={{ marginTop: "10px" }} data-testid="app-import">
          <b>用 Claude App 辨識{brokerLabel}庫存截圖（免費，用你的訂閱）</b>
          <ol class="steps muted" style={{ fontSize: "12.5px", lineHeight: 1.7, margin: 0, paddingLeft: "18px" }}>
            <li>先在{brokerLabel}證券 App 截好「庫存」畫面。</li>
            <li>按下面的按鈕：會複製提問並打開 Claude App。</li>
            <li>Claude App 會帶入提問，<b>附上截圖</b>（迴紋針或＋）後送出（沒帶入就在輸入框長按<b>貼上</b>）。</li>
            <li>Claude 回答完，按回覆下方的<b>「複製」</b>，切回金雷達會<b>自動載入</b>並跳出確認畫面，檢查後加入。沒有自動載入時，貼在下面按「整理成持股」。</li>
          </ol>
          <a class="btn secondary block" href={claudeAppUrl(appPrompt)} target="_blank" rel="noreferrer"
            onClick={(e) => { holdImport.set(broker); setAppStatus("已按下按鈕，等你從 Claude 複製回覆後切回來。"); copyText(appPrompt, (ok) => setAppCopied(ok ? "ok" : "fail")); sendToClaude(e, appPrompt, claudeAppUrl(appPrompt)); }} data-testid="app-import-open">複製提問並打開 Claude App</a>
          {appCopied === "ok" && <div class="muted" style={{ fontSize: "12px" }}>已複製提問。記得在 Claude App 附上截圖再送出。</div>}
          {appCopied === "fail" && <div class="muted" style={{ fontSize: "12px" }}>沒辦法自動複製，請再按一次。</div>}
          {appStatus && <div class="notice" style={{ fontSize: "12.5px" }} data-testid="app-import-status">自動偵測：{appStatus}</div>}
          <label class="field">貼上 Claude 的回覆
            <textarea rows={4} value={appText} onInput={(e) => setAppText((e.target as HTMLTextAreaElement).value)} placeholder="在 Claude App 按回覆下方的「複製」，再貼到這裡" data-testid="app-import-text" />
          </label>
          <button class="btn block" disabled={!appText.trim()} onClick={loadAppReply} data-testid="app-import-load">整理成持股</button>
        </div>
      )}</>}
      {err && <div class="error" style={{ marginTop: "10px" }}>{err}</div>}
      {err && ocrSeen && (
        <details style={{ marginTop: "6px", fontSize: "12.5px" }} data-testid="ocr-seen">
          <summary class="muted">看手機讀到的文字（{ocrSeen.length} 行；截圖這裡回報問題）</summary>
          <div class="muted" style={{ whiteSpace: "pre-wrap", lineHeight: 1.5, marginTop: "4px" }}>{ocrSeen.join("｜")}</div>
        </details>
      )}

      {views.length > 0 && (() => {
        const mc = [...new Set(views.filter((v: any) => v.market !== "US").map((v: any) => v.code as string))];
        return mc.length > 0 ? (
          <div class="card stack" style={{ marginBottom: "12px" }} data-testid="hold-model">
            <ModelCaveat codes={mc} />
            <ModelAnalysisButton codes={mc} name={(c) => views.find((v: any) => v.code === c)?.name ?? c} kind="我的持股" label="現有持股分析" tid="model-analysis-hold" paste
              suffix={holdingDetailText(BROKERS.flatMap((b) => hs.filter((h) => brokerOf(h) === b.key && h.market !== "US" && (tab === "stats" || tab === b.key)).map((h) => ({ account: b.label, name: h.name, code: h.code, shares: h.shares, cost: h.cost }))))} />
          </div>
        ) : null;
      })()}
      {views.length > 0 && <PnlRecon views={views} fx={fx} />}
      {views.length > 0 && <RecoveryCard views={views} />}

      <StaleNote codes={views.filter((v) => v.market !== "US").map((v) => ({ code: v.code, name: v.name }))} tid="hold-stale" />
      {views.length > 0 && <QuoteBar tw={twCodes} us={usCodes} />}
      <div class="section-title"><span>{tab === "stats" ? "合併持股" : `${brokerLabel}持股`}健檢{liveNote && <span class="muted" data-testid="live-loading" style={{ fontSize: "12px", fontWeight: 400, marginLeft: "8px" }}>{liveNote}</span>}</span><span>{views.length} 檔</span></div>
      {views.length === 0 ? (
        <div class="empty" data-testid="hold-empty">{tab === "stats" ? "還沒有持股。" : <>還沒有{brokerLabel}持股。<br />按「截圖匯入（免費）」，選一張{brokerLabel}證券 App 的「庫存」截圖，手機會直接辨識；或按「手動新增」。</>}</div>
      ) : (
        <div class="list">
          <div class="muted" style={{ fontSize: "11.5px", lineHeight: 1.6, padding: "10px 12px 4px" }} data-testid="hold-weight-note">佔比＝該檔市值 ÷ {tab === "stats" ? "全部" : brokerLabel}持股市值；推薦佔比＝研究模型依波動算的建議部位（佔總資金，每檔 5%～13%，波動大的給少），只供參考、不是買賣訊號。</div>
          {views.map((v) => <HoldingRow w={weights[v.code]} rec={recOf(v)} v={v} brokers={tab === "stats" ? (v as any).brokers : undefined} open={(s) => { const list = views.map((x) => x.scored ?? (x.market !== "US" ? unscoredStock(x.code, x.name, x.price) : undefined)).filter((x): x is Scored => !!x); open(list.find((x) => x.code === s.code) ?? s, list); }} onEsb={setEsbOpen} fx={fx} />)}
        </div>
      )}
      {views.length > 0 && <HoldingsProReview views={views} label={tab === "stats" ? "口袋＋元大合併" : `${brokerLabel}證券`} />}
      {views.length > 0 && tab !== "stats" && <HoldingsEditor broker={broker} />}
      {adding && <HoldingForm broker={broker} onDone={() => setAdding(false)} />}
      {esbOpen && <EsbDetail h={esbOpen} onClose={() => setEsbOpen(null)} />}
      {importing && <ImportReview broker={broker} data={importing} onDone={() => setImporting(null)} />}
    </div>
  );
}

/** 持股截圖匯入：按過「複製提問並打開 Claude App」的旗標（24 小時內有效，記住是哪家券商）與已載入過的回覆指紋 */
const holdImport = {
  busy: false,
  get: (): { at: number; broker: Broker } | undefined => { try { const v = JSON.parse(localStorage.getItem("holdImportPending") ?? "null"); return v && Date.now() - v.at < 24 * 3600_000 && (v.broker === "pocket" || v.broker === "yuanta") ? v : undefined; } catch { return undefined; } },
  set: (broker: Broker) => { try { localStorage.setItem("holdImportPending", JSON.stringify({ at: Date.now(), broker })); } catch { /* 不重要 */ } },
  clear: () => { try { localStorage.removeItem("holdImportPending"); } catch { /* 不重要 */ } },
  seen: (): string[] => { try { const v = JSON.parse(localStorage.getItem("holdImportSeen") ?? "[]"); return Array.isArray(v) ? v : []; } catch { return []; } },
  markSeen: (text: string) => { try { localStorage.setItem("holdImportSeen", JSON.stringify([...holdImport.seen(), replySig(text)].slice(-10))); } catch { /* 不重要 */ } },
};

/** 用 Claude Pro 解析持股（11/15 使用者）：帶著這個分頁的全部持股打開 Claude App，在 Claude 看解析、繼續追問（用你的訂閱，不扣 API 額度） */
function HoldingsProReview({ views, label }: { views: any[]; label: string }) {
  const [copied, setCopied] = useState<"" | "ok" | "fail">("");
  const prompt = holdingsReviewPrompt(views.map((v) => ({ code: v.code, name: v.name, market: v.market === "US" ? "US" : "TW", shares: v.shares, cost: v.cost, price: v.price, pnlPct: v.pnlPct, chg: v.chg, scored: v.scored })), taipeiToday(), label);
  return (
    <div class="card stack" style={{ marginTop: "12px" }} data-testid="hold-pro">
      <b>用 Claude Pro 解析持股（免費，用你的訂閱）</b>
      <div class="muted" style={{ fontSize: "12.5px", lineHeight: 1.6 }}>
        按下去會複製提問並打開 Claude App，帶入這個分頁的 {views.length} 檔持股（股數、成本、現價、損益、App 評等、外資）。Claude 會查新聞與法人資料，逐檔給續抱／減碼／加碼／停損建議；看完可以直接在 Claude 追問，不用貼回來。單一檔要細看，點持股進個股頁，按「在 Claude App 解析」。
      </div>
      <a class="btn secondary block" href={claudeAppUrl(prompt)} target="_blank" rel="noreferrer" onClick={(e) => { copyText(prompt, (ok) => setCopied(ok ? "ok" : "fail")); sendToClaude(e, prompt, claudeAppUrl(prompt)); }} data-testid="hold-pro-open">在 Claude App 解析持股</a>
      {copied === "ok" && <div class="muted" style={{ fontSize: "12.5px" }} data-testid="hold-pro-copied">已把提問送進 Claude App，按送出即可（也已複製；沒帶入就在輸入框長按「貼上」）。</div>}
      {copied === "fail" && <div class="muted" style={{ fontSize: "12.5px" }}>沒辦法自動複製，請再按一次。</div>}
    </div>
  );
}

/** 累計損益對帳（11/11）：把每一檔的累計損益（美股換成台幣）列出來加總，和上面卡片、統計頁的數字對得上
 *  12/1 使用者選範本 A：加「全部／只看賠的」切換；只看賠的時只列虧損的持股、由賠最多排到最少，合計只算虧損，下面註明不含賺的（切換狀態記在手機） */
function PnlRecon({ views, fx }: { views: any[]; fx?: number }) {
  const [open, setOpen] = useState(false);
  const [lossOnly, setLossOnlyRaw] = useState(() => { try { return localStorage.getItem("pnlLossOnly") === "1"; } catch { return false; } });
  const setLossOnly = (on: boolean) => { setLossOnlyRaw(on); if (on) setOpen(true); try { localStorage.setItem("pnlLossOnly", on ? "1" : "0"); } catch { /* 記不住沒關係 */ } };
  const toTwd = (v: any) => (v.market === "US" ? (fx ? v.pnl * fx : NaN) : v.pnl);
  const rows = views.map((v) => ({ v, x: Number.isFinite(v.price) ? toTwd(v) : NaN }));
  const ok = rows.filter((r) => Number.isFinite(r.x)), skipped = rows.filter((r) => !Number.isFinite(r.x));
  const sum = ok.reduce((a, r) => a + r.x, 0);
  const losers = ok.filter((r) => r.x < 0).sort((a, b) => a.x - b.x), others = ok.filter((r) => !(r.x < 0));
  const lossSum = losers.reduce((a, r) => a + r.x, 0);
  const list = lossOnly ? losers : ok, shown = lossOnly ? lossSum : sum;
  const sg = (x: number) => `${x > 0 ? "+" : x < 0 ? "-" : ""}${Math.abs(Math.round(x)).toLocaleString("zh-TW")}`;
  return (
    <div class="card" style={{ marginTop: "12px" }} data-testid="pnl-recon">
      <div class="row" style={{ justifyContent: "space-between", gap: "8px" }}>
        <b>累計損益對帳</b>
        <button class="btn secondary mini" onClick={() => setOpen(!open)} data-testid="pnl-recon-toggle">{open ? "收合" : "看每一檔加總"}</button>
      </div>
      <div class="seg" role="tablist" style={{ marginTop: "8px", alignSelf: "flex-start" }} data-testid="pnl-recon-mode">
        <button role="tab" aria-pressed={!lossOnly} onClick={() => setLossOnly(false)} data-testid="pnl-recon-all">全部</button>
        <button role="tab" aria-pressed={lossOnly} onClick={() => setLossOnly(true)} data-testid="pnl-recon-loss">只看賠的</button>
      </div>
      <div class={`num ${cls(shown)}`} style={{ fontSize: "14px", marginTop: "6px" }} data-testid="pnl-recon-total">{lossOnly ? `${losers.length} 檔虧損合計 ${sg(lossSum)} 元（台幣；美股已換成台幣）` : `${ok.length} 檔合計 ${sg(sum)} 元（台幣；美股已換成台幣）`}</div>
      {open && <div class="stack" style={{ gap: "4px", marginTop: "8px" }}>
        {lossOnly && !losers.length && <div class="muted" style={{ fontSize: "13px" }}>目前沒有賠錢的持股。</div>}
        {list.map((r) => <div class="row" style={{ justifyContent: "space-between", fontSize: "13.5px" }} data-testid="pnl-recon-row"><span>{r.v.name} <span class="muted num">{r.v.code}</span></span><span class={`num ${cls(r.x)}`}>{sg(r.x)} 元</span></div>)}
        <div class="row" style={{ justifyContent: "space-between", fontSize: "13.5px", borderTop: "1px solid var(--line)", paddingTop: "4px", fontWeight: 600 }}><span>{lossOnly ? "虧損合計" : "合計"}</span><span class={`num ${cls(shown)}`}>{sg(shown)} 元</span></div>
        {lossOnly && others.length > 0 && <div class="muted" style={{ fontSize: "12px", lineHeight: 1.6 }} data-testid="pnl-recon-excluded">不含賺錢（或打平）的 {others.length} 檔（{others.map((r) => `${r.v.name} ${sg(r.x)}`).join("、")}）；全部合計 {sg(sum)} 元。</div>}
        {skipped.length > 0 && <div class="muted" style={{ fontSize: "12px" }}>沒有算進去（還沒有現價{fx ? "" : "或匯率"}）：{skipped.map((r) => r.v.name).join("、")}</div>}
      </div>}
    </div>
  );
}

/** 統計分頁（11/10）：口袋、元大各自的市值、損益、今日損益與佔比，合併後的產業分布 */
function BrokerStats({ byBroker, merged, fx }: { byBroker: { key: Broker; label: string; rows: any[] }[]; merged: any[]; fx?: number }) {
  const sum = (rows: any[], f: (v: any) => number) => rows.filter((v) => Number.isFinite(v.price)).map(f).filter(Number.isFinite).reduce((a, x) => a + x, 0);
  // 美股換成台幣後再加總（有匯率時），才能和台股一起算佔比
  const twd = (v: any, x: number) => (v.market === "US" ? (fx ? x * fx : NaN) : x);
  const stat = (rows: any[]) => {
    const value = sum(rows, (v) => twd(v, v.price * v.shares)), cost = sum(rows, (v) => twd(v, v.cost * v.shares)), pnl = sum(rows, (v) => twd(v, v.pnl));
    // 11/23 使用者：週一台股收盤後，美股的漲跌還是上週五的，不該算進「今日」。美股只算昨晚～今天（台北）這一盤：資料日 ≥ 台北昨天
    const usFrom = addDays(taipeiToday(), -1);
    const dv = rows.filter((v) => Number.isFinite(v.chg) && Number.isFinite(v.price) && (v.market !== "US" || (v.qDate ?? "") >= usFrom));
    const day = dv.map((v) => twd(v, v.shares * (v.price - v.price / (1 + v.chg)))).filter(Number.isFinite).reduce((a, x) => a + x, 0);
    return { value, cost, pnl, day, n: rows.length, win: rows.filter((v) => v.pnl > 0).length };
  };
  const all = stat(merged);
  const secs = new Map<string, number>();
  for (const v of merged) if (Number.isFinite(v.price)) { const k = v.market === "US" ? "美股" : /^00/.test(v.code) ? "ETF" : v.scored?.sector ?? "其他"; secs.set(k, (secs.get(k) ?? 0) + twd(v, v.price * v.shares)); }
  const secList = [...secs].filter(([, x]) => Number.isFinite(x)).sort((a, b) => b[1] - a[1]);
  // 每一項都標清楚名稱、單位（台幣元）、正負號與 %（11/10 使用者：「元大今日 8310 怎麼來的看不懂」）
  const nt = (x: number) => (Number.isFinite(x) ? `${fmtSigned(x)} 元` : "—");
  const Block = ({ title, t, share, testid }: { title: string; t: ReturnType<typeof stat>; share?: number; testid: string }) => (
    <div class="stack" style={{ gap: "6px" }} data-testid={testid}>
      <div class="row" style={{ justifyContent: "space-between" }}><b>{title}</b><span class="muted" style={{ fontSize: "12px" }}>{t.n ? `${t.n} 檔（${t.win} 檔賺、${t.n - t.win} 檔賠）` : "沒有持股"}</span></div>
      {t.n > 0 && <div class="grid2">
        <div class="metric"><div class="k">目前市值</div><div class="v num">{fmtMoney(t.value)}</div><div class="d muted" style={{ fontSize: "11.5px" }}>{share !== undefined ? `佔兩家合計 ${Math.round(share * 100)}%` : `買進成本 ${fmtMoney(t.cost)}`}</div></div>
        <div class="metric"><div class="k">累計損益</div><div class={`v num ${cls(t.pnl)}`}>{nt(t.pnl)}</div><div class={`d num ${cls(t.pnl)}`} style={{ fontSize: "11.5px" }}>{fmtPct(t.cost ? t.pnl / t.cost : NaN)}・從買進到現在</div></div>
        <div class="metric" style={{ gridColumn: "1 / -1" }}><div class="k">今日損益</div><div class={`v num ${cls(t.day)}`}>{nt(t.day)}<span style={{ fontSize: "13px", marginLeft: "6px" }}>（{fmtPct(t.value - t.day ? t.day / (t.value - t.day) : NaN)}）</span></div><div class="d muted" style={{ fontSize: "11.5px" }}>今天每檔（現價 − 昨天收盤）× 股數，加總；美股只算台北昨晚到今天這一盤（週一不算上週五）</div></div>
      </div>}
    </div>
  );
  return (
    <div class="card stack" data-testid="broker-stats">
      <Block title="兩家合計" t={all} testid="broker-row-all" />
      {byBroker.map((b) => <div style={{ borderTop: "1px solid var(--line)", paddingTop: "10px" }}><Block title={b.label} t={stat(b.rows)} share={all.value ? stat(b.rows).value / all.value : 0} testid={`broker-row-${b.key}`} /></div>)}
      {secList.length > 0 && <div style={{ borderTop: "1px solid var(--line)", paddingTop: "8px" }} data-testid="broker-sectors">
        <b style={{ fontSize: "14px" }}>產業分布（兩家合併，依市值）</b>
        {secList.slice(0, 8).map(([k, x]) => (
          <div class="row" style={{ justifyContent: "space-between", fontSize: "13px" }}><span>{k}</span><span class="num">{all.value ? `${((x / all.value) * 100).toFixed(1)}%` : "—"}（{fmtMoney(x)}）</span></div>
        ))}
      </div>}
      <div class="muted" style={{ fontSize: "12px", lineHeight: 1.6 }}>
        金額都是台幣：美股依今日匯率{fx ? `（1 美元 ≈ ${fx.toFixed(2)} 元）` : "（還沒載入，美股暫不計入）"}換算後一起加總。累計損益＝目前市值 − 買進成本（未扣賣出手續費與稅）。同一檔兩家都有時，下面的持股列合併成一筆（股數相加、成本加權平均），名稱旁標「口袋＋元大」。
      </div>
    </div>
  );
}

/** 持股分析與建議（11/9 使用者：「引導我將負損益做到正損益」）：規則計算，不花錢；預設收合，只顯示摘要 */
function RecoveryCard({ views }: { views: any[] }) {
  const fx = usdTwdRate(useStore((s) => s.macro.quotes));
  const st = useStore((s) => ({ tw: s.tw.scored, etf: s.etf.scored, us: s.us.scored }));
  const [levels, setLevels] = useState<Record<string, Levels | undefined>>({});
  const plan = recoveryPlan(views, { stocks: st.tw, etfs: st.etf, us: st.us }, levels);
  const [open, setOpen] = useState(false);
  // 展開時才下載虧損持股與換股標的的日 K（手機已有的月份直接用），算支撐、壓力
  const need = open ? [...new Set(plan.items.flatMap((x) => [x.code, ...(x.swapCodes ?? [])]))].filter((c) => !(c in levels)) : [];
  const needKey = need.join(",");
  useEffect(() => {
    if (!need.length) return;
    let alive = true;
    (async () => {
      for (const code of need) {
        const market = plan.items.find((x) => x.code === code)?.market ?? findScored(code)?.market;
        let lv: Levels | undefined;
        try {
          const bars = market === "US" ? await usBars(code) : market ? await twHistory(getFetcher(), getKv(), code, market as "TWSE" | "TPEX", 7) : [];
          lv = levelsOf(bars);
        } catch { lv = undefined; }
        if (!alive) return;
        setLevels((m) => ({ ...m, [code]: lv }));
      }
    })();
    return () => { alive = false; };
  }, [needKey]);
  const tone: Record<RecoveryItem["action"], string> = { 停損換股: "exit", 攤平: "buy", 續抱設條件: "hold" };
  return (
    <div class="card stack" style={{ marginTop: "12px" }} data-testid="recovery-card">
      <div class="row" style={{ justifyContent: "space-between" }}>
        <b>持股分析與建議</b>
        {plan.items.length > 0 && <button class="btn secondary mini" onClick={() => setOpen(!open)} data-testid="recovery-toggle">{open ? "收合" : `看 ${plan.items.length} 檔怎麼回本`}</button>}
      </div>
      <div style={{ fontSize: "14px", lineHeight: 1.7 }} data-testid="recovery-summary">{plan.summary.lines.map((l) => <div>{l}</div>)}</div>
      {open && plan.items.map((x) => (
        <div class="stack" style={{ borderTop: "1px solid var(--line)", paddingTop: "8px", gap: "4px" }} data-testid="recovery-item">
          <div class="row" style={{ justifyContent: "space-between", gap: "8px" }}>
            <b>{x.name} <span class="muted num" style={{ fontWeight: 400, fontSize: "13px" }}>{x.code}</span></b>
            <span class={`pill ${tone[x.action]}`} style={{ fontSize: "12px" }}>{x.action}</span>
          </div>
          <div class={`num ${cls(x.pnl)}`} style={{ fontSize: "13px" }}>累計損益 {x.market === "US" && fx ? fmtNtd(x.pnl, fx) : fmtSigned(x.pnl, x.market)}（{fmtPct(x.pnlPct)}）</div>
          <ul style={{ margin: 0, paddingLeft: "18px", fontSize: "13.5px", lineHeight: 1.7 }}>{x.lines.map((l) => <li>{l}</li>)}</ul>
          {x.sections.map((sec) => (
            <details data-testid="recovery-section" open={x.action === "停損換股"}>
              <summary style={{ fontSize: "13.5px", fontWeight: 600, cursor: "pointer" }}>{sec.title}</summary>
              <ul style={{ margin: "4px 0 0", paddingLeft: "18px", fontSize: "13px", lineHeight: 1.7 }}>{sec.lines.map((l) => <li>{l}</li>)}</ul>
            </details>
          ))}
        </div>
      ))}
      <div class="muted" style={{ fontSize: "12px" }}>依 App 評等與成本自動計算（不花 Claude 費用），只是參考、不是投資建議：攤平會加大部位，停損換股也不保證新標的會漲。</div>
    </div>
  );
}

/** 12/18 美股事實標示：站上／跌破 200 日線、近 3 月強／弱於大盤（不是買賣判斷） */
function UsFactTags({ s }: { s: { aboveMa200?: boolean; rsVsIndex3m?: number } }) {
  return <>{usFacts(s).map((f) => <span class={`usf ${f.up ? "usf-up" : "usf-dn"}`} data-testid="us-fact">{f.text}</span>)}</>;
}

/** 持股卡片的一格：小灰字標題、粗體數字、旁邊（放不下就換行）小字補充 */
function HCell({ k, v, c = "", sub, id, subId, rec }: { k: string; v: string; c?: string; sub?: any; id: string; subId?: string; rec?: boolean }) {
  return <div class="hc-cell" data-testid={id} data-rec={rec ? "1" : undefined}><div class="hc-k">{k}</div><div class="hc-l"><b class={`hc-v num ${c} ${cellSize(v)}`}>{v}</b>{sub ? <span class="hc-s num" data-testid={subId}>{sub}</span> : null}</div></div>;
}

/** 參考停損一行；怎麼算、「僅供參考」這類固定說明點了才顯示（1/1 使用者選「範本 2：完整資料卡」） */
function RefStopLine({ v }: { v: any }) {
  const [open, setOpen] = useState(false);
  // 12/14 使用者：個股加「參考停損」＝均價 −8%；12/15 改移動停損：加入後最高價 −12% 比較高就用它（只升不降，只顯示，不會自動賣出）
  const r = holdRefStop(v.code, v.market, v.cost, v.price, v.peak);
  if (!r) return null;
  const md = (d?: string) => (d && d.length === 8 ? `${Number(d.slice(4, 6))}/${Number(d.slice(6, 8))}` : "");
  const how = r.trail ? `移動停損：${md(v.since)} 加入後最高 ${fmtPrice(r.peak!)} −12%` : `成本 −8%${v.since ? `；${md(v.since)} 加入後最高價 −12% 超過它就往上移` : ""}`;
  const push = r.broken && v.since && v.since >= "20261221";
  return <>
    <div class={`hc-stop${r.broken ? " broken" : ""}`} role="button" tabIndex={0} aria-expanded={open} data-testid="hold-refstop" data-broken={r.broken ? "1" : undefined} data-trail={r.trail ? "1" : undefined} data-notify={push ? "1" : undefined}
      onClick={(e) => { e.stopPropagation(); e.preventDefault(); setOpen(!open); }}>
      {r.broken ? `已跌破參考停損 ${fmtPrice(r.stop)}` : `參考停損 ${fmtPrice(r.stop)}${Number.isFinite(r.dist) ? `（還差 ${(r.dist * 100).toFixed(1)}%）` : ""}`}<span class="hc-i" aria-hidden="true">{open ? "▴" : "ⓘ"}</span>
    </div>
    {open && <div class="hc-note" data-testid="hold-refstop-how">{how}。僅供參考，不會自動賣出，也不下單{push ? "（背景檢查會推播通知）" : ""}</div>}
  </>;
}

/**
 * 持股卡片（1/1 使用者選「範本 2：完整資料卡」；原本文字都擠在左半邊，一檔約 550px 高）：
 * 第一行名稱＋現價＋狀態，標籤一行，3 欄 × 2 列數字，評語、停損、提示都用整張卡片寬度；沒有的就不佔行。只改排版，資料與計算照舊。
 */
function HoldingRow({ v, open, onEsb, fx, brokers, w, rec }: { v: any; open: (s: Scored) => void; onEsb?: (v: any) => void; fx?: number; brokers?: Broker[]; w?: number; rec?: number }) {
  const isEsb = useStore((st) => !!st.esb[v.code]);
  const us = v.market === "US", etf = !us && isEtf(v.code);
  const signed = (x: number) => (us && fx ? fmtNtd(x, fx) : fmtSigned(x, v.market));
  const amt = (x: number) => (!Number.isFinite(x) ? "—" : us ? (fx ? `NT$${Math.round(x * fx).toLocaleString("en-US")}` : `$${Math.round(x).toLocaleString("en-US")}`) : Math.round(x).toLocaleString("en-US"));
  // 12/3 使用者：今日損益金額＝股數 ×（現價 − 昨收）；現價與漲幅跟著即時報價走
  const day = Number.isFinite(v.chg) && Number.isFinite(v.price) && v.chg > -1 ? v.shares * (v.price - v.price / (1 + v.chg)) : NaN;
  const cost = v.shares * v.cost, value = v.shares * v.price;
  const days = holdDaysText(v, taipeiToday());
  const p1 = (x: number) => `${(x * 100).toFixed(1)}%`;
  const gap = w !== undefined && rec !== undefined ? w - rec : 0;
  const hint = gap > 0.05 ? "高於" : gap < -0.05 ? "低於" : "接近";
  const broken = !!holdRefStop(v.code, v.market, v.cost, v.price, v.peak)?.broken;
  const tip = shortAdvice(v.advice, broken);
  return (
    <button class="item hcard" data-testid="hold-row" onClick={() => { if (v.scored) return open(v.scored); if (isEsb) return onEsb?.(v); const u = !us ? unscoredStock(v.code, v.name, v.price) : undefined; if (u) open(u); }}>
      <div class="hc-top">
        <div class="name">{v.name} <span class="muted num hc-code">{v.code}</span>{brokers && " "}{brokers && <span class="muted hc-br" data-testid="hold-brokers">{brokers.map((b) => BROKERS.find((x) => x.key === b)!.label).join("＋")}</span>}</div>
        <div class="px">
          <span class="p num"><span class="lbl" data-testid="hold-label">{v.liveLabel}</span><LimitPx s={(v as any).limit}>{fmtPrice(v.price, v.market)}</LimitPx></span>
          {Number.isFinite(v.chg) && <span class={`c num ${cls(v.chg)}`} data-testid="hold-day" aria-label={`今日漲跌 ${fmtPct(v.chg)}`}>{fmtPct(v.chg)}</span>}
          <RatingPill rating={v.rating} />
          {"ext" in v && v.ext && <span class={`c num hc-ext ${cls(v.ext.chg)}`} data-testid="hold-ext"><span class="lbl">{v.ext.label}</span>{fmtPrice(v.ext.price, v.market)} {fmtPct(v.ext.chg)}</span>}
        </div>
      </div>
      {/* 12/20 使用者：持股也標處置／注意與題材；1/1 起只先顯示第一個題材，其餘（含個股熱度）收進「+N」 */}
      <div class="ttline hold-tags" data-testid="hold-tags"><ModelTag code={v.code} quiet={us} brief />{us ? v.scored && <UsFactTags s={v.scored} /> : <><DisposalTag code={v.code} />{!etf && <ThemeTags code={v.code} max={1} heat />}</>}</div>
      <div class="hc-grid">
        <HCell id="hold-pnl" k="累計損益" v={signed(v.pnl)} c={cls(v.pnl)} sub={Number.isFinite(v.pnlPct) && <span class={cls(v.pnl)}>（{fmtPct(v.pnlPct)}）</span>} />
        <HCell id="hold-day-pnl" k="今日損益" v={signed(day)} c={cls(day)} />
        <HCell id="hold-shares" k="持有" v={`${v.shares.toLocaleString()} 股`} sub={days && <span data-testid="hold-days" data-sure={days.sure ? "1" : undefined}>{cardDays(days.text)}</span>} />
        <HCell id="hold-cost" k="買進成本" v={amt(cost)} subId="hold-avg" sub={<>均價 {us ? "$" : ""}{fmtPrice(v.cost, us ? "US" : undefined)}</>} />
        <HCell id="hold-value" k="目前市值" v={amt(value)} c={Number.isFinite(value) ? cls(value - cost) : ""} />
        {w !== undefined ? <HCell id="hold-weight" rec={rec !== undefined} k="佔比" v={p1(w)} subId="hold-rec" sub={rec !== undefined ? <span style={hint === "高於" ? { color: "var(--warn, #b45309)" } : undefined}>{hint}推薦 {p1(rec)}</span> : us ? "美股無推薦" : "無推薦值"} /> : <HCell id="hold-weight-none" k="佔比" v="—" />}
      </div>
      {!us && <ModelNoteText code={v.code} card />}
      {v.costUnknown && <div class="hc-tip" data-testid="hold-costunknown">成本未知，從起算價計算</div>}
      {tip && <div class="hc-tip" data-testid="hold-advice">{tip}</div>}
      {/* 12/24 使用者：持股頁的 ETF 也加單位數 */}
      {etf && <EtfUnitsLine code={v.code} />}
      {!us && <div class="hc-foot"><RefStopLine v={v} /><ShapLine code={v.code} card /></div>}
    </button>
  );
}

function HoldingsEditor({ broker }: { broker: Broker }) {
  const holdings = useStore((s) => s.holdings).filter((h) => brokerOf(h) === broker);
  const [editing, setEditing] = useState<Holding | null>(null);
  return (
    <>
      <div class="section-title"><span>編輯持股</span></div>
      <div class="muted" style={{ fontSize: "12px", lineHeight: 1.6, marginBottom: "6px" }}>持有天數寫「至少」的，是還沒填買進日期：點股票名稱就能填。</div>
      <div class="chips" style={{ flexWrap: "wrap" }}>
        {holdings.map((h) => <button class="chip" data-testid="hold-edit" data-code={h.code} onClick={() => setEditing(h)}>{h.name} ✎</button>)}
      </div>
      {editing && <HoldingForm initial={editing} onDone={() => setEditing(null)} />}
    </>
  );
}

function marketOf(code: string, hint?: string): Holding["market"] {
  if (hint === "US" || /^[A-Z][A-Z.]*$/.test(code)) return "US";
  const s = findScored(code, "TW");
  return s?.market === "TPEX" || (!s && twMarketOf(code) === "TPEX") ? "TPEX" : "TWSE";
}

function HoldingForm({ initial, onDone, broker = initial?.broker ?? "pocket" }: { initial?: Partial<Holding>; onDone: () => void; broker?: Broker }) {
  const holdings = useStore((s) => s.holdings);
  const [code, setCode] = useState(initial?.code ?? "");
  const [shares, setShares] = useState(String(initial?.shares ?? ""));
  const [cost, setCost] = useState(String(initial?.cost ?? ""));
  const [err, setErr] = useState("");
  const [buy, setBuy] = useState<string | undefined>(); // 沒動過＝undefined
  const [force, setForce] = useState("");
  useStore((s) => [s.prices, s.esb]); // 行情下載完就能檢查代號
  const isEdit = !!initial?.id;
  const typed = code.trim().toUpperCase();
  const chk = typed.length >= 4 || /[一-鿿]{2}/.test(typed) ? resolveCode(typed, typed, codeBook()) : undefined; // 還在打字（不到 4 碼）先不提示
  const badCode = chk?.status === "unknown" || chk?.status === "fixed";
  // 買進日期（12/28）：編輯時帶原本填的；新增預設今天；同一家已經有這檔（加碼）就沿用原本的日期
  const dup = isEdit ? undefined : holdings.find((x) => x.code === typed && brokerOf(x) === broker);
  const buyShown = buy ?? dashDate(isEdit ? initial?.buyDate : dup ? dup.buyDate : taipeiToday());
  const save = async () => {
    const c = code.trim().toUpperCase();
    const sh = Number(shares), co = Number(cost);
    if (!c) return setErr("請輸入股票代號");
    const ck = resolveCode(c, c, codeBook());
    if (ck.status === "fixed") return setErr(`代號要填數字，「${c}」的代號是 ${ck.code}`);
    if (ck.status === "unknown" && force !== c) return setErr("查無此代號。請檢查有沒有打錯；確定沒錯（例如剛上市）請先勾選上面的確認");
    if (!(sh > 0)) return setErr("股數要大於 0（1 張 = 1000 股）");
    if (!(co > 0)) return setErr("成本要大於 0");
    const buyDate = readBuyDate(buyShown, taipeiToday());
    if (buyDate === undefined) return setErr("買進日期不對：不能晚於今天");
    const market = marketOf(c, initial?.market === "US" ? "US" : undefined);
    const name = findScored(c, market === "US" ? "US" : "TW")?.name ?? getState().prices[c]?.name ?? initial?.name ?? c;
    const h: Holding = { id: initial?.id ?? `${Date.now()}-${c}`, code: c, name, market, shares: sh, cost: co, broker, buyDate, ...(initial?.costUnknown && co === initial.cost ? { costUnknown: true } : {}) };
    // 同一家券商的同代號會被覆蓋；另一家的同代號不動
    await saveHoldings(isEdit ? holdings.map((x) => (x.id === h.id ? h : x)) : [...holdings.filter((x) => x.code !== c || brokerOf(x) !== broker), h]);
    if (market === "US" && !findScored(c, "US")) addUsSymbol(c); // 不在清單裡的美股持股，自動下載
    onDone();
  };
  const remove = async () => { await saveHoldings(holdings.filter((x) => x.id !== initial?.id)); onDone(); };
  return (
    <Sheet title={isEdit ? `編輯 ${initial?.name}（${BROKERS.find((b) => b.key === broker)!.label}）` : `新增${BROKERS.find((b) => b.key === broker)!.label}持股`} onClose={onDone}>
      <div class="stack">
        <label class="field">股票代號<input value={code} onInput={(e) => setCode((e.target as HTMLInputElement).value)} placeholder="例如 2330 或 AAPL" autocapitalize="characters" id="h-code" /></label>
        {badCode && chk && <div data-testid="code-unknown"><div class="row-bad">{chk.status === "fixed" ? `代號要填數字：${chk.name} 是 ${chk.code}` : "查無此代號"}</div>
          {chk.status === "unknown" && <label class="check" style={{ fontSize: "13px" }}><input type="checkbox" checked={force === typed} onChange={(e) => setForce((e.target as HTMLInputElement).checked ? typed : "")} data-testid="code-force" /> 代號沒錯（例如剛上市），仍要儲存</label>}</div>}
        <div class="formgrid">
          <label class="field">股數<input inputMode="numeric" value={shares} onInput={(e) => setShares((e.target as HTMLInputElement).value)} id="h-shares" /></label>
          <label class="field">每股平均成本<input inputMode="decimal" value={cost} onInput={(e) => setCost((e.target as HTMLInputElement).value)} id="h-cost" /></label>
        </div>
        <div class="muted" style={{ fontSize: "12px" }}>台股 1 張 = 1000 股；零股直接填股數。</div>
        <label class="field">買進日期<input type="date" max={dashDate(taipeiToday())} value={buyShown} onInput={(e) => setBuy((e.target as HTMLInputElement).value)} data-testid="hold-buydate" /></label>
        <div class="muted" style={{ fontSize: "12px", lineHeight: 1.6 }}>只用來算持有天數，不影響停損價。分批買的填第一次買的日期；不確定就留白，會寫「至少 N 天」。{(initial?.since ?? dup?.since) ? `這檔加入 App 的日期是 ${dashDate(initial?.since ?? dup?.since).replace(/-/g, "/")}。` : ""}</div>
        {err && <div class="error">{err}</div>}
        <button class="btn block" onClick={save} data-testid="hold-save">儲存</button>
        {isEdit && <button class="btn danger block" onClick={remove}>刪除這檔持股</button>}
      </div>
    </Sheet>
  );
}

function ImportReview({ data, onDone, broker }: { data: { rows: ImportedHolding[]; note: string }; onDone: () => void; broker: Broker }) {
  const holdings = useStore((s) => s.holdings);
  useStore((s) => [s.prices, s.esb]);
  const book = codeBook();
  const all = holdings.filter((h) => brokerOf(h) === broker);
  // 股數、成本用字串存（打小數點時 "25." 不能被轉成數字吃掉），存檔時才轉成數字檢查
  const [rows, setRows] = useState<ImportRow[]>(() => prepareRows(data.rows, all, book));
  const [err, setErr] = useState("");
  const upd = (i: number, patch: Partial<ImportRow>) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const issues = rows.map((_, i) => rowIssues(rows, i, all, book));
  const keep = rows.map((r, i) => rowKeep(r, issues[i]));
  // 12/24：一開始就有任何一列無效或存疑，「截圖上沒有 → 視為已賣出」就不預設勾選（可能只是那一列讀錯）
  const [doubt] = useState(() => issues.some((x) => x.length > 0) || rows.some((r) => r.fixedFrom));
  // 這家券商原本有、截圖上沒有的持股：預設視為已賣出（11/12 使用者），用最新價估算已實現損益；不想移除可取消勾選
  // 12/2 使用者：台股、美股分開截圖。這次截圖只有台股，美股持股就不能被當成「截圖上沒有＝已賣出」（反之亦然）→ 只比對這次截圖有涵蓋到的市場
  const shotMk = new Set(rows.map((r) => (isUs(r) ? "US" : "TW")));
  const mine = all.filter((h) => shotMk.has(h.market === "US" ? "US" : "TW"));
  const gone = soldByOmission(mine, onShot(rows, all), (c) => getState().live[c]?.price ?? getState().prices[c]?.close ?? findScored(c)?.close);
  const [drop, setDrop] = useState<Record<string, boolean>>({});
  const isDrop = (id: string) => drop[id] ?? !doubt;
  const dropped = gone.filter((g) => isDrop(g.id));
  const goneSum = dropped.reduce((a, g) => a + (g.pnl ?? 0), 0);
  const picked = rows.map((r, i) => ({ r, iss: issues[i] })).filter((_, i) => keep[i]);
  const save = async () => {
    const bad = picked.find((x) => rowBlock(x.r, x.iss));
    if (bad) return setErr(`「${bad.r.name || bad.r.code || "未辨識名稱"}」：${rowBlock(bad.r, bad.iss)}。請改好再加入，或取消勾選這一檔`);
    setErr("");
    const add: Holding[] = picked.map(({ r }) => {
      const code = r.code.trim().toUpperCase();
      const market = marketOf(code, r.market);
      return { id: `${Date.now()}-${code}`, code, name: findScored(code, market === "US" ? "US" : "TW")?.name ?? getState().prices[code]?.name ?? r.name, market, shares: Number(r.sharesText), cost: Number(r.costText), broker, ...(r.costUnknown ? { costUnknown: true } : {}) };
    });
    const codes = new Set(add.map((h) => h.code));
    const dropIds = new Set(dropped.map((g) => g.id));
    await saveHoldings([...holdings.filter((h) => !dropIds.has(h.id) && (!codes.has(h.code) || brokerOf(h) !== broker)), ...add]);
    onDone();
  };
  return (
    <Sheet title="確認辨識結果" onClose={onDone}>
      <div class="notice">會加入「{BROKERS.find((b) => b.key === broker)!.label}持股」。請核對辨識的內容，數字不對可以直接改。這家券商同代號的持股會被覆蓋。{data.note && <><br />備註：{data.note}</>}</div>
      <div class="list" style={{ marginTop: "12px" }}>
        {rows.map((r, i) => (
          <div class="import-row" data-code={r.code}>
            <label class="check">
              <input type="checkbox" checked={keep[i]} onChange={(e) => upd(i, { pick: (e.target as HTMLInputElement).checked })} />
              <b>{r.name || "（未辨識名稱）"}</b>
            </label>
            <label class="field">代號<input value={r.code} onInput={(e) => upd(i, { code: (e.target as HTMLInputElement).value, fixedFrom: undefined, force: false, pick: undefined, name: book.names[(e.target as HTMLInputElement).value.trim().toUpperCase()] ?? r.name })} /></label>
            <label class="field">股數<input inputMode="numeric" value={r.sharesText} onInput={(e) => upd(i, { sharesText: (e.target as HTMLInputElement).value })} /></label>
            <label class="field" style={{ gridColumn: "1 / -1" }}>{r.costUnknown ? "起算價（券商沒有均價）" : "每股成本"}<input inputMode="decimal" value={r.costText} onInput={(e) => upd(i, { costText: (e.target as HTMLInputElement).value })} /></label>
            {r.avgShot && <div class="import-notes" data-testid="import-avg">
              <div class="row-warn">股數沒變，但截圖均價 {r.avgShot} 和 App 的 {r.avgMine} 不同（元大選「含息」時會這樣）。{r.costText === r.avgShot ? "已改用截圖的均價。" : r.costText === r.avgMine ? "先保留 App 的均價。" : ""}</div>
              <button class="btn sm secondary" onClick={() => upd(i, { costText: r.costText === r.avgShot ? r.avgMine! : r.avgShot! })} data-testid="import-avg-use">{r.costText === r.avgShot ? `改回 App 的均價 ${r.avgMine}` : `改用截圖的均價 ${r.avgShot}`}</button>
            </div>}
            {(r.fixedFrom || issues[i].length > 0) && <div class="import-notes">
              {r.fixedFrom && <div class="row-warn" data-testid="import-fixed">已校正：原讀到 {r.fixedFrom}</div>}
              {issues[i].map((x) => <div class={x.kind === "wait" ? "muted" : x.kind === "same" || x.kind === "cost" ? "row-warn" : "row-bad"} data-testid={`import-${x.kind}`}>{x.text}</div>)}
              {r.code.trim() && issues[i].some((x) => x.kind === "code") && <label class="check" style={{ fontSize: "13px" }}><input type="checkbox" checked={!!r.force} onChange={(e) => { const on = (e.target as HTMLInputElement).checked; upd(i, { force: on, pick: on }); }} data-testid="import-force" /> 代號沒錯（例如剛上市），仍要加入</label>}
            </div>}
          </div>
        ))}
      </div>
      {gone.length > 0 && (
        <div class="card stack" style={{ marginTop: "12px" }} data-testid="import-sold">
          <b>截圖上沒有 → 視為已賣出（勾選 {dropped.length}／{gone.length} 檔）</b>
          {doubt && <div class="row-warn">這次有幾檔讀不清楚，所以預設不勾選。確定賣掉的再自己勾。</div>}
          {gone.map((g) => (
            <label class="check" style={{ justifyContent: "space-between", width: "100%" }} data-testid="import-sold-row">
              <span><input type="checkbox" checked={isDrop(g.id)} onChange={(e) => { const c = (e.target as HTMLInputElement).checked; setDrop((d) => ({ ...d, [g.id]: c })); }} /> {g.name} <span class="muted num">{g.code}</span> {g.shares.toLocaleString()} 股</span>
              <span class={`num ${cls(g.pnl ?? 0)}`}>{g.pnl !== undefined ? `${g.pnl > 0 ? "+" : ""}${Math.round(g.pnl).toLocaleString()} 元` : "—"}</span>
            </label>
          ))}
          <div class="muted" style={{ fontSize: "12px", lineHeight: 1.6 }}>估計已實現損益合計 <b class={`num ${cls(goneSum)}`}>{goneSum > 0 ? "+" : ""}{Math.round(goneSum).toLocaleString()} 元</b>（用最新價 −均價 × 股數估算，未扣手續費與稅；實際以成交為準）。取消勾選的會留著。</div>
        </div>
      )}
      {err && <div class="error" style={{ marginTop: "12px" }}>{err}</div>}
      <button class="btn block" style={{ marginTop: "14px" }} disabled={!picked.length && !dropped.length} onClick={save} data-testid="import-save">加入 {picked.length} 檔持股{dropped.length ? `、移除 ${dropped.length} 檔` : ""}</button>
    </Sheet>
  );
}

// ---------------- 虛擬幣恐懼貪婪指數 ----------------
function FngCard({ f, onOpen, us = false }: { f: Fng; onOpen: () => void; us?: boolean }) {
  // 恐懼偏綠（跌）、貪婪偏紅（漲），和台股紅漲綠跌的配色一致；整排寬，左邊文字、右邊儀表板
  const c = f.value <= 44 ? "down" : f.value >= 56 ? "up" : "";
  const diff = (x?: number) => (x === undefined ? "" : `${f.value - x >= 0 ? "+" : ""}${f.value - x}`);
  return (
    <div class="metric" data-testid={us ? "fngus-card" : "fng-card"} style={{ cursor: "pointer", gridColumn: "1 / -1", display: "flex", alignItems: "center", gap: "10px" }} onClick={onOpen}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div class="k">{us ? "美股恐懼貪婪指數（CNN）" : "虛擬幣恐懼貪婪指數"}</div>
        <div class={`v num ${c}`}>{f.value}　<span style={{ fontSize: "14px" }}>{f.label}</span></div>
        <div class="d muted" style={{ fontSize: "11.5px", lineHeight: 1.5 }}>
          {[f.prev !== undefined ? `${us ? "前一交易日" : "昨天"} ${f.prev}（${diff(f.prev)}）` : "", f.weekAgo !== undefined ? `一週前 ${f.weekAgo}` : "", f.monthAgo !== undefined ? `一個月前 ${f.monthAgo}` : ""].filter(Boolean).join("・")}
          <div>點進去看近一年走勢</div>
        </div>
      </div>
      <FngGauge v={f.value} tid={us ? "fngus" : "fng"} />
    </div>
  );
}

/** 半圓儀表板：左 0（極度恐懼）到右 100（極度貪婪），指針指到目前分數 */
const GAUGE_SEGS = [[0, 25, "#13834a"], [25, 45, "#7cc49a"], [45, 56, "#b9b4a8"], [56, 76, "#ec8f97"], [76, 100, "#d7263d"]] as const;
function FngGauge({ v, tid = "fng" }: { v: number; tid?: string }) {
  const cx = 70, cy = 66, r = 54, w = 14;
  const pt = (val: number, rad: number) => { const a = Math.PI * (1 - val / 100); return [cx + rad * Math.cos(a), cy - rad * Math.sin(a)]; };
  const arc = (a: number, b: number) => { const [x1, y1] = pt(a, r), [x2, y2] = pt(b, r); return `M${x1.toFixed(1)},${y1.toFixed(1)} A${r},${r} 0 0 1 ${x2.toFixed(1)},${y2.toFixed(1)}`; };
  const vv = Math.max(0, Math.min(100, v));
  const [nx, ny] = pt(vv, r - 8);
  return (
    <svg viewBox="0 0 140 82" width="140" height="82" role="img" aria-label={`恐懼貪婪指數 ${v}`} data-testid={`${tid}-gauge`} data-value={v} style={{ flex: "none" }}>
      {GAUGE_SEGS.map(([a, b, col]) => <path d={arc(a + 0.6, b - 0.6)} fill="none" stroke={col} stroke-width={w} />)}
      <line x1={cx} y1={cy} x2={nx.toFixed(1)} y2={ny.toFixed(1)} stroke="var(--fg)" stroke-width="3" stroke-linecap="round" data-testid={`${tid}-needle`} />
      <circle cx={cx} cy={cy} r="5" fill="var(--fg)" />
      <text x={cx - r} y={cy + 14} font-size="9" fill="var(--muted)" text-anchor="middle">0</text>
      <text x={cx + r} y={cy + 14} font-size="9" fill="var(--muted)" text-anchor="middle">100</text>
      <text x={cx - r + 6} y={cy - r + 4} font-size="9" fill="#13834a">恐懼</text>
      <text x={cx + r - 6} y={cy - r + 4} font-size="9" fill="#d7263d" text-anchor="end">貪婪</text>
    </svg>
  );
}

// ---------------- 個股頁方塊的詳細內容 ----------------
function MetricDetail({ kind, s, bars, nav, why, onClose }: { kind: "1w" | "1m" | "3m" | "rs" | "nav"; s: Scored; bars: CandleBar[] | null; nav?: EtfNav; why?: string; onClose: () => void }) {
  const fp = (x: number) => fmtPrice(x, s.market);
  const fd = (d: string) => prettyW(d);
  if (kind === "nav") {
    return (
      <Sheet title={`${s.name} 折溢價`} onClose={onClose}>
        {nav ? <>
          <div class="grid2" data-testid="mx-detail">
            <Metric k="市價" v={fp(nav.price)} />
            <Metric k="預估淨值" v={fp(nav.nav)} />
            <Metric k="折溢價" v={`${nav.premium > 0 ? "+" : ""}${nav.premium.toFixed(2)}%`} c={cls(nav.premium)} d={Math.abs(nav.premium) >= 1 ? (nav.premium > 0 ? "溢價偏高" : "折價偏深") : "在合理範圍（±1% 內）"} />
            <Metric k="前一日淨值" v={Number.isFinite(nav.prevNav) ? fp(nav.prevNav) : "—"} d={nav.time ? `證交所 ${nav.time.slice(0, 5)} 更新` : ""} />
          </div>
          <div class="card" style={{ fontSize: "13px", lineHeight: 1.7, marginTop: "10px" }}>
            折溢價＝（市價 − 預估淨值）÷ 預估淨值。<b>溢價</b>代表買的價格比 ETF 實際持有的資產價值貴，<b>折價</b>代表比較便宜。
            溢價超過 1% 時買進，等於多付了這段差價，之後溢價縮小就會虧在這裡；主動式與熱門 ETF 常在搶購時出現溢價。預估淨值是證交所盤中依成分股即時價推算，收盤後以投信公布的淨值為準。
          </div>
        </> : <div class="muted">還沒抓到預估淨值。</div>}
      </Sheet>
    );
  }
  if (kind === "rs") {
    const rs = s.rsVsIndex1m, r1 = s.ret1m;
    const spx = rs !== undefined && Number.isFinite(rs) && Number.isFinite(r1) ? r1 - rs : undefined;
    return (
      <Sheet title={`${s.name} 相對 S&P 500`} onClose={onClose}>
        <div class="grid2" data-testid="mx-detail">
          <Metric k={`${s.code} 近 1 月`} v={fmtPct(r1)} c={cls(r1)} />
          <Metric k="S&P 500 近 1 月" v={fmtPct(spx)} c={cls(spx ?? 0)} d="用 SPY 計算" />
          <Metric k="相對表現（超額報酬）" v={fmtPct(rs)} c={cls(rs ?? 0)} d={rs === undefined ? "" : rs >= 0 ? "比大盤強" : "比大盤弱"} />
        </div>
        <div class="card" style={{ fontSize: "13px", lineHeight: 1.7, marginTop: "10px" }}>相對表現＝這檔近 1 個月（21 個交易日）的漲跌減去 S&P 500 同期的漲跌。正值代表跑贏大盤，評分的「動能」會參考這個數字；短期大幅落後大盤通常代表資金正在撤出。</div>
      </Sheet>
    );
  }
  const n = kind === "1w" ? 5 : kind === "1m" ? 21 : 63;
  const label = kind === "1w" ? "近 1 週" : kind === "1m" ? "近 1 月" : "近 3 月";
  const b = bars ?? [];
  const ok = b.length > n;
  const seg = ok ? b.slice(b.length - 1 - n) : [];
  const base = seg[0], last = seg[seg.length - 1];
  const ret = ok ? last.close / base.close - 1 : undefined;
  const hi = ok ? seg.slice(1).reduce((m, x) => (x.high > m.high ? x : m), seg[1]) : undefined;
  const lo = ok ? seg.slice(1).reduce((m, x) => (x.low < m.low ? x : m), seg[1]) : undefined;
  let pk = base?.close ?? 0, dd = 0;
  for (const x of seg.slice(1)) { pk = Math.max(pk, x.close); dd = Math.min(dd, x.close / pk - 1); }
  const days = seg.slice(1).map((x, i) => ({ d: x.date, c: x.close, chg: x.close / seg[i].close - 1 }));
  const up = days.filter((x) => x.chg > 0).length;
  return (
    <Sheet title={`${s.name} ${label}`} onClose={onClose}>
      {!ok ? <div class="muted" data-testid="mx-none">{why && why !== "計算中…" ? `${why}，還不能計算${label}漲跌。` : "走勢資料下載中，稍後再點一次。"}</div> : <>
        <div class="grid2" data-testid="mx-detail">
          <Metric k={`${label}漲跌`} v={fmtPct(ret)} c={cls(ret ?? 0)} d={`${fd(base.date)} 收 ${fp(base.close)} → ${fd(last.date)} 收 ${fp(last.close)}`} />
          <Metric k="期間最大回檔" v={fmtPct(dd)} c={dd < 0 ? "down" : ""} d="從期間最高收盤往下最多跌多少" />
          <Metric k="期間最高" v={fp(hi!.high)} d={fd(hi!.date)} />
          <Metric k="期間最低" v={fp(lo!.low)} d={fd(lo!.date)} />
          <Metric k="上漲天數" v={`${up}／${days.length} 天`} d={`下跌 ${days.filter((x) => x.chg < 0).length} 天`} />
          <Metric k="目前距期間高點" v={fmtPct(last.close / hi!.high - 1)} c={cls(last.close / hi!.high - 1)} />
        </div>
        <div class="section-title"><span>每天收盤</span><span class="muted" style={{ fontSize: "12px" }}>新到舊</span></div>
        <div class="card" style={{ padding: "4px 12px" }} data-testid="mx-days">
          {[...days].reverse().map((x) => (
            <div class="row" style={{ justifyContent: "space-between", padding: "5px 0", borderTop: "1px solid var(--line)", fontSize: "13px" }}>
              <span>{fd(x.d)}</span><span class="num">{fp(x.c)} <span class={cls(x.chg)} style={{ display: "inline-block", minWidth: "62px", textAlign: "right" }}>{fmtPct(x.chg, 2)}</span></span>
            </div>
          ))}
        </div>
        <div class="muted" style={{ fontSize: "11.5px", marginTop: "6px" }}>{label}＝最近 {n} 個交易日；用日 K 收盤計算，和上方方塊（評分當天的資料）可能差一兩天。</div>
      </>}
    </Sheet>
  );
}

// ---------------- 美股 24 小時行情（OKX xStocks：美股的代幣版本，收盤後與週末也在交易） ----------------
/** 美股代號 → OKX xStock 交易對；OKX 的商品清單一天抓一次存手機（約 1,000 筆） */
async function okxInstId(code: string): Promise<string | undefined> {
  const kv = getKv(), key = "okx:inst";
  let saved = await kv.get<{ at: number; json: any }>(key);
  if (!saved || Date.now() - saved.at > 24 * 3600_000) {
    try { const json = await getFetcher()(okxInstrumentsUrl()); saved = { at: Date.now(), json: { code: "0", data: (json?.data ?? []).filter((d: any) => /^x|x$/i.test(String(d?.baseCcy ?? ""))).map((d: any) => ({ instId: d.instId, baseCcy: d.baseCcy, quoteCcy: d.quoteCcy, state: d.state })) } }; await kv.set(key, saved); }
    catch (e) { if (!saved) throw e; }
  }
  return findXStock(saved.json, code);
}

function UsOvernight({ code, close }: { code: string; close: number }) {
  const [inst, setInst] = useState<string | null | undefined>(undefined); // undefined＝查詢中、null＝沒有
  const [bar, setBar] = useState<OkxBar>("1H");
  const [tk, setTk] = useState<OkxTicker | undefined>();
  const [bars, setBars] = useState<CandleBar[] | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    let alive = true;
    okxInstId(code).then((id) => { if (alive) setInst(id ?? null); }).catch((e) => { if (alive) { setInst(null); setErr(`OKX 連線失敗：${e?.message ?? e}`); } });
    return () => { alive = false; };
  }, [code]);
  // 即時：OKX 最新價每 3 秒、K 線每 15 秒（最後一根用最新價即時更新）
  useEffect(() => {
    if (!inst) return;
    let alive = true;
    const pullTk = async () => {
      try { const t = parseOkxTicker(await getFetcher()(okxTickerUrl(inst))); if (alive && t) { setTk(t); setErr(""); } }
      catch (e: any) { if (alive) setErr(`OKX 行情下載失敗：${e?.message ?? e}`); }
    };
    pullTk();
    const t = setInterval(pullTk, 3_000);
    return () => { alive = false; clearInterval(t); };
  }, [inst]);
  useEffect(() => {
    if (!inst) return;
    let alive = true;
    const pullK = async () => {
      try { const c = parseOkxCandles(await getFetcher()(okxCandlesUrl(inst, bar))) as CandleBar[]; if (alive) setBars(c); }
      catch (e: any) { if (alive) setErr(`OKX K 線下載失敗：${e?.message ?? e}`); }
    };
    setBars(null); pullK();
    const t = setInterval(pullK, 15_000);
    return () => { alive = false; clearInterval(t); };
  }, [inst, bar]);
  // 美股報價（CNBC，含盤前／盤後）每 5 秒
  useEffect(() => {
    refreshUsLive([code]);
    const t = setInterval(() => refreshUsLive([code]), 5_000);
    return () => clearInterval(t);
  }, [code]);
  const lq = useStore((st) => st.live[code]);
  const [, tick] = useState(0); // 每秒重畫一次，「幾秒前更新」才會走
  useEffect(() => { const t = setInterval(() => tick((x) => x + 1), 1_000); return () => clearInterval(t); }, []);
  // 最後一根 K 棒（進行中）用最新價更新收盤與高低
  const shownBars = useMemo(() => {
    if (!bars || !bars.length || !tk) return bars;
    const last = bars[bars.length - 1];
    return [...bars.slice(0, -1), { ...last, close: tk.last, high: Math.max(last.high, tk.last), low: Math.min(last.low, tk.last) }];
  }, [bars, tk]);
  const chg = tk && tk.open24h ? tk.last / tk.open24h - 1 : undefined; // 對照 24 小時前
  // 交易時段表：盤前／盤中（或收盤）／盤後／24 小時（OKX）。漲跌都對照「最近一次正常盤收盤」或昨收
  const sess = usSession();
  const nyToday = nyParts().ymd;
  const reg = lq?.price ?? close;
  const chgReg = tk && reg > 0 ? tk.last / reg - 1 : undefined; // 24 小時價對照最近一次正常盤收盤（和交易時段表一致）
  const regPrev = lq?.prevClose;
  const xq = lq?.xq;
  const pre = xq?.label === "盤前" && xq.date === nyToday ? xq : undefined;
  const post = xq?.label === "盤後" ? xq : undefined;
  const pctTxt = (x?: number) => (x === undefined || !Number.isFinite(x) ? "" : `${x >= 0 ? "+" : ""}${(x * 100).toFixed(2)}%`);
  const rows: { k: string; live: boolean; price?: number; chg?: number; note: string; id: string }[] = [
    { id: "pre", k: "盤前", live: sess === "盤前", price: pre?.price, chg: pre ? pre.price / reg - 1 : undefined, note: pre ? `台北 ${pre.time}・對照前一天收盤` : "美東 4:00～9:30（台北約 16:00／17:00 起）" },
    { id: "reg", k: lq && !lq.final ? "盤中" : "收盤", live: sess === "盤中", price: reg, chg: regPrev ? reg / regPrev - 1 : undefined, note: lq ? [lq.date ? prettyW(lq.date) : "", lq.time ? `台北 ${lq.time}` : ""].filter(Boolean).join("・") : "還沒抓到即時價" },
    { id: "post", k: "盤後", live: sess === "盤後", price: post?.price, chg: post ? post.chg : undefined, note: post ? `台北 ${post.time}・對照收盤` : "美東 16:00～20:00" },
    { id: "24h", k: "24 小時", live: sess === "夜間" || sess === "週末", price: tk?.last, chg: tk ? tk.last / reg - 1 : undefined, note: tk ? `OKX ${inst?.replace("-", "/")}・對照最近收盤` : err ? err : inst === null ? "OKX 沒有這檔的 24 小時交易" : inst === undefined ? "查詢 OKX 交易對中…" : "OKX 報價下載中…" },
  ];
  const sym = inst?.split("-")[0] ?? "";
  return (
    <>
      <div class="section-title"><span>即時行情・交易時段</span><span class="muted" style={{ fontSize: "12px" }}>現在：{sess === "夜間" ? "美股收盤（夜間）" : sess === "週末" ? "週末休市" : sess}</span></div>
      <div class="card" style={{ padding: "6px 12px" }} data-testid="us-sessions">
        {rows.map((r) => (
          <div class="row" style={{ justifyContent: "space-between", alignItems: "center", padding: "7px 0", borderTop: r.id === "pre" ? "none" : "1px solid var(--line)" }} data-testid={`us-sess-${r.id}`}>
            <div style={{ minWidth: 0 }}>
              <b>{r.k}</b>{r.live && <span class="up" style={{ fontSize: "11px", marginLeft: "6px" }} data-testid="us-sess-live">● 進行中</span>}
              <div class="muted" style={{ fontSize: "11px" }}>{r.note}</div>
            </div>
            <div style={{ textAlign: "right", flex: "none" }}>
              <div class={`num ${r.chg === undefined ? "" : cls(r.chg)}`} style={{ fontSize: "17px", fontWeight: 700 }}>{r.price !== undefined && Number.isFinite(r.price) ? fmtPrice(r.price) : "—"}</div>
              <div class={`num ${r.chg === undefined ? "" : cls(r.chg)}`} style={{ fontSize: "12px" }}>{pctTxt(r.chg)}</div>
            </div>
          </div>
        ))}
        <div class="muted" style={{ fontSize: "11px", padding: "4px 0 2px" }}>美股報價每 5 秒、24 小時（OKX）每 3 秒自動更新；開著這頁就會一直更新。</div>
      </div>

      <div class="section-title"><span>24 小時行情{inst ? `（OKX ${inst.replace("-", "/")}）` : ""}</span><span class="muted" style={{ fontSize: "12px" }}>隔夜・週末也交易</span></div>
      <div class="card stack" style={{ padding: "10px" }} data-testid="us-24h">
        {inst === undefined && !err && <div class="muted" style={{ fontSize: "13px" }}>查詢 OKX 有沒有 {code} 的 24 小時交易…</div>}
        {inst === null && !err && <div class="muted" style={{ fontSize: "13px" }} data-testid="us-24h-none">OKX 目前沒有 {code} 的 xStock（24 小時交易版本），只有部分美股有。</div>}
        {err && <div class="muted" style={{ fontSize: "13px" }} data-testid="us-24h-err">{err}</div>}
        {inst && tk && (
          <div class="row" style={{ justifyContent: "space-between", alignItems: "flex-start" }} data-testid="us-24h-quote">
            <div>
              <div class={`big num ${cls(chgReg ?? 0)}`} style={{ fontSize: "28px" }} data-testid="us-24h-last">{fmtPrice(tk.last)}</div>
              <div class={`num ${cls(chgReg ?? 0)}`} style={{ fontSize: "13px" }} data-testid="us-24h-chg">{pctTxt(chgReg)}<span class="muted">（對照最近收盤 {fmtPrice(reg)}）</span></div>
              {chg !== undefined && <div class="muted num" style={{ fontSize: "11.5px" }}>24 小時前起算 <span class={cls(chg)}>{pctTxt(chg)}</span></div>}
            </div>
            <div style={{ fontSize: "12.5px", lineHeight: 1.7, textAlign: "right" }}>
              <div><span class="muted">24 小時最高</span> <b class="num">{tk.high24h !== undefined ? fmtPrice(tk.high24h) : "—"}</b></div>
              <div><span class="muted">24 小時最低</span> <b class="num">{tk.low24h !== undefined ? fmtPrice(tk.low24h) : "—"}</b></div>
              <div><span class="muted">24 小時量（{sym}）</span> <b class="num">{tk.vol24h !== undefined ? tk.vol24h.toLocaleString("en-US", { maximumFractionDigits: 2 }) : "—"}</b></div>
              <div><span class="muted">24 小時額（USDT）</span> <b class="num">{tk.amount24h !== undefined ? (tk.amount24h >= 1e4 ? `${(tk.amount24h / 1e4).toFixed(2)} 萬` : Math.round(tk.amount24h).toLocaleString("en-US")) : "—"}</b></div>
            </div>
          </div>
        )}
        {inst && (
          <div class="seg" role="group" aria-label="K 線週期" data-testid="us-24h-bars">
            {OKX_BARS.map((b) => <button aria-pressed={bar === b.bar} onClick={() => setBar(b.bar)} data-testid={`us-24h-bar-${b.bar}`}>{b.label}</button>)}
          </div>
        )}
        {inst && (bars === null ? <div class="muted" style={{ fontSize: "13px" }}>K 線下載中…</div>
          : bars.length >= 2 ? <CandleChart bars={shownBars ?? bars} us intraday /> : <div class="muted" style={{ fontSize: "13px" }}>這個週期還沒有 K 線資料。</div>)}
        {inst && <div class="muted" style={{ fontSize: "11px", lineHeight: 1.5 }}>xStock 是在 OKX 交易、對應 {code} 的代幣，美股收盤後與週末也能交易，所以能看到隔夜的價格變化；價格是 USDT 計價，可能和美股收盤價有落差。時間為台北時間；最新價每 3 秒、K 線每 15 秒更新。</div>}
      </div>
    </>
  );
}

// ---------------- 恐懼貪婪指數詳情：近一年走勢（疊比特幣）、摘要、算法說明 ----------------
const FNG_BANDS = [[0, 25, "極度恐懼"], [25, 45, "恐懼"], [45, 56, "中立"], [56, 76, "貪婪"], [76, 101, "極度貪婪"]] as const;
const FNG_RANGES = [["3 個月", 90], ["6 個月", 182], ["1 年", 400]] as const;
function FngDetail({ f, onClose, us = false }: { f: Fng; onClose: () => void; us?: boolean }) {
  const ref = us ? { sym: ".SPX", name: "S&P 500", unit: "點", money: (v: number) => Math.round(v).toLocaleString("en-US") } : { sym: "BTC.CM=", name: "比特幣", unit: "美元", money: (v: number) => `$${Math.round(v).toLocaleString("en-US")}` };
  const [btc, setBtc] = useState<{ date: string; close: number }[]>([]);
  const ranges = us ? ([["3 個月", 63], ["6 個月", 126], ["1 年", 270]] as const) : FNG_RANGES; // 美股只有交易日：3 個月約 63 個交易日
  const [range, setRange] = useState<number>(us ? 63 : 90);
  const [pick, setPick] = useState<number | null>(null); // 點選的那一天（在 view 裡的位置）
  useEffect(() => {
    let alive = true;
    indexHistory(getFetcher(), getKv(), ref.sym, 12, Date.now(), (h) => { if (alive) setBtc(h.bars); }).then((h) => { if (alive) setBtc(h.bars); }).catch(() => {});
    return () => { alive = false; };
  }, []);
  const all = f.hist ?? [];
  // 7 日平均：每天的數字跳很大，平均線比較看得出趨勢
  const ma7 = all.map((_, k) => { const a = all.slice(Math.max(0, k - 6), k + 1); return a.reduce((t, h) => t + h.value, 0) / a.length; });
  const start = Math.max(0, all.length - range);
  const view = all.slice(start).map((h, k) => ({ ...h, ma: ma7[start + k] }));
  const n = view.length;
  const btcBy = new Map(btc.map((b) => [b.date, b.close]));
  const W = 340, padL = 34, padR = 10;
  const x = (i: number) => padL + (n > 1 ? i / (n - 1) : 0) * (W - padL - padR);
  // 上：比特幣價格（自己的刻度）；下：恐懼貪婪指數（0～100 與分級底色）
  const bH = 120, bT = 8, bB = 16;
  const bpts = view.map((h, i) => ({ i, v: btcBy.get(h.date) })).filter((p): p is { i: number; v: number } => p.v !== undefined);
  const bLo0 = Math.min(...bpts.map((p) => p.v)), bHi0 = Math.max(...bpts.map((p) => p.v)), bm = (bHi0 - bLo0) * 0.08;
  const bLo = bLo0 - bm, bHi = bHi0 + bm;
  const by = (v: number) => bT + (1 - (v - bLo) / (bHi - bLo || 1)) * (bH - bT - bB);
  const bline = bpts.map((p, k) => `${k ? "L" : "M"}${x(p.i).toFixed(1)},${by(p.v).toFixed(1)}`).join("");
  const bTicks = [bLo0, (bLo0 + bHi0) / 2, bHi0];
  const fH = 170, fT = 6, fB = 20;
  const y = (v: number) => fT + (1 - v / 100) * (fH - fT - fB);
  const raw = view.map((h, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(h.value).toFixed(1)}`).join("");
  const avg = view.map((h, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(h.ma).toFixed(1)}`).join("");
  const bandColor = (lo: number) => (lo < 45 ? "var(--down)" : lo < 56 ? "var(--muted)" : "var(--up)");
  const bandOp = (lo: number) => (lo < 25 || lo >= 76 ? 0.2 : lo < 45 || lo >= 56 ? 0.09 : 0.05);
  // 日期刻度：每個月 1 號（3 個月），6 個月和 1 年只標單數月
  const ticks: number[] = [];
  view.forEach((h, i) => { if (i > 0 && h.date.slice(4, 6) !== view[i - 1].date.slice(4, 6) && (range <= 90 || +h.date.slice(4, 6) % 2 === 1)) ticks.push(i); });
  const fmtD = (d?: string) => (d ? `${+d.slice(4, 6)}/${+d.slice(6)}` : "");
  const fmtY = (d?: string) => (d ? `${d.slice(0, 4)}/${+d.slice(4, 6)}/${+d.slice(6)}` : "");
  const c = (v: number) => (v <= 44 ? "down" : v >= 56 ? "up" : "");
  const selI = pick !== null && view[pick] ? pick : n - 1;
  const sel = view[selI];
  const selBtc = sel ? btcBy.get(sel.date) : undefined;
  // 點或拖曳圖：換成那一天
  const onPoint = (e: PointerEvent) => {
    const r = (e.currentTarget as SVGElement).getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W;
    setPick(Math.max(0, Math.min(n - 1, Math.round(((px - padL) / (W - padL - padR)) * (n - 1)))));
  };
  const onMove = (e: PointerEvent) => { if (e.buttons || e.pointerType !== "mouse") onPoint(e); };
  const cross = (h: number) => <line x1={x(selI)} x2={x(selI)} y1={0} y2={h} stroke="var(--fg)" stroke-opacity="0.35" stroke-dasharray="3 3" />;
  return (
    <Sheet title={us ? "美股恐懼貪婪指數（CNN）" : "虛擬幣恐懼貪婪指數"} onClose={onClose}>
      <div class="row" style={{ justifyContent: "space-between", alignItems: "center" }} data-testid="fng-detail">
        <div>
          <div class={`big num ${c(f.value)}`} data-testid="fng-value">{f.value}</div>
          <div class={c(f.value)}><b>{f.label}</b>{f.streak ? <span class="muted">・已連續 {f.streak} {us ? "個交易日" : "天"}</span> : null}</div>
          <div class="muted" style={{ fontSize: "12px" }}>{us ? `${fmtY(f.date)}・CNN Business` : `${fmtY(f.date)}（UTC）・alternative.me`}</div>
        </div>
        <FngGauge v={f.value} tid={us ? "fngus" : "fng"} />
      </div>

      <div class="section-title"><span>近一年走勢</span><span>{all.length} {us ? "個交易日" : "天"}</span></div>
      {n >= 2 ? (
        <div class="card stack" style={{ padding: "10px" }} data-testid="fng-chart">
          <div class="row" style={{ gap: "6px" }} role="group" aria-label="期間" data-testid="fng-range">
            {ranges.map(([lb, d]) => <button class="chip" aria-pressed={range === d} onClick={() => { setRange(d); setPick(null); }} data-testid={`fng-range-${d}`}>{lb}</button>)}
          </div>
          <div class="row" style={{ justifyContent: "space-between", fontSize: "13px", alignItems: "baseline" }} data-testid="fng-pick">
            <b>{fmtY(sel?.date)}</b>
            <span>指數 <b class={`num ${c(sel?.value ?? 50)}`}>{sel?.value}</b> {sel ? fngLabel(sel.value) : ""}<span class="muted">・7 日平均 {sel ? Math.round(sel.ma) : ""}</span></span>
          </div>
          <div class="muted" style={{ fontSize: "12px", marginTop: "-4px" }}>{ref.name} <b class="num" style={{ color: "#c98a0b" }}>{selBtc !== undefined ? ref.money(selBtc) : bpts.length ? "（那天沒有價格）" : "下載中…"}</b></div>

          <div class="muted" style={{ fontSize: "12px" }}>{ref.name}（{ref.unit}）</div>
          <svg viewBox={`0 0 ${W} ${bH}`} width="100%" role="img" aria-label={`${ref.name}價格`} style={{ touchAction: "none" }} onPointerDown={onPoint} onPointerMove={onMove} data-testid="fng-btc-svg">
            {bpts.length >= 2 ? <>
              {bTicks.map((t) => <g><line x1={padL} x2={W - padR} y1={by(t)} y2={by(t)} stroke="var(--line)" /><text x={padL - 4} y={by(t) + 3} font-size="9.5" fill="var(--muted)" text-anchor="end">{t >= 10000 ? `${Math.round(t / 1000)}k` : Math.round(t)}</text></g>)}
              <path d={bline} fill="none" stroke="#e8a317" stroke-width="1.8" data-testid="fng-btc-line" />
              {cross(bH - bB)}
              {selBtc !== undefined && <circle cx={x(selI)} cy={by(selBtc)} r="3.5" fill="#e8a317" />}
            </> : <text x={W / 2} y={bH / 2} font-size="11" fill="var(--muted)" text-anchor="middle">{ref.name}下載中…</text>}
          </svg>

          <div class="muted" style={{ fontSize: "12px" }}>恐懼貪婪指數（細線＝每天、粗線＝7 日平均）</div>
          <svg viewBox={`0 0 ${W} ${fH}`} width="100%" role="img" aria-label="恐懼貪婪指數走勢" style={{ touchAction: "none" }} onPointerDown={onPoint} onPointerMove={onMove} data-testid="fng-svg" data-n={n}>
            {FNG_BANDS.map(([lo, hi, nm]) => <g>
              <rect x={padL} width={W - padL - padR} y={y(Math.min(hi, 100))} height={y(lo) - y(Math.min(hi, 100))} fill={bandColor(lo)} fill-opacity={bandOp(lo)} />
              <text x={W - padR - 3} y={(y(Math.min(hi, 100)) + y(lo)) / 2 + 3} font-size="9" fill={bandColor(lo)} text-anchor="end">{nm}</text>
            </g>)}
            {[0, 25, 50, 75, 100].map((t) => <text x={padL - 4} y={y(t) + 3} font-size="9.5" fill="var(--muted)" text-anchor="end">{t}</text>)}
            <path d={raw} fill="none" stroke="var(--fg)" stroke-width="0.9" stroke-opacity="0.35" data-testid="fng-line" />
            <path d={avg} fill="none" stroke="var(--fg)" stroke-width="2.2" data-testid="fng-ma" />
            {cross(fH - fB)}
            {sel && <circle cx={x(selI)} cy={y(sel.value)} r="3.5" fill="var(--fg)" />}
            {ticks.map((i) => <text x={x(i)} y={fH - 5} font-size="9.5" fill="var(--muted)" text-anchor="middle">{fmtD(view[i].date)}</text>)}
          </svg>
          <div class="muted" style={{ fontSize: "11.5px", lineHeight: 1.6 }}>點或左右拖曳圖可以看那一天的數字。底色：綠＝恐懼（0～44）、灰＝中立（45～55）、紅＝貪婪（56～100），顏色越深越極端。</div>
        </div>
      ) : <div class="muted">歷史資料下載中…</div>}

      <div class="section-title"><span>摘要</span></div>
      <div class="grid2" data-testid="fng-summary">
        <Metric k={us ? "前一交易日" : "昨天"} v={f.prev !== undefined ? String(f.prev) : "—"} c={f.prev !== undefined ? c(f.prev) : ""} d={f.prev !== undefined ? `今天比${us ? "前一交易日" : "昨天"} ${f.value - f.prev >= 0 ? "+" : ""}${f.value - f.prev}` : ""} />
        <Metric k="一週前" v={f.weekAgo !== undefined ? String(f.weekAgo) : "—"} c={f.weekAgo !== undefined ? c(f.weekAgo) : ""} d={f.weekAgo !== undefined ? fngLabel(f.weekAgo) : ""} />
        <Metric k="一個月前" v={f.monthAgo !== undefined ? String(f.monthAgo) : "—"} c={f.monthAgo !== undefined ? c(f.monthAgo) : ""} d={f.monthAgo !== undefined ? fngLabel(f.monthAgo) : ""} />
        {us && <Metric k="一年前" v={f.yearAgo !== undefined ? String(f.yearAgo) : "—"} c={f.yearAgo !== undefined ? c(f.yearAgo) : ""} d={f.yearAgo !== undefined ? fngLabel(f.yearAgo) : ""} />}
        <Metric k="一年內最高／最低" v={f.high && f.low ? `${f.high.value}／${f.low.value}` : "—"} d={f.high && f.low ? `最高 ${fmtY(f.high.date)}・最低 ${fmtY(f.low.date)}` : ""} />
      </div>

      <div class="section-title"><span>這個指數怎麼算</span></div>
      {us ? (
        <div class="card" style={{ fontSize: "13px", lineHeight: 1.7 }} data-testid="fngus-about">
          CNN Business 用 7 項美股指標各自算 0～100 分，平均成為總分（每個交易日更新）。目前各項：
          <div style={{ margin: "6px 0" }}>
            {(f.parts ?? []).map((p) => <div class="row" style={{ justifyContent: "space-between", gap: "8px", borderBottom: "1px solid var(--line)", padding: "3px 0" }}><span>{p.label}</span><span class={`num ${c(p.score)}`} style={{ whiteSpace: "nowrap" }}>{p.score} {p.rating}</span></div>)}
            {!(f.parts ?? []).length && <div class="muted">（這次沒有取得各項分數）</div>}
          </div>
          <div class="muted">怎麼看：這是美股市場的情緒，和虛擬幣的恐懼貪婪指數是不同的指數。常見的用法是「別人恐懼時留意機會、別人貪婪時小心過熱」，但情緒可以極端很久，只當參考，不是買賣訊號。</div>
        </div>
      ) : (
      <div class="card" style={{ fontSize: "13px", lineHeight: 1.7 }} data-testid="fng-about">
        alternative.me 每天用以下資料算出 0～100 分（比重是官方公布的大約比例）：
        <ul style={{ margin: "6px 0 6px 18px", padding: 0 }}>
          <li>波動度 約 25%：比特幣近 30／90 天波動和平均比，波動異常放大代表恐懼。</li>
          <li>市場動能與成交量 約 25%：買盤量大、價格上漲代表貪婪。</li>
          <li>社群媒體 約 15%：社群上討論比特幣的熱度與速度。</li>
          <li>問卷 約 15%：官方注明目前暫停。</li>
          <li>比特幣市占率 約 10%：市占率上升代表資金躲回比特幣（偏恐懼），下降代表追小幣（偏貪婪）。</li>
          <li>Google 搜尋趨勢 約 10%：例如「比特幣 崩盤」這類搜尋變多代表恐懼。</li>
        </ul>
        <div class="muted">怎麼看：這是虛擬幣市場的情緒，不是台股或美股的。常見的用法是「別人恐懼時留意機會、別人貪婪時小心過熱」，但情緒可以極端很久，只當參考，不是買賣訊號。</div>
      </div>
      )}
    </Sheet>
  );
}

// ---------------- 國際指標詳細報價（今日開高低、52 週區間、區間報酬、均線位置） ----------------
const fmtQ = (x: number | undefined) => (x !== undefined && Number.isFinite(x) ? x.toLocaleString("en-US", { maximumFractionDigits: 3 }) : "—");
function QuotePanel({ q, bars, crypto = false }: { crypto?: boolean; q: MacroQuote; bars: { date: string; open: number; high: number; low: number; close: number; volume: number }[] }) {
  const closes = bars.map((b) => ({ ...b }));
  const ret = (n: number) => { const r = retN(closes, n); return Number.isFinite(r) ? r : undefined; };
  const ma = (n: number) => { const m = sma(closes, n); return Number.isFinite(m) ? m : undefined; };
  const px = q.last;
  const range = q.yearHigh !== undefined && q.yearLow !== undefined && q.yearHigh > q.yearLow ? (px - q.yearLow) / (q.yearHigh - q.yearLow) : undefined;
  // 虛擬幣每天都有一根（含週末），一週 7 根；股市一週約 5 個交易日
  const rr = (crypto ? [["近 1 週", ret(7)], ["近 1 月", ret(30)], ["近 3 月", ret(90)]] : [["近 1 週", ret(5)], ["近 1 月", ret(21)], ["近 3 月", ret(63)]]) as [string, number | undefined][];
  const mas = [["20 日線", ma(20)], ["60 日線", ma(60)]] as const;
  const pcts = (x: number | undefined) => (x === undefined ? "—" : fmtPct(x, 2));
  return (
    <div data-testid="idx-stats">
      <div class="section-title"><span>今日報價</span><span>{q.time ? q.time.slice(0, 10) : ""}</span></div>
      <div class="grid2">
        <Metric k="開盤" v={fmtQ(q.open)} />
        <Metric k="昨收" v={fmtQ(q.prevClose)} />
        <Metric k="最高" v={fmtQ(q.high)} />
        <Metric k="最低" v={fmtQ(q.low)} />
      </div>
      {(q.yearHigh !== undefined || q.yearLow !== undefined) && (
        <>
          <div class="section-title"><span>52 週區間</span></div>
          <div class="card" style={{ padding: "10px 12px" }}>
            <div class="row" style={{ justifyContent: "space-between", fontSize: "13px" }}>
              <span>低 <b class="num">{fmtQ(q.yearLow)}</b></span><span>52 週高 <b class="num">{fmtQ(q.yearHigh)}</b></span>
            </div>
            {range !== undefined && <>
              <div style={{ position: "relative", height: "8px", borderRadius: "4px", background: "var(--line)", margin: "8px 0" }}>
                <div style={{ position: "absolute", left: `calc(${Math.min(100, Math.max(0, range * 100)).toFixed(1)}% - 5px)`, top: "-2px", width: "12px", height: "12px", borderRadius: "50%", background: "var(--fg)" }} />
              </div>
              <div class="muted" style={{ fontSize: "12px" }} data-testid="idx-range">目前在 52 週區間的 {(range * 100).toFixed(0)}% 位置；距 52 週高 {fmtPct(px / q.yearHigh! - 1, 1)}、高於 52 週低 {fmtPct(px / q.yearLow! - 1, 1)}</div>
            </>}
          </div>
        </>
      )}
      {bars.length >= 6 && (
        <>
          <div class="section-title"><span>區間報酬與均線</span></div>
          <div class="card" style={{ padding: "6px 12px" }} data-testid="idx-returns">
            {rr.map(([k, v]) => <div class="row" style={{ justifyContent: "space-between", padding: "4px 0" }}><span>{k}</span><b class={`num ${v === undefined ? "" : cls(v)}`}>{pcts(v)}</b></div>)}
            {mas.map(([k, v]) => <div class="row" style={{ justifyContent: "space-between", padding: "4px 0" }}><span>{k}</span><span class="num">{v === undefined ? "資料不足" : <>{fmtQ(v)}　<b class={cls(px - v)}>{px >= v ? "站上" : "跌破"}（{fmtPct(px / v - 1, 1)}）</b></>}</span></div>)}
          </div>
        </>
      )}
      <div class="muted" style={{ fontSize: "12px", marginTop: "6px" }}>{[q.exchange, q.currency, q.status === "REG_MKT" ? "交易中" : q.status === "CLOSED" ? "已收盤" : ""].filter(Boolean).join("・")}</div>
    </div>
  );
}

// ---------------- 指數走勢（數據頁點指數卡片） ----------------
function IndexDetail({ name, label, onClose }: { name: string; label?: string; onClose: () => void }) {
  const us = isUsIndexSymbol(name); // 美股、亞洲指數、原物料期貨用 CNBC 代號（.SPX、.KS11、@GC.1）
  const lq = useStore((st) => st.twIndexLive[name]);
  const mq = useStore((st) => (us ? st.macro.quotes.find((q) => q.symbol === name) : undefined));
  const [hist, setHist] = useState<IndexHist | null>(null);
  const [err, setErr] = useState("");
  const [done, setDone] = useState(false);
  useEffect(() => {
    let alive = true;
    indexHistory(getFetcher(), getKv(), name, 6, Date.now(), (h) => { if (alive) setHist(h); }, 70, () => !alive)
      .then((h) => { if (alive) { setHist(h); setDone(true); } })
      .catch((e) => { if (alive) { setErr(`走勢圖下載失敗：${e?.message ?? e}`); setDone(true); } });
    return () => { alive = false; };
  }, [name]);
  const shown = useMemo(() => {
    if (!hist) return null;
    const live = lq ? { date: lq.date, price: lq.value, open: lq.prevClose, high: lq.high ?? lq.value, low: lq.low ?? lq.value, final: lq.final } : undefined;
    return withLiveBar(hist.bars as CandleBar[], live) as CandleBar[];
  }, [hist, lq]);
  return (
    <Sheet title={`${label ?? name} 走勢`} onClose={onClose}>
      {mq && (
        <div class="row" style={{ justifyContent: "space-between", alignItems: "flex-end" }}>
          <div>
            <div class="big num" data-testid="idx-price">{mq.last.toLocaleString("en-US", { maximumFractionDigits: 3 })}</div>
            <div class={`num ${cls(mq.change)}`}>{macroDelta(mq)}</div>
          </div>
          <div class="muted" style={{ fontSize: "12px", textAlign: "right" }}>CNBC 報價</div>
        </div>
      )}
      {lq && (() => {
        // 12/2：開盤前（還沒有成交）MIS 只給昨收，漲跌是假的 0.00% → 改用最近兩個交易日的收盤算「昨天的漲跌」，和圖上最新一根一致
        // （開盤前 MIS 的日期是上一個交易日、value 是它的收盤，圖上最新一根就是那一天，直接用圖的最後兩根才會和圖一致）
        const bars = shown ?? [];
        const last = bars.at(-1), before = bars.at(-2);
        const pre = !!lq.preOpen && !!last && !!before && before.close > 0;
        const chg = pre ? last!.close - before!.close : lq.change, pct = pre ? (last!.close / before!.close - 1) * 100 : lq.changePct;
        return (
        <div class="row" style={{ justifyContent: "space-between", alignItems: "flex-end" }}>
          <div>
            <div class="big num" data-testid="idx-price">{lq.value.toLocaleString("zh-TW", { maximumFractionDigits: 2 })}</div>
            <div class={`num ${cls(chg)}`}>{chg > 0 ? "+" : ""}{chg.toFixed(2)}（{pct > 0 ? "+" : ""}{pct.toFixed(2)}%）</div>
          </div>
          <div class="muted" style={{ fontSize: "12px", textAlign: "right" }}>{lq.preOpen ? "今日尚未開盤（顯示昨天收盤）" : lq.final ? "收盤" : `盤中 ${lq.time.slice(0, 5)}`}</div>
        </div>
        );
      })()}
      <div class="section-title"><span>走勢（日 K）</span></div>
      {err && !shown?.length && <div class="muted" data-testid="idx-err">{err}</div>}
      {!done && <div class="muted" data-testid="idx-loading" style={{ fontSize: "12px" }}>走勢圖下載中…（已有的先畫，其餘陸續補上）</div>}
      {shown && shown.length >= 2 && <CandleChart bars={shown} noVol />}
      {done && shown && shown.length < 2 && !err && <div class="muted" data-testid="idx-few">目前只累積到 {shown.length} 天的資料，之後每天打開 App 會自動增加。</div>}
      {hist && hist.kind === "close" && <div class="muted" data-testid="idx-note" style={{ fontSize: "12px", marginTop: "6px" }}>這個指數官方沒有提供歷史開高低收：K 棒的「開」用前一天收盤、「收」用當天收盤。歷史由每日排程累積（約 1 年），缺的日子手機自己補抓（證交所限制每 3 秒一次，會慢一點，抓過就存在手機裡）。</div>}
      {us && mq && <QuotePanel q={mq} bars={shown ?? []} crypto={isCryptoSymbol(name)} />}
      {hist && us && <div class="muted" data-testid="idx-note" style={{ fontSize: "12px", marginTop: "6px" }}>日 K 來自 CNBC，約近 1 年；{isCryptoSymbol(name) ? "虛擬幣 24 小時交易，每天一根（含週末），以 UTC 日期計。" : "以該市場的交易日計。"}</div>}
      {hist && name === "櫃買指數" && <div class="muted" data-testid="idx-note" style={{ fontSize: "12px", marginTop: "6px" }}>櫃買中心只提供當月資料，更早的由每日排程累積（約 1 年）。</div>}
    </Sheet>
  );
}

// ---------------- 數據頁：「數據」「新聞」兩個分頁（11/12 使用者） ----------------
export function MacroScreen() {
  // 新聞在左、數據在右（11/12 使用者）；預設打開左邊的新聞，之後記住上次看的分頁
  const [sub, setSub] = useState<"data" | "news">(() => { try { return localStorage.getItem("macroSub") === "data" ? "data" : "news"; } catch { return "news"; } });
  const pick = (v: "data" | "news") => { setSub(v); try { localStorage.setItem("macroSub", v); } catch { /* 無痕模式 */ } };
  return (
    <div>
      <div class="seg" role="tablist" style={{ marginBottom: "12px", width: "100%", gridAutoColumns: "1fr" }} data-testid="macro-tabs">
        <button role="tab" aria-pressed={sub === "news"} onClick={() => pick("news")} data-testid="macro-tab-news">新聞</button>
        <button role="tab" aria-pressed={sub === "data"} onClick={() => pick("data")} data-testid="macro-tab-data">數據</button>
      </div>
      {sub === "data" ? <DataPane /> : <NewsPane />}
    </div>
  );
}

// ---------------- 數據（國內外指標＋AI 解讀） ----------------
function DataPane() {
  const [idxOpen, setIdxOpen] = useState<string | null>(null);
  const [fngOpen, setFngOpen] = useState<"" | "crypto" | "us">("");
  const st = useStore((s) => ({ macro: s.macro, fng: s.fng, fngUs: s.fngUs, tw: s.tw, us: s.us, idx: s.twIndices, breadth: s.twBreadth, idxLive: s.twIndexLive, fut: s.futures, turnover: s.twTurnover, turnoverLive: s.twTurnoverLive, etfs: s.usSectorEtfs, apiKey: s.settings.apiKey, reports: s.reports }));
  // 台股指數盤中每 30 秒更新（收盤後 MIS 回傳收盤價，仍會顯示）
  useEffect(() => {
    refreshTwIndex(); refreshFutures(); refreshTurnover(); refreshTurnoverLive();
    const t = setInterval(() => { if (marketOpen()) refreshTwIndex(); refreshFutures(); refreshTurnover(); }, LIVE_MS);
    const t2 = setInterval(refreshTurnoverLive, 60_000); // 盤中成交金額每分鐘更新
    return () => { clearInterval(t); clearInterval(t2); };
  }, []);
  // 盤中即時優先，沒有再用快照的收盤
  const liveIdx = INDEX_CH.map((c) => st.idxLive[c.name]).filter(Boolean);
  const idxFinal = liveIdx.length > 0 && liveIdx.every((i) => i.final);
  const idxTime = liveIdx.find((i) => !i.final)?.time?.slice(0, 5) ?? "";
  const today = taipeiToday();
  const key = `brief:${today}`;
  const job = useStore((s) => s.aiJobs[key]);
  const busy = job?.status === "running";
  useEffect(() => { if (job?.status === "done") dismissAiJob(key); }, [job?.status]);
  const report = st.reports[key];
  const bySymbol = new Map(st.macro.quotes.map((q) => [q.symbol, q]));
  const groups = ["亞洲", "美股", "利率匯率", "原物料", "虛擬幣"] as const;

  const runAi = () => {
    if (report && !confirmRerun(1)) return;
    const top = [...st.tw.scored.slice(0, 5), ...st.us.scored.slice(0, 5)];
    startAiJob({ key, kind: "brief", title: "今日國內外數據" },
      (onProgress) => marketBrief(st.apiKey, today, st.tw.sectors, st.us.sectors, st.macro.quotes, top, onProgress));
  };

  return (
    <div>
      {fngOpen === "crypto" && st.fng && <FngDetail f={st.fng} onClose={() => setFngOpen("")} />}
      {fngOpen === "us" && st.fngUs && <FngDetail us f={st.fngUs} onClose={() => setFngOpen("")} />}
      {idxOpen && <IndexDetail name={idxOpen.split("|")[0]} label={idxOpen.split("|")[1]} onClose={() => setIdxOpen(null)} />}
      {liveIdx.length > 0 ? (
        <>
          <div class="section-title" data-testid="tw-index-title"><span>台股{idxFinal ? "收盤" : idxTime ? `盤中 ${idxTime}` : ""}</span></div>
          <div class="grid2">
            {liveIdx.map((i) => <div data-testid={`idx-card-${i.name}`} style={{ cursor: "pointer" }} onClick={() => setIdxOpen(i.name)}><Metric k={i.name.replace("發行量加權股價指數", "加權指數")} v={i.value.toLocaleString("zh-TW", { maximumFractionDigits: 2 })} c={i.preOpen ? "" : cls(i.change)} d={i.preOpen ? "今日尚未開盤（昨收）" : `${i.change > 0 ? "+" : ""}${i.change.toFixed(2)}（${i.changePct > 0 ? "+" : ""}${i.changePct.toFixed(2)}%）`} /></div>)}
            {(() => {
              const w = st.idxLive["加權指數"];
              if (!w) return null;
              return <>
                {(() => {
                  // 今天官方收盤數字還沒出來前，用證交所每 5 秒成交統計的累計成交金額（上市）；下方附昨天收盤比較
                  const lv = st.turnoverLive, off = st.turnover;
                  const useLive = lv && lv.date === taipeiToday() && (!off || off.date < lv.date);
                  if (useLive) {
                    const done = lv!.time >= "13:30";
                    return <div data-testid="turnover-live"><Metric k={done ? "成交金額（今日收盤）" : "成交金額（盤中即時）"} v={`${Math.round(lv!.value / 1e8).toLocaleString("zh-TW")} 億元`} c="" d={`${done ? "13:30 收盤" : `${lv!.time.slice(0, 5)} 累計`}・上市${off ? `；${pretty(off.date)} 全日 ${Math.round(off.value / 1e8).toLocaleString("zh-TW")} 億` : ""}`} /></div>;
                  }
                  return off ? <Metric k="成交金額" v={`${Math.round(off.value / 1e8).toLocaleString("zh-TW")} 億元`} c="" d={`${pretty(off.date)} 收盤・證交所公布的全市場合計`} /> : null;
                })()}
                {w.high !== undefined && w.low !== undefined && <Metric k="加權今日高低" v={`${w.high.toLocaleString("zh-TW", { maximumFractionDigits: 0 })} / ${w.low.toLocaleString("zh-TW", { maximumFractionDigits: 0 })}`} c="" d="最高 / 最低" />}
              </>;
            })()}
          </div>
        </>
      ) : st.idx.length > 0 && (
        <>
          <div class="section-title"><span>台股收盤（{st.tw.asOf ? pretty(st.tw.asOf) : ""}）</span></div>
          <div class="grid2">
            {st.idx.map((i) => <Metric k={i.name.replace("發行量加權股價指數", "加權指數")} v={i.close.toLocaleString("zh-TW")} c={cls(i.change)} d={`${i.change > 0 ? "+" : ""}${i.change.toFixed(2)}（${i.changePct > 0 ? "+" : ""}${i.changePct}%）`} />)}
          </div>
        </>
      )}
      {(st.fut.day || st.fut.night || st.fut.dayMiss || st.fut.nightMiss) && (
        <>
          <div class="section-title" data-testid="fut-title"><span>台指期（近月）</span></div>
          <div class="grid2" data-testid="fut-grid">
            {([["日盤", st.fut.day], ["夜盤", st.fut.night]] as const).map(([name, q]) => q && (q.settleOnly ? (
              <Metric k={`台指期 ${name}`} v={q.last.toLocaleString("zh-TW", { maximumFractionDigits: 0 })} d={q.date ? `${pretty(q.date)} 收盤後的結算價・下次日盤開盤後換成即時` : "昨結算價・08:45 開盤後換成即時"} />
            ) : (
              <Metric k={`台指期 ${name}`} v={q.last.toLocaleString("zh-TW", { maximumFractionDigits: 0 })} c={cls(q.change)}
                d={`${q.change > 0 ? "+" : ""}${q.change.toFixed(0)}（${q.changePct > 0 ? "+" : ""}${q.changePct.toFixed(2)}%）${futWhen(q, taipeiToday()) ? `・${futWhen(q, taipeiToday())}` : ""}${q.high !== undefined && q.low !== undefined ? `・高 ${q.high.toLocaleString("zh-TW")} 低 ${q.low.toLocaleString("zh-TW")}` : ""}`} />
            )))}
            {st.fut.day?.spot && (() => {
              const q = st.fut.day, basis = q.last - q.spot!;
              return <Metric k="基差（期貨−現貨）" v={`${basis > 0 ? "+" : ""}${basis.toFixed(0)} 點`}
                d={`${basis > 0 ? "正價差" : basis < 0 ? "逆價差" : "平價"}（${basis > 0 ? "+" : ""}${((basis / q.spot!) * 100).toFixed(2)}%）・期貨 ${q.last.toLocaleString("zh-TW", { maximumFractionDigits: 0 })}／現貨 ${q.spot!.toLocaleString("zh-TW", { maximumFractionDigits: 0 })}`} />;
            })()}
          </div>
          {([["日盤", st.fut.day, st.fut.dayMiss], ["夜盤", st.fut.night, st.fut.nightMiss]] as const).map(([name, q, m]) => m && (
            <div style={{ fontSize: "12px", marginTop: "4px", lineHeight: 1.5, color: "var(--warn)" }} data-testid="fut-miss">⚠ {name}沒有抓到新的：{futMissText(m)}。{q ? "上面是手機存的最後一筆，時間看卡片。" : "手機也還沒有存過，等下次抓到才會顯示。"}</div>
          ))}
          {(st.fut.day?.src || st.fut.night?.src) && <div class="muted" style={{ fontSize: "11px", marginTop: "4px", lineHeight: 1.5 }} data-testid="fut-src">期交所網站不給 App 抓，這裡改用鉅亨網的報價。</div>}
          <div class="muted" style={{ fontSize: "11px", marginTop: "4px", lineHeight: 1.5 }}>夜盤是昨晚 15:00 到今天清晨 05:00 的交易，漲跌是對前一個交易日的結算價；開盤前可以先看夜盤預判今天開盤方向。基差＝日盤近月期貨價減現貨（加權指數）價，正的是正價差（期貨比現貨貴），負的是逆價差；日盤收盤後的基差是收盤時的。</div>
        </>
      )}
      {st.breadth && (
        <>
          <div class="section-title"><span>漲跌家數（收盤 {st.tw.asOf ? pretty(st.tw.asOf) : ""}）</span></div>
          <div class="grid2">
            {([["上市", st.breadth.twse], ["上櫃", st.breadth.tpex]] as const).map(([k, b]) => (
              <Metric k={k} v={`漲 ${b.up}／跌 ${b.down}`} c={b.up > b.down ? "up" : b.up < b.down ? "down" : ""} d={`持平 ${b.flat}`} />
            ))}
          </div>
        </>
      )}
      {st.macro.error && <div class="error" style={{ marginTop: "10px" }}>{st.macro.error}</div>}
      {st.macro.status === "loading" && <div class="empty">國際指標載入中…</div>}
      {groups.map((g) => {
        const items = MACRO_SYMBOLS.filter((m) => m.group === g && bySymbol.has(m.symbol));
        const fng = g === "虛擬幣" ? st.fng : undefined;
        const fngUs = g === "美股" ? st.fngUs : undefined;
        if (!items.length && !fng && !fngUs) return null;
        return (
          <>
            <div class="section-title"><span>{g}</span></div>
            <div class="grid2">
              {items.map((m) => {
                const q = bySymbol.get(m.symbol)!;
                const card = <Metric k={m.label} v={q.last.toLocaleString("en-US", { maximumFractionDigits: 3 })} c={cls(q.change)} d={macroDelta(q)} />;
                if (!CHART_SYMBOLS.has(m.symbol)) return card;
                return <div data-testid={`idx-card-${m.symbol}`} style={{ cursor: "pointer" }} onClick={() => setIdxOpen(`${m.symbol}|${m.label}`)}>{card}</div>;
              })}
              {fngUs && <FngCard us f={fngUs} onOpen={() => setFngOpen("us")} />}
              {fng && <FngCard f={fng} onOpen={() => setFngOpen("crypto")} />}
            </div>
          </>
        );
      })}
      {st.etfs.length > 0 && (
        <>
          <div class="section-title"><span>美股產業 ETF（近 1 月）</span></div>
          <div class="card scroll-x" style={{ padding: "4px 8px" }}>
            <table class="sectors">
              <thead><tr><th>產業</th><th>ETF</th><th>近1週</th><th>近1月</th><th>近3月</th></tr></thead>
              <tbody>
                {[...st.etfs].sort((a, b) => b.ret1m - a.ret1m).map((e) => (
                  <tr><td>{e.sector}</td><td class="num">{e.symbol}</td><td class={`num ${cls(e.ret1w)}`}>{fmtPct(e.ret1w)}</td><td class={`num ${cls(e.ret1m)}`}>{fmtPct(e.ret1m)}</td><td class={`num ${cls(e.ret3m)}`}>{fmtPct(e.ret3m)}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      <div class="section-title"><span>AI 國內外數據解讀</span>{report && <span>{new Date(report.at).toLocaleTimeString("zh-TW", { hour: "2-digit", minute: "2-digit" })} 更新</span>}</div>
      {job?.status === "error" && <div class="error">{job.error}</div>}
      {busy && <AiProgressView job={job!} />}
      {report && !busy ? <AiReportView r={report} /> : busy ? null : (
        <div class="notice">Claude 會搜尋最近一週國內外發表的經濟數據（美國 CPI、非農、Fed、台灣出口、央行等），寫出實際值與預期值的比較，並解讀族群輪動與外資動向。約 3~4 分鐘，實測花費約台幣 30 元。</div>
      )}
      <button class="btn block" style={{ marginTop: "12px" }} disabled={busy || !st.apiKey} onClick={runAi}>
        {busy ? "Claude 分析中，可以先去看別的…" : report ? "重新解讀（API 付費）" : "產生今日解讀（API 付費）"}
      </button>
      {!st.apiKey && <div class="muted" style={{ fontSize: "13px", textAlign: "center", marginTop: "8px" }}>先到「設定」貼上 Claude API 金鑰</div>}
      {st.apiKey && <div style={{ marginTop: "8px" }}><BalanceHint /></div>}
    </div>
  );
}

// ---------------- 設定 ----------------
// ---------------- App 更新 ----------------
function UpdateBody({ compact }: { compact?: boolean }) {
  const u = useStore((s) => s.update);
  const latest = u.info?.latest;
  const pct = u.total ? Math.round(((u.done ?? 0) / u.total) * 100) : 0;
  if (u.status === "downloading") return (
    <div class="stack">
      <div>正在下載新版 {latest?.versionName}… {u.total ? `${pct}%（${((u.done ?? 0) / 1e6).toFixed(1)} / ${(u.total / 1e6).toFixed(1)} MB）` : ""}</div>
      <div class="bar"><i style={{ width: `${pct}%` }} /></div>
    </div>
  );
  if (u.status === "installing") return (
    <div class="stack">
      <div>下載完成，請在跳出的畫面按「更新」。資料和持股都會保留。</div>
      <div class="muted" style={{ fontSize: "12.5px", lineHeight: 1.6 }}>如果沒有跳出安裝畫面（下載時切去別的畫面，系統有時會把它擋掉），按下面的按鈕重新打開。</div>
      <button class="btn block" onClick={reopenInstaller} data-testid="install-again">重新打開安裝畫面</button>
    </div>
  );
  if (u.status === "needPermission") return (
    <div class="stack">
      <div>第一次更新需要允許：請在剛打開的設定頁開啟「允許安裝這個來源的應用程式」，回到 App 再按一次「立即更新」。</div>
      <button class="btn block" onClick={installUpdate} data-testid="install-update">立即更新</button>
    </div>
  );
  if (u.info?.available && latest) return (
    <div class="stack">
      <div><b>有新版本 {latest.versionName}</b>{compact ? "" : `（目前 ${u.info.current?.versionName}）`}</div>
      {latest.notes && <UpdateNotes notes={latest.notes} />}
      <button class="btn block" onClick={installUpdate} data-testid="install-update">立即更新</button>
    </div>
  );
  return null;
}

/** 更新內容：只先顯示最新 5 項（新的在最上面），其餘收起來 */
function UpdateNotes({ notes }: { notes: string }) {
  const [all, setAll] = useState(false);
  const { shown, hidden } = latestNotes(notes);
  const MORE = 15; // 12/5 使用者：展開後 356 項太長，只多顯示最近 15 項
  const list = all ? [...shown, ...hidden.slice(0, MORE)] : shown;
  return (
    <div class="muted" style={{ fontSize: "13px", lineHeight: 1.6 }} data-testid="update-notes">
      <div style={{ fontWeight: 600, marginBottom: "2px" }}>最新更新</div>
      {list.map((x) => <div>{x}</div>)}
      {hidden.length > 0 && <button class="linkbtn" onClick={() => setAll(!all)}>{all ? "收起舊的更新" : `看更早的 ${Math.min(hidden.length, MORE)} 項更新`}</button>}
    </div>
  );
}

/** 有新版時顯示在每個分頁最上面 */
export function UpdateBanner() {
  const u = useStore((s) => s.update);
  if (!(u.info?.available || u.status === "downloading" || u.status === "installing" || u.status === "needPermission")) return null;
  return <div class="card" style={{ marginBottom: "12px", borderColor: "var(--accent)" }} data-testid="update-banner"><UpdateBody compact /></div>;
}

function UpdateCard() {
  const u = useStore((s) => s.update);
  const cur = u.info?.current;
  return (
    <div class="card stack" data-testid="update-card">
      <div class="row" style={{ justifyContent: "space-between" }}>
        <div>目前版本 <span class="num">{cur?.versionName ?? "—"}</span></div>
        <button class="btn secondary" disabled={u.status === "checking" || u.status === "downloading"} onClick={checkForUpdate}>{u.status === "checking" ? "檢查中…" : "檢查更新"}</button>
      </div>
      {u.error && <div class="error">{u.error}</div>}
      {u.status === "ready" && !u.info?.available && <div class="muted" data-testid="up-to-date">已是最新版本{u.info?.latest ? `（最新 ${u.info.latest.versionName}）` : ""}</div>}
      <UpdateBody />
      <div class="muted" style={{ fontSize: "12px", lineHeight: 1.6 }}>每次打開 App 會自動檢查；有新版會在畫面最上方提示，按「立即更新」就會在 App 裡下載並安裝，持股與設定都會保留。</div>
    </div>
  );
}

/** 把提問複製到剪貼簿，再打開 Claude App（或網頁）並帶入提問 */
/** 複製文字到剪貼簿。要在離開 App 之前同步複製完，所以先用同步的 execCommand，失敗才用非同步的 clipboard API */
export { copyText } from "../lib/copy";
import { copyText } from "../lib/copy";

function ClaudeAppButton({ prompt }: { prompt: string }) {
  const [copied, setCopied] = useState<"" | "ok" | "fail">("");
  const copy = () => copyText(prompt, (ok) => setCopied(ok ? "ok" : "fail"));
  return (
    <div class="stack">
      <div class="notice">
        會打開手機上的 Claude App，帶入這檔股票的 App 數據與提問。Claude App 用你的 Claude 訂閱（不扣這裡的 API 額度），可以上網搜尋新聞，也能用你在 Claude 連接的台股工具（MCP）查營收與法人資料，還能繼續追問。
      </div>
      <a class="btn secondary block" href={claudeAppUrl(prompt)} target="_blank" rel="noreferrer" onClick={(e) => { copy(); sendToClaude(e, prompt, claudeAppUrl(prompt)); }} data-testid="claude-app">在 Claude App 解析</a>
      {copied === "ok" && <div class="muted" style={{ fontSize: "13px", textAlign: "center" }} data-testid="claude-app-copied">已把提問送進 Claude App，按送出即可（也已複製；沒帶入就在輸入框長按「貼上」）。</div>}
      {copied === "fail" && <div class="muted" style={{ fontSize: "13px" }}>沒辦法自動複製，請在 Claude 自行描述要分析的股票。</div>}
    </div>
  );
}

/** 個股頁圖表分頁旁的小按鈕「🔍 問 Claude」：只帶股名代號，開 Claude 新對話並帶入提問；同時複製提問，App 沒帶入時貼上即可 */
function AskClaudeButton({ prompt }: { prompt: string }) {
  return (
    <a class="btn secondary mini" style={{ whiteSpace: "nowrap", alignSelf: "center" }} href={claudeAppUrl(prompt)} target="_blank" rel="noreferrer"
      onClick={(e) => { copyText(prompt, (ok) => window.dispatchEvent(new CustomEvent("ask-claude-copied", { detail: ok }))); sendToClaude(e, prompt, claudeAppUrl(prompt)); }} data-testid="ask-claude">🔍 問 Claude</a>
  );
}

// ---------------- Claude 背景解析：進度與提醒 ----------------
const mmss = (ms: number) => { const s = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };

/** 每秒重畫一次（顯示經過時間） */
function useTick(on: boolean) {
  const [, setN] = useState(0);
  useEffect(() => {
    if (!on) return;
    const t = setInterval(() => setN((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [on]);
}

export function progressText(job: AiJob): string {
  const p = job.progress;
  switch (p.phase) {
    case "start": return "連線到 Claude…";
    case "thinking": return p.searches ? "整理搜尋到的資料…" : "思考要查哪些資料…";
    case "searching": return `網路搜尋第 ${p.searches} 次${p.lastQuery ? `：「${p.lastQuery}」` : "…"}`;
    case "fetching": return "讀你貼的新聞文章…";
    case "reading": return `閱讀搜尋結果（已搜尋 ${p.searches} 次）`;
    case "writing": return `撰寫中${p.section ? `：${p.section}` : ""}（已寫 ${p.chars.toLocaleString()} 字）`;
  }
}

/** 個股頁／數據頁裡的進度卡 */
export function AiProgressView({ job }: { job: AiJob }) {
  useTick(true);
  const p = job.progress;
  const steps = [
    { k: "搜尋資料", done: p.phase === "writing", on: p.phase === "searching" || p.phase === "reading" || p.phase === "thinking" || p.phase === "start" },
    { k: "撰寫解析", done: false, on: p.phase === "writing" },
  ];
  return (
    <div class="card stack" data-testid="ai-progress" aria-live="polite">
      <div class="row" style={{ justifyContent: "space-between" }}>
        <b><span class="spin" style={{ display: "inline-block" }}>◐</span> Claude 正在分析</b>
        <span class="muted num" style={{ fontSize: "13px" }}>已經過 {mmss(Date.now() - job.startedAt)}</span>
      </div>
      <div style={{ fontSize: "14px" }} data-testid="ai-progress-text">{progressText(job)}</div>
      <div class="row" style={{ gap: "6px" }}>
        {steps.map((x) => <span class="tag" style={{ background: x.on ? "var(--hold-bg)" : "var(--surface-2)", color: x.done ? "var(--muted)" : x.on ? "var(--hold)" : "var(--muted)" }}>{x.done ? "✓ " : ""}{x.k}</span>)}
        <span class="muted" style={{ fontSize: "12px" }}>已搜尋 {p.searches} 次</span>
      </div>
      <div class="muted" style={{ fontSize: "12px", lineHeight: 1.6 }}>通常 2～4 分鐘。可以離開這頁去看別的，App 最上方會顯示進度，完成後點一下就能看。請不要關掉 App。</div>
    </div>
  );
}

/** 每個分頁最上方：背景解析的進度與完成提醒 */
export function AiJobBanner({ open }: { open: (job: AiJob) => void }) {
  const jobs = useStore((s) => Object.values(s.aiJobs));
  useTick(jobs.some((j) => j.status === "running"));
  if (!jobs.length) return null;
  return (
    <div class="stack" style={{ marginBottom: "12px" }}>
      {jobs.map((j) => (
        <div class="card row" style={{ padding: "10px 12px", gap: "10px", flexWrap: "nowrap", borderColor: j.status === "done" ? "var(--up)" : j.status === "error" ? "var(--hold)" : "var(--accent)" }} data-testid="ai-banner">
          <button style={{ flex: 1, minWidth: 0, textAlign: "left", background: "none", border: 0, padding: 0, cursor: "pointer" }} onClick={() => open(j)}>
            <div style={{ fontWeight: 700, fontSize: "14px" }}>
              {j.status === "running" ? <>Claude 分析中：{j.title}<span class="muted num" style={{ fontWeight: 400 }}>・{mmss(Date.now() - j.startedAt)}</span></>
                : j.status === "done" ? <>{j.title} 解析完成，點我看</> : <>{j.title} 解析失敗</>}
            </div>
            <div class="muted" style={{ fontSize: "12px", marginTop: "2px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {j.status === "running" ? progressText(j) : j.status === "error" ? j.error : j.kind === "aietf" ? "在「自組ETF」分頁，照建議下單後填入成交" : j.kind === "brief" ? "在「數據」分頁，之後再看也看得到" : "已存到這檔股票的頁面，之後再點進去也看得到"}
            </div>
          </button>
          {j.status !== "running" && <button class="iconbtn" style={{ width: "32px", height: "32px" }} aria-label="關閉提醒" onClick={() => dismissAiJob(j.key)}>✕</button>}
        </div>
      ))}
    </div>
  );
}

/** 已經有今天的報告時，重做前先確認（會再花一次錢） */
function confirmRerun(usd: number) {
  const left = estimatedBalance(getState());
  const bal = left === undefined ? "" : `，估計剩餘 US$${left.toFixed(2)}`;
  return window.confirm(`今天已經解析過了，畫面上的報告不用錢就能看。\n\n重新解析會再花約 US$${usd.toFixed(1)}（約台幣 ${Math.round(usd * 32)} 元）${bal}。確定要重新解析嗎？`);
}

/** 付費按鈕下方的小字：估計剩餘額度 */
export function BalanceHint() {
  const left = useStore((s) => estimatedBalance(s));
  if (left === undefined) return null;
  return <div class={`num ${left < 1 ? "warn" : "muted"}`} style={{ fontSize: "13px", textAlign: "center" }}>估計剩餘額度 US${left.toFixed(2)}{left < 1 ? "，快用完了" : ""}</div>;
}

function SpendCard() {
  const spend = useStore((s) => s.spend);
  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  const sum = (xs: typeof spend) => xs.reduce((a, x) => a + x.usd, 0);
  const month = spend.filter((x) => x.at >= monthStart);
  const byKind = new Map<string, { n: number; usd: number }>();
  for (const x of month) {
    const k = byKind.get(x.kind) ?? { n: 0, usd: 0 };
    k.n++; k.usd += x.usd; byKind.set(x.kind, k);
  }
  const twd = (usd: number) => `約台幣 ${Math.round(usd * 32)} 元`;
  const settings = useStore((s) => s.settings);
  const left = useStore((s) => estimatedBalance(s));
  const [editing, setEditing] = useState(false);
  const [val, setVal] = useState("");
  const [err, setErr] = useState("");
  const saveBal = async () => {
    const cleaned = val.replace(/[^\d.]/g, "");
    const v = cleaned ? Number(cleaned) : NaN;
    if (!Number.isFinite(v) || v <= 0) return setErr("請輸入官網顯示的金額（要大於 0），例如 2.05");
    await saveSettings({ ...settings, balance: { usd: v, at: Date.now() } });
    setEditing(false); setErr("");
  };
  const b = settings.balance;
  return (
    <div class="card stack">
      <div class="metric" data-testid="balance">
        <div class="k">估計剩餘額度</div>
        {left === undefined
          ? <div class="v muted" style={{ fontSize: "15px" }}>尚未填入</div>
          : <><div class={`v num ${left < 1 ? "warn" : ""}`}>US${left.toFixed(2)}</div>
            <div class="d muted">{twd(Math.max(left, 0))}・{new Date(b!.at).toLocaleDateString("zh-TW")} 填入 US${b!.usd.toFixed(2)}，之後花了 US${(b!.usd - left).toFixed(2)}</div></>}
        {left !== undefined && left < 1 && <div class="d warn">額度快用完了，請到官網儲值，儲值後再更新這裡的金額</div>}
      </div>
      {editing ? (
        <div class="stack">
          <label class="field">官網顯示的 Credit balance（美元）<input inputMode="decimal" value={val} onInput={(e) => setVal((e.target as HTMLInputElement).value)} placeholder="例如 2.05" id="balance-input" /></label>
          {err && <div class="error">{err}</div>}
          <div class="row"><button class="btn" style={{ flex: 1 }} onClick={saveBal}>儲存餘額</button><button class="btn secondary" onClick={() => setEditing(false)}>取消</button></div>
        </div>
      ) : (
        <button class="btn secondary block" onClick={() => { setVal(b ? b.usd.toFixed(2) : ""); setEditing(true); }}>{b ? "更新餘額（儲值後）" : "填入目前餘額"}</button>
      )}
      <div class="grid2">
        <div class="metric"><div class="k">本月花費</div><div class="v num">US${sum(month).toFixed(2)}</div><div class="d muted">{twd(sum(month))}</div></div>
        <div class="metric"><div class="k">累計花費</div><div class="v num">US${sum(spend).toFixed(2)}</div><div class="d muted">{spend.length} 次呼叫</div></div>
      </div>
      {byKind.size > 0 && (
        <div class="muted" style={{ fontSize: "13px", lineHeight: 1.7 }}>
          本月：{[...byKind.entries()].map(([k, v]) => `${k} ${v.n} 次 US$${v.usd.toFixed(2)}`).join("、")}
        </div>
      )}
      <div class="muted" style={{ fontSize: "12px", lineHeight: 1.6 }}>
        花費是 App 依 Claude 回傳的用量自己算的，只包含這支手機的使用。Anthropic 沒有開放用金鑰查詢餘額，所以剩餘額度要你從官網抄一次，之後 App 會自動扣掉每次的花費；儲值後再按「更新餘額」。
      </div>
      <a class="btn secondary block" href="https://platform.claude.com/settings/billing" target="_blank" rel="noreferrer">查看剩餘額度／儲值</a>
    </div>
  );
}

/** 設定頁的「資料」卡：兩個按鈕按下去要看得到進度與結果（之前只在別的分頁更新，設定頁看起來沒反應） */
function DataRefreshCard() {
  const st = useStore((s) => ({ tw: s.tw, us: s.us, macro: s.macro }));
  const [running, setRunning] = useState(false);
  const [doneAt, setDoneAt] = useState<number | undefined>();
  const busy = running || !!st.tw.progress || !!st.us.progress;
  const hhmm = (ms?: number) => (ms ? new Date(ms).toLocaleTimeString("zh-TW", { hour: "2-digit", minute: "2-digit", hour12: false }) : "");
  const refreshAll = async () => {
    setRunning(true); setDoneAt(undefined);
    await Promise.allSettled([refreshTw(), refreshEsb(), refreshUs(), refreshMacro()]);
    setRunning(false); setDoneAt(Date.now());
  };
  const clear = async () => {
    if (!window.confirm("清除快取會把台股、美股資料全部重新下載，台股約需 1～3 分鐘，這段時間選股頁會暫時沒有資料。確定要清除嗎？")) return;
    setRunning(true); setDoneAt(undefined);
    await clearCache();
    setRunning(false); setDoneAt(Date.now());
  };
  const line = (name: string, m: { progress?: { done: number; total: number; label: string }; error?: string; asOf?: string; fetchedAt?: number }) =>
    m.progress ? `${name}：更新中（${m.progress.label} ${m.progress.done}/${m.progress.total}）`
      : m.error ? `${name}：${m.error}`
      : m.asOf ? `${name}：資料日 ${pretty(m.asOf)}・${hhmm(m.fetchedAt)} 已檢查` : `${name}：尚無資料`;
  const lines = [line("台股", st.tw), line("美股", st.us),
    st.macro.status === "loading" ? "國際指標：更新中" : st.macro.error ? `國際指標：${st.macro.error}` : st.macro.at ? `國際指標：${hhmm(st.macro.at)} 已更新` : "國際指標：尚無資料"];
  const bad = lines.some((l) => /失敗|錯誤/.test(l));
  return (
    <div class="card stack" data-testid="data-card">
      <div class="row">
        <button class="btn secondary" disabled={busy} onClick={refreshAll} data-testid="refresh-all">{busy ? "更新中…" : "立即更新全部資料"}</button>
        <button class="btn danger" disabled={busy} onClick={clear}>清除快取重新下載</button>
      </div>
      <div class={bad ? "error" : "notice"} style={{ fontSize: "13px", lineHeight: 1.7 }} data-testid="data-status">
        {lines.map((l) => <div>{l}</div>)}
        {!busy && doneAt && !bad && <div style={{ marginTop: "4px" }}>已在 {hhmm(doneAt)} 檢查完畢。若資料日沒變，代表證交所還沒公布新資料。</div>}
      </div>
      <div class="muted" style={{ fontSize: "13px", lineHeight: 1.7 }}>
        資料來源：臺灣證券交易所、證券櫃檯買賣中心（行情、三大法人、產業別）、Nasdaq（美股日K）、CNBC（國際指標）。證交所約下午 2 點後公布當日收盤行情，下午 3~5 點公布當日法人資料。
      </div>
    </div>
  );
}

/** 設定：持股警示推播開關（11/23 使用者）。開啟時盤中每 15 分鐘由手機背景檢查「我的實單」「雙引擎實單」，達標離場或跌破停損跳通知 */
function AlertsCard() {
  const settings = useStore((s) => s.settings);
  const on = settings.holdingAlerts !== false;
  const [st, setSt] = useState<{ count: number; granted: boolean } | undefined>();
  const lineOn = settings.lineAlerts === true;
  const [li, setLi] = useState<LineInfo | undefined>();
  const [tok, setTok] = useState(""), [uid, setUid] = useState(""), [lineMsg, setLineMsg] = useState(""), [busy, setBusy] = useState(false);
  // 原生端的開關跟著設定走（舊版升級上來、或資料還原後也會對齊）
  useEffect(() => { void setLine({ enabled: lineOn }).then(setLi); }, [lineOn]);
  const saveLine = async () => {
    const t = tok.trim(), u = uid.trim();
    if (u && !/^U[0-9a-f]{32}$/.test(u)) { setLineMsg("User ID 格式不對：應該是 U 開頭、後面 32 個英數字"); return; }
    if (t && t.length < 100) { setLineMsg("權杖看起來不完整：長期權杖通常有 170 個字左右，請重新複製"); return; }
    const r = await setLine({ ...(t ? { token: t } : {}), ...(u ? { userId: u } : {}), enabled: true });
    setLi(r); setTok(""); setUid("");
    setLineMsg(r?.configured ? "已儲存，按「傳測試訊息」確認 LINE 收得到" : r ? "已儲存，還差" + (r.tokenSet ? " User ID" : "權杖") : "這一版 App 還沒有 LINE 推播，請先更新");
  };
  const testLine = async () => { setBusy(true); setLineMsg(""); const r = await lineTest(); setLineMsg(r.text); setBusy(false); };
  useEffect(() => { let alive = true; const t = setTimeout(() => alertStatus().then((x) => { if (alive) setSt(x); }), on ? 4000 : 500); return () => { alive = false; clearTimeout(t); }; }, [on]);
  return (
    <div class="card stack" data-testid="alerts-card">
      <label class="row" style={{ justifyContent: "space-between", gap: "10px", cursor: "pointer" }}>
        <span style={{ fontSize: "14.5px" }}>達標離場／跌破停損時推播通知</span>
        <input type="checkbox" checked={on} onChange={(e) => void saveSettings({ ...settings, holdingAlerts: (e.target as HTMLInputElement).checked })} data-testid="alerts-toggle" style={{ width: "22px", height: "22px" }} />
      </label>
      <div class="muted" style={{ fontSize: "12.5px", lineHeight: 1.6 }}>
        週一～五手機每 15 分鐘在背景檢查「我的實單」「雙引擎實單」的持股：盤中（9:00～13:35）跌破停損就通知；「達標離場」（獲利達門檻且收盤跌破 5 日線，或收盤跌破停利價；門檻：我的實單 10%、雙引擎實單 30%）只在收盤後（13:35～15:00）用收盤價判斷，盤中漲跌不會通知（同一檔同一種一天一次）。「剛轉強實單」也會檢查停損，收盤漲到均價 +30% 時另外提醒可先賣一半（每次持有只提醒一次）。App 沒開也會檢查；Android 省電模式可能延後幾分鐘。
      </div>
      <label class="row" style={{ justifyContent: "space-between", gap: "10px", cursor: "pointer", borderTop: "1px solid var(--line)", paddingTop: "10px" }}>
        <span style={{ fontSize: "14.5px" }}>同時推播到 LINE</span>
        <input type="checkbox" checked={lineOn} onChange={(e) => { const v = (e.target as HTMLInputElement).checked; void saveSettings({ ...settings, lineAlerts: v }); void setLine({ enabled: v }).then(setLi); }} data-testid="line-alerts-toggle" style={{ width: "22px", height: "22px" }} />
      </label>
      {lineOn && (
        <div class="stack" style={{ gap: "8px" }} data-testid="line-setup">
          <label class="field">Channel access token（長期權杖）<input type="password" value={tok} onInput={(e) => setTok((e.target as HTMLInputElement).value)} placeholder={li?.tokenSet ? "已儲存（要換才重新貼上）" : "貼上 LINE Developers 的長期權杖"} autocomplete="off" data-testid="line-token" /></label>
          <label class="field">Your user ID（U 開頭）<input value={uid} onInput={(e) => setUid((e.target as HTMLInputElement).value)} placeholder={li?.userIdTail ? `已儲存（…${li.userIdTail}）` : "U 開頭 33 個字"} autocomplete="off" data-testid="line-uid" /></label>
          <div class="row">
            <button class="btn" onClick={saveLine} disabled={!tok.trim() && !uid.trim()} data-testid="line-save">儲存</button>
            <button class="btn secondary" onClick={testLine} disabled={busy || !li?.configured} data-testid="line-test">{busy ? "傳送中…" : "傳測試訊息"}</button>
          </div>
          {lineMsg && <div class="notice" data-testid="line-msg">{lineMsg}</div>}
        </div>
      )}
      <div class="muted" style={{ fontSize: "12.5px", lineHeight: 1.6 }} data-testid="hold-alerts-note">12/21 起在「持股」頁新加入的個股，跌破參考停損（成本 −8%，或加入後最高價 −12%）時會通知，每檔只通知一次，只是提醒、不會自動賣出。App 關著也會檢查，但系統最短每 15 分鐘一次，手機省電模式可能再延遲，所以不是秒級；LINE 是另一條獨立管道，需在下方填權杖。</div>
      <div class="muted" style={{ fontSize: "12.5px", lineHeight: 1.6 }} data-testid="line-alerts-note">
        {lineOn
          ? (li?.configured ? `LINE 已設定（User ID …${li.userIdTail}）：達標離場／跌破停損時，手機通知和 LINE 會同時收到。` : "請填入 LINE 官方帳號的長期權杖和你的 User ID，按儲存後再按「傳測試訊息」確認。")
          : "打開後，警示也會推到你的 LINE 官方帳號（金雷達通知）。權杖只存在這支手機裡。"}
      </div>
      {st && <div class="muted" style={{ fontSize: "12.5px" }} data-testid="alerts-status">{on ? (st.granted ? `目前盯 ${st.count} 檔` : "手機的通知權限沒有開：請到 Android 設定 → 應用程式 → 金雷達 → 通知，打開後才收得到") : "已關閉，背景不檢查"}</div>}
    </div>
  );
}

export function SettingsScreen() {
  const settings = useStore((s) => s.settings);
  const [key, setKey] = useState(settings.apiKey);
  const [msg, setMsg] = useState("");
  const [testing, setTesting] = useState(false);
  const save = async () => {
    await saveSettings({ ...settings, apiKey: key.trim() });
    setMsg(key.trim() ? "已儲存金鑰" : "已清除金鑰");
  };
  const test = async () => {
    setTesting(true); setMsg("");
    try {
      const c = client(key.trim());
      await c.models.retrieve(MODEL);
      await saveSettings({ ...settings, apiKey: key.trim() });
      setMsg("金鑰可以使用，已儲存");
    } catch (e) { setMsg(explainError(e)); }
    finally { setTesting(false); }
  };
  return (
    <div class="stack">
      <div class="section-title"><span>Claude API 金鑰</span></div>
      <div class="card stack">
        <label class="field">金鑰（sk-ant- 開頭）<input type="password" value={key} onInput={(e) => setKey((e.target as HTMLInputElement).value)} placeholder="sk-ant-..." autocomplete="off" id="api-key" /></label>
        <div class="row">
          <button class="btn" onClick={save}>儲存</button>
          <button class="btn secondary" onClick={test} disabled={testing || !key.trim()}>{testing ? "測試中…" : "測試金鑰"}</button>
        </div>
        {msg && <div class="notice">{msg}</div>}
        <div class="muted" style={{ fontSize: "13px", lineHeight: 1.6 }}>
          金鑰只存在這支手機裡，直接用來呼叫 Anthropic。到 platform.claude.com 建立金鑰並儲值。使用模型：{MODEL}。
        </div>
      </div>
      <div class="section-title"><span>持股警示推播</span></div>
      <AlertsCard />
      <div class="section-title"><span>持股同步到私人庫</span></div>
      <HoldSyncCard />
      <div class="section-title"><span>Claude 額度與花費</span></div>
      <SpendCard />
      <div class="section-title"><span>App 更新</span></div>
      <UpdateCard />
      <div class="section-title"><span>資料</span></div>
      <DataRefreshCard />
      <div class="section-title"><span>免責聲明與授權</span></div>
      <div class="card" data-testid="settings-disclaimer"><DisclaimerText /></div>
      <div class="notice">本 App 為個人研究工具，評等由公開數據依固定規則計算，AI 解析可能有誤，不構成投資建議。投資前請自行判斷。</div>
    </div>
  );
}

export { getState };
