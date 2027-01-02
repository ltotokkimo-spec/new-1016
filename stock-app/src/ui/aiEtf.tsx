// 「自組ETF」分頁：請 Claude 建議要買什麼、買幾股，照著實際下單後填入成交，追蹤淨值並和 0050 比較。
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { ActiveTag } from "./activeTag";
import { ModelAnalysisButton, ModelCaveat, ModelNoteText, ModelTag, modelViewOf, voteClass, voteOf } from "./modelView";
import { compositeLine, compositePick, passesGate, type CompositeCand } from "../engine/composite";
export { modelAnalysisText, modelViewOf, MODEL_ANALYSIS_URL } from "./modelView";
import {
  addDualTrades, addDualFlow, addTurnAcctTrades, addTurnAcctFlow, applyTrailing, setTurnAcctReserve, hideTurnAcctTrade, removeTurnAcctTrade, snapshotTurnAcctNav, resetTurnAcct, setDualReserve, setDualSkip, hideDualTrade, removeDualTrade, resetDualReal, snapshotDualNav,
  LIVE_MS, refreshSizing, refreshModelViews, saveModelNotes, findScored, getFetcher, getKv, addEtfFlow, setEtfReserve, removeEtfFlow, addEtfTrades, benchCloseOn, editEtfPosition, hideEtfTrade, ensureBench50, removeEtfTrade, offListNow, refreshLive, refreshVirtual, refreshWatch, refreshWide, refreshRegime, refreshLead, refreshAi, refreshRule, refreshRealKeep, refreshTurn, refreshTurnPlus, refreshTurnPlusRev, setTurnRule, refreshBacktest, refreshTurnV2, refreshTurnRev, refreshCons, refreshMom, refreshFii, refreshBig, refreshWeekly, refreshDual, refreshDualPlus, refreshSteady, etfAdviceInput, candidateList, etfRating, recordSpend, saveProReply, setEtfFillFrom, etfAlertsNow, livePriceNow, etfPrice, getState, resetAiEtf, setEtfBudget, setEtfStop, snapshotEtfNav, startEtfAdvice, useStore, refreshDisposalWatch,
} from "../store";
import { aiEtfPrompt, claudeAppUrl, explainError } from "../ai/claude";
import { nameLookup, ocrFailReason, parseOcrShots, type OcrLine } from "../engine/ocrHoldings";
import { turnRealPlan, TURN_REAL } from "../engine/turnReal";
import { DEFAULT_TURN_RULE, halfSellSignal, holdSince, posSignal, turnAcctOrders, turnAcctSource, turnAcctStop, turnAcctStopNow, TOP_UP, TURN_ACCT, type PosSignal, type TurnRule } from "../engine/turnRealAcct";
import { fileToBase64, recognizeText } from "../lib/ocr";
import type { Scored } from "../engine/score";
import type { VirtualEtf } from "../engine/virtualEtf";
import { twHistory } from "../data/history";
import { buyConds, cashFlow, FEE, sellConds, holdConds, dailyHoldingCheck, takeProfitSignal, TAKE_PROFIT, type HoldCheck, type EtfTrade, type EtfFlow, agreePlans, comparePlans, DEFAULT_STOP, planReadable, fitBudget, groupBySector, isOwnPrompt, looksLikePlanReply, proClipboardAction, replySig, parsePlan, positions, tradePnls, oversold, reconcilePhoto, stopOf, type PhotoRow, valuate, type EtfAlert, type PlanItem, type Position } from "../engine/aiEtf";
import { onAppResume, readClipboard, sendToClaude } from "../lib/clip";
import { DUAL_REAL, dualExitOrders, dualOrders, soldSinceDecision, trimTargets, waterLevel, type DualOrder, type WaterLevel } from "../engine/dualReal";
import { limitFromChg } from "../lib/limit";
import { isEtf } from "../data/tw";
import { parseModelNotes, applySwapGate, SWAP_GATE, type SwapBlock, emptyEtf, pnlStatement, realizedSince, TRAIL, trailStopPx, type AiEtf, type PnlPeriod, type Valuation } from "../engine/aiEtf";
import { addWeekdays, nextWeekday, openedOn, orderDay, pretty, prettyW, taipeiClock, taipeiHour, taipeiToday, tradingDaysBack } from "../lib/dates";
import { isTradingDay, noQuotesToday } from "../lib/marketDays";
import { beforeTopUp, CASH_BASE, CASH_MAX, CASH_STEPS, cashLevel, type CashPlan } from "../engine/virtualEtf";
import { livePolling, trialLabel, type LiveQuote } from "../data/twLive";
import { isAuto } from "../engine/autoBook";
import { heldBrokers } from "../engine/score";
import { AutoCard } from "./autoCard";
import { CostValue, cls, fmtMoney, fmtPct, fmtPrice, fmtSigned, LimitPx, Markdown } from "./common";
import { navStats } from "../engine/navStats";
import { holdBench, spreadLabels } from "../engine/holdBench";
import { MaGapWarn } from "./maGap";
import { StaleNote } from "./staleNote";
import { quoteAge, usableQuote } from "../engine/quoteAge";
import { DisposalTag } from "./disposalTag";
import { recommendedWeight } from "../engine/holdWeight";
import { disposalStale } from "../engine/disposalWatch";
import { packBook } from "../engine/syncPayload";
import { checkTrade } from "../engine/tradeCheck";
import { compareGroups, realAsGroup, type GroupRow } from "../engine/compare";
import { AiProgressView, AiReportView, BalanceHint, copyText } from "./screens";
import { StockHeat, ThemeTags } from "./themeTags";

/** 帶正負號的台幣金額：+1,234／-567／0 */
const signedMoney = (x: number) => `${x < 0 ? "-" : x > 0 ? "+" : ""}${Math.round(Math.abs(x)).toLocaleString("zh-TW")}`;

/** 報酬率下一行的總損益（現在的淨值減起始資金，賺紅賠綠，顏色跟著外層） */
/** 不到 1 萬的金額 fmtMoney 不帶單位（例如「現金 23」看不懂）：補上「元」 */
const moneyU = (x: number) => (Number.isFinite(x) && Math.abs(x) < 1e4 ? `${fmtMoney(x)} 元` : fmtMoney(x));
/** 手動新增成交的「購買／賣出金額」（11/18 使用者）：股數 × 成交價，四捨五入到元；沒填好就空白（不含手續費與證交稅） */
const tradeAmount = (shares: string, price: string) => { const a = Number(shares) * Number(price); return a > 0 && Number.isFinite(a) ? Math.round(a).toLocaleString("en-US") : ""; };

function TotalPnl({ now, budget }: { now: number; budget: number }) {
  const x = now - budget;
  return <div style={{ whiteSpace: "nowrap" }}>總損益 {signedMoney(x)}</div>;
}

/** 持股損益用台幣金額顯示：+1,234／-567（賺紅賠綠）；還沒有現價就不顯示 */
function TwdPnl({ shares, avgCost, price }: { shares: number; avgCost: number; price: number | undefined }) {
  if (price === undefined || !Number.isFinite(price)) return null;
  const x = (price - avgCost) * shares;
  return <><span class={cls(x)} style={{ whiteSpace: "nowrap" }}>累計損益 {x < 0 ? "-" : x > 0 ? "+" : ""}{Math.round(Math.abs(x)).toLocaleString("zh-TW")}</span>・</>;
}

/** 不在選股「買入」清單的提醒（只警告，不阻擋） */
function OffTag() {
  return <span class="warn-tag" data-testid="off-list">非選股清單</span>;
}

/** 成交紀錄一列：日期 買／賣 名稱 股數・成交價・損益（賣出＝已實現，買進＝現價帳面，賺紅賠綠） */
function TradeLine({ t, pnl, over }: { t: EtfTrade; pnl?: number; over?: number }) {
  return (
    <span class="num" style={{ minWidth: 0 }}>
      {pretty(t.date)} {t.adj ? <span class="muted" style={{ fontWeight: 700 }} data-testid="trade-adj">✎ 修改持股・{t.side === "buy" ? "新的" : "清掉舊的"}</span> : <span class={t.side === "buy" ? "up" : "down"}>{t.side === "buy" ? "買" : "賣"}</span>} {t.name}{t.offList && !t.auto && <OffTag />} {t.shares.toLocaleString()} 股・成交價 {fmtPrice(t.price)}
      {pnl !== undefined && Number.isFinite(pnl) && <>・<span class={cls(pnl)} style={{ whiteSpace: "nowrap" }}>損益 {signedMoney(pnl)}</span></>}
      {t.auto && <div class="muted" style={{ fontSize: "11.5px" }} data-testid="trade-auto">自動・{t.auto}</div>}
      {over ? <div style={{ fontSize: "11.5px", color: "#b25e00", fontWeight: 700 }} data-testid="trade-over">⚠ 超賣 {over.toLocaleString()} 股：當時沒有這麼多持股，這部分不計入現金與損益（可能同一筆記了兩次，可按 ✕ 隱藏）</div> : null}
    </span>
  );
}

const TRADE_HINT = "賣出的損益是這筆已實現的賺賠（已扣手續費與證交稅）；買進的損益用現價計算，這檔賣光後就不顯示。";

/** 報酬走勢：兩條線（我的組合 vs 0050，報酬率 %）＋重點數字＋逐日表，看得出「到底賺賠多少、贏不贏 0050」 */
/** 損益表（12/2 使用者：每個自組 ETF 頁面可選看本日／本月／本季／本年損益）：期初淨值、期間存提款、期末淨值 → 期間損益，拆成賣出已實現、股息、持股漲跌，並和同樣的錢買 0050 比 */
const PNL_LABEL: Record<PnlPeriod, string> = { day: "本日", month: "本月", quarter: "本季", year: "本年" };
function PnlCard({ etf, nav, bench, tid = "pnl" }: { etf: AiEtf; nav: number; bench: number; tid?: string }) {
  const [period, setPeriod] = useState<PnlPeriod>(() => { try { const x = localStorage.getItem("pnlPeriod"); return x === "month" || x === "quarter" || x === "year" ? x : "day"; } catch { return "day"; } });
  const pick = (p: PnlPeriod) => { setPeriod(p); try { localStorage.setItem("pnlPeriod", p); } catch { /* 不重要 */ } };
  if (!etf.trades.length && !etf.nav.length) return null; // 還沒有任何成交與淨值，沒有可看的損益
  const today = taipeiToday();
  const r = pnlStatement(etf, nav, bench, period, today);
  const row = (k: string, v: number, opts: { sign?: boolean; bold?: boolean; muted?: boolean; id?: string } = {}) => (
    <div class="row" style={{ justifyContent: "space-between", gap: "8px", padding: "3px 0", fontSize: opts.bold ? "15px" : "13.5px", flexWrap: "nowrap" }}>
      <span class={opts.muted ? "muted" : ""} style={{ fontWeight: opts.bold ? 700 : 400 }}>{k}</span>
      <span class={`num ${opts.sign ? cls(v) : ""}`} style={{ fontWeight: opts.bold ? 700 : 400, whiteSpace: "nowrap" }} data-testid={opts.id}>{opts.sign ? signedMoney(v) : fmtMoney(v)}</span>
    </div>
  );
  const rel = r.pnl - r.benchPnl;
  return (
    <div class="card stack" data-testid={`${tid}-card`}>
      <div class="row" style={{ justifyContent: "space-between", alignItems: "baseline" }}>
        <b>損益表</b>
        <span class="muted" style={{ fontSize: "12px" }} data-testid={`${tid}-range`}>{PNL_LABEL[period]}：{r.fromInception ? "從組合開始" : pretty(r.from)}起</span>
      </div>
      <div class="seg" role="group">
        {(["day", "month", "quarter", "year"] as PnlPeriod[]).map((p) => <button key={p} aria-pressed={period === p} onClick={() => pick(p)} data-testid={`${tid}-${p}`}>{PNL_LABEL[p]}</button>)}
      </div>
      <div style={{ borderTop: "1px solid var(--line)", paddingTop: "4px" }}>
        {row(r.fromInception ? "期初（起始資金）" : "期初淨值", r.baseNav, { muted: true })}
        {r.flows !== 0 && row(r.flows > 0 ? "＋ 期間存入" : "－ 期間提領", Math.abs(r.flows), { muted: true })}
        {row("期末淨值（現在）", r.endNav, { muted: true })}
      </div>
      <div style={{ borderTop: "1px solid var(--line)", paddingTop: "4px" }}>
        <div class="row" style={{ justifyContent: "space-between", alignItems: "baseline", flexWrap: "nowrap" }}>
          <b style={{ fontSize: "15px" }}>{PNL_LABEL[period]}損益</b>
          <span class={`num ${cls(r.pnl)}`} style={{ fontWeight: 700, fontSize: "18px", whiteSpace: "nowrap" }} data-testid={`${tid}-total`}>{signedMoney(r.pnl)}（{fmtPct(r.ret, 2)}）</span>
        </div>
        <div style={{ paddingLeft: "10px" }}>
          {row("賣出已實現（扣手續費與證交稅）", r.realized, { sign: true, id: `${tid}-realized` })}
          {r.dividends !== 0 && row("股息入帳", r.dividends, { sign: true })}
          {row("持股漲跌（未實現變動，含買進手續費）", r.unrealized, { sign: true })}
        </div>
      </div>
      <div class="muted num" style={{ fontSize: "12.5px", lineHeight: 1.6 }} data-testid={`${tid}-bench`}>
        同樣的錢買 0050：<span class={cls(r.benchPnl)}>{signedMoney(r.benchPnl)}（{fmtPct(r.benchRet, 2)}）</span>・{rel >= 0 ? <span class="up">你多賺 {fmtMoney(rel)}</span> : <span class="down">你少賺 {fmtMoney(-rel)}</span>}
      </div>
      <div class="muted" style={{ fontSize: "11.5px", lineHeight: 1.6 }}>期初淨值＝這個期間開始前最後一筆收盤淨值；期間損益 ＝ 期末 − 期初 − 存提款（存入、提領的錢不算賺賠）；賣出已實現＋股息＋持股漲跌，三項加起來剛好等於損益。「本日」在盤中用即時價，收盤後用收盤價。</div>
    </div>
  );
}

/** 我的實單：中途存入／提領資金（記在目前的資料日；提領不能超過現金，要先賣股票） */
function FlowEditor({ cash, flows, nav, bench }: { cash: number; flows: EtfFlow[]; nav: number; bench: number }) {
  const [open, setOpen] = useState(false);
  const [side, setSide] = useState<"in" | "out">("in");
  const [text, setText] = useState("");
  const [err, setErr] = useState("");
  const amt = Number(text.replace(/,/g, ""));
  const submit = async () => {
    if (!(amt >= 1)) { setErr("請輸入金額"); return; }
    if (side === "out" && amt > Math.floor(cash)) { setErr(`現金只有 ${fmtMoney(cash)}，提領不能超過現金；要領更多請先賣出股票`); return; }
    await addEtfFlow(side === "in" ? amt : -amt, { nav, bench });
    setText(""); setErr(""); setOpen(false);
  };
  return (
    <div class="stack" style={{ gap: "6px" }} data-testid="flow-editor">
      {!open && <button class="linkbtn" style={{ alignSelf: "flex-start" }} onClick={() => setOpen(true)} data-testid="flow-open">存入／提領資金 ＋</button>}
      {open && (
        <div class="stack" style={{ gap: "6px", padding: "10px", border: "1px solid var(--line)", borderRadius: "10px" }}>
          <div class="seg" role="group" aria-label="存入或提領">
            <button aria-pressed={side === "in"} onClick={() => { setSide("in"); setErr(""); }} data-testid="flow-in">存入資金</button>
            <button aria-pressed={side === "out"} onClick={() => { setSide("out"); setErr(""); }} data-testid="flow-out">提領資金</button>
          </div>
          <div class="row">
            <label class="field" style={{ flex: 1 }}>{side === "in" ? "存入" : "提領"}金額（元）<input inputMode="numeric" value={text} onInput={(e) => { setText((e.target as HTMLInputElement).value); setErr(""); }} data-testid="flow-amount" /></label>
            <button class="btn" style={{ alignSelf: "flex-end" }} onClick={submit} data-testid="flow-save">確定</button>
            <button class="btn secondary" style={{ alignSelf: "flex-end" }} onClick={() => { setOpen(false); setErr(""); }}>取消</button>
          </div>
          <div class="muted" style={{ fontSize: "11.5px", lineHeight: 1.6 }}>{side === "in" ? "存入的錢先變成現金，之後買股票就從現金扣。" : `提領從現金扣（目前現金 ${fmtMoney(cash)}）；現金不夠要先賣出股票。`}起始資金不變，另外記一筆，報酬率不會因為存提款而跳動。</div>
          {err && <div class="error" data-testid="flow-error">{err}</div>}
        </div>
      )}
      {flows.length > 0 && (
        <div class="stack" style={{ gap: "2px" }} data-testid="flow-list">
          <div class="muted" style={{ fontSize: "12px" }}>資金紀錄</div>
          {[...flows].sort((a, b) => b.date.localeCompare(a.date)).map((f) => (
            <div class="row" style={{ justifyContent: "space-between", fontSize: "13px" }} data-testid="flow-row">
              <span><span class="num">{prettyW(f.date)}</span> {f.amount > 0 ? "存入" : "提領"} <b class="num">{fmtMoney(Math.abs(f.amount))}</b></span>
              <button class="iconbtn" style={{ width: "28px", height: "28px" }} aria-label="刪除這筆存提款" onClick={() => { if (confirm(`刪除 ${prettyW(f.date)} ${f.amount > 0 ? "存入" : "提領"} ${fmtMoney(Math.abs(f.amount))} 這筆紀錄？（當作沒發生過，現金與損益會跟著改）`)) void removeEtfFlow(f.id); }}>✕</button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

const SYNC50 = "同步買賣元大台灣50", HOLD50 = "一直抱著元大台灣50";
/** hold：三本實單才有，多一條「一直抱著元大台灣50」（1/1 使用者）；只用來顯示，不影響任何計算 */
function NavChart({ points, budget, mine = "我的自組 ETF", flows, hold }: { points: { date: string; nav: number; bench: number }[]; budget: number; mine?: string; flows?: EtfFlow[]; hold?: boolean }) {
  const [all, setAll] = useState(false);
  const [tried, setTried] = useState(false); // 補資料結束了（成功或失敗）
  const b50 = useStore((s) => s.bench50?.c);
  const closes = useMemo(() => (hold ? new Map(Object.entries(b50 ?? {})) : undefined), [hold, b50]);
  const first = points[0]?.date, asOf = useStore((s) => s.tw.asOf), ev = useStore((s) => s.exdiv?.data.ev["0050"]);
  useEffect(() => {
    if (!hold || !first) return;
    let on = true;
    void ensureBench50(first).catch(() => {}).then(() => { if (on) setTried(true); });
    return () => { on = false; };
  }, [hold, first, asOf]);
  if (points.length < 2) return null;
  const h = hold && closes ? holdBench(points.map((p) => p.date), closes, ev) : points.map(() => undefined);
  const hi50 = h.reduce<number>((k, v, i) => (v !== undefined ? i : k), -1), hLast = hi50 >= 0 ? h[hi50] : undefined;
  const st = navStats(points, budget, flows)!;
  const W = 340, H = 190, padL = 40, padR = 46, padT = 10, padB = 20;
  const a = st.rows.map((r) => r.mineCum), b = st.rows.map((r) => r.benchCum);
  const hv = h.filter((v): v is number => v !== undefined);
  let lo = Math.min(...a, ...b, ...hv, 0), hi = Math.max(...a, ...b, ...hv, 0);
  const m = (hi - lo) * 0.12 || 0.005; lo -= m; hi += m;
  const n = points.length;
  const x = (i: number) => padL + (i / (n - 1)) * (W - padL - padR);
  const y = (v: number) => padT + (1 - (v - lo) / (hi - lo)) * (H - padT - padB);
  const line = (vs: number[]) => vs.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join("");
  const ticks = [0, 1, 2, 3].map((k) => lo + ((hi - lo) * k) / 3);
  const dateIdx = [...new Set([0, 1, 2, 3].map((k) => Math.round(((n - 1) * k) / 3)))];
  // 缺收盤價的日子斷開不畫
  const holdPath = h.map((v, i) => (v === undefined ? "" : `${i && h[i - 1] !== undefined ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`)).join("");
  // 兩線之間的色塊：我的組合在上＝贏（紅），在下＝輸（綠）
  const gaps = [];
  for (let i = 0; i < n - 1; i++) {
    const win = a[i] + a[i + 1] >= b[i] + b[i + 1];
    gaps.push(<path key={i} d={`M${x(i)},${y(a[i])}L${x(i + 1)},${y(a[i + 1])}L${x(i + 1)},${y(b[i + 1])}L${x(i)},${y(b[i])}Z`} fill={win ? "var(--up-bg)" : "var(--down-bg)"} />);
  }
  const rows = all ? [...st.rows].reverse() : [...st.rows].reverse().slice(0, 8);
  const cell = { textAlign: "right" as const, padding: "3px 0" };
  const head = st.diff > 0.00005 ? `比 0050 多賺 ${(st.diff * 100).toFixed(2)} 個百分點` : st.diff < -0.00005 ? `比 0050 少賺 ${(-st.diff * 100).toFixed(2)} 個百分點` : "和 0050 差不多";
  return (
    <div class="card stack" style={{ padding: "12px" }} data-testid="nav-chart">
      <div style={{ fontSize: "14px", lineHeight: 1.7 }} data-testid="nav-headline">
        {mine}從 {pretty(st.rows[0].date)} 起累積 <b class={`num ${cls(st.mine)}`}>{fmtPct(st.mine, 2)}</b>（<span class={`num ${cls(st.pnl)}`}>{fmtSigned(st.pnl)} 元</span>）；{hold ? `${SYNC50}是 ` : "同樣的錢買 0050 是 "}<b class={`num ${cls(st.bench)}`}>{fmtPct(st.bench, 2)}</b>，<b>{hold ? head.replace(" 0050 ", "同步買賣") : head}</b>。
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="自組 ETF 與 0050 報酬率走勢">
        {ticks.filter((t) => Math.abs(y(t) - y(0)) > 12).map((t) => <g key={t}>
          <line x1={padL} x2={W - padR} y1={y(t)} y2={y(t)} stroke="var(--line)" />
          <text x={padL - 4} y={y(t) + 3} font-size="10" fill="var(--muted)" text-anchor="end">{fmtPct(t, 1)}</text>
        </g>)}
        <line x1={padL} x2={W - padR} y1={y(0)} y2={y(0)} stroke="var(--fg)" stroke-opacity="0.5" stroke-dasharray="3 3" />
        <text x={padL - 4} y={y(0) + 3} font-size="10" font-weight="700" fill="var(--fg)" text-anchor="end">0%</text>
        {gaps}
        {/* 存提款那天：直虛線＋「存」「領」 */}
        {(flows ?? []).map((f) => { const i = points.findIndex((p) => p.date >= f.date); return i < 0 ? null : <g key={f.id} data-testid="flow-mark">
          <line x1={x(i)} x2={x(i)} y1={padT} y2={H - padB} stroke="var(--fg)" stroke-dasharray="2 3" />
          <text x={x(i)} y={padT + 9} font-size="10" font-weight="700" fill="var(--fg)" text-anchor="middle">{f.amount > 0 ? "存" : "領"}</text>
        </g>; })}
        <path d={line(b)} fill="none" stroke="var(--bench)" stroke-width="2.2" data-testid="nav-bench" />
        <path d={line(a)} fill="none" stroke="var(--accent)" stroke-width="2.4" />
        {a.map((v, i) => <circle key={`a${i}`} cx={x(i)} cy={y(v)} r={n > 20 ? 0 : 2.8} fill="var(--accent)" />)}
        {b.map((v, i) => <circle key={`b${i}`} cx={x(i)} cy={y(v)} r={n > 20 ? 0 : 2.4} fill="var(--bench)" />)}
        {holdPath && <path d={holdPath} fill="none" stroke="var(--hold50)" stroke-width="2.2" stroke-dasharray="6 3" data-testid="nav-hold" />}
        {/* 最新一天各條線的數字，太近時錯開 */}
        {hLast !== undefined ? (() => {
          const ls: [number, string][] = [[a[n - 1], "var(--accent)"], [b[n - 1], "var(--bench)"], [hLast, "var(--hold50)"]];
          const ys = spreadLabels(ls.map(([v]) => y(v) + 3), 12, padT + 6, H - padB);
          return ls.map(([v, c], i) => <text key={c} x={x(n - 1) + 5} y={ys[i]} font-size="10.5" font-weight="700" fill={c} data-testid="nav-end">{fmtPct(v, 2)}</text>);
        })() : (() => {
          const ya = y(a[n - 1]), yb = y(b[n - 1]), gap = Math.abs(ya - yb) < 11;
          const aY = gap ? (ya <= yb ? ya - 6 : ya + 8) : ya + 3, bY = gap ? (ya <= yb ? yb + 8 : yb - 6) : yb + 3;
          return <>
            <text x={x(n - 1) + 5} y={aY} font-size="10.5" font-weight="700" fill="var(--accent)">{fmtPct(a[n - 1], 2)}</text>
            <text x={x(n - 1) + 5} y={bY} font-size="10.5" font-weight="700" fill="var(--bench)">{fmtPct(b[n - 1], 2)}</text>
          </>;
        })()}
        {dateIdx.map((i) => <text key={i} x={Math.min(W - padR, Math.max(padL + 6, x(i)))} y={H - 4} font-size="10" fill="var(--muted)" text-anchor="middle">{pretty(points[i].date)}</text>)}
      </svg>
      {hold ? <div class="stack" style={{ gap: "4px", fontSize: "13px" }} data-testid="nav-three">
        {([["━", "var(--accent)", mine, st.mine], ["━", "var(--bench)", SYNC50, st.bench], ["┅", "var(--hold50)", HOLD50, hLast]] as [string, string, string, number | undefined][]).map(([m, c, name, v]) =>
          <div key={name} class="row" style={{ justifyContent: "space-between" }} data-testid="nav-three-row"><span><b style={{ color: c }}>{m}</b> {name}</span>{v !== undefined ? <b class={`num ${cls(v)}`}>{fmtPct(v, 2)}</b> : <span class="muted">{tried ? "收盤價還沒下載到" : "讀取中…"}</span>}</div>)}
        {hi50 >= 0 && hi50 < n - 1 && <div class="muted" style={{ fontSize: "12px" }}>「一直抱著」算到 {pretty(points[hi50].date)}，之後的收盤價還沒出來。</div>}
        <div class="muted" style={{ fontSize: "12px", lineHeight: 1.6 }} data-testid="nav-three-note">你贏「同步買賣」＝股票挑得比較好；「同步買賣」輸給「一直抱著」＝進出時間點吃虧。</div>
        <div class="row" style={{ fontSize: "12px", gap: "14px", flexWrap: "wrap" }}><span class="up">▮ 領先同步買賣</span><span class="down">▮ 落後同步買賣</span></div>
      </div> : <div class="row" style={{ fontSize: "12px", gap: "14px", flexWrap: "wrap" }}>
        <span><b style={{ color: "var(--accent)" }}>━</b> {mine}</span><span><b style={{ color: "var(--bench)" }}>━</b> 同樣的錢買 0050</span>
        <span class="up">▮ 領先 0050</span><span class="down">▮ 落後 0050</span>
      </div>}
      <div class="grid2">
        <div class="metric"><div class="k">累積報酬</div><div class={`v num ${cls(st.mine)}`}>{fmtPct(st.mine, 2)}</div><div class="d muted">相對起始資金 {fmtMoney(budget)}</div></div>
        <div class="metric"><div class="k">{hold ? "比同步買賣" : "比 0050"}</div><div class={`v num ${cls(st.diff)}`}>{st.diff >= 0 ? "+" : ""}{(st.diff * 100).toFixed(2)} 點</div><div class="d muted">我的組合減 0050 的累積報酬</div></div>
        <div class="metric"><div class="k">最大回檔</div><div class={`v num ${cls(st.maxDd)}`}>{fmtPct(st.maxDd, 2)}</div><div class="d muted">從最高點往下最多跌多少；0050 是 {fmtPct(st.benchMaxDd, 2)}</div></div>
        <div class="metric"><div class="k">贏過 0050 的天數</div><div class="v num">{st.winDays} / {st.days} 天</div><div class="d muted">當天報酬比 0050 好才算</div></div>
        <div class="metric"><div class="k">最好的一天</div><div class={`v num ${cls(st.best!.mineDay)}`}>{fmtPct(st.best!.mineDay, 2)}</div><div class="d muted">{pretty(st.best!.date)}</div></div>
        <div class="metric"><div class="k">最差的一天</div><div class={`v num ${cls(st.worst!.mineDay)}`}>{fmtPct(st.worst!.mineDay, 2)}</div><div class="d muted">{pretty(st.worst!.date)}</div></div>
      </div>
      <table class="num" style={{ width: "100%", fontSize: "12.5px", borderCollapse: "collapse" }} data-testid="nav-table">
        <thead><tr class="muted">
          <th style={{ ...cell, textAlign: "left", fontWeight: 400 }}>日期</th><th style={{ ...cell, fontWeight: 400 }}>組合當天</th><th style={{ ...cell, fontWeight: 400 }}>0050 當天</th><th style={{ ...cell, fontWeight: 400 }}>組合累積</th><th style={{ ...cell, fontWeight: 400 }}>0050 累積</th>
        </tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.date} style={{ borderTop: "1px solid var(--line)" }}>
              <td style={{ ...cell, textAlign: "left" }}>{pretty(r.date)}</td>
              <td class={cls(r.mineDay)} style={cell}>{fmtPct(r.mineDay, 2)}</td>
              <td class={cls(r.benchDay)} style={cell}>{fmtPct(r.benchDay, 2)}</td>
              <td class={cls(r.mineCum)} style={cell}>{fmtPct(r.mineCum, 2)}</td>
              <td class={cls(r.benchCum)} style={cell}>{fmtPct(r.benchCum, 2)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {st.rows.length > 8 && <button class="chip" onClick={() => setAll(!all)} style={{ justifySelf: "start" }}>{all ? "只看最近 8 天" : `展開全部 ${st.rows.length} 天`}</button>}
      <div class="muted" style={{ fontSize: "12px", lineHeight: 1.6 }}>報酬＝（當天淨值 ÷ 起始資金）− 1，淨值是現金加持股市值，已扣手續費與證交稅。虛線 0% 就是本金，不賺不賠。橘線是「每次買賣都拿同樣金額買賣 0050」的對照；{hold ? "虛線「一直抱著」是從第一天收盤全部買進 0050 後不動，配息已加回、不含手續費，也不受存提款影響；下面表格的 0050 是「同步買賣」。" : ""}「點」是百分點，例如 −1.6% 比 −1.0% 少 0.6 點。</div>
    </div>
  );
}

/** 資金水位：一條 0~100% 的橫條，看股票佔多少、目標在哪、還能不能加碼；下面一張小表列出規劃，目前所在的那一段標出來 */
export function CashGauge({ plan, nav, marketValue, pendingNet = 0, note, pendingLabel = "已排定委託", embedded = false, fx }: { plan?: CashPlan; nav: number; marketValue: number; pendingNet?: number; note?: string; pendingLabel?: string; embedded?: boolean; fx?: { etf: { trades: AiEtf["trades"]; budget: number } & Partial<AiEtf>; price: (code: string) => number | undefined; tid: string } }) {
  const lv = cashLevel(plan, nav, marketValue);
  const fxW = fx ? waterLevel(fx.etf as AiEtf, fx.price) : undefined;
  const pct = (x: number) => `${Math.round(x * 100)}%`;
  const after = nav > 0 ? (marketValue + pendingNet) / nav : 0; // 已排定的委託成交後
  const left = lv.room - pendingNet;
  const near = Math.abs(left) < nav * 0.02; // 差不到 2% 就算到位
  const status = near ? "已到目標水位" : left > 0 ? `還可加碼約 ${fmtMoney(left)}` : `超出目標約 ${fmtMoney(-left)}，反彈時減碼`;
  const rows = [
    { k: "平常", v: `${Math.round(CASH_BASE * 10)} 成股票・${Math.round((1 - CASH_BASE) * 10)} 成現金`, t: CASH_BASE },
    ...CASH_STEPS.map((x) => ({ k: `大盤跌 ${Math.round(x.dd * 100)}%`, v: `股票最多 ${Math.round(x.target * 10)} 成`, t: x.target })),
  ];
  const ruleRows = rows.map((r) => {
    const on = Math.abs(r.t - lv.target) < 1e-9;
    return (
      <div class="row" style={{ justifyContent: "space-between", padding: "4px 8px", borderRadius: "6px", background: on ? "var(--hold-bg)" : "transparent", fontWeight: on ? 700 : 400 }}>
        <span>{on ? "▶ " : ""}{r.k}</span><span class="num">{r.v}</span>
      </div>
    );
  });
  // 11/22 使用者：我的實單的兩張「資金水位」整理成一張——嵌在成本／現金橫條下面，只留比重、目標與加碼空間，規則表收起來
  if (embedded) return (
    <div class="stack" style={{ gap: "6px", borderTop: "1px solid var(--line)", paddingTop: "10px" }} data-testid="cash-gauge">
      <div style={{ fontSize: "14px", lineHeight: 1.6 }} data-testid="cash-status">
        <span class="num">股票 <b>{pct(lv.stock)}</b>・現金 <b>{pct(lv.cash)}</b></span>｜目標股票 <b class="num">{pct(lv.target)}</b>（{lv.label}）・<b>{status}</b>
        {pendingNet !== 0 && <div class="muted" style={{ fontSize: "12px" }}>{pendingLabel} {pendingNet > 0 ? "淨買進" : "淨賣出"}約 {fmtMoney(Math.abs(pendingNet))}，成交後股票約 {pct(after)}</div>}
        {plan && <div class="muted" style={{ fontSize: "12px" }}>{prettyW(plan.date)} 判斷：加權指數距近 20 日最高收盤 <span class={cls(plan.drawdown)}>{fmtPct(plan.drawdown, 1)}</span>。</div>}
      </div>
      <details style={{ fontSize: "13px" }}>
        <summary class="muted" style={{ cursor: "pointer", listStyle: "revert", fontSize: "12.5px" }}>水位規則（平常 7 成、大盤跌深最多 9 成）</summary>
        {ruleRows}
        {plan?.reason && <div class="muted" style={{ fontSize: "12px", lineHeight: 1.6, marginTop: "4px" }}>{plan.reason}</div>}
      </details>
      <div class="muted" style={{ fontSize: "12px", lineHeight: 1.6 }}>至少留 1 成現金。{note ?? "Claude 每天收盤後自動判斷並調整。"}</div>
    </div>
  );
  return (
    <div class="card stack" style={{ marginTop: "12px" }} data-testid="cash-gauge">
      <div class="row" style={{ justifyContent: "space-between" }}>
        <b>資金水位</b>
        {fxW ? <span class="num" style={{ fontSize: "14px" }}><span class="muted">總值 </span><b style={{ fontSize: "17px" }}>{fmtMoney(nav)}</b></span> : <span class="num" style={{ fontSize: "14px" }}>股票 <b>{pct(lv.stock)}</b>・現金 <b>{pct(lv.cash)}</b></span>}
      </div>
      {fx && fxW ? <><FxWaterBar w={fxW} tid={fx.tid} target={lv.target} /><WaterEq w={fxW} tid={fx.tid} /></> : <>
      <div style={{ position: "relative", height: "22px", borderRadius: "6px", background: "var(--surface-2, var(--line))", overflow: "hidden" }}>
        {/* 跌深加碼區（7~9 成）與保留現金區（9 成以上，斜線） */}
        <div style={{ position: "absolute", left: pct(CASH_BASE), width: pct(CASH_MAX - CASH_BASE), top: 0, bottom: 0, background: "var(--hold-bg)" }} />
        <div style={{ position: "absolute", left: pct(CASH_MAX), right: 0, top: 0, bottom: 0, background: "repeating-linear-gradient(45deg, transparent 0 4px, var(--line) 4px 6px)" }} />
        {pendingNet > 0 && <div style={{ position: "absolute", left: 0, width: pct(Math.min(1, after)), top: "5px", bottom: "5px", borderRadius: "0 4px 4px 0", border: "1.5px dashed var(--accent)", boxSizing: "border-box" }} />}
        <div style={{ position: "absolute", left: 0, width: pct(Math.min(1, Math.max(0, lv.stock))), top: "5px", bottom: "5px", borderRadius: "0 4px 4px 0", background: "var(--accent)" }} />
        <div style={{ position: "absolute", left: pct(lv.target), top: 0, bottom: 0, width: "2px", marginLeft: "-1px", background: "var(--fg)" }} />
      </div>
      <div class="num muted" style={{ position: "relative", height: "14px", fontSize: "11px", marginTop: "-6px" }}>
        <span style={{ position: "absolute", left: 0 }}>0</span>
        <span style={{ position: "absolute", left: pct(CASH_BASE), transform: "translateX(-50%)" }}>7 成</span>
        <span style={{ position: "absolute", left: pct(CASH_MAX), transform: "translateX(-50%)" }}>9 成</span>
      </div>
      </>}
      <div style={{ fontSize: "14px", lineHeight: 1.6 }} data-testid="cash-status">
        目標股票 <b class="num">{pct(lv.target)}</b>（{lv.label}{fxW ? "，金色虛線" : ""}）・<b>{status}</b>
        {pendingNet !== 0 && <div class="muted" style={{ fontSize: "12px" }}>{pendingLabel} {pendingNet > 0 ? "淨買進" : "淨賣出"}約 {fmtMoney(Math.abs(pendingNet))}，成交後股票約 {pct(after)}（虛線）</div>}
        {plan && <div class="muted" style={{ fontSize: "12px" }}>{prettyW(plan.date)} 判斷：加權指數距近 20 日最高收盤 <span class={cls(plan.drawdown)}>{fmtPct(plan.drawdown, 1)}</span>。{plan.reason}</div>}
      </div>
      <div style={{ fontSize: "13px" }}>
        {ruleRows}
        <div class="muted" style={{ fontSize: "12px", lineHeight: 1.6, marginTop: "4px" }}>至少留 1 成現金（斜線區不動用）。反彈站回 20 日線後，分批降回 7 成。{note ?? "Claude 每天收盤後自動判斷並調整。"}</div>
      </div>
    </div>
  );
}

/** 免費提醒：跌破停損、被 App 評為離場（每次更新行情就重新比對，不花錢） */
function AlertCard({ alerts, onAsk, canAsk, asOf }: { alerts: EtfAlert[]; onAsk: () => void; canAsk: boolean; asOf?: string }) {
  if (!alerts.length) return null;
  // 同一檔的多個提醒合併成一行
  const codes = [...new Set(alerts.map((a) => a.code))];
  const toPro = () => document.querySelector('[data-testid="pro-review"]')?.scrollIntoView({ behavior: "smooth", block: "start" });
  return (
    <div class="card stack alert-card" data-testid="etf-alerts">
      <b>⚠ 有 {codes.length} 檔需要注意</b>
      {codes.map((code) => {
        const as = alerts.filter((a) => a.code === code);
        const stop = as.find((a) => a.kind === "stop"), exit = as.some((a) => a.kind === "exit");
        return (
          <div style={{ fontSize: "14px", lineHeight: 1.6 }}>
            <b>{as[0].name}</b> <span class="muted num" style={{ marginRight: "8px" }}>{code}</span>
            {stop && (stop.avgCost !== undefined && stop.stop! > stop.avgCost
              ? <>現價 <span class="num">{fmtPrice(stop.price!)}</span> 跌破你設的<span class="up">停利價</span> <span class="num">{fmtPrice(stop.stop!)}</span>（累計仍 <span class="num up">{fmtPct(stop.price! / stop.avgCost - 1)}</span>，可以考慮獲利了結）</>
              : <>現價 <span class="num down">{fmtPrice(stop.price!)}</span> 跌破停損價 <span class="num">{fmtPrice(stop.stop!)}</span>{stop.isDefault ? `（預設成本 −${DEFAULT_STOP * 100}%）` : ""}</>)}
            {stop && exit && "；"}
            {exit && <>App 今天評為<span class="down">「離場」</span>（動能或籌碼轉弱）</>}
          </div>
        );
      })}
      <DateHint asOf={asOf} what="提醒" />
      <div class="muted" style={{ fontSize: "12px" }}>這是 App 用收盤價自動比對的免費提醒，不代表一定要賣。可以請 Claude 檢視後再決定：</div>
      {canAsk && <button class="btn block" onClick={onAsk}>請 Claude 檢視調整（API 付費，約台幣 20～30 元）</button>}
      <button class="btn secondary block" onClick={toPro} data-testid="alert-pro">用 Claude Pro 檢視（免費，用你的訂閱）</button>
    </div>
  );
}

/** 移動停損 12%（12/3）：打開實單分頁、價格創高時，把停損價往上拉（只升不降）；沒畫面，只觸發計算 */
function TrailSync() {
  const live = useStore((s) => s.live);
  const n = useStore((s) => [s.aiEtf.trades.length, s.dualReal?.trades.length ?? 0, s.turnAcct?.trades.length ?? 0].join(","));
  const codes = [...new Set([getState().aiEtf, getState().dualReal, getState().turnAcct].flatMap((e) => (e ? positions(e.trades).filter((p) => p.shares > 0).map((p) => p.code) : [])))];
  const key = n + "|" + codes.map((c) => live[c]?.price ?? "").join(",");
  useEffect(() => { void applyTrailing(); }, [key]);
  return null;
}

/** 持股列上的停損價：點一下可以修改 */
function StopEdit({ p, stops, peak, locked }: { locked?: boolean; p: Position; stops?: Record<string, number>; peak?: number }) {
  const { stop, isDefault } = stopOf(p, stops);
  const trailing = peak !== undefined && Math.abs(trailStopPx(peak) - stop) < 0.006; // 這個停損價是移動停損拉上來的
  const [edit, setEdit] = useState(false);
  const [text, setText] = useState("");
  if (locked) return <span class="muted num">停損 {fmtPrice(stop)}</span>; // 自動買賣：停損由規則決定
  if (!edit) return <button class="linkbtn num" onClick={() => { setText(isDefault ? "" : String(stop)); setEdit(true); }} data-testid="stop-edit">停損 {fmtPrice(stop)}{trailing ? `（移動：最高 ${fmtPrice(peak!)} −${TRAIL * 100}%）` : isDefault ? "（預設）" : ""} ✎</button>;
  const save = async () => { await setEtfStop(p.code, Number(text) > 0 ? Number(text) : undefined); setEdit(false); };
  return (
    <span class="row" style={{ gap: "6px", flexWrap: "nowrap" }}>
      <input class="mini-input" inputMode="decimal" placeholder={`空白＝成本 −${DEFAULT_STOP * 100}%`} value={text} onInput={(e) => setText((e.target as HTMLInputElement).value)} data-testid="stop-input" />
      <button class="btn secondary mini" onClick={save} data-testid="stop-save">儲存</button>
    </span>
  );
}

/** 這份判斷用的是哪天的收盤資料、建議哪天下單 */
function DateHint({ asOf, latest, what = "這份建議" }: { asOf?: string; latest?: string; what?: string }) {
  if (!asOf) return null;
  return (
    <div class="date-hint" data-testid="date-hint">
      📅 {what}根據 <b>{prettyW(asOf)}</b> 收盤資料，建議 <b>{prettyW(orderDay(asOf))}</b> 盤中下單（9:00～13:30，用限價單；已跳過休市日，臨時休市順延）
      {latest && latest > asOf && <div class="warn" style={{ marginTop: "4px" }}>之後已經有 {prettyW(latest)} 的新資料，價格可能變了，下單前可以再檢視一次。</div>}
    </div>
  );
}

const fmtAt = (t: number) => new Date(t).toLocaleString("zh-TW", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });

// 去 Claude App 之前記一筆旗標；回到金雷達時，如果剪貼簿裡有 Claude 的回覆就問要不要載入，不用自己貼
const PRO_KEY = "proPending";
const PRO_LOADED = "proLoadedAt";
const PRO_TTL = 24 * 3600_000; // 按過按鈕後 24 小時內，回到 App 都會自動偵測剪貼簿
const proFlag = {
  get: () => { try { const t = Number(localStorage.getItem(PRO_KEY)); return t && Date.now() - t < PRO_TTL ? t : 0; } catch { return 0; } },
  set: () => { try { localStorage.setItem(PRO_KEY, String(Date.now())); } catch { /* 不重要 */ } },
  clear: () => { try { localStorage.removeItem(PRO_KEY); localStorage.removeItem(PRO_LOADED); } catch { /* 不重要 */ } },
  // 11/22 使用者：先一次開好 -1／-2／-3 三個對話，再一份一份複製回來時，第 1 份載入後旗標被清掉，第 2、3 份就不會自動載入。
  // 改成載入後不清旗標，只記下載入時間：按過按鈕後 24 小時內，每份新的回覆都會自動載入（同一份不會重複，靠 proSeen）
  loaded: () => { try { localStorage.setItem(PRO_LOADED, String(Date.now())); } catch { /* 不重要 */ } },
  /** 按按鈕之後還沒載入過任何回覆：才顯示「從 Claude App 回來了嗎？」提示卡 */
  waiting: () => { const t = proFlag.get(); if (!t) return false; try { return t > Number(localStorage.getItem(PRO_LOADED) || 0); } catch { return true; } },
};
// 已載入或略過的回覆（指紋）：同一份不再自動載入、不再重複問；存在手機上，重開 App 也記得
const PRO_SEEN = "proSeen";
const proSeen = {
  get: (): string[] => { try { const v = JSON.parse(localStorage.getItem(PRO_SEEN) ?? "[]"); return Array.isArray(v) ? v : []; } catch { return []; } },
  add: (text: string) => { try { localStorage.setItem(PRO_SEEN, JSON.stringify([...proSeen.get().filter((x) => x !== replySig(text)), replySig(text)].slice(-10))); } catch { /* 不重要 */ } },
};
// 剪貼簿偵測的最新狀態：顯示在「用 Claude Pro 檢視」按鈕旁邊（提示卡在頁面最上面，人通常捲在下面看不到）
let proStatusText = "";
const setProStatus = (t: string) => { proStatusText = t ? `${new Date().toLocaleTimeString("zh-TW", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false })} ${t}` : ""; window.dispatchEvent(new Event("pro-status")); };
const scrollToPro = () => setTimeout(() => (document.querySelector('[data-testid="pro-loaded"], [data-testid="pro-found"]') as HTMLElement | null)?.scrollIntoView({ behavior: "smooth", block: "start" }), 150);
let proSettled = false; // 這次回到前景是否已讀到剪貼簿內容
let proChecking = false; // 正在等焦點／讀剪貼簿：不要同時跑兩次
let proLastLoad: { sig: string; at: number; status: string } | undefined; // 最近一次載入的回覆（12/1：避免同一份回覆的後續讀取蓋掉「已自動載入」）
let proRecheck = false; // 正在讀時又回到前景：讀完再讀一次
let proLoading = false; // 回到前景會同時觸發 focus 和 visibilitychange：避免同一份回覆載入兩次

/** 從 Claude App 回來：剪貼簿有完整的 Claude 回覆就直接載入並整理（11/14 起不用再按一次）；回覆被截斷才先問；讀不到剪貼簿就請你按「貼上並載入」 */
function ProResume() {
  const [pending, setPending] = useState(() => proFlag.waiting());
  const [found, setFound] = useState<{ text: string; items: number; truncated?: boolean } | null>(null);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const load = async (text: string, items: number, truncated?: boolean, auto = false) => {
    if (proLoading) return;
    proLoading = true; setBusy(true);
    try {
      proSeen.add(text);
      await saveProReply(text);
      proFlag.loaded();
      setFound(null); setPending(false);
      setMsg(truncated
        ? "⚠ 已載入，但這段回覆不完整（複製時被截斷，或 Claude 沒寫完），只讀得到前面的部分。建議回 Claude App 按回覆下方的「複製」重新複製整段，再貼一次。"
        : `${auto ? "已自動載入" : "已載入"} Claude 的建議（${items ? `${items} 筆買賣` : "維持不變"}），往下看整理好的結果${items ? "與填成交表單" : ""}。`);
      const st = `${auto ? "已自動載入" : "已載入"} Claude 的回覆（${items ? `${items} 筆買賣` : "維持不變"}），已捲到頁面最上面的整理結果。`;
      setProStatus(st);
      proLastLoad = { sig: replySig(text), at: Date.now(), status: st };
      scrollToPro(); // 提示與整理結果在頁面最上面，按鈕在很下面：載入後自動捲上去
    } finally { proLoading = false; setBusy(false); }
  };
  const check = async () => {
    if (!proFlag.get()) { setPending(false); return; }
    setPending(proFlag.waiting());
    if (proChecking) { proRecheck = true; return; } // 11/28：上一次讀剪貼簿還沒結束時又回到前景，結束後要再讀一次（以前直接略過，回覆就漏讀）
    proChecking = true;
    try {
      setProStatus("正在讀剪貼簿…");
      const text = await readClipboard(true);
      if (text.trim()) proSettled = true; // 這次回到前景已經讀到東西：停止輪詢（Android 每讀一次剪貼簿會跳一次提示，不要一直讀）
      const r = proClipboardAction(text, proSeen.get());
      if (r.action === "load") await load(text, r.items, false, true);
      else if (r.action === "ask") { setFound({ text, items: r.items, truncated: true }); setMsg(""); setProStatus("剪貼簿裡的回覆不完整（被截斷），請看頁面最上面的提示。"); scrollToPro(); }
      else {
        const t = text.trim();
        setProStatus(!t ? "剪貼簿是空的。請在 Claude 按回覆下方的「複製」再切回來。"
          : isOwnPrompt(t) || t.slice(0, 80).includes("我要用新台幣") ? "剪貼簿裡還是金雷達的提問。請在 Claude 按「回覆」下方的「複製」（不是複製提問）再切回來。"
          // 12/1：回到前景會連續觸發好幾次讀取（visibility、focus、原生 resume），第一次載入後，後面幾次讀到同一份回覆會把「已自動載入」蓋成這句；剛載入 2 分鐘內就維持原本的載入結果
          : proSeen.get().includes(replySig(t)) ? (proLastLoad && proLastLoad.sig === replySig(t) && Date.now() - proLastLoad.at < 120_000 ? proLastLoad.status : "剪貼簿裡是已經載入過的那份回覆，沒有重複載入。")
          : `剪貼簿有 ${t.length} 個字，但不像 Claude 的建議回覆（找不到最後的 JSON 買賣清單）。可以貼到下面的輸入框手動儲存。`);
      }
    } catch (e) { setProStatus(`讀不到剪貼簿（${String((e as Error)?.message ?? e).slice(0, 60)}）。請用下面的輸入框手動貼上。`); }
    finally { proChecking = false; if (proRecheck) { proRecheck = false; void check(); } }
  };
  useEffect(() => {
    let tries = 0; // 回到前景後約 1 分鐘內，每 2 秒再讀一次剪貼簿：第 2、3 份回覆時「回到前景」通知有時漏掉，光靠事件不夠（11/19 使用者回報）
    check();
    const on = () => { tries = 0; proSettled = false; if (document.visibilityState === "visible") check(); };
    document.addEventListener("visibilitychange", on);
    window.addEventListener("focus", on);
    const offResume = onAppResume(() => { tries = 0; proSettled = false; void check(); }); // 手機 App：原生的「回到前景」通知
    const armed = () => { tries = 0; proSettled = false; };
    window.addEventListener("pro-armed", armed);
    const poll = setInterval(() => { if (document.visibilityState === "visible" && proFlag.get() && !proSettled && tries++ < 30) void check(); }, 2000);
    return () => { document.removeEventListener("visibilitychange", on); window.removeEventListener("focus", on); offResume(); clearInterval(poll); window.removeEventListener("pro-armed", armed); };
  }, []);
  const pasteAndLoad = async () => {
    try {
      const text = await readClipboard();
      const r = looksLikePlanReply(text);
      if (!r.ok) return setMsg("剪貼簿裡還沒有 Claude 的回覆。請到 Claude App 長按回覆 →「複製」，再回來按一次。");
      await load(text, r.items, r.truncated);
    } catch {
      setMsg("這支手機不讓 App 讀剪貼簿，請用下面的「貼上 Claude App 的回覆」手動貼上。");
      document.querySelector('[data-testid="pro-text"]')?.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  };
  const skip = () => { if (found) proSeen.add(found.text); setFound(null); };
  const cancel = () => { proFlag.clear(); setPending(false); setFound(null); };
  if (found) return (
    <div class="card stack" style={{ borderColor: "var(--accent)", marginBottom: "12px" }} data-testid="pro-found">
      <b>偵測到 Claude 的回覆（{found.items ? `${found.items} 筆買賣` : "維持不變"}{found.truncated ? "・不完整" : ""}）</b>
      {found.truncated && <div class="notice" style={{ fontSize: "12.5px" }} data-testid="pro-found-truncated">這段回覆被截斷了，只讀得到前面的部分。建議回 Claude App 按回覆下方的「複製」重新複製整段；也可以先載入讀得到的部分。</div>}
      <div class="muted" style={{ fontSize: "12px", lineHeight: 1.6 }}>{planReadable(parsePlan(found.text)).replace(/\*\*/g, "").replace(/\s+/g, " ").slice(0, 80)}…</div>
      <button class="btn block" onClick={() => load(found.text, found.items, found.truncated)} disabled={busy} data-testid="pro-found-load">載入並整理</button>
      <button class="linkbtn" onClick={skip}>這不是，略過</button>
    </div>
  );
  if (pending) return (
    <div class="card stack" style={{ borderColor: "var(--accent)", marginBottom: "12px" }} data-testid="pro-resume">
      <b>從 Claude App 回來了嗎？</b>
      <div class="muted" style={{ fontSize: "12px", lineHeight: 1.6 }}>在 Claude App 按回覆下方的「複製」再回來，App 會自動載入並整理。沒有自動載入的話，按下面的按鈕。</div>
      <button class="btn block" onClick={pasteAndLoad} data-testid="pro-resume-paste">貼上 Claude 的回覆並載入</button>
      {msg && <div class="muted" style={{ fontSize: "12px", lineHeight: 1.6 }}>{msg}</div>}
      <button class="linkbtn" onClick={cancel}>不用了</button>
    </div>
  );
  return msg ? <div class="notice" style={{ marginBottom: "12px" }} data-testid="pro-loaded">{msg}</div> : null;
}

/** 用 Claude App（Pro 訂閱）檢視：帶同一份數據與提問過去，回覆貼回來比較，不扣 API 額度 */
function ProReview({ disabled, review }: { disabled: boolean; review: boolean }) {
  const [copied, setCopied] = useState<"" | "ok" | "fail">("");
  const [text, setText] = useState("");
  const [err, setErr] = useState("");
  const [status, setStatus] = useState(proStatusText);
  useEffect(() => { const on = () => setStatus(proStatusText); window.addEventListener("pro-status", on); return () => window.removeEventListener("pro-status", on); }, []);
  const basePrompt = disabled ? "" : aiEtfPrompt(etfAdviceInput(), true);
  const now = new Date();
  const dayTag = `${now.getMonth() + 1}/${now.getDate()}`;
  // 每組各開一個新對話；第一行寫上「日期-編號」，Claude 通常會拿它當對話標題（App 無法強制改名）
  const promptFor = (k: number) => (basePrompt ? `${dayTag}-${k} 自組ETF檢視\n（這個對話的標題請直接用「${dayTag}-${k}」，不要改成別的。）\n\n${basePrompt}` : "");
  const PROMPT_MSG = "⚠ 這是 App 送給 Claude 的提問，不是 Claude 的回覆。按「在 Claude App 檢視調整」時剪貼簿會被換成提問，所以要先到 Claude 那邊（Claude App 或正在對話的視窗）長按「它的回覆」→ 複製，再回來貼上。";
  const onText = (v: string) => { setText(v); setErr(isOwnPrompt(v) ? PROMPT_MSG : ""); };
  const bad = isOwnPrompt(text);
  const save = async () => {
    if (text.trim().length < 20) return setErr("請把 Claude App 的整段回覆貼上來");
    if (bad) return setErr(PROMPT_MSG);
    const pp = parsePlan(text);
    if (pp.broken === "truncated") setErr("⚠ 這段回覆不完整（複製時被截斷，或 Claude 沒寫完），已先存下讀得到的部分。請回 Claude App 按回覆下方的「複製」重新複製整段，再貼一次。");
    else if (!pp.items.length && !/維持不變/.test(text) && !Object.keys(pp.holds).length) setErr("回覆最後沒有找到 JSON 買賣清單，仍會存下文字；可以請 Claude 補上 JSON 區塊再貼一次");
    else setErr("");
    await saveProReply(text);
    setText("");
  };
  return (
    <div class="card stack" data-testid="pro-review">
      <b>用 Claude Pro 檢視（免費，用你的訂閱）</b>
      <ol class="steps muted" style={{ fontSize: "12.5px", lineHeight: 1.7, margin: 0, paddingLeft: "18px" }} data-testid="pro-steps">
        <li>按下面「-1／-2／-3」其中一個，會把提問直接送進 Claude App 的新對話（第一行寫日期-編號當標題）。要比對 3 份就依序各按一次。</li>
        <li>在 Claude App <b>按送出</b>，等它回答完（沒帶入提問時，在輸入框長按「貼上」再送出）。</li>
        <li>按回覆<b>下方的「複製」圖示</b>（複製整段回覆；不用全選整個對話）。</li>
        <li>每份回覆複製後切回這個 App，會<b>自動載入並整理</b>（3 份會自動比對），畫面會自動捲到最上面的整理結果（不用再按、不用貼）。按鈕下方的「自動偵測」會寫出這次讀到什麼；沒有自動載入時再用下面的輸入框手動貼上。</li>
      </ol>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: "6px" }}>
        {[1, 2, 3].map((k) => (
          <a class="btn secondary block" key={k} aria-disabled={disabled} href={basePrompt ? claudeAppUrl(promptFor(k)) : undefined} target="_blank" rel="noreferrer"
            onClick={(e) => { if (basePrompt) { proFlag.set(); window.dispatchEvent(new Event("pro-armed")); setProStatus(`已開第 ${k} 組新對話（${dayTag}-${k}），等你從 Claude 複製回覆後切回來。`); copyText(promptFor(k), (ok) => setCopied(ok ? "ok" : "fail")); sendToClaude(e, promptFor(k), claudeAppUrl(promptFor(k))); } }} data-testid={k === 1 ? "pro-open" : `pro-open-${k}`}>
            {review ? "檢視調整" : "建議建倉"} {dayTag}-{k}
          </a>
        ))}
      </div>
      {copied === "ok" && <div class="muted" style={{ fontSize: "12px" }} data-testid="pro-copied">已把提問送進 Claude App，按送出即可（也已複製；沒帶入就在輸入框長按「貼上」）。</div>}
      {copied === "fail" && <div class="muted" style={{ fontSize: "12px" }}>沒辦法自動複製提問，請再按一次。</div>}
      {status && <div class="notice" style={{ fontSize: "12.5px" }} data-testid="pro-status">自動偵測：{status}</div>}
      <label class="field">偵測不到時，手動貼上 Claude 的回覆
        <textarea rows={4} value={text} onInput={(e) => onText((e.target as HTMLTextAreaElement).value)} placeholder="在 Claude App 長按回覆 →「複製」，再貼到這裡" data-testid="pro-text" />
      </label>
      {err && <div class="error" data-testid="pro-err">{err}</div>}
      {text && <button class="linkbtn" style={{ alignSelf: "flex-start" }} onClick={() => onText("")} data-testid="pro-clear">清除重貼</button>}
      <button class="btn secondary block" disabled={!text.trim() || bad} onClick={save} data-testid="pro-save">儲存並整理（有付費版時一併比較）</button>
    </div>
  );
}

/** 候選股表：依產業分組，5 個窄欄位（股票、收盤、分數、月、外資張） */
export function CandidateTable({ candidates }: { candidates: Scored[] }) {
  const groups = groupBySector(candidates), held = heldBrokers(useStore((s) => s.holdings));
  const lots = (x: number | undefined) => (x === undefined ? "—" : `${x >= 0 ? "+" : ""}${Math.round(x / 1000).toLocaleString("en-US")}`);
  return (
    <table class="cand">
      <thead><tr><th>股票</th><th>收盤</th><th>分數</th><th>月</th><th>外資張</th></tr></thead>
      <tbody>
        {groups.map((g) => (
          <>
            <tr class="grp"><td colSpan={5}>{g.sector}</td></tr>
            {g.items.map((s) => (<>
              <tr>
                <td><span class="muted num">{s.code}</span> {s.name}{s.rating === "觀望" && <span class="cand-watch" data-testid="cand-watch">觀望</span>}</td>
                <td class="num">{fmtPrice(s.close)}</td>
                <td class="num">{s.score}</td>
                <td class={`num ${cls(s.ret1m)}`}>{fmtPct(s.ret1m, 1)}</td>
                <td class={`num ${cls(s.foreign5)}`}>{lots(s.foreign5)}</td>
              </tr>
              <tr class="cand-sub"><td colSpan={5}><div class="cand-flags" data-testid="cand-flags"><DisposalTag code={s.code} est />{held.has(s.code) && <span class="cand-held" data-testid="cand-held">已持有（{held.get(s.code)}）</span>}{s.rating === "觀望" && !!s.blocked?.length && <span class="cand-why" data-testid="cand-why">{s.blocked.join("、")}</span>}</div><div class="cand-theme" data-testid="cand-theme"><ThemeTags code={s.code} /><StockHeat code={s.code} /></div></td></tr>
            </>))}
          </>
        ))}
      </tbody>
    </table>
  );
}

/** 處置／注意資料比行情舊、或沒下載到：要講明，不要讓人以為沒有標籤就是沒有處置 */
export function DisposalStale() {
  const dw = useStore((s) => s.disposalWatch?.data);
  const asOf = useStore((s) => s.tw.asOf);
  useEffect(() => { void refreshDisposalWatch(); }, []);
  const text = disposalStale(dw, asOf);
  return text ? <div class="muted" style={{ fontSize: "12px", color: "var(--warn, #b45309)" }} data-testid="cand-dw-stale">{text}</div> : null;
}

/** 候選股一覽：純給你看，不扣任何持股 */
function CandidateCard() {
  const input = candidateList();
  const [open, setOpen] = useState(true);
  if (!input.candidates.length) return null;
  return (
    <div class="card stack" data-testid="candidates">
      <div class="row" style={{ justifyContent: "space-between" }}>
        <b>候選股一覽（{input.candidates.length} 檔）</b>
        <button class="linkbtn" onClick={() => setOpen(!open)}>{open ? "收起" : "展開"}</button>
      </div>
      {open && (
        <>
          <div class="muted" style={{ fontSize: "12px", lineHeight: 1.6 }}>App 評為「買入」的高分股，依產業分組、每產業最多 3 檔，和 LINE 晨報同一份名單；「持股」頁真的有的會標「已持有」；金融、電信、食品、瓦斯、超商、保全這類不太會動的防禦股平常不列；「買入」不足 6 檔時，用分數高的「觀望」股補到 6 檔，會標出來，觀望不是買入建議；連觀望都不夠時才補最強的防禦股，最多 3 檔；{input.minValue ? `只留當日成交金額 ≥ ${(input.minValue / 1e8).toFixed(1)} 億的大型股（全市場前一半）；` : ""}股名下面的題材與熱度只做顯示，不影響篩選與分數（試驗 64、65 前瞻驗證中）；請 Claude 建議時會再扣掉這本帳已經有的股票。</div>
          <DisposalStale />
          <CandidateTable candidates={input.candidates} />
        </>
      )}
    </div>
  );
}

/** 兩份建議逐檔並排 */
function CompareCard({ api, pro, fillFrom, apiAt, proAt }: { api: PlanItem[]; pro: PlanItem[]; fillFrom: "api" | "pro"; apiAt: number; proAt: number }) {
  const rows = comparePlans(api, pro);
  const same = rows.filter((r) => r.same).length;
  const cell = (x?: PlanItem) => x ? <span class={x.side === "buy" ? "up" : "down"}>{x.side === "buy" ? "買" : "賣"} {x.shares.toLocaleString()} 股</span> : <span class="muted">—</span>;
  const name = (c: string) => getState().prices[c]?.name ?? c;
  return (
    <div class="card stack" data-testid="plan-compare">
      <b>付費 API vs Claude Pro：{rows.length} 檔中 {same} 檔一致、{rows.length - same} 檔不同</b>
      <div class="muted" style={{ fontSize: "12px" }}>付費版 {fmtAt(apiAt)}・Pro 版 {fmtAt(proAt)}{Math.abs(apiAt - proAt) > 6 * 3600_000 ? "（兩份時間差很多，持股可能已經變了，比較時要注意）" : ""}</div>
      <div class="scroll-x"><table class="cmp">
        <thead><tr><th>股票</th><th>付費 API</th><th>Claude Pro</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr class={r.same ? "" : "diff"}>
              <td>{name(r.code)} <span class="muted num">{r.code}</span></td>
              <td class="num">{cell(r.api)}</td>
              <td class="num">{cell(r.pro)}</td>
            </tr>
          ))}
        </tbody>
      </table></div>
      <div class="muted" style={{ fontSize: "12px" }}>底色標示的是兩邊不同的。「—」表示那一份沒有建議這檔。下面可以切換看兩份報告的理由。</div>
      <div class="seg" role="group">
        <button aria-pressed={fillFrom === "api"} onClick={() => setEtfFillFrom("api")}>照付費版下單</button>
        <button aria-pressed={fillFrom === "pro"} onClick={() => setEtfFillFrom("pro")} data-testid="fill-pro">照 Pro 版下單</button>
      </div>
    </div>
  );
}

function SwapBlockedNotice({ blocked, name }: { blocked: SwapBlock[]; name: (c: string) => string }) {
  if (!blocked.length) return null;
  return (
    <div class="notice" style={{ fontSize: "12.5px", lineHeight: 1.7 }} data-testid="swap-blocked">
      {blocked.map((b) => <div key={b.sell}>⛔ 換股門檻未達（差 {b.diff} 分，需 ≥{SWAP_GATE}）：{name(b.sell)} 續留、{name(b.buy)} 不買</div>)}
    </div>
  );
}

/** 多份 Claude App 回覆的比對表（11/12 使用者：問了 2 次看不出結論）：每檔一列、每份回覆一欄，最後一欄是結論 */
interface ReplyInfo { label: string; at: number; p: ReturnType<typeof parsePlan> }
/** 12/8：依波動調整的建議部位（研究對話回測通過：每檔比重 = 9% × 池中位數波動 ÷ 該股 20 日波動，限制 5%～13%）。只是參考，資料超過 5 天沒更新就不顯示 */
export function sizingHint(sz: { asOf: string; weights: Record<string, number> } | undefined, code: string, nav: number, price: number | undefined, today = taipeiToday()): { pct: number; shares: number } | undefined {
  const w = sz?.weights?.[code];
  if (!sz || w === undefined || !(w > 0) || !(nav > 0) || !(price && price > 0)) return undefined;
  const age = (Date.parse(`${today.slice(0, 4)}-${today.slice(4, 6)}-${today.slice(6, 8)}`) - Date.parse(`${sz.asOf.slice(0, 4)}-${sz.asOf.slice(4, 6)}-${sz.asOf.slice(6, 8)}`)) / 86_400_000;
  if (!(age <= 5)) return undefined;
  return { pct: w, shares: Math.floor((nav * w) / price) };
}
function ConsensusCard({ replies, agreed, held, nav, blocked = [], heldVal = {} }: { replies: ReplyInfo[]; agreed: ReturnType<typeof agreePlans>; held: Set<string>; nav: number; blocked?: SwapBlock[]; heldVal?: Record<string, number> }) {
  const sizing = useStore((s) => s.sizing?.data);
  const mv = useStore((s) => s.modelViews?.data);
  useEffect(() => { void refreshSizing(); void refreshModelViews(); }, []);
  const name = (c: string) => getState().prices[c]?.name ?? c;
  const key = (x: { side: string; code: string }) => `${x.side}:${x.code}`;
  const verdict = new Map<string, "go" | "once" | "low">();
  agreed.go.forEach((x) => verdict.set(key(x), "go"));
  agreed.once.forEach((x) => verdict.set(key(x), "once"));
  agreed.low.forEach((x) => verdict.set(key(x), "low"));
  const rows = [...verdict.keys()].map((k) => { const [side, code] = k.split(":"); return { k, side, code, v: verdict.get(k)! }; })
    .sort((a, b) => ({ go: 0, once: 1, low: 2 })[a.v] - ({ go: 0, once: 1, low: 2 })[b.v] || (a.side === b.side ? 0 : a.side === "sell" ? -1 : 1));
  const cell = (r: ReplyInfo, side: string, code: string) => {
    const t = r.p.items.find((x) => x.side === side && x.code === code);
    if (t) return <span class={t.side === "buy" ? "up" : "down"}>{t.side === "buy" ? "買" : "賣"} {t.shares.toLocaleString()} 股{t.conf ? <span class="muted" style={{ display: "block", fontSize: "11.5px" }}>信心{t.conf}</span> : null}</span>;
    const other = r.p.items.find((x) => x.code === code);
    if (other) return <span class={other.side === "buy" ? "up" : "down"}>{other.side === "buy" ? "反而買" : "反而賣"}</span>;
    if (r.p.holds[code] || held.has(code)) return <span class="muted">不動</span>;
    return <span class="muted">沒提到</span>;
  };
  const hm = (t: number) => new Date(t).toLocaleTimeString("zh-TW", { hour: "2-digit", minute: "2-digit", hour12: false });
  // 每一檔最後一行直接寫結果（使用者 11/14 要求）：要不要下單、買賣幾股、為什麼
  const result = (r: { side: string; code: string; v: "go" | "once" | "low" }) => {
    const act = r.side === "buy" ? "買進" : "賣出";
    const same = replies.map((rp, i) => (rp.p.items.some((x) => x.side === r.side && x.code === r.code) ? i + 1 : 0)).filter(Boolean);
    const opp = replies.map((rp, i) => (rp.p.items.some((x) => x.side !== r.side && x.code === r.code) ? i + 1 : 0)).filter(Boolean);
    const who = (list: number[]) => (list.length === replies.length ? `${list.length} 份都` : `第 ${list.join("、")} 份`);
    if (r.v === "go") {
      const it = agreed.go.find((x) => x.side === r.side && x.code === r.code);
      return { ok: true, head: `✅ 結果：列入下單，${act} ${it ? it.shares.toLocaleString() : ""} 股`, why: `${who(same)}建議${act}${same.length > 1 ? "，股數取最少的那份" : ""}${it?.conf ? `，信心${it.conf}` : ""}。` };
    }
    if (r.v === "low") return { ok: false, head: `⚠ 結果：不下單（信心低，先不做）`, why: `${who(same)}建議${act}，但信心是「低」。` };
    return { ok: false, head: `⏳ 結果：不下單（只出現 1 次）`, why: opp.length ? `意見相反：${who(same)}建議${act}，${who(opp)}建議${r.side === "buy" ? "賣出" : "買進"}。` : replies.length < 2 ? `只有 1 份回覆，再問一次、兩份都出現才下單。` : `只有${who(same)}建議${act}，其他沒有這個建議。` };
  };
  const n = { go: agreed.go.length, once: agreed.once.length, low: agreed.low.length };
  // 12/17 綜合評比（只改顯示，不改下單清單）：每檔要買的候選，依模型票數、Claude 同意份數、價量名次、建議部位差距排出首選
  const cands: CompositeCand[] = rows.filter((r) => r.side === "buy").map((r) => {
    const vo = voteOf(mv, r.code), mvv = modelViewOf(mv, r.code) as { rank?: number } | undefined;
    const sz = sizing?.weights?.[r.code] !== undefined && sizingHint(sizing, r.code, nav || 1, 1) ? sizing.weights[r.code] : undefined;
    return { code: r.code, name: name(r.code), votes: vo?.shown, unrated: voteClass(mv, r.code) === "none", agree: replies.filter((rp) => rp.p.items.some((x) => x.side === "buy" && x.code === r.code)).length, of: replies.length, rank: mvv?.rank, sizePct: sz, heldPct: nav > 0 ? (heldVal[r.code] ?? 0) / nav : 0 };
  });
  const comp = cands.length ? compositePick(cands) : undefined;
  const compPrefix = comp ? compositeLine(comp, taipeiToday()) : undefined;
  return (
    <div class="card stack" data-testid="consensus">
      <b style={{ fontSize: "16px" }}>Claude 回覆比對（{replies.length} 份）</b>
      <div style={{ fontSize: "14px", lineHeight: 1.7 }} data-testid="consensus-summary">
        {replies.length < 2
          ? <>目前只有 1 份回覆，所有買賣都先不執行。<b>再問 1 次</b>（按「在 Claude App 檢視調整」，把新回覆貼回來），兩份都出現的才會列入下單。</>
          : !n.go && !n.once && !n.low ? <>結論：{replies.length} 份都建議維持不變，今天不用買賣。</>
          : <>結論：{n.go ? <b class="up">{n.go} 筆重複出現 → 列入下單</b> : <b>沒有重複出現的買賣 → 今天不下單</b>}{n.once ? `；${n.once} 筆只出現 1 次 → 先不做` : ""}{n.low ? `；${n.low} 筆信心低 → 先不做` : ""}。</>}
      </div>
      {rows.length > 0 && <div class="stack" style={{ gap: "8px" }} data-testid="consensus-list">
        {/* 手機上三份回覆並排的表格太擠、結論欄會被切掉（使用者 11/14 回報）：改成一檔一張小卡，上排股票＋結論，下排每份回覆各一格 */}
        <div class="muted" style={{ fontSize: "12px", lineHeight: 1.6 }} data-testid="consensus-times">
          {new Date(replies[0].at).toLocaleDateString("zh-TW", { month: "numeric", day: "numeric" })} 載入：{replies.map((r) => `${r.label} ${hm(r.at)}`).join("・")}
        </div>
        {rows.map((r) => (
          <div data-testid="consensus-row" style={{ padding: "10px 12px", borderRadius: "10px", border: "1px solid var(--line)", background: r.v === "go" ? "transparent" : "var(--hold-bg)" }}>
            <div class="row" style={{ justifyContent: "space-between", alignItems: "baseline", gap: "8px", flexWrap: "wrap" }}>
              <b style={{ fontSize: "15px" }}><span class={r.side === "buy" ? "up" : "down"} style={{ fontSize: "13px", marginRight: "6px" }}>{r.side === "buy" ? "買進" : "賣出"}</span>{name(r.code)} <span class="muted num" style={{ fontWeight: 400, fontSize: "13px" }}>{r.code}</span><ModelTag code={r.code} /></b>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: `repeat(${replies.length}, minmax(0, 1fr))`, gap: "6px", marginTop: "8px" }}>
              {replies.map((rp) => (
                <div style={{ minWidth: 0 }}>
                  <div class="muted" style={{ fontSize: "11px" }}>{rp.label}</div>
                  <div class="num" style={{ fontSize: "13.5px", lineHeight: 1.4, overflowWrap: "anywhere" }}>{cell(rp, r.side, r.code)}</div>
                </div>
              ))}
            </div>
            {(() => { const x = result(r); return (
              <div style={{ marginTop: "8px", paddingTop: "8px", borderTop: "1px dashed var(--line)", lineHeight: 1.5 }} data-testid="consensus-result">
                <b class={x.ok ? "up" : ""} style={{ fontSize: "14.5px" }}>{x.head}</b>
                <div class="muted" style={{ fontSize: "12px" }}>{x.why}</div>
                {x.ok && r.side === "buy" && (() => { const cd = cands.find((c) => c.code === r.code); return cd && !passesGate(cd) ? <div style={{ fontSize: "12px", color: "var(--warn, #b26a00)" }} data-testid="consensus-downgrade">綜合評比降為觀察：{cd.votes === undefined ? (cd.unrated ? "模型未評" : "沒有模型資料") : "模型 0 票"}（只供參考，下單清單不變）</div> : null; })()}
                {r.side === "buy" && (() => { const h = sizingHint(sizing, r.code, nav, etfPrice(r.code)); return h ? <div class="num" style={{ fontSize: "12px", marginTop: "2px" }} data-testid="consensus-sizing">建議部位 <b>{(h.pct * 100).toFixed(1)}%</b>（約 {h.shares.toLocaleString()} 股）<span class="muted">・依波動調整，只供參考</span><div class="muted" style={{ fontSize: "11px" }}>參考用：此比重在 TURN+ 回測通過，實單規則回測未通過</div></div> : null; })()}
              </div>
            ); })()}
          </div>
        ))}
      </div>}
      {agreed.go.some((x) => x.side === "buy") && <ModelAnalysisButton codes={[...new Set(agreed.go.filter((x) => x.side === "buy").map((x) => x.code))]} name={name} kind="我的實單・待買進" label="待買進分析" tid="model-analysis-real-buy" paste prefix={compPrefix} />}
      <SwapBlockedNotice blocked={blocked} name={name} />
      <ReplyDetails replies={replies} held={held} name={name} />
      {comp && (
        <div class="notice" style={{ lineHeight: 1.6 }} data-testid="composite">
          <b style={{ fontSize: "15px" }} data-testid="composite-pick">{comp.pick ? <>🏅 綜合首選：{comp.pick.name} <span class="muted num" style={{ fontWeight: 400, fontSize: "13px" }}>{comp.pick.code}</span></> : "今日無綜合首選（候選皆未獲模型支持）"}</b>
          {comp.pick && <div class="num" style={{ fontSize: "13px" }} data-testid="composite-why">{comp.pick.why}</div>}
          {comp.others.length > 0 && <div style={{ fontSize: "12.5px", marginTop: "4px" }} data-testid="composite-others">{comp.others.map((o) => <div>・{o.name}：{o.why}</div>)}</div>}
          <div class="muted" style={{ fontSize: "11.5px", marginTop: "4px" }} data-testid="composite-note">綜合評比為新規則、尚未回測，只供參考，不是買賣訊號；每週六檢視時追蹤成效。排序：模型票數（扣高波動後）→ Claude 幾份建議買 → 價量名次 → 建議部位與目前持股的差距；模型 0 票或未評的不選。上面的下單清單不受影響。</div>
        </div>
      )}
      <div class="muted" style={{ fontSize: "12px", lineHeight: 1.6 }}>同一檔、同方向（都買或都賣）在 2 份以上出現才算一致；股數取最少的那份，信心取最低的。「不動」＝那份回覆建議續抱，「沒提到」＝那份沒有這檔。最多比對同一天最近 3 份。</div>
    </div>
  );
}

/**
 * 回覆比對的「重點表」（使用者 11/14：每檔各份怎麼說太多又重複 → 整理成一張表說重點）：
 * 每一檔一列：動作（各份一致就只寫一個，不一致才分開列）、停損價、重點（取最新一份的理由與條件）。原文縮成最下面一個收合項。
 */
function ReplyDetails({ replies, held, name }: { replies: ReplyInfo[]; held: Set<string>; name: (c: string) => string }) {
  if (!replies.length) return null;
  const codes = [...new Set([...held, ...replies.flatMap((r) => [...Object.keys(r.p.holds), ...r.p.items.map((x) => x.code), ...Object.keys(r.p.stops)])])];
  const rows = codes.map((code) => {
    const acts = replies.map((r) => {
      const t = r.p.items.find((x) => x.code === code);
      return t ? `${t.side === "buy" ? "買進" : "賣出"}` : r.p.holds[code] || held.has(code) ? "續抱" : "沒提到";
    });
    const uniq = [...new Set(acts)];
    const act = uniq.length === 1 ? uniq[0] : acts.map((a, i) => `${i + 1}:${a}`).join(" ");
    // 重點：從最新一份往回找第一份有寫理由或條件的
    let why = "", cond: string[] = [], stop: number | undefined;
    for (let k = replies.length - 1; k >= 0; k--) {
      const r = replies[k], h = r.p.holds[code], t = r.p.items.find((x) => x.code === code);
      if (!why) why = t?.reason || h?.why || "";
      if (!cond.length) cond = h?.cond ?? [];
      if (stop === undefined) stop = r.p.stops[code];
    }
    return { code, act, diff: uniq.length > 1, why, cond, stop, trade: acts.some((a) => a === "買進" || a === "賣出") };
  });
  // 11/22 使用者：只列有買賣的；續抱／不動的不用逐檔列（畫面太長），收成一行
  const quiet = rows.filter((r) => !r.trade);
  return (
    <div class="stack" style={{ gap: "8px" }} data-testid="reply-details">
      {rows.some((r) => r.trade) && (
        <div class="scroll-x" data-testid="reply-table">
          <table class="cmp" style={{ fontSize: "12.5px" }}>
            <thead><tr><th style={{ whiteSpace: "nowrap" }}>股票</th><th style={{ whiteSpace: "nowrap" }}>建議</th><th style={{ whiteSpace: "nowrap" }}>停損</th><th>重點</th></tr></thead>
            <tbody>
              {rows.filter((r) => r.trade).map((r) => (
                <tr class={r.diff ? "diff" : ""} data-testid="reply-row">
                  <td style={{ whiteSpace: "nowrap" }}><b>{name(r.code)}</b><div class="muted num" style={{ fontSize: "11px" }}>{r.code}</div></td>
                  <td style={{ whiteSpace: "nowrap" }}><span class={/買進/.test(r.act) ? "up" : /賣出/.test(r.act) ? "down" : ""}>{r.act}</span></td>
                  <td class="num" style={{ whiteSpace: "nowrap" }}>{r.stop ?? "—"}</td>
                  <td style={{ whiteSpace: "normal", lineHeight: 1.5 }}>{r.why || <span class="muted">—</span>}{r.cond.length > 0 && <div class="muted" style={{ fontSize: "11.5px" }}>{r.cond.slice(0, 2).join("；")}</div>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {quiet.length > 0 && <div class="muted" style={{ fontSize: "12.5px", lineHeight: 1.6 }} data-testid="reply-quiet">續抱／不動 {quiet.length} 檔（不用動作）：{quiet.map((r) => name(r.code)).join("、")}</div>}
      <details data-testid="reply-full" style={{ border: "1px solid var(--line)", borderRadius: "10px", padding: "8px 12px" }}>
        <summary style={{ cursor: "pointer", listStyle: "revert", fontSize: "13px" }}>看 {replies.length} 份回覆原文</summary>
        <div class="stack" style={{ gap: "10px", marginTop: "8px" }}>
          {replies.map((r) => (
            <div>
              <b style={{ fontSize: "13px" }}>{r.label}</b> <span class="muted" style={{ fontSize: "12px" }}>{fmtAt(r.at)}</span>
              <div style={{ fontSize: "13px" }}><Markdown text={planReadable(r.p, name)} /></div>
            </div>
          ))}
        </div>
      </details>
    </div>
  );
}

/**
 * 雙引擎實單（11/15 使用者）：用真的錢照「雙引擎」觀察組合下單。App 依觀察組合最近一次判斷的目標權重，
 * 用這個帳戶自己的淨值算出要買賣哪些、幾股；成交後記進來，和「我的實單」分開記帳，各自和 0050 比。
 */
// 資金水位（使用者 11/15）：一條橫條看股票成本、賺賠、現金；可以改成實際現金、增加投入資金，「要下的單」跟著目前總值重算
/** 數字滾動：值改變時用 0.9 秒滾到新值（第一次顯示不動畫；系統設定「減少動畫」時直接換） */
function Roll({ value, fmt, still = false }: { value: number; fmt: (x: number) => string; still?: boolean }) {
  const [v, setV] = useState(value);
  const from = useRef(value);
  useEffect(() => {
    const reduced = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (still || reduced || !Number.isFinite(value) || !Number.isFinite(from.current)) { from.current = value; setV(value); return; }
    const f = from.current, t0 = performance.now();
    let raf = 0;
    const step = (t: number) => { const p = Math.min(1, (t - t0) / 900), x = f + (value - f) * (1 - Math.pow(1 - p, 3)); from.current = x; setV(x); if (p < 1) raf = requestAnimationFrame(step); };
    raf = requestAnimationFrame(step);
    // 畫面暫停（切到背景、螢幕關閉）時 requestAnimationFrame 不會跑：1 秒後一定顯示正確的數字，不會停在半途
    const done = setTimeout(() => { cancelAnimationFrame(raf); from.current = value; setV(value); }, 1000);
    return () => { cancelAnimationFrame(raf); clearTimeout(done); };
  }, [value]);
  return <>{fmt(still ? value : v)}</>;
}
const WATER = { cost: "#2f4b6e", cash: "#c9d8ea", tick: "#12263a", gain: "#d7263d", loss: "#00e676" };

/** 有特效的資金水位橫條（11/15 雙引擎實單起用；11/24 使用者：全部的水位表都換成這一種）：
 *  深藍流光＝股票成本、紅光暈＝賺、綠光暈＝賠、淺藍白光＝現金；黑細線＝成本線；金色虛線＝目標股票比重（有給才畫） */
function FxWaterBar({ w, tid, coin = 0, target }: { w: WaterLevel; tid: string; coin?: number; target?: number }) {
  const [grown, setGrown] = useState(false); // 第一次顯示時橫條從 0 長出來
  useEffect(() => { const id = requestAnimationFrame(() => requestAnimationFrame(() => setGrown(true))); return () => cancelAnimationFrame(id); }, []);
  return (
    <div class="wb" data-testid={`${tid}-bar`}>
        <div class="wb-track">
          <div class="wb-seg wb-cost" style={{ left: 0, width: `${grown ? w.bar.stock : 0}%` }} />
          <div class="wb-seg" style={{ left: `${w.bar.stock}%`, width: `${grown ? w.bar.gain : 0}%`, background: WATER.gain }} />
          <div class="wb-seg" style={{ left: `${w.bar.stock}%`, width: `${grown ? w.bar.loss : 0}%`, background: WATER.loss }} />
          <div class="wb-seg wb-cash" style={{ left: `${w.bar.stock + w.bar.gain + w.bar.loss}%`, width: `${grown ? w.bar.cash : 0}%` }} />
        </div>
        {(w.bar.gain > 0 || w.bar.loss > 0) && <div class={`wb-halo ${w.bar.gain > 0 ? "g" : "l"}`} style={{ left: `${w.bar.stock}%`, width: `${Math.max(w.bar.gain, w.bar.loss)}%` }} />}
        {w.reserve > 0 && w.bar.reserve > 0 && <div class="wb-keep" style={{ left: `${100 - w.bar.reserve}%`, width: `${w.bar.reserve}%` }} data-testid={`${tid}-keep-mark`} />}
        {w.cost > 0 && <div class="wb-tick" style={{ left: `calc(${w.bar.tick}% - 1px)` }} />}
        {target !== undefined && Number.isFinite(target) && <div class="wb-target" style={{ left: `calc(${Math.min(100, Math.max(0, target * 100))}% - 1px)` }} data-testid={`${tid}-target`} />}
        {coin > 0 && <span key={coin} class="wb-coin" style={{ left: "85%" }}>＋💰</span>}
      </div>
  );
}

/** 靜態資金水位橫條（12/1 晚雙引擎實單新版用）：和 FxWaterBar 同樣的顏色與比例，但沒有流光、光暈、長出來的動畫 */
function LiteBar({ w, tid }: { w: WaterLevel; tid: string }) {
  const part = (left: number, width: number, background: string) => (width > 0 ? <div style={{ position: "absolute", top: 0, bottom: 0, left: `${left}%`, width: `${width}%`, background }} /> : null);
  return (
    <div class="wb" data-testid={`${tid}-bar`}>
      <div class="wb-track">
        {part(0, w.bar.stock, WATER.cost)}{part(w.bar.stock, w.bar.gain, WATER.gain)}{part(w.bar.stock, w.bar.loss, WATER.loss)}{part(w.bar.stock + w.bar.gain + w.bar.loss, w.bar.cash, WATER.cash)}
      </div>
    </div>
  );
}

/** 資金水位的加法算式（11/30 使用者選 B 方案，全部水位表套用）：股票成本＋損益＋現金＝目前總值，色塊對應橫條顏色 */
function WaterEq({ w, tid, still = false }: { w: WaterLevel; tid: string; still?: boolean }) {
  const sw = (background: string) => <i style={{ width: "9px", height: "9px", borderRadius: "2px", display: "inline-block", background, marginRight: "3px", verticalAlign: "0" }} />;
  const signedU = (x: number) => (x > 0 ? `+${moneyU(x)}` : moneyU(x));
  const nav = w.marketValue + w.cash, stock = nav > 0 ? w.marketValue / nav : 0;
  const pct = (x: number) => `${Math.round(x * 100)}%`;
  // 11/30 使用者：最多兩行（原本手機上折成三行）。第一行三項不折行，字級隨螢幕寬度縮；標籤縮成「成本」
  const ln = { whiteSpace: "nowrap", fontSize: "min(14px, 3.1vw)" } as const;
  const plus = <span class="muted">{" ＋ "}</span>;
  return (
    <div style={{ lineHeight: 1.8 }} data-testid={`${tid}-eq`}>
      <div style={ln}>{sw(WATER.cost)}成本 <b class="num"><Roll still={still} value={w.cost} fmt={moneyU} /></b>{plus}{sw(w.unrealized < 0 ? WATER.loss : WATER.gain)}損益 <b class={`num ${cls(w.unrealized)}`}><Roll still={still} value={w.unrealized} fmt={signedU} /></b>{plus}{sw(WATER.cash)}現金 <b class="num" data-testid={`${tid}-cash`} data-v={Math.round(w.cash)}><Roll still={still} value={w.cash} fmt={moneyU} /></b></div>
      <div style={ln}>＝ 目前總值 <b class="num" data-testid={`${tid}-nav`}><Roll still={still} value={nav} fmt={moneyU} /></b><span class="muted">（股票 {pct(stock)}・現金 {pct(1 - stock)}）</span></div>
    </div>
  );
}

function DualWater({ etf, v, price, tid = "dualreal", onFlow = addDualFlow, onReserve = setDualReserve, showMetrics = true, lite = false, children }: { etf: AiEtf; v: Valuation; price: (code: string) => number | undefined; tid?: string; onFlow?: (delta: number) => Promise<void>; onReserve?: (n: number) => Promise<void>; showMetrics?: boolean; lite?: boolean; children?: any }) {
  const w = waterLevel(etf, price);
  const [edit, setEdit] = useState<"" | "add" | "cash" | "keep">("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [coin, setCoin] = useState(0);
  const num = Number(text.replace(/[,\s]/g, ""));
  const delta = edit === "add" ? num : edit === "keep" ? 0 : num - w.cash; // 改現金：和帳上現金的差額記成存入／提領
  const ok = text.trim() !== "" && Number.isFinite(num) && (edit === "keep" ? num >= 0 && Math.round(num) !== Math.round(w.reserve) : edit === "add" ? num !== 0 && w.cash + num >= 0 && w.invested + num > 0 : num >= 0 && Math.round(delta) !== 0 && w.invested + delta > 0);
  const open = (m: "add" | "cash" | "keep") => { setEdit(edit === m ? "" : m); setText(""); };
  const apply = async () => { if (!ok || busy) return; setBusy(true); try { if (edit === "keep") await onReserve(num); else { await onFlow(delta); if (edit === "add" && delta > 0) setCoin((c) => c + 1); } setEdit(""); setText(""); } finally { setBusy(false); } };
  const seg = (left: number, width: number, background: string) => width > 0 ? <div style={{ position: "absolute", top: 0, bottom: 0, left: `${left}%`, width: `${width}%`, background }} /> : null;
  const link = { color: WATER.cost, fontWeight: 700, background: "none", border: 0, padding: "2px 0", font: "inherit", fontSize: "13px" } as const;
  const sw = (background: string) => <i style={{ width: "11px", height: "11px", borderRadius: "3px", display: "inline-block", background }} />;
  const lg = { display: "inline-flex", alignItems: "center", gap: "4px", marginRight: "10px" } as const;
  const total = w.nav - w.invested;
  return (
    <div class="card stack" style={{ marginTop: "12px" }} data-testid={`${tid}-water`}>
      <div class="row" style={{ justifyContent: "space-between", alignItems: "baseline" }}>
        <b>資金水位</b>
        <span style={{ fontSize: "13px" }}><span class="muted">總值 </span><b class="num" style={{ fontSize: "17px" }}><Roll still={lite} value={w.marketValue + w.cash} fmt={moneyU} /></b><span class="muted">・投入 </span><b class="num" data-testid={`${tid}-invested`} data-v={Math.round(w.invested)}><Roll still={lite} value={w.invested} fmt={moneyU} /></b></span>
      </div>
      {lite ? <LiteBar w={w} tid={tid} /> : <FxWaterBar w={w} tid={tid} coin={coin} />}
      <WaterEq w={w} tid={tid} still={lite} />
      <div style={{ fontSize: "13px", lineHeight: 1.7 }}>
        <div class="row" style={{ justifyContent: "space-between", gap: "8px" }}>
          <span>{w.reserve > 0 && <span class="muted" data-testid={`${tid}-keep-note`}>保留現金 {moneyU(w.reserve)}　</span>}<button style={{ ...link, ...(edit === "cash" ? { textDecoration: "underline" } : {}) }} onClick={() => open("cash")} data-testid={`${tid}-cash-edit`}>✎ 改現金</button>　<button style={{ ...link, ...(edit === "add" ? { textDecoration: "underline" } : {}) }} onClick={() => open("add")} data-testid={`${tid}-add`}>＋再投入</button>　<button style={{ ...link, ...(edit === "keep" ? { textDecoration: "underline" } : {}) }} onClick={() => open("keep")} data-testid={`${tid}-keep`}>🛡 保留現金</button></span>
          <span class="muted" style={{ whiteSpace: "nowrap", textAlign: "right" }}>
            {w.realized !== 0 && <>已實現 <span class={`num ${cls(w.realized)}`} data-testid={`${tid}-realized`}>{signedMoney(w.realized)}</span>・</>}
            今日已實現 <span class={`num ${cls(realizedSince(etf.trades, taipeiToday()))}`} data-testid={`${tid}-realized-today`}>{signedMoney(realizedSince(etf.trades, taipeiToday()))}</span>
          </span>
        </div>
      </div>
      {edit && (
        <div class="stack" style={{ gap: "6px" }}>
          <div class="seg" role="group"><button aria-pressed={edit === "cash"} onClick={() => { setEdit("cash"); setText(""); }}>改現金</button><button aria-pressed={edit === "add"} onClick={() => { setEdit("add"); setText(""); }}>再投入</button><button aria-pressed={edit === "keep"} onClick={() => { setEdit("keep"); setText(""); }}>保留現金</button></div>
          {edit === "keep" && <div class="row" style={{ gap: "6px", flexWrap: "wrap" }}>{[0, 5, 10, 20].map((pc) => <button key={pc} class="btn secondary" style={{ padding: "4px 10px", fontSize: "13px" }} onClick={() => setText(String(Math.round((w.nav * pc) / 100 / 1000) * 1000))}>{pc === 0 ? "不保留" : `總值 ${pc}%`}</button>)}</div>}
          <div class="row" style={{ gap: "8px" }}>
            <label class="field" style={{ flex: 1, margin: 0 }}>{edit === "add" ? "再投入（元，要提領就填負數）" : edit === "keep" ? "要保留的現金（元，0＝不保留）" : "券商帳上實際的現金（元）"}
              <input inputMode={edit === "add" ? "text" : "numeric"} placeholder={edit === "add" ? "100000" : edit === "keep" ? String(Math.round(w.reserve)) : String(Math.round(w.cash))} value={text} onInput={(e) => setText((e.target as HTMLInputElement).value)} data-testid={`${tid}-water-input`} /></label>
            <button class="btn" style={{ alignSelf: "flex-end" }} disabled={!ok || busy} onClick={() => void apply()} data-testid={`${tid}-water-ok`}>{edit === "add" ? "加入" : edit === "keep" ? "設定" : "更新"}</button>
          </div>
          <div class="muted" style={{ fontSize: "12px", lineHeight: 1.6 }}>
            {edit === "keep" ? (ok ? <>保留 <b style={{ color: "var(--fg)" }}>{moneyU(num)}</b>，買進最多只動用 <b style={{ color: "var(--fg)" }}>{moneyU(Math.max(0, w.cash - num))}</b> 現金（賣出回收的錢也算在內），{tid === "real" ? "請 Claude 建議和下單清單都會照這個算。" : "「要下的單」會跟著更新。"}</> : tid === "real" ? "保留的現金不會被 Claude 建議與下單清單拿去買股票。例如保留 10 萬，買進最多只用到現金剩 10 萬為止，留著抗跌或等低檔。" : "保留的現金不會被「要下的單」拿去買股票，其餘照雙引擎目標配置。例如保留 10 萬，買進最多只用到現金剩 10 萬為止，比觀察組合少買一點、抗跌一點。")
              : ok ? <>投入 {moneyU(w.invested)} → <b style={{ color: "var(--fg)" }}>{moneyU(w.invested + delta)}</b>，現金 {moneyU(w.cash)} → <b style={{ color: "var(--fg)" }}>{moneyU(w.cash + delta)}</b>；{tid === "real" ? "下次請 Claude 建議時會用新的可用現金。" : "每檔目標金額照新的總值重算，「要下的單」會跟著更新。"}</>
              : edit === "add" ? (tid === "real" ? "加進來的錢先放現金，之後買股票從現金扣。提領不能超過現金。" : "加進來的錢先放現金，「要下的單」會照新的總值算出要加買哪些、各幾股。提領不能超過現金。") : "填券商 App 上看到的可用現金。和帳上的差額會記成存入或提領，不影響報酬率。"}
          </div>
        </div>
      )}
      {showMetrics && etf.trades.length > 0 && <>
        <div class="grid2">
          <div class="metric"><div class="k">目前總值</div><div class="v num">{fmtMoney(v.nav)}</div><div class={`d num ${cls(total)}`}>比投入 {signedMoney(total)}（{fmtPct(v.ret, 2)}）</div></div>
          <div class="metric"><div class="k">同樣的錢買 0050</div><div class="v num">{fmtMoney(v.bench)}</div><div class={`d num ${cls(v.benchRet)}`}>{signedMoney(v.bench - w.invested)}（{fmtPct(v.benchRet, 2)}）</div></div>
        </div>
        <div style={{ fontSize: "14px" }}>
          {v.missing.length ? <span class="muted">收盤價更新後再比較輸贏</span> : v.ret >= v.benchRet ? <span class="up">贏過 0050 {fmtPct(v.ret - v.benchRet, 2)}</span> : <span class="down">落後 0050 {fmtPct(v.ret - v.benchRet, 2)}</span>}
        </div>
      </>}
      {children}
      <div class="muted" style={{ fontSize: "11.5px" }}>
        <span style={lg}>{sw(WATER.cost)}股票成本</span><span style={lg}>{sw(WATER.gain)}賺</span><span style={lg}>{sw(WATER.loss)}賠</span><span style={lg}>{sw(WATER.cash)}現金</span><span style={lg}>{sw("repeating-linear-gradient(135deg,rgba(42,75,107,.45) 0 2px,#c9d8ea 2px 4px)")}保留現金</span><span style={lg}><i style={{ width: "2px", height: "12px", background: WATER.tick, display: "inline-block" }} />成本線</span>
      </div>
    </div>
  );
}

/** 持股價格膠囊（11/16 使用者選 B）：收盤／盤中／試搓＋價格＋漲跌；漲淺紅、跌淺綠，漲停跌停實心發光 */
function PxPill({ code, q, close, tid = "dualreal-pxpill" }: { code: string; q?: LiveQuote; close?: number; tid?: string }) {
  const traded = q && (q.trial || (q.volume ?? 0) > 0) && q.prevClose > 0 && q.price > 0;
  let price: number | undefined, chg: number | undefined, label: string, limit: "up" | "down" | undefined;
  if (traded) { price = q!.price; chg = q!.price / q!.prevClose - 1; label = q!.trial ? trialLabel() : !q!.final && livePolling() ? "盤中" : "收盤"; limit = q!.limit; }
  else { price = close; const c = findScored(code)?.chg1d; chg = Number.isFinite(c) ? c : undefined; label = "收盤"; limit = price && chg !== undefined ? limitFromChg(price, chg, isEtf(code)) : undefined; }
  if (!(price && price > 0)) return null;
  const k = limit ? `lim-${limit}` : chg === undefined || Math.abs(chg) < 5e-5 ? "" : chg > 0 ? "up" : "down";
  const move = limit === "up" ? "▲漲停" : limit === "down" ? "▼跌停" : chg === undefined ? "" : `${chg > 5e-5 ? "▲" : chg < -5e-5 ? "▼" : "－"}${Math.abs(chg * 100).toFixed(1)}%`;
  return <span class={`pxpill ${k} num`} data-testid={tid} data-k={k || "flat"}>{label} {fmtPrice(price)} {move}</span>;
}

/**
 * 剛轉強實單（使用者 12/3）：用真的錢照「剛轉強＋」下單，和我的實單、雙引擎實單分開記帳（資料只存手機本機）。
 * 買：剛轉強＋明天要買的新訊號（每檔 9%、最多 10 檔、0050 在 40 日線之下減半）；賣：收盤跌破停損價（買進價 −8% 與最高收盤 −12% 取較高者，移動停損）。
 */
function TurnAcctScreen() {
  useEffect(() => { void refreshModelViews(); }, []);
  const cashPlanMkt = useStore((s) => s.virtual?.data.cashPlan); // 大盤水位目標（和我的實單同一份，12/3 使用者要實單都有水位表）
  useEffect(() => { if (!getState().virtual) void refreshVirtual().catch(() => {}); }, []);
  const ta = useStore((s) => s.turnAcct), plusG = useStore((s) => s.turnPlus), plusRevG = useStore((s) => s.turnPlusRev);
  const rule: TurnRule = useStore((s) => s.turnRule) ?? DEFAULT_TURN_RULE, ruleSince = useStore((s) => s.turnRuleSince);
  useStore((s) => s.prices);
  const twReady = useStore((s) => s.tw.status === "ready");
  const etf = ta ?? emptyEtf(TURN_ACCT.budget);
  useEffect(() => { if (!plusG || Date.now() - plusG.fetchedAt > 10 * 60_000) void refreshTurnPlus(); }, []);
  useEffect(() => { if (!plusRevG || Date.now() - plusRevG.fetchedAt > 10 * 60_000) void refreshTurnPlusRev(); }, []);
  useEffect(() => { if (twReady) void snapshotTurnAcctNav(); }, [twReady]);
  const src = turnAcctSource(rule, plusG?.data, plusRevG?.data); // 12/6：實單選股規則 TURN+（可一鍵退回舊規則剛轉強＋）
  const d = src.data;
  const name = (code: string) => getState().prices[code]?.name ?? d?.last?.[code]?.name ?? code;
  const live = useStore((s) => s.live);
  const asOfDay = getState().tw.asOf ?? "";
  const nowQ = (c: string): LiveQuote | undefined => { const q = live[c]; return q && q.date && q.date === taipeiToday() && q.date > asOfDay ? q : undefined; };
  const nowPx = (c: string) => nowQ(c)?.price ?? etfPrice(c);
  const v = valuate(etf, nowPx);
  const pos = positions(etf.trades).filter((p) => p.shares > 0);
  const [liveOn, setLiveOn] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [stamp, setStamp] = useState("");
  const liveQ = (c: string): LiveQuote | undefined => { const q = live[c]; return liveOn && q && q.date && q.date >= asOfDay ? q : undefined; };
  const orderPx = (c: string) => liveQ(c)?.price ?? etfPrice(c);
  // 每檔持有天數與 20 日線（日 K 手機有快取，一天只補新的）
  const [sigs, setSigs] = useState<Record<string, PosSignal>>({});
  const posKey = pos.map((p) => p.code).join(",") + "|" + etf.trades.length;
  useEffect(() => {
    let alive = true;
    (async () => {
      for (const p of pos) {
        if (!/^\d{4,6}[A-Z]?$/.test(p.code)) continue;
        const s = getState().tw.scored.find((x) => x.code === p.code) ?? getState().etf.scored.find((x) => x.code === p.code);
        try {
          const bars = await twHistory(getFetcher(), getKv(), p.code, s?.market === "TPEX" ? "TPEX" : "TWSE", 2, Date.now(), undefined, true);
          if (alive) setSigs((m) => ({ ...m, [p.code]: posSignal(bars.map((b) => ({ date: b.date, close: b.close })), holdSince(etf.trades, p.code)) }));
        } catch { /* 抓不到日 K：只判斷停損 */ }
      }
    })();
    return () => { alive = false; };
  }, [posKey]);
  useEffect(() => { if (pos.length) void refreshLive([...pos.map((p) => p.code), "0050"]); }, [posKey]);
  const newBuys = src.halt ? [] : (d?.pending ?? []).filter((o) => o.side === "buy").map((o) => ({ code: o.code, name: o.name }));
  const b40 = d?.plan?.bench40;
  const weak = rule === "plus" && !!b40 && !b40.above; // TURN+：0050 在 40 日線之下就不買新的（雲端清單已經是空的），不再用「減半」
  // 補位（12/4 使用者要和觀察組一致）：用雲端算好的觀察組候選（剛轉強＋的進場條件與順序：成交金額大的優先、已排除 Claude 否決），
  // 每個產業最多 3 檔（和觀察組一樣，連你已持有的算進去）
  const sectorOf = (code: string) => getState().tw.scored.find((x) => x.code === code)?.sector ?? "其他";
  const secCount = new Map<string, number>();
  for (const p of pos) secCount.set(sectorOf(p.code), (secCount.get(sectorOf(p.code)) ?? 0) + 1);
  const fillers = (src.halt ? [] : d?.fill ?? []).filter((x) => { const sec = x.sector || sectorOf(x.code); const n = secCount.get(sec) ?? 0; if (n >= 3 || pos.some((p) => p.code === x.code)) return false; secCount.set(sec, n + 1); return true; }).map((x) => ({ code: x.code, name: x.name }));
  // 12/7 使用者決定：停損只看收盤價（和回測一致）；已持有的一律用收盤價判斷，盤中跌破只標紅提醒，不列賣單
  const heldSet = new Set(pos.map((p) => p.code));
  // 12/30 使用者：現金閒置太多 → 已持有、低於目標占比的補到目標比例（分 3 天）；下單日和下面清單標的日期同一套算法
  const sizing = useStore((s) => s.sizing?.data);
  useEffect(() => { void refreshSizing(); }, []);
  const td = taipeiToday(), openDay = isTradingDay(td) ? td : nextWeekday(td), judged = d?.asOf ? nextWeekday(d.asOf) : openDay;
  const listDay = judged > openDay ? judged : openDay;
  const plan: ReturnType<typeof turnAcctOrders> = twReady ? turnAcctOrders({ etf, newBuys, fillers, price: (c) => (heldSet.has(c) ? etfPrice(c) : orderPx(c)), weak, name, topUp: { weight: (c) => recommendedWeight(sizing, c, undefined, taipeiToday()), price: orderPx, day: listDay } }) : { orders: [], skipped: [] };
  const topUps = plan.orders.filter((o) => o.kind === "topup"), top = plan.topUp;
  const orders: DualOrder[] = plan.orders.map((o) => ({ code: o.code, name: o.name, side: o.side, shares: o.shares, price: o.price, target: 0, now: 0, reason: o.reason }));
  const flags: Record<string, string> = {};
  for (const o of orders) {
    const q = liveQ(o.code);
    if (!q || !(q.prevClose > 0)) continue;
    const chg = q.price / q.prevClose - 1;
    if (q.limit === "up") flags[o.code] = `已漲停（${fmtPct(chg, 1)}）${o.side === "buy" ? "，可能買不到" : ""}`;
    else if (q.limit === "down") flags[o.code] = `已跌停（${fmtPct(chg, 1)}）${o.side === "sell" ? "，可能賣不掉" : ""}`;
    else if (o.side === "buy" && chg >= 0.05) flags[o.code] = `比昨收漲 ${fmtPct(chg, 1)}，要不要追自己決定`;
  }
  for (const o of topUps) { // 補買的提醒（只提醒，不擋）
    const p = pos.find((x) => x.code === o.code), m = sigs[o.code]?.ma20, stop = p ? turnAcctStopNow(p.avgCost, etf.stops, o.code) : 0;
    const veto = d?.vetoes?.find((x) => x.code === o.code);
    const w = [flags[o.code], m && o.price / m - 1 > 0.05 ? `離月線較遠（+${((o.price / m - 1) * 100).toFixed(1)}%）` : "", stop > 0 && o.price / stop - 1 < TURN_REAL.nearStop ? `離停損 ${fmtPrice(stop)} 只剩 ${((o.price / stop - 1) * 100).toFixed(1)}%，補了可能很快就要停損` : "", veto ? `Claude 否決中：${veto.reason}` : ""].filter(Boolean);
    if (w.length) flags[o.code] = w.join("；");
  }
  const liveCodes = [...new Set([...newBuys.map((b) => b.code), ...fillers.slice(0, 5).map((b) => b.code), ...pos.map((p) => p.code), "0050"])];
  const refresh = async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      await Promise.all([refreshTurnPlus(), refreshTurnPlusRev(), refreshLive(liveCodes, [], true)]);
      setLiveOn(true);
      const got = liveCodes.filter((c) => { const q = getState().live[c]; return q && q.date && q.date >= asOfDay; }).length;
      setStamp(got > 0 ? `已重新整理（${taipeiClock(Date.now())}）：名單用最新的、股數用即時價重算（${got} 檔有即時價）` : `已重新整理（${taipeiClock(Date.now())}）：沒抓到即時價，仍用最近收盤價`);
    } finally { setRefreshing(false); }
  };
  const pnl = useMemo(() => tradePnls(etf.trades, etfPrice), [etf.trades, twReady]);
  const over = useMemo(() => oversold(etf.trades), [etf.trades]);
  const [tradesOpen, setTradesOpen] = useState(false);
  const [navOpen, setNavOpen] = useState(false);
  const [showHidden, setShowHidden] = useState(false);
  const asOf = getState().tw.asOf;
  return (
    <div data-testid="turnacct">
      <AutoCard kind="turn" etf={etf} />
      <div class="card stack" data-testid="turnacct-summary">
        <b>剛轉強實單（{isAuto(etf) ? "自動買賣・參考帳" : "照「剛轉強＋」用真的錢下單"}）</b>
        <div class="muted" style={{ fontSize: "12px", lineHeight: 1.6 }}>
          買：剛轉強＋明天要買的新訊號（站上 20 日線 0～5%、MACD 5 天內翻正、RSI&lt;70、外資＋投信 5 日買超；Claude 查過新聞、被否決的不買），每檔約淨值 9%、最多 10 檔，零股。
          賣：收盤跌破停損價就賣。停損價＝max（買進價 −8%〔均價 × 0.92〕，買進後最高收盤 ×（1 − 12%）），只升不降：價格創高、停損價自動往上拉（移動停損 12%，12/3 起和各組一樣）。
          補：已持有、低於目標占比的，分 {TOP_UP.days} 天補到目標比例（12/30 起，不受 40 日線限制，沒有回測過）。
          {rule === "turnrev" ? "大盤濾網（TURN+）：0050 收盤在 40 日線之下時不買新的（持股照停損出場）。" : "大盤濾網：0050 收盤在 40 日線之下時，每檔只買一半。"}
          本金預設 {TURN_ACCT.budget.toLocaleString()} 元，到下面「資金水位」改。資料只存在這支手機。
        </div>
        <div class={rule === "turnrev" ? "notice" : "muted"} style={{ fontSize: "12.5px", lineHeight: 1.7 }} data-testid="turn-rule">
          <b>選股規則：{rule === "turnrev" ? `TURN+（${ruleSince ? prettyW(ruleSince) : "今天"} 起生效）` : `舊規則（剛轉強＋）${ruleSince ? `，${prettyW(ruleSince)} 起` : ""}`}</b>
          {rule === "turnrev"
            ? "：剛轉強 v2（0050 收盤在 40 日線之下就不買新的、移動停損 12%、買進價 −8% 停損）＋進場多加「近 3 個月累計營收年增 > 0」（沒營收資料的不買）＋每天最多新增 2 檔；Claude 否決的一樣不買。風險：TURN+ 目前只有歷史回測（2017～2026，7 個起始點高度重疊，組合是看過歷史後挑的），前瞻驗證 12/7 才開始、約 3 月初才有 60 個交易日可檢討，實際績效可能低於回測；建議小部位開始，並記下實際成交和「自組ETF → 剛轉強 營收版」紙上成績的差異。"
            : "：照「剛轉強＋」下單（0050 在 40 日線之下每檔減半，不含營收條件）。想用 TURN+ 可以按下面改回。"}
          {src.halt && <div style={{ color: "#b25e00", fontWeight: 700, marginTop: "4px" }} data-testid="turn-rule-halt">⚠ {src.halt}</div>}
          <div style={{ marginTop: "6px" }} hidden={isAuto(etf)}><button class="btn secondary" onClick={() => void setTurnRule(rule === "turnrev" ? "plus" : "turnrev")} data-testid="turn-rule-switch">{rule === "turnrev" ? "↩ 退回舊規則（剛轉強＋）" : "改用 TURN+（營收版）"}</button></div>
        </div>
        {b40 ? <div class={b40.above ? "muted" : "notice"} style={{ fontSize: "12.5px", lineHeight: 1.6 }} data-testid="turnacct-regime">{b40.above ? `大盤：0050 ${prettyW(b40.date)} 收盤 ${b40.close} 在 40 日線（${b40.ma}）之上，每檔買足 9%。` : `大盤：0050 ${prettyW(b40.date)} 收盤 ${b40.close} 在 40 日線（${b40.ma}）之下，${rule === "turnrev" ? "TURN+ 不買新股票；已持有的仍可補到目標比例。" : "新股票每檔只買一半（約 4.5%）；已持有的補到目標比例不減半。"}`}</div> : null}
      </div>
      <DualWater etf={etf} v={v} price={nowPx} lite tid="turnacct" onFlow={addTurnAcctFlow} onReserve={setTurnAcctReserve}><CashGauge embedded plan={cashPlanMkt} nav={v.nav} marketValue={v.marketValue} note="目標和 Claude 虛擬組合用同一套規則（12/3 起使用者指定 9 成），只是參考：剛轉強實單照每天的新訊號買，加上把已持有的補到目標比例；超過單檔上限的不硬買。" /></DualWater>
      <PnlCard etf={etf} nav={v.nav} bench={v.bench} tid="turnacct-pnl" />
      {etf.nav.length >= 2 && <details open={navOpen} onToggle={(e) => setNavOpen((e.currentTarget as HTMLDetailsElement).open)} data-testid="turnacct-nav-box">
        <summary class="section-title" style={{ cursor: "pointer", listStyle: "none" }}><span>{navOpen ? "▾" : "▸"} 報酬走勢</span><span>{etf.nav.length} 天・點開看圖</span></summary>
        {navOpen && <NavChart points={etf.nav} budget={etf.budget} flows={etf.flows} mine="剛轉強實單" hold />}
      </details>}

      {!isAuto(etf) && <>
      <div class="section-title"><span>要下的單</span><span>{d?.asOf ? `依 ${prettyW(d.asOf)} 判斷` : ""}</span></div>
      {d && twReady && <div class="stack" style={{ gap: "4px", marginBottom: "8px" }}>
        <button class="btn secondary block" disabled={refreshing} onClick={() => void refresh()} data-testid="turnacct-refresh">{refreshing ? "重新整理中…" : "🔄 重新整理清單（用即時價）"}</button>
        <div class="muted" style={{ fontSize: "12px", lineHeight: 1.6 }} data-testid="turnacct-refresh-note">{stamp || "要下單前按一下：重抓最新的剛轉強＋名單，股數改用現在的價格重算。選股是收盤後的判斷，不會盤中重選。"}</div>
      </div>}
      {top && top.count > 0 && <div class="notice" style={{ fontSize: "12.5px", lineHeight: 1.7, marginBottom: "8px" }} data-testid="turnacct-topup">
        <b>補到目標比例（{TOP_UP.days} 天補完）</b>：{topUps.length ? `今天補 ${topUps.length} 檔、約 ${Math.round(top.today).toLocaleString()} 元` : "今天的份已經補完"}{top.rest > 0 ? `，之後還要補約 ${Math.round(top.rest).toLocaleString()} 元` : ""}；全部補完後估計剩現金約 {Math.round(top.left).toLocaleString()} 元（持股目標合計 {(top.targetSum * 100).toFixed(0)}%，單檔最多 {TOP_UP.cap * 100}%，不為了用完現金硬買）。
        目標用 App 的「推薦佔比」，沒有的用 {TOP_UP.base * 100}%；只補買、不因超過目標而賣，跌破停損的不補。
        {b40 && !b40.above ? <div style={{ color: "#b25e00", fontWeight: 700 }} data-testid="turnacct-topup-weak">⚠ 0050 低於 40 日線，依原規則不買新的；較早版本回測拿掉這條規則後年化 18.8%→8.8%（研究對話提供）。現在補買等於在弱勢時加碼。</div> : null}
        <div>這個補買規則沒有回測過，只是照你的指示把閒置現金投入。</div>
      </div>}
      {top && top.missing.length > 0 && <div class="muted" style={{ fontSize: "12px" }} data-testid="turnacct-topup-missing">補到目標比例暫時算不出來：{top.missing.join("、")} 還沒有價格。</div>}
      {orders.length > 0 ? <DualFill key={orders.map((o) => `${o.side}${o.code}${o.shares}`).join(",")} orders={orders} flags={flags} targetsDate={d?.asOf} acct="turn" />
        : !d ? <div class="card muted" style={{ fontSize: "13px" }}>還沒有下載到剛轉強＋的資料，請確認網路後到「剛轉強＋」分頁按重新下載。</div>
        : !twReady ? <div class="card muted" style={{ fontSize: "13px" }}>等台股收盤價下載完才能估算股數…</div>
        : <div class="card" style={{ fontSize: "13.5px" }} data-testid="turnacct-noorder">今天不用下單：剛轉強＋沒有新的買進訊號（或持股已滿 {TURN_REAL.maxN} 檔、現金不夠），持股也沒有跌破停損價{top && top.count > 0 ? "；今天要補買的已經記完" : pos.length ? "，都已在目標比例附近" : ""}。</div>}
      {plan.skipped.length > 0 && <div class="muted" style={{ fontSize: "12px", lineHeight: 1.7, marginTop: "6px" }} data-testid="turnacct-skipped">沒列進清單：{plan.skipped.map((x) => `${x.name} ${x.code}（${x.why}）`).join("、")}</div>}
      </>}

      {pos.length > 0 && <>
        {!isAuto(etf) && <StaleNote codes={pos} manual tid="acct-stale" />}
        <div class="section-title"><span>目前持股</span><span>{pos.length} 檔・{(() => { const q = pos.map((p) => nowQ(p.code)).find(Boolean); return q ? `即時價 ${q.time.slice(0, 5)}` : asOfDay ? `${pretty(asOfDay)} 收盤價` : "收盤價"; })()}</span></div>
        <ModelCaveat codes={pos.map((p) => p.code)} />
        <ModelAnalysisButton codes={pos.map((p) => p.code)} name={(c) => pos.find((p) => p.code === c)?.name ?? c} kind="剛轉強實單・持股" label="現有持股分析" tid="model-analysis-turn-hold" paste />
        <div class="card" style={{ padding: "6px 10px" }} data-testid="turnacct-pos">
          {pos.sort((a, b) => (nowPx(b.code) ?? 0) * b.shares - (nowPx(a.code) ?? 0) * a.shares).map((p) => {
            const px = nowPx(p.code), val = (px ?? 0) * p.shares, w = v.nav > 0 ? val / v.nav : 0;
            const r = px ? px / p.avgCost - 1 : NaN;
            const stop = turnAcctStopNow(p.avgCost, etf.stops, p.code), sg = sigs[p.code];
            const peak = etf.trailed?.[p.code], trailing = peak !== undefined && Math.abs(trailStopPx(peak) - stop) < 0.006;
            const day = sg?.age !== undefined ? `持有第 ${sg.age} 天` : "";
            return (
              <div class="row" style={{ justifyContent: "space-between", alignItems: "center", flexWrap: "nowrap", gap: "8px", padding: "6px 0", borderBottom: "1px solid var(--line)", fontSize: "13px" }} data-testid="turnacct-pos-item">
                <span style={{ flex: 1, minWidth: 0 }}>{p.name} <span class="muted num">{p.code}</span><PxPill code={p.code} q={live[p.code]?.date && live[p.code].date >= asOfDay ? live[p.code] : undefined} close={etfPrice(p.code)} tid="turnacct-pxpill" /><ModelTag code={p.code} note /><ModelNoteText code={p.code} /><br />
                  <span class="muted num" style={{ fontSize: "12px" }}>{p.shares.toLocaleString()} 股・均價 {fmtPrice(p.avgCost)}・佔 {(w * 100).toFixed(1)}%</span><br />
                  <span class="num" style={{ fontSize: "12px" }} data-testid="turnacct-stop">停損 <b>{fmtPrice(stop)}</b>{px ? `（現價距停損 ${fmtPct(px / stop - 1)}）` : ""}{px && px <= stop ? <b style={{ color: "#d32f2f", marginLeft: "6px" }} data-testid="turnacct-broke">{(etfPrice(p.code) ?? Infinity) <= stop ? "收盤已跌破停損" : "盤中跌破停損・收盤仍在下面才賣"}</b> : null}<span class="muted">{trailing ? `・移動：最高 ${fmtPrice(peak!)} −${TRAIL * 100}%` : "・買進價 −8%"}{day ? `・${day}` : ""}</span></span>
                  {(() => { // 1/1 使用者：漲 30% 先賣一半的提示（只用收盤價，賣過一部分就不再提示）
                    const h = halfSellSignal(etf.trades, p, etfPrice(p.code));
                    if (!h.hit || isAuto(etf)) return null;
                    const why = `${p.name} 收盤 ${fmtPrice(etfPrice(p.code) ?? NaN)}，比均價 ${fmtPrice(p.avgCost)} 高 ${fmtPct(h.gain, 1)}，已漲過 30%。\n\n可以考慮先賣一半（${h.shares.toLocaleString()} 股），剩下的照移動停損續抱。\n\n回測（剛轉強買法）：先賣一半年化 +72%、最大跌幅 −6.2%；不先賣 +86%、−8.4%。也就是少賺一些，換比較小的跌幅。\n\n只是提醒，不會自動賣；賣出後記一筆成交，提示就會消失。`;
                    return <div style={{ marginTop: "4px" }}><button class="tp-light" onClick={() => window.alert(why)} data-testid="turnacct-half"><span class="light" />漲 30%，可先賣一半（{h.shares.toLocaleString()} 股）</button></div>;
                  })()}</span>
                <span class={`num ${cls(r)}`} style={{ textAlign: "right", whiteSpace: "nowrap", flex: "none" }}>{Number.isFinite(r) ? <>報酬 {fmtPct(r, 1)}</> : "—"}<br /><span style={{ fontSize: "12px" }}>{px ? <>損益 {signedMoney((px - p.avgCost) * p.shares)} 元</> : ""}</span></span>
              </div>
            );
          })}
        </div>
      </>}

      {!isAuto(etf) && <DualManual acct="turn" />}

      {etf.trades.length > 0 && <>
        <details open={tradesOpen} onToggle={(e) => setTradesOpen((e.currentTarget as HTMLDetailsElement).open)} data-testid="turnacct-trades-box">
          <summary class="section-title" style={{ cursor: "pointer", listStyle: "none" }}><span>{tradesOpen ? "▾" : "▸"} 成交紀錄</span><span>{etf.trades.filter((t) => !t.hidden).length} 筆・{tradesOpen ? "點一下收合" : "點一下展開"}</span></summary>
          {tradesOpen && <div class="card" style={{ padding: "6px 10px" }} data-testid="turnacct-trades">
            {[...etf.trades].reverse().filter((t) => showHidden || !t.hidden).map((t) => (
              <div class="row" style={{ justifyContent: "space-between", padding: "6px 0", borderBottom: "1px solid var(--line)", fontSize: "13px", flexWrap: "nowrap", opacity: t.hidden ? 0.55 : 1 }} data-testid="turnacct-trade">
                <TradeLine t={t} pnl={pnl[t.id]} over={over[t.id]} />{t.hidden && <span class="muted" style={{ fontSize: "11px", whiteSpace: "nowrap" }}>已隱藏・仍計入</span>}
                <button class="iconbtn" style={{ width: "28px", height: "28px" }} aria-label="刪除這筆" data-testid="turnacct-trade-del" onClick={() => {
                  if (window.confirm(`${prettyW(t.date)} ${t.side === "buy" ? "買" : "賣"} ${t.name} ${t.shares.toLocaleString()} 股：這筆是記錯、其實沒有成交嗎？\n\n按「確定」＝真的刪除，持股、現金和損益一起還原。\n按「取消」＝不是記錯（下一步可以只隱藏這一列）。`)) void removeTurnAcctTrade(t.id);
                  else if (!t.hidden && window.confirm("只把這一列從列表隱藏？\n\n持股、現金和損益照這筆計算，不會變。")) void hideTurnAcctTrade(t.id);
                }}>✕</button>
              </div>
            ))}
            {etf.trades.some((t) => t.hidden) && <button class="linkbtn" style={{ fontSize: "12px", marginTop: "6px" }} onClick={() => setShowHidden(!showHidden)}>{showHidden ? "收起已隱藏的成交" : `顯示已隱藏的 ${etf.trades.filter((t) => t.hidden).length} 筆`}</button>}
          </div>}
        </details>
      </>}
      <p class="muted" style={{ fontSize: "12px", lineHeight: 1.6 }}>{asOf ? `股數與損益用 ${prettyW(asOf)} 的收盤價估算。` : ""}剛轉強的回測沒有明顯優勢（20 日平均報酬與全部股票差不多、勝率約半數），以下為研究參考，非投資建議；請以實際成交結果為準。</p>
    </div>
  );
}

function DualRealScreen() {
  useEffect(() => { void refreshModelViews(); }, []);
  const cashPlanMkt = useStore((s) => s.virtual?.data.cashPlan); // 大盤水位目標（和我的實單同一份，12/3 使用者要實單都有水位表）
  useEffect(() => { if (!getState().virtual) void refreshVirtual().catch(() => {}); }, []);
  const dr = useStore((s) => s.dualReal), dualG = useStore((s) => s.dual); // 12/19 使用者：雙引擎＋候選限定選股頁「買入」，弱勢行情選到 0 檔、實單多日全現金 → 實單改跟原版「雙引擎」目標（雙引擎＋觀察組與回測不動）
  useStore((s) => s.prices);
  const twReady = useStore((s) => s.tw.status === "ready");
  const etf = dr ?? emptyEtf(DUAL_REAL.budget);
  useEffect(() => { if (!dualG || Date.now() - dualG.fetchedAt > 10 * 60_000) void refreshDual(); }, []);
  useEffect(() => { if (twReady) void snapshotDualNav(); }, [twReady]);
  const d = dualG?.data;
  const name = (code: string) => getState().prices[code]?.name ?? d?.last?.[code]?.name ?? code;
  // 持股、資金水位用「現價」：盤中有今天的即時報價就用即時價（每 30 秒更新），否則用最近收盤價（11/16 使用者：按了重新整理看不出變化）
  const live = useStore((s) => s.live);
  const asOfDay = getState().tw.asOf ?? "";
  const nowQ = (c: string): LiveQuote | undefined => { const q = live[c]; return q && q.date && q.date === taipeiToday() && q.date > asOfDay ? q : undefined; };
  const nowPx = (c: string) => nowQ(c)?.price ?? etfPrice(c);
  const v = valuate(etf, nowPx);
  const pos = positions(etf.trades).filter((p) => p.shares > 0);
  // 「重新整理清單」（11/16）：重抓最新目標與新聞否決，並改用即時報價重算股數（盤中＝現價，收盤後＝收盤價）；沒按之前完全照收盤價
  const [liveOn, setLiveOn] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [stamp, setStamp] = useState("");
  const liveQ = (c: string): LiveQuote | undefined => { const q = live[c]; return liveOn && q && q.date && q.date >= asOfDay ? q : undefined; };
  const orderPx = (c: string) => liveQ(c)?.price ?? etfPrice(c);
  const skipCodes = d?.targetsDate && etf.skipBuy?.asOf === d.targetsDate ? etf.skipBuy.codes : [];
  // 11/26：跌破停損／停利的持股也列進要下的單（和手機推播同一條件）；同一檔以離場為準
  const heldSet = new Set(pos.map((p) => p.code)); // 12/7：持股停損停利只看收盤價（和回測一致），盤中只標紅提醒
  const exits = twReady ? dualExitOrders(etf, (c) => (heldSet.has(c) ? etfPrice(c) : orderPx(c)), name) : [];
  const exitCodes = new Set(exits.map((o) => o.code));
  // 11/28 使用者：要下的單旁標示下次判斷日，以及是 5 日例行（低波動組重選）還是 20 日（成長組也重選）
  const nextJudge = d?.plan?.lastDecision ? (() => {
    const day = addWeekdays(d.plan!.lastDecision!, d.plan!.every);
    const growth = d.plan!.lastGrowth && d.plan!.growthEvery ? addWeekdays(d.plan!.lastGrowth, d.plan!.growthEvery) : undefined;
    return { day, growth, big: !!growth && growth <= day };
  })() : undefined;
  // 11/28：判斷日之後賣掉的（停損離場或手動賣出），下次判斷日前不買回，避免賣了隔天又被列成「新增」買回來
  const soldAfter = soldSinceDecision(etf, d?.targetsDate);
  const heldCodes = new Set(pos.map((p) => p.code));
  // 11/28 使用者：繼續當實驗，從第一筆成交起 60 個交易日檢查一次
  const checkpoint = etf.trades.length ? (() => {
    const from = [...etf.trades].map((t) => t.date).sort()[0];
    const day = addWeekdays(from, DUAL_REAL.checkpointDays);
    let left = 0, x = taipeiToday();
    while (x < day && left < 400) { x = addWeekdays(x, 1); left++; }
    return { from, day, left };
  })() : undefined;
  // 11/28 使用者：判斷日這次的必買（判斷後還沒照清單記過）可以動用保留現金當緩衝、買超過一般水位；之後賣出的錢先補回保留現金
  const judgeTrade = d?.targetsDate ? nextWeekday(d.targetsDate) : undefined;
  const mustBuy = !!judgeTrade && !!(etf.cashReserve && etf.cashReserve > 0) && (!etf.appliedDay || etf.appliedDay < judgeTrade);
  // 11/28 使用者：實單維持滿水位（淨值減保留現金），目標權重等比例放大
  const trimmed = d?.targets ? trimTargets(d.targets, valuate(etf, orderPx).nav, etf.cashReserve ?? 0, DUAL_REAL.minWeight, d.groups) : undefined; // 12/19 使用者：低於淨值 2% 的小部位不買，成長組、低波動組各維持一半
  const tgt = trimmed?.targets;
  const tgtSum = d?.targets ? Object.values(d.targets).reduce((a, w) => a + w, 0) : 0;
  const noRebuy = [...soldAfter].filter((c) => !heldCodes.has(c) && (tgt?.[c] ?? 0) > 0);
  const orders = [...exits, ...(d?.targets && twReady ? dualOrders(etf, tgt!, orderPx, name, DUAL_REAL.band, new Set([...skipCodes, ...soldAfter]), mustBuy).filter((o) => !exitCodes.has(o.code)) : [])];
  const flags: Record<string, string> = {};
  for (const o of orders) { // 價格提醒：漲停（買不到）、跌停（賣不掉）、買進的比昨收漲 5% 以上、賣出的比昨收跌 5% 以上
    const q = liveQ(o.code);
    if (!q || !(q.prevClose > 0)) continue;
    const chg = q.price / q.prevClose - 1;
    if (q.limit === "up") flags[o.code] = `已漲停（${fmtPct(chg, 1)}）${o.side === "buy" ? "，可能買不到" : ""}`;
    else if (q.limit === "down") flags[o.code] = `已跌停（${fmtPct(chg, 1)}）${o.side === "sell" ? "，可能賣不掉" : ""}`;
    else if (o.side === "buy" && chg >= 0.05) flags[o.code] = `比昨收漲 ${fmtPct(chg, 1)}，要不要追自己決定`;
    else if (o.side === "sell" && chg <= -0.05) flags[o.code] = `比昨收跌 ${fmtPct(chg, 1)}，要不要先等自己決定`;
  }
  const posKey = pos.map((p) => p.code).join(",");
  useEffect(() => {
    if (!pos.length) return;
    const codes = [...pos.map((p) => p.code), "0050"];
    void refreshLive(codes); // 12/1 晚新版：只在打開時抓一次，不再每 30 秒輪詢（要最新價按「重新整理清單」）
  }, [posKey]);
  const liveCodes = [...new Set([...Object.keys(d?.targets ?? {}), ...pos.map((p) => p.code), "0050"])];
  const refresh = async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      await Promise.all([refreshDual(), refreshLive(liveCodes, [], true)]);
      setLiveOn(true);
      const got = liveCodes.filter((c) => { const q = getState().live[c]; return q && q.date && q.date >= asOfDay; }).length;
      setStamp(got > 0 ? `已重新整理（${taipeiClock(Date.now())}）：目標與新聞否決用最新的，股數用即時價重算（${got} 檔有即時價）` : `已重新整理（${taipeiClock(Date.now())}）：沒抓到即時價，仍用最近收盤價算`);
    } finally { setRefreshing(false); }
  };
  const pnl = useMemo(() => tradePnls(etf.trades, etfPrice), [etf.trades, twReady]);
  const over = useMemo(() => oversold(etf.trades), [etf.trades]);
  const [tradesOpen, setTradesOpen] = useState(false);
  const [navOpen, setNavOpen] = useState(false);
  const [showHidden, setShowHidden] = useState(false);
  const asOf = getState().tw.asOf;
  return (
    <div data-testid="dualreal">
      <AutoCard kind="dual" etf={etf} />
      <div class="card stack" data-testid="dualreal-summary">
        <b>雙引擎實單（{isAuto(etf) ? "自動買賣・參考帳" : "照「雙引擎」用真的錢下單"}）</b>
        <div class="notice" style={{ fontSize: "12.5px" }} data-testid="dualreal-switch">使用者 12/19 指示：雙引擎＋（候選限定選股頁「買入」）12/15 起兩組都選不到股票、實單多日全現金，實單改跟原版「雙引擎」的目標配置（不限「買入」名單、沒有新聞否決）。雙引擎＋觀察組合與回測照舊。</div>
        {checkpoint && <div class="notice" style={{ fontSize: "13px" }} data-testid="dualreal-checkpoint">🧪 實驗檢查點：<b>{prettyW(checkpoint.day)}</b>（從 {prettyW(checkpoint.from)} 第一筆成交起 {DUAL_REAL.checkpointDays} 個交易日，{checkpoint.left > 0 ? `還有 ${checkpoint.left} 個交易日` : "已到，請比較和 0050 的差距，決定要不要繼續"}）。到時比較雙引擎實單和同樣的錢買 0050，再決定是否繼續。</div>}
        {(etf.cashReserve ?? 0) > 0 && <div class="muted" style={{ fontSize: "12px", lineHeight: 1.6 }} data-testid="dualreal-buffer">保留現金 {Math.round(etf.cashReserve!).toLocaleString()} 元是緩衝：{mustBuy ? "這次判斷的必買可以動用它、買超過一般水位（目前清單已算進去）" : "判斷日的必買才會動用；現在的清單不動用它"}，之後有賣出，收回的錢先補回保留現金、降回一般水位。</div>}
        {tgt && tgtSum > 0 && tgtSum < 0.995 && <div class="muted" style={{ fontSize: "12px", lineHeight: 1.6 }} data-testid="dualreal-full">滿水位：雙引擎目標股票比重 {(tgtSum * 100).toFixed(0)}%，實單等比例放大到可投入資金（淨值{etf.cashReserve ? `減保留現金 ${Math.round(etf.cashReserve).toLocaleString()} 元` : ""}），各檔目標約 ×{(1 / tgtSum).toFixed(2)}。買進取整可能略超過，賣出回收的錢會再補回滿水位。</div>}
        {trimmed && trimmed.dropped.length > 0 && <div class="muted" style={{ fontSize: "12px", lineHeight: 1.6 }} data-testid="dualreal-trim">小部位不買（使用者 12/19）：放大到滿水位後目標低於淨值 {(DUAL_REAL.minWeight * 100).toFixed(0)}% 的 {trimmed.dropped.length} 檔（{trimmed.dropped.map(name).join("、")}）不買、持有的賣出，省下的錢只分給同一組的其他檔（成長組、低波動組各維持一半），剩 {Object.keys(trimmed.targets).length} 檔。</div>}
        <div class="muted" style={{ fontSize: "12px", lineHeight: 1.6 }}>
          規則和「雙引擎」觀察組合一樣（成長組五成＋低波動組五成，每 5 個交易日收盤後判斷、成長組每 20 個交易日重選；12/19 前跟的是「雙引擎＋」），差距 ≥ 淨值 {(DUAL_REAL.band * 100).toFixed(1)}% 才調整。
          下單清單用這個帳戶自己的淨值與最近收盤價估算股數（零股），建議在判斷日的下一個交易日、收盤前下單，成交後按「記錄勾選的成交」改成實際成交價。
          觀察組合是以收盤價成交、沒有零股折讓，實際成交價不同，報酬會和觀察組合有落差。
        </div>
      </div>
      <DualWater etf={etf} v={v} price={nowPx} lite><CashGauge embedded plan={cashPlanMkt} nav={v.nav} marketValue={v.marketValue} note="目標和 Claude 虛擬組合用同一套規則（12/3 起使用者指定 9 成），只是參考：雙引擎實單照「雙引擎」的目標下單，要不要加碼由你決定。" /></DualWater>
      <PnlCard etf={etf} nav={v.nav} bench={v.bench} tid="dualreal-pnl" />

      {etf.nav.length >= 2 && <details open={navOpen} onToggle={(e) => setNavOpen((e.currentTarget as HTMLDetailsElement).open)} data-testid="dualreal-nav-box">
        <summary class="section-title" style={{ cursor: "pointer", listStyle: "none" }}><span>{navOpen ? "▾" : "▸"} 報酬走勢</span><span>{etf.nav.length} 天・點開看圖</span></summary>
        {navOpen && <NavChart points={etf.nav} budget={etf.budget} mine="雙引擎實單" hold />}
      </details>}

      {!isAuto(etf) && <>
      <div class="section-title"><span>要下的單</span><span>{d?.targetsDate ? `依 ${prettyW(d.targetsDate)} 判斷` : ""}{nextJudge ? <>・<b data-testid="dualreal-nextjudge">下次 {prettyW(nextJudge.day)} {nextJudge.big ? "20 日" : "5 日"}</b></> : null}</span></div>
      {nextJudge && <div class="muted" style={{ fontSize: "11.5px", marginTop: "-4px", marginBottom: "6px" }} data-testid="dualreal-nextjudge-note">{nextJudge.big ? `下次 ${prettyW(nextJudge.day)} 是 20 日判斷：成長組（每 20 個交易日）和低波動組（每 5 個交易日）都重新選股，換股通常較多。` : `下次 ${prettyW(nextJudge.day)} 是 5 日例行判斷：只重選低波動組，成長組沿用${nextJudge.growth ? `（成長組下次重選約 ${prettyW(nextJudge.growth)}）` : "（每 20 個交易日重選）"}。`}</div>}
      {d?.targets && twReady && <div class="stack" style={{ gap: "4px", marginBottom: "8px" }}>
        <button class="btn secondary block" disabled={refreshing} onClick={() => void refresh()} data-testid="dualreal-refresh">{refreshing ? "重新整理中…" : "🔄 重新整理清單（用即時價）"}</button>
        <div class="muted" style={{ fontSize: "12px", lineHeight: 1.6 }} data-testid="dualreal-refresh-note">{stamp || "要下單前按一下：重抓最新的目標與新聞否決，股數改用現在的價格重算；漲停、大漲的會標出來。選股本身仍是收盤後的判斷，不會盤中重選。"}</div>
      </div>}
      {noRebuy.length > 0 && <div class="notice" style={{ fontSize: "12.5px", marginBottom: "8px" }} data-testid="dualreal-norebuy">判斷日（{d?.targetsDate ? prettyW(d.targetsDate) : ""}）之後已賣出的 {noRebuy.map(name).join("、")}，這次不買回；下次判斷日（約 {d?.plan?.lastDecision ? prettyW(addWeekdays(d.plan.lastDecision, d.plan.every)) : "幾天後"}）目標還有它才會重新列入。空出的現金不轉去買別檔。</div>}
      {skipCodes.length > 0 && <div class="notice" style={{ fontSize: "12.5px", marginBottom: "8px" }} data-testid="dualreal-skipped">你設定這次先不買：{skipCodes.map((c) => <span key={c} style={{ marginRight: "8px", whiteSpace: "nowrap" }}>{name(c)} <button class="linkbtn" onClick={() => void setDualSkip(c, false, d?.targetsDate ?? "")}>✕ 取消</button></span>)}。空出來的現金不會轉去買別檔，下次判斷（新的目標配置）自動失效。</div>}
      {orders.length > 0 ? <>{d?.vetoes && d.vetoes.length > 0 && <div class="notice" style={{ fontSize: "12.5px", marginBottom: "8px" }} data-testid="dualreal-vetoes">新聞否決中：{d.vetoes.map((x) => `${x.name ?? x.code}（${x.reason}）`).join("、")}。這些不在下單清單裡，持有的會列在賣出。</div>}<DualFill key={orders.map((o) => `${o.side}${o.code}${o.shares}`).join(",")} orders={orders} groups={d?.groups} flags={flags} targetsDate={d?.targetsDate} onSkip={d?.targetsDate ? (c) => void setDualSkip(c, true, d.targetsDate!) : undefined} /></>
        : !d ? <div class="card muted" style={{ fontSize: "13px" }}>還沒有下載到雙引擎的資料，請確認網路後到「雙引擎」分頁按重新下載。</div>
        : !d.targets ? <div class="card muted" style={{ fontSize: "13px" }}>雙引擎還沒有目標配置（雲端每天傍晚更新），晚一點再來看。</div>
        : !twReady ? <div class="card muted" style={{ fontSize: "13px" }}>等台股收盤價下載完才能估算股數…</div>
        : <div class="card" style={{ fontSize: "13.5px" }} data-testid="dualreal-noorder">今天不用下單：持股和雙引擎的目標配置差距都小於淨值 {(DUAL_REAL.band * 100).toFixed(1)}%，也沒有持股跌破停損價。下次判斷約在 {d.plan?.lastDecision ? prettyW(addWeekdays(d.plan.lastDecision, d.plan.every)) : "幾天後"} 收盤後。</div>}
      </>}

      {pos.length > 0 && <>
        {!isAuto(etf) && <StaleNote codes={pos} manual tid="acct-stale" />}
        <div class="section-title"><span>目前持股</span><span>{pos.length} 檔・{(() => { const q = pos.map((p) => nowQ(p.code)).find(Boolean); return q ? `即時價 ${q.time.slice(0, 5)}` : asOfDay ? `${pretty(asOfDay)} 收盤價` : "收盤價"; })()}</span></div>
        <ModelCaveat codes={pos.map((p) => p.code)} />
        <ModelAnalysisButton codes={pos.map((p) => p.code)} name={(c) => pos.find((p) => p.code === c)?.name ?? c} kind="雙引擎實單・持股" label="現有持股分析" tid="model-analysis-dual-hold" paste />
        <div class="card" style={{ padding: "6px 10px" }} data-testid="dualreal-pos">
          <div class="muted" style={{ fontSize: "11.5px", padding: "2px 0 4px", borderBottom: "1px solid var(--line)", lineHeight: 1.6 }}>左：股數・均價（含手續費的買進平均價）・佔總值比重（目標比重）。右：報酬＝現價比均價漲跌；損益＝現價減均價乘股數，單位元。</div>
          {pos.sort((a, b) => (nowPx(b.code) ?? 0) * b.shares - (nowPx(a.code) ?? 0) * a.shares).map((p) => {
            const px = nowPx(p.code), val = (px ?? 0) * p.shares, w = v.nav > 0 ? val / v.nav : 0, tw = tgt?.[p.code] ?? 0;
            const r = px ? px / p.avgCost - 1 : NaN;
            return (
              <div class="row" style={{ justifyContent: "space-between", alignItems: "center", flexWrap: "nowrap", gap: "8px", padding: "6px 0", borderBottom: "1px solid var(--line)", fontSize: "13px" }}>
                <span style={{ flex: 1, minWidth: 0 }}>{p.name} <span class="muted num">{p.code}</span><GroupTag groups={d?.groups} code={p.code} /><PxPill code={p.code} q={live[p.code]?.date && live[p.code].date >= asOfDay ? live[p.code] : undefined} close={etfPrice(p.code)} /><ModelTag code={p.code} note /><ModelNoteText code={p.code} /><br /><span class="muted num" style={{ fontSize: "12px" }}>{p.shares.toLocaleString()} 股・均價 {fmtPrice(p.avgCost)} 元・佔 {(w * 100).toFixed(1)}%（目標 {(tw * 100).toFixed(1)}%）</span><br />{(() => { const st = stopOf(p, etf.stops).stop, pk = etf.trailed?.[p.code]; return <span class="num" style={{ fontSize: "12px" }} data-testid="dualreal-stop">停損 <b>{fmtPrice(st)}</b>{px && px <= st ? <b style={{ color: "#d32f2f", marginLeft: "6px" }} data-testid="dualreal-broke">{(etfPrice(p.code) ?? Infinity) <= st ? "收盤已跌破停損" : "盤中跌破停損・收盤仍在下面才賣"}</b> : null}<span class="muted">{pk !== undefined && Math.abs(trailStopPx(pk) - st) < 0.006 ? `・移動：最高 ${fmtPrice(pk)} −${TRAIL * 100}%` : "・預設成本 −10%"}</span></span>; })()}</span>
                <span class={`num ${cls(r)}`} style={{ textAlign: "right", whiteSpace: "nowrap", flex: "none" }}>{Number.isFinite(r) ? <>報酬 {fmtPct(r, 1)}</> : "—"}<br /><span style={{ fontSize: "12px" }}>{px ? <>損益 {signedMoney((px - p.avgCost) * p.shares)} 元</> : ""}</span></span>
              </div>
            );
          })}
        </div>
      </>}

      {!isAuto(etf) && <DualManual />}

      {etf.trades.length > 0 && <>
        <details open={tradesOpen} onToggle={(e) => setTradesOpen((e.currentTarget as HTMLDetailsElement).open)} data-testid="dualreal-trades-box">
          <summary class="section-title" style={{ cursor: "pointer", listStyle: "none" }}><span>{tradesOpen ? "▾" : "▸"} 成交紀錄</span><span>{etf.trades.filter((t) => !t.hidden).length} 筆・{tradesOpen ? "點一下收合" : "點一下展開"}</span></summary>
          {tradesOpen && <div class="card" style={{ padding: "6px 10px" }} data-testid="dualreal-trades">
            {[...etf.trades].reverse().filter((t) => showHidden || !t.hidden).map((t) => (
              <div class="row" style={{ justifyContent: "space-between", padding: "6px 0", borderBottom: "1px solid var(--line)", fontSize: "13px", flexWrap: "nowrap", opacity: t.hidden ? 0.55 : 1 }} data-testid={t.hidden ? "dualreal-trade-hidden" : "dualreal-trade"}>
                <TradeLine t={t} pnl={pnl[t.id]} over={over[t.id]} />{t.hidden && <span class="muted" style={{ fontSize: "11px", whiteSpace: "nowrap" }}>已隱藏・仍計入</span>}
                {/* 11/28 使用者：✕ 原本只隱藏、持股現金照算，開盤前誤記的單刪了帳還是錯 → 先問是不是沒成交（真正刪除），否則才只隱藏 */}
                <button class="iconbtn" style={{ width: "28px", height: "28px" }} aria-label="刪除這筆" data-testid="dualreal-trade-del" onClick={() => {
                  if (window.confirm(`${prettyW(t.date)} ${t.side === "buy" ? "買" : "賣"} ${t.name} ${t.shares.toLocaleString()} 股：這筆是記錯、其實沒有成交嗎？\n\n按「確定」＝真的刪除，持股、現金和損益一起還原。\n按「取消」＝不是記錯（下一步可選擇只從列表隱藏）。`)) void removeDualTrade(t.id);
                  else if (!t.hidden && window.confirm("只把這一列從列表隱藏？\n\n持股、現金和損益照這筆計算，不會變。")) void hideDualTrade(t.id);
                }}>✕</button>
              </div>
            ))}
            {etf.trades.some((t) => t.hidden) && <button class="linkbtn" style={{ fontSize: "12px", marginTop: "6px" }} onClick={() => setShowHidden(!showHidden)} data-testid="dualreal-show-hidden">{showHidden ? "收起已隱藏的成交" : `顯示已隱藏的 ${etf.trades.filter((t) => t.hidden).length} 筆（仍計入持股與現金；記錯的可在這裡真的刪除）`}</button>}
          </div>}
        </details>
      </>}
      <p class="muted" style={{ fontSize: "12px", lineHeight: 1.6 }}>{asOf ? `股數與損益用 ${prettyW(asOf)} 的收盤價估算。` : ""}雙引擎的回測偏樂觀（規則是看過資料後才組的），請以實際成交結果為準。以上為研究參考，非投資建議。</p>
    </div>
  );
}

/** 雙引擎的分類標籤（11/15 使用者）：成長型／低波動型／兩組都有；不在名單（要賣出的）顯示「已不在名單」 */
type DualGroups = Record<string, "growth" | "steady" | "both"> | undefined;
function GroupTag({ groups, code }: { groups: DualGroups; code: string }) {
  if (!groups) return null;
  const g = groups[code];
  const [txt, bg, fg] = g === "growth" ? ["成長型", "#fdecec", "#c0392b"] : g === "steady" ? ["低波動型", "#e8f1fb", "#2463a6"] : g === "both" ? ["成長＋低波動", "#f3e8fb", "#7a3fa6"] : ["已不在名單", "var(--hold-bg)", "var(--muted)"];
  return <span style={{ fontSize: "11px", padding: "1px 6px", borderRadius: "8px", background: bg, color: fg, whiteSpace: "nowrap", marginLeft: "4px", verticalAlign: "1px" }} data-testid="group-tag">{txt}</span>;
}

/** 帶入現價後的說明：報價太舊要講明，不要當成現在的價格 */
const filledNote = (q: LiveQuote) => { const a = quoteAge(q); return a.state === "stale" || a.state === "missed" ? `⚠ 帶入的是 ${a.clock} 的舊報價（${a.state === "stale" ? `已 ${a.min} 分鐘沒更新` : "還沒抓到收盤價"}），不是現在的價格，請改成你實際成交的價格。` : `已帶入現價（${a.state === "closed" ? "收盤價" : `即時價 ${a.clock}`}）。成交價請以你實際成交為準。`; };

/** 「帶入現價」：先重抓這幾檔的即時價，回傳目前價格與說明（盤中＝即時價；抓不到或收盤後＝最近收盤價） */
async function nowPrices(codes: string[]): Promise<{ px: Record<string, number>; note: string }> {
  try { await refreshLive(codes, [], true); } catch { /* 抓不到就用手上最新的價格 */ }
  const px: Record<string, number> = {};
  for (const c of codes) { const v = livePriceNow(c); if (v && v > 0) px[c] = v; }
  const q = codes.map((c) => getState().live[c]).find((x) => x && x.date === taipeiToday());
  const note = !Object.keys(px).length ? "抓不到價格，請手動填成交價。" : q ? filledNote(q) : "已帶入最新價格（目前沒有即時價，用的是最近的收盤價）。成交價請以你實際成交為準。";
  return { px, note };
}

/** 雙引擎實單的下單清單：勾選、改成實際的股數與成交價，一次記錄 */
/**
 * 要下的單每一筆的金額（11/26 使用者）：賣出寫「實收」（扣手續費與證交稅）和這筆賣出的損益（實收減平均成本×股數，平均成本已含買進手續費）；
 * 買進寫「應付」（含手續費）。費率和記帳一致（cashFlow：手續費 0.1425% 未打折、證交稅一般股票 0.3%／ETF 0.1%）。
 */
function OrderMoney({ side, code, shares, price, avgCost }: { side: "buy" | "sell"; code: string; shares: number; price: number; avgCost?: number }) {
  const amt = shares * price, net = cashFlow({ side, shares, price, code }), fee = amt * FEE;
  const n = (x: number) => Math.round(x).toLocaleString("zh-TW");
  if (side === "buy") return <div class="muted num" style={{ fontSize: "11.5px" }} data-testid="order-money">買進應付約 {n(-net)} 元（成交 {n(amt)}＋手續費 {n(fee)}）</div>;
  const tax = amt - fee - net, pnl = avgCost && avgCost > 0 ? net - avgCost * shares : NaN;
  return (
    <div class="num" style={{ fontSize: "11.5px" }} data-testid="order-money">
      <div class="muted">賣出實收約 {n(net)} 元（成交 {n(amt)}－手續費 {n(fee)}－證交稅 {n(tax)}）</div>
      {Number.isFinite(pnl) && <div class={cls(pnl)} style={{ fontWeight: 700 }} data-testid="order-pnl">這筆賣出{pnl < 0 ? "賠" : "賺"} {n(Math.abs(pnl))} 元（{fmtPct(net / (avgCost! * shares) - 1, 1)}，已扣買賣手續費與稅）</div>}
    </div>
  );
}

function DualFill({ orders, groups, flags = {}, onSkip, targetsDate, acct = "dual" }: { orders: DualOrder[]; groups?: DualGroups; flags?: Record<string, string>; onSkip?: (code: string) => void; targetsDate?: string; acct?: "dual" | "turn" }) {
  const acctTrades = (): EtfTrade[] => (acct === "turn" ? getState().turnAcct : getState().dualReal)?.trades ?? [];
  const addTrades = acct === "turn" ? addTurnAcctTrades : addDualTrades;
  // 11/24 使用者：和「我的實單」一樣，判斷日收盤後算出的單要等下一個交易日 09:00 開盤後才能記；同一天照清單只能記一次（剩下沒成交的隔天再記，或用「手動新增一筆成交」）
  // 11/28 使用者：清單標明是幾號的單，而且一律要等那天 09:00 開盤後才能記（以前判斷日的隔天之後就不限時間，清晨也能記到還沒成交的單）
  // 這張清單是「今天」的單（週末、休市日算下一個交易日），但不早於判斷日的下一個交易日；收盤後仍算今天（記今天的成交）
  const todayD = taipeiToday();
  const tradingDay = isTradingDay(todayD) ? todayD : nextWeekday(todayD);
  const judgeNext = targetsDate ? nextWeekday(targetsDate) : undefined;
  const tradeDay = judgeNext && judgeNext > tradingDay ? judgeNext : tradingDay;
  // 11/27 使用者：早上先記了出場清單的賣出，新清單（買進）就整張被「今天已記錄過」擋住。改成逐筆判斷：今天已經記過同一檔同方向的才擋，其他照常可記
  const todayTrades = useStore((s) => (acct === "turn" ? s.turnAcct : s.dualReal)?.trades.filter((t) => t.date === taipeiToday()) ?? []);
  const doneKey = new Set(todayTrades.map((t) => `${t.side}:${t.code}`));
  const gateOff = !!(globalThis as any).__srIgnoreOrderGate; // 自動測試用
  const quiet = useStore((s) => noQuotesToday(s.live, todayD)) && tradeDay === todayD && !gateOff; // 開盤後抓到的報價都不是今天的：臨時休市
  const early = !gateOff && (!openedOn(tradeDay) || quiet);
  const isDone = (o: { side: string; code: string }) => !gateOff && doneKey.has(`${o.side}:${o.code}`);
  const already = orders.length > 0 && orders.every(isDone);
  const fresh = (o: DualOrder) => ({ ...o, keep: !isDone(o), sharesText: String(o.shares), priceText: String(o.price) });
  const avgOf = useMemo(() => new Map(positions(acctTrades()).filter((p) => p.shares > 0).map((p) => [p.code, p.avgCost])), []); // 賣出損益用的平均成本（含買進手續費）
  const [rows, setRows] = useState(() => orders.map(fresh));
  const [err, setErr] = useState("");
  const [done, setDone] = useState("");
  const [pxMsg, setPxMsg] = useState("");
  const upd = (i: number, p: Partial<(typeof rows)[number]>) => setRows((prev) => prev.map((r, j) => (j === i ? { ...r, ...p } : r)));
  const fillLive = async (idx: number[]) => {
    setPxMsg("更新現價中…");
    const { px, note } = await nowPrices(idx.map((i) => rows[i].code));
    setRows((prev) => prev.map((r, j) => (idx.includes(j) && px[r.code] ? { ...r, priceText: String(px[r.code]) } : r)));
    setPxMsg(note);
  };
  const save = async () => {
    const off = !!(globalThis as any).__srIgnoreOrderGate;
    if (quiet && !off) return setErr(QUIET);
    if (early && !off) return setErr(`這是 ${prettyW(tradeDay!)} 要下的單，開盤（09:00）後才能記錄成交`);
    if (already && !off) return setErr("這張清單今天都記錄過了，同一筆不能再記一次");
    const dup = rows.filter((r) => r.keep && isDone(r));
    if (dup.length) return setErr(`${dup.map((r) => r.name).join("、")} 今天已經記過${dup[0].side === "buy" ? "買進" : "賣出"}，請取消勾選（真的又成交一次請用「手動新增一筆成交」）`);
    const ok = rows.filter((r) => r.keep);
    if (!ok.length) return setErr("請至少勾選一筆");
    if (ok.some((r) => !(Number(r.sharesText) > 0) || !(Number(r.priceText) > 0))) return setErr("股數和成交價都要大於 0");
    const heldNow = new Map(positions(acctTrades()).map((p) => [p.code, p.shares]));
    for (const r of ok) { // 賣出不能超過目前持股（超過的部分會被算成憑空多出來的現金）
      if (r.side !== "sell") continue;
      const h = heldNow.get(r.code) ?? 0;
      if (Number(r.sharesText) > h) return setErr(`${r.name} 賣出 ${Number(r.sharesText).toLocaleString()} 股超過目前持股 ${h.toLocaleString()} 股${h ? "，請改小" : "（這檔已經沒有持股，是不是已經記過這筆賣出了？），請取消勾選"}`);
      heldNow.set(r.code, h - Number(r.sharesText));
    }
    setErr("");
    await addTrades(ok.map((r) => ({ date: taipeiToday(), code: r.code, name: r.name, side: r.side, shares: Math.round(Number(r.sharesText)), price: Number(r.priceText) })), taipeiToday());
    setDone(`已記錄 ${ok.length} 筆成交。`);
  };
  const buys = rows.filter((r) => r.side === "buy").length, sells = rows.length - buys;
  return (
    <div class="card stack" data-testid="dualreal-orders">
      <div style={{ fontSize: "16px", fontWeight: 800 }} data-testid="dualreal-listday">📅 {prettyW(tradeDay)} 要下的單{targetsDate ? <span class="muted" style={{ fontSize: "12.5px", fontWeight: 400 }}>（依 {prettyW(targetsDate)} 收盤的判斷）</span> : null}</div>
      <div style={{ fontSize: "13.5px" }}>共 {rows.length} 筆：賣出 {sells} 筆、買進 {buys} 筆（先賣後買）。右邊兩格是「股數」和「股價」，用最近收盤價估算，可改成實際成交的股數與價格；沒成交的取消勾選。</div>
      <button class="btn secondary block" onClick={() => fillLive(rows.map((_, i) => i))} data-testid="dualreal-px-all">↻ 全部帶入現價</button>
      {pxMsg && <div class="muted" style={{ fontSize: "12px" }} data-testid="dualreal-px-msg">{pxMsg}</div>}
      {orders.some((o) => o.side === "buy") && <ModelAnalysisButton codes={[...new Set(orders.filter((o) => o.side === "buy").map((o) => o.code))]} name={(c) => orders.find((o) => o.code === c)?.name ?? c} tid={acct === "turn" ? "model-analysis-turn-buy" : "model-analysis-dual-buy"} kind={acct === "turn" ? "剛轉強實單・待買進" : "雙引擎實單・待買進"} label="待買進分析" paste />}
      {orders.length > 0 && <ModelCaveat codes={orders.map((o) => o.code)} />}
      {rows.map((r, i) => (
        <div class="row" style={{ gap: "6px", alignItems: "center", borderBottom: "1px solid var(--line)", paddingBottom: "6px" }} data-testid="dualreal-order">
          <input type="checkbox" checked={r.keep} disabled={isDone(r)} onChange={(e) => upd(i, { keep: (e.target as HTMLInputElement).checked })} aria-label={`記錄 ${r.name}`} />
          <div style={{ flex: 1, minWidth: 0, fontSize: "13px" }}>
            <b class={r.side === "buy" ? "up" : "down"}>{r.side === "buy" ? "買" : "賣"}</b> {r.name} <span class="muted num">{r.code}</span><GroupTag groups={groups} code={r.code} /><ActiveTag code={r.code} />{acct === "turn" && r.side === "buy" && <DisposalTag code={r.code} />}<ModelTag code={r.code} note /><ModelNoteText code={r.code} />
            <div class="muted" style={{ fontSize: "11.5px" }}>{r.reason}</div>
            {isDone(r) && <div style={{ fontSize: "11.5px", color: "var(--up, #2fb457)", fontWeight: 700 }} data-testid="dualreal-order-done">✅ 今天已記錄這筆{r.side === "buy" ? "買進" : "賣出"}</div>}
            <button class="linkbtn" style={{ fontSize: "11.5px", padding: 0, marginRight: "10px" }} onClick={() => fillLive([i])} data-testid="dualreal-px-one">↻ 帶入現價</button>
            {r.side === "buy" && onSkip && <button class="linkbtn" style={{ fontSize: "11.5px", padding: 0 }} onClick={() => onSkip(r.code)} data-testid="dualreal-skip">✕ 這次先不買</button>}
            {flags[r.code] && <div style={{ fontSize: "11.5px", color: "#b25e00", fontWeight: 700 }} data-testid="dualreal-flag">⚠ {flags[r.code]}</div>}
            {r.side === "buy" && <MaGapWarn code={r.code} always />}
            {Number(r.sharesText) > 0 && Number(r.priceText) > 0 && <OrderMoney side={r.side} code={r.code} shares={Number(r.sharesText)} price={Number(r.priceText)} avgCost={avgOf.get(r.code)} />}
          </div>
          <label style={{ width: "64px", fontSize: "11px", color: "var(--muted)" }}>股數（股）<input class="num" style={{ width: "100%", boxSizing: "border-box" }} inputMode="numeric" value={r.sharesText} onInput={(e) => upd(i, { sharesText: (e.target as HTMLInputElement).value })} aria-label="股數" /></label>
          <label style={{ width: "64px", fontSize: "11px", color: "var(--muted)" }}>股價（元）<input class="num" style={{ width: "100%", boxSizing: "border-box" }} inputMode="decimal" value={r.priceText} onInput={(e) => upd(i, { priceText: (e.target as HTMLInputElement).value })} aria-label="成交價" /></label>
        </div>
      ))}
      {err && <div class="error">{err}</div>}
      {done && <div class="notice" style={{ fontSize: "13px" }}>{done}</div>}
      {quiet && <div class="notice" style={{ fontSize: "13px" }} data-testid="order-quiet">⚠ {QUIET}</div>}
      {early && !quiet && <div class="notice" style={{ fontSize: "13px" }} data-testid="dualreal-early">⏰ 這是 {prettyW(tradeDay)} 要下的單：等 {prettyW(tradeDay)} 09:00 開盤、實際成交後才能記錄（開盤前不能先記，免得記到還沒成交的單）。</div>}
      {already && !done && <div class="notice" style={{ fontSize: "13px" }} data-testid="dualreal-already">✅ 這張清單今天都記錄過了，同一筆不能再記一次，免得重複下單。沒成交完的明天再記；真的還有別的成交，請用「手動新增一筆成交」。</div>}
      {!already && doneKey.size > 0 && orders.some(isDone) && <div class="muted" style={{ fontSize: "12.5px" }} data-testid="dualreal-partial">今天已記過的那幾筆不能再勾，其他的照常記錄。</div>}
      <button class="btn block" onClick={save} disabled={early || already} data-testid="dualreal-save">{quiet ? "今天沒有行情，不能記錄" : early ? `${prettyW(tradeDay!)} 開盤後才能記錄` : already ? "這張清單今天都記錄過了" : "記錄勾選的成交"}</button>
    </div>
  );
}

/** 預設成交日：今天；週末與休市日打開就用最近的交易日 */
const tradeDay = () => tradingDaysBack(taipeiToday(), 1)[0];
const doneText = (side: "buy" | "sell", r: { name: string; shares: number; price: number; date: string }) =>
  `已記錄：${side === "buy" ? "買進" : "賣出"} ${r.name} ${r.shares.toLocaleString()} 股 @${r.price.toLocaleString()}${r.date !== tradeDay() ? `（${prettyW(r.date)} 成交）` : ""}${side === "sell" ? "（賣出會減少持股；要新增持股請選「買進」）" : ""}`;
/** 12/23 使用者：可以補登前幾天的成交；預設今天、不能選未來 */
function TradeDate({ date, setDate }: { date: string; setDate: (d: string) => void }) {
  const iso = (d: string) => (/^\d{8}$/.test(d) ? `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}` : "");
  return <>
    <label class="field">成交日期<input type="date" value={iso(date)} max={iso(taipeiToday())} onInput={(e) => setDate((e.target as HTMLInputElement).value.replace(/-/g, ""))} data-testid="trade-date" /></label>
    {date !== tradeDay() && <div class="muted" style={{ fontSize: "12px", lineHeight: 1.6 }} data-testid="trade-date-note">補登過去的成交：0050 對照用那天的收盤價；之前每天已記下的淨值走勢不會重算。</div>}
  </>;
}

/** 雙引擎實單：手動補記一筆成交（清單以外的買賣、或股數不同時） */
function DualManual({ acct = "dual" }: { acct?: "dual" | "turn" }) {
  const [open, setOpen] = useState(false);
  const [side, setSide] = useState<"buy" | "sell">("buy");
  const [date, setDate] = useState(tradeDay()), [busy, setBusy] = useState(false), [suggest, setSuggest] = useState<{ code: string; name: string } | undefined>();
  const [code, setCode] = useState(""), [shares, setShares] = useState(""), [price, setPrice] = useState(""), [err, setErr] = useState(""), [done, setDone] = useState("");
  // 12/4 使用者：新增後沒有提示、買賣選擇停在上次的狀態 → 每次打開都預設「買進」，儲存後顯示剛記了什麼
  if (!open) return <>
    {done && <div class="notice" style={{ marginTop: "12px", fontSize: "13px" }} data-testid="manual-done">✅ {done}</div>}
    <button class="btn secondary block" style={{ marginTop: "12px" }} onClick={() => { setSide("buy"); setCode(""); setShares(""); setPrice(""); setErr(""); setDone(""); setDate(tradeDay()); setSuggest(undefined); setOpen(true); }} data-testid="dualreal-manual">手動新增一筆成交</button>
  </>;
  const save = async () => {
    const st = getState();
    const r = checkTrade({ code, side, shares, price, date }, st.prices, (acct === "turn" ? st.turnAcct : st.dualReal)?.trades ?? [], taipeiToday());
    setSuggest(r.ok ? undefined : r.suggest);
    if (!r.ok) return setErr(r.err);
    if (busy) return;
    setBusy(true);
    try { await (acct === "turn" ? addTurnAcctTrades : addDualTrades)([{ date: r.date, code: r.code, name: r.name, side, shares: r.shares, price: r.price, benchPrice: await benchCloseOn(r.date) }]); } finally { setBusy(false); }
    setDone(doneText(side, r));
    setOpen(false); setCode(""); setShares(""); setPrice(""); setErr("");
  };
  return (
    <div class="card stack" style={{ marginTop: "12px" }}>
      <div class="seg" role="group"><button aria-pressed={side === "buy"} onClick={() => setSide("buy")}>買進</button><button aria-pressed={side === "sell"} onClick={() => setSide("sell")}>賣出</button></div>
      <label class="field">代號<input value={code} onInput={(e) => setCode((e.target as HTMLInputElement).value)} placeholder="例如 2330" data-testid="manual-code" /></label>
      <div class="row" style={{ gap: "8px" }}>
        <label class="field" style={{ flex: 1 }}>股數<input inputMode="numeric" value={shares} onInput={(e) => setShares((e.target as HTMLInputElement).value)} data-testid="manual-shares" /></label>
        <label class="field" style={{ flex: 1 }}>成交價<input inputMode="decimal" value={price} onInput={(e) => setPrice((e.target as HTMLInputElement).value)} data-testid="manual-price" /></label>
        <label class="field" style={{ flex: 1 }}>{side === "buy" ? "購買金額" : "賣出金額"}<input data-testid="dualreal-amount" readOnly tabIndex={-1} value={tradeAmount(shares, price)} placeholder="股數×成交價" style={{ color: "var(--muted)" }} /></label>
      </div>
      <button class="linkbtn" style={{ alignSelf: "flex-start" }} onClick={async () => { const c = code.trim().toUpperCase(); if (!c) return setErr("先填代號"); const { px, note } = await nowPrices([c]); if (px[c]) { setPrice(String(px[c])); setErr(""); } else setErr(note); }} data-testid="dualreal-px-manual">↻ 帶入現價</button>
      <TradeDate date={date} setDate={setDate} />
      {err && <div class="error">{err}</div>}
      {suggest && <button class="btn secondary" onClick={() => { setCode(suggest.code); setSuggest(undefined); setErr(""); }} data-testid="trade-suggest">改成 {suggest.code} {suggest.name}</button>}
      <div class="row" style={{ gap: "8px" }}><button class="btn" style={{ flex: 1 }} onClick={save} data-testid="manual-save">記錄</button><button class="btn secondary" style={{ flex: 1 }} onClick={() => setOpen(false)}>取消</button></div>
    </div>
  );
}

const QUIET = "今天到現在沒有任何台股行情，可能臨時休市（例如颱風），所以先不開放記錄。如果其實有開盤，請按「帶入現價」重抓報價，或用「手動新增一筆成交」。";

/** 照 Claude 的清單填入實際成交 */
function PlanFill({ items, planKey, cash, stops, source, asOf, at }: { items: PlanItem[]; planKey: string; cash: number; stops: Record<string, number>; source: string; asOf?: string; at?: number }) {
  const fitted = useMemo(() => fitBudget(items, etfPrice, cash), [items]);
  // 這份建議是在下單前問的：你可能已經先下了單、記過了（11/20 使用者：「持股買賣搭不上，我已賣過」）。已經記錄過的筆預設取消勾選，並標出原因，免得重複記或賣到沒有的持股
  // 下單日固定是資料日的下一個交易日（以前用 orderDay，下單日收盤後會跳到再下一天，導致當天已記的成交沒被認出來）
  // 11/24 使用者：收盤後（13:30 起）才解析出的買賣，最早明天開盤後才能執行：下單日取「資料日下一個平日」和「解析當下的下一個可下單日」較晚者
  const since = asOf ? [nextWeekday(asOf), at ? orderDay(asOf, at) : ""].sort().at(-1)! : taipeiToday();
  // 11/24 使用者：明天要下的單，要等明天開盤後才能記；同一個下單日照建議記過一次，重新解析出新建議也不能再記
  const appliedDay = useStore((s) => s.aiEtf.appliedDay);
  const today0 = taipeiToday();
  const quiet = useStore((s) => noQuotesToday(s.live, today0)) && since === today0; // 臨時休市
  const early = !!asOf && (!openedOn(since) || quiet);
  const already = !!asOf && appliedDay === since;
  const doneNote = (it: PlanItem): string => {
    const tr = getState().aiEtf.trades;
    const sum = tr.filter((t) => t.code === it.code && t.side === it.side && t.date >= since).reduce((a, t) => a + t.shares, 0);
    if (sum > 0 && sum >= it.shares) return `你 ${prettyW(since)} 起已經記錄過${it.side === "buy" ? "買進" : "賣出"} ${sum.toLocaleString()} 股，已取消勾選`;
    if (it.side === "sell" && !(positions(tr).find((p) => p.code === it.code)?.shares ?? 0)) return "這檔目前已經沒有持股可賣，已取消勾選";
    return "";
  };
  const [rows, setRows] = useState(() => fitted.map((it) => { const done = doneNote(it); return { ...it, done, keep: !!etfPrice(it.code) && !done, price: String(etfPrice(it.code) ?? ""), shares: String(it.shares), stopText: it.stop ? String(it.stop) : "" }; }));
  const [err, setErr] = useState("");
  const [pxMsg, setPxMsg] = useState("");
  const upd = (i: number, p: Partial<(typeof rows)[number]>) => setRows((prev) => prev.map((r, j) => (j === i ? { ...r, ...p } : r)));
  // 「帶入現價」：先重抓這幾檔的即時價，再把目前價格填進成交價（盤中是即時價，收盤後是收盤價；抓不到即時價就用最近的收盤價並說明）
  const fillLive = async (idx: number[]) => {
    setPxMsg("更新現價中…");
    const codes = idx.map((i) => rows[i].code);
    try { await refreshLive(codes, [], true); } catch { /* 抓不到就用手上最新的價格 */ }
    const got: Record<number, number> = {};
    for (const i of idx) { const px = livePriceNow(rows[i].code); if (px && px > 0) got[i] = px; }
    setRows((prev) => prev.map((r, j) => (got[j] ? { ...r, price: String(got[j]) } : r)));
    const q = idx.map((i) => getState().live[rows[i].code]).find((x) => x && x.date === taipeiToday());
    setPxMsg(Object.keys(got).length ? (q ? filledNote(q) : "已帶入最新價格（目前沒有即時價，用的是最近的收盤價）。成交價請以你實際成交為準。") : "抓不到價格，請手動填成交價。");
  };
  const total = rows.filter((r) => r.keep).reduce((a, r) => a + (r.side === "buy" ? 1 : -1) * Number(r.shares) * Number(r.price), 0);
  const save = async () => {
    if (asOf && quiet) return setErr(QUIET);
    if (early) return setErr(`這份建議是 ${prettyW(since)} 要下的單，開盤（09:00）後才能記錄成交`);
    if (already) return setErr(`${prettyW(since)} 已經照建議記錄過成交，同一天不能再記一次`);
    const ok = rows.filter((r) => r.keep);
    if (!ok.length) return setErr("請至少勾選一筆");
    if (ok.some((r) => !(Number(r.shares) > 0) || !(Number(r.price) > 0))) return setErr("股數和成交價都要大於 0");
    const heldNow = new Map(positions(getState().aiEtf.trades).map((p) => [p.code, p.shares]));
    for (const r of ok) { // 賣出不能超過目前持股（超過的部分會被算成憑空多出來的現金）
      if (r.side !== "sell") continue;
      const h = heldNow.get(r.code) ?? 0;
      if (Number(r.shares) > h) return setErr(`${getState().prices[r.code]?.name ?? r.code} 賣出 ${Number(r.shares).toLocaleString()} 股超過目前持股 ${h.toLocaleString()} 股${h ? "，請改小" : "（這檔已經沒有持股，是不是已經記過這筆賣出了？），請取消勾選"}`);
      heldNow.set(r.code, h - Number(r.shares));
    }
    const today = tradeDay(); // 休市日、週末補記：算最近一個交易日的成交
    // 停損價：Claude 對「不動」持股給的，加上這次每筆買進填的
    const st = { ...stops };
    for (const r of ok) if (r.side === "buy" && Number(r.stopText) > 0) st[r.code] = Number(r.stopText);
    await addEtfTrades(ok.map((r) => ({ date: today, code: r.code, name: getState().prices[r.code]?.name ?? r.code, side: r.side, shares: Number(r.shares), price: Number(r.price) })), planKey, st, asOf ? since : undefined);
  };
  return (
    <div class="card stack" data-testid="plan-fill">
      <b>照 {source} 的建議下單後，在這裡填入實際成交</b>
      {asOf && <div class="muted" style={{ fontSize: "12px" }}>預填的成交價是 {prettyW(asOf)} 收盤價，請改成你 {prettyW(since)} 實際成交的價格。</div>}
      {early && quiet && <div class="notice" style={{ fontSize: "13px" }} data-testid="order-quiet">⚠ {QUIET}</div>}
      {early && !quiet && <div class="notice" style={{ fontSize: "13px" }} data-testid="plan-early">⏰ 這是 {prettyW(since)} 要下的單：等 {prettyW(since)} 09:00 開盤、實際成交後才能記錄。現在可以先看，儲存按鈕會在開盤後打開。</div>}
      {already && <div class="notice" style={{ fontSize: "13px" }} data-testid="plan-already">✅ 你 {prettyW(since)} 已經照 Claude 的建議記錄過成交了；重新解析出的新建議不能再記一次，免得重複下單。如果真的還有別的成交，請用「手動新增一筆成交」。</div>}
      {rows.length > 0 && rows.every((r) => r.done) && <div class="notice" style={{ fontSize: "13px" }} data-testid="plan-all-done">這份建議的買賣，你都已經記錄過了，不用再填。</div>}
      <button class="btn secondary block" onClick={() => fillLive(rows.map((_, i) => i))} data-testid="plan-px-all">↻ 全部帶入現價</button>
      {pxMsg && <div class="muted" style={{ fontSize: "12px" }} data-testid="plan-px-msg">{pxMsg}</div>}
      <ModelCaveat codes={items.map((x) => x.code)} />
      <div class="muted" style={{ fontSize: "12px", lineHeight: 1.6 }}>已帶入建議股數與最新收盤價，請改成你實際的成交價與股數；沒買的取消勾選。{fitted.some((x, i) => x.shares !== items[i]?.shares) ? "（建議超過可用現金，股數已等比例調低）" : ""}</div>
      {rows.map((r, i) => (
        <div class="import-row" style={{ padding: "8px 0" }}>
          <label class="check"><input type="checkbox" checked={r.keep} onChange={(e) => upd(i, { keep: (e.target as HTMLInputElement).checked })} />
            <span class={r.side === "buy" ? "up" : "down"}>{r.side === "buy" ? "買進" : "賣出"}</span> {getState().prices[r.code]?.name ?? r.code} <span class="muted num">{r.code}</span><ModelTag code={r.code} note />{r.side === "buy" && offListNow(r.code) && <OffTag />}<ModelNoteText code={r.code} /></label>
          <label class="field">股數<input inputMode="numeric" value={r.shares} onInput={(e) => upd(i, { shares: (e.target as HTMLInputElement).value })} /></label>
          <label class="field">成交價<input inputMode="decimal" value={r.price} onInput={(e) => upd(i, { price: (e.target as HTMLInputElement).value })} /></label>
          <button class="linkbtn" style={{ gridColumn: "1 / -1", justifySelf: "end" }} onClick={() => fillLive([i])} data-testid="plan-px-one">↻ 帶入現價</button>
          {r.side === "buy" && <label class="field" style={{ gridColumn: "1 / -1" }}>停損價（跌破會提醒，空白＝成本 −10%）<input inputMode="decimal" value={r.stopText} onInput={(e) => upd(i, { stopText: (e.target as HTMLInputElement).value })} data-testid="plan-stop" /></label>}
          {r.done && <div style={{ gridColumn: "1 / -1", fontSize: "12px", color: "#b25e00", fontWeight: 700 }} data-testid="plan-done">✅ {r.done}</div>}
          {r.reason && <div class="muted" style={{ gridColumn: "1 / -1", fontSize: "12px" }}>{r.reason}</div>}
        </div>
      ))}
      <div class="num" style={{ fontSize: "13px" }}>淨買進金額約 {fmtMoney(total)}（不含手續費）・可用現金 {fmtMoney(cash)}</div>
      {err && <div class="error">{err}</div>}
      <button class="btn block" onClick={save} disabled={early || already} data-testid="plan-save">{early && quiet ? "今天沒有行情，不能記錄" : early ? `${prettyW(since)} 開盤後才能記錄` : already ? "這個下單日已記錄過" : "我已照這樣成交，儲存"}</button>
    </div>
  );
}

/** 拍證券 App 的庫存畫面：手機內建文字辨識（免費、離線，11/12 使用者要求改掉付費的 Claude 辨識）後和自組 ETF 對帳，補記買賣 */
function PhotoImport({ suggested, planKey }: { suggested: Set<string>; planKey?: string }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [rows, setRows] = useState<(PhotoRow & { keep: boolean; sharesText: string; priceText: string })[] | null>(null);
  const [note, setNote] = useState("");

  // 12/2 使用者：可一次選多張（台股、美股分開截圖）；各張各自辨識再合併，同一檔只留第一張的
  const recognize = async (b64s: string[]) => {
    setBusy(true); setErr(""); setRows(null);
    try {
      const st = getState();
      const lookup = nameLookup([...positions(st.aiEtf.trades), ...st.holdings, ...st.tw.scored, ...st.etf.scored, ...Object.entries(st.prices).map(([code, p]) => ({ code, name: p?.name ?? "" }))]);
      const shots: OcrLine[][] = [];
      for (const b64 of b64s) shots.push(await recognizeText(b64));
      const merged = parseOcrShots(shots, lookup);
      const tw = merged.rows.filter((h) => h.code);
      if (!tw.length) return setErr(`截圖裡沒有辨識到持股。原因：${merged.rows.length ? "有讀到股票名稱，但對不到代號" : [...new Set(shots.map(ocrFailReason))].join("；")}。請換一張清楚的庫存截圖`);
      const diff = reconcilePhoto(getState().aiEtf, tw, etfPrice, suggested);
      if (!diff.length) return setErr("截圖和自組 ETF 的持股一樣，不用補記");
      setRows(diff.map((d) => ({ ...d, keep: d.suggested, sharesText: String(d.shares), priceText: d.price ? String(d.price) : "" })));
      setNote(`${b64s.length > 1 ? `${b64s.length} 張截圖合併，` : ""}辨識到 ${tw.length} 檔：${tw.map((h) => `${h.name || h.code} ${h.shares.toLocaleString()} 股`).join("、")}${merged.empty.length ? `（第 ${merged.empty.join("、")} 張沒有辨識到持股，已略過）` : ""}`);
    } catch (e) { setErr(explainError(e)); }
    finally { setBusy(false); }
  };
  // 自動測試用：把產生的截圖直接送進同一套流程
  useEffect(() => {
    (window as any).__srEtfImportBase64 = (b64: string) => recognize([b64]);
    (window as any).__srEtfImportBase64s = (l: string[]) => recognize(l);
    return () => { delete (window as any).__srEtfImportBase64; delete (window as any).__srEtfImportBase64s; };
  });
  const onPhoto = async (e: Event) => {
    const input = e.target as HTMLInputElement;
    const files = [...(input.files ?? [])];
    input.value = "";
    if (!files.length) return;
    const b64s: string[] = [];
    for (const f of files) {
      const b64 = await fileToBase64(f).catch(() => null);
      if (!b64) return setErr("讀不到這張照片，請再試一次");
      b64s.push(b64);
    }
    await recognize(b64s);
  };
  const upd = (i: number, p: Partial<NonNullable<typeof rows>[number]>) => setRows(rows!.map((r, j) => (j === i ? { ...r, ...p } : r)));
  const save = async () => {
    const ok = rows!.filter((r) => r.keep);
    if (!ok.length) return setErr("請至少勾選一筆");
    if (ok.some((r) => !(Number(r.sharesText) > 0) || !(Number(r.priceText) > 0))) return setErr("股數和成交價都要大於 0");
    const today = taipeiToday();
    const pending = planKey && getState().aiEtf.appliedKey !== planKey ? planKey : undefined;
    await addEtfTrades(ok.map((r) => ({ date: today, code: r.code, name: getState().prices[r.code]?.name ?? r.name, side: r.side, shares: Number(r.sharesText), price: Number(r.priceText) })), pending);
    setRows(null); setErr("");
  };

  return (
    <>
      <label class="btn secondary block" aria-disabled={busy} data-testid="etf-photo-btn">
        {busy ? "辨識中…" : "截圖匯入成交（手機辨識・免費，可多選）"}
        <input type="file" accept="image/*" multiple hidden disabled={busy} onChange={onPhoto} data-testid="etf-photo" />
      </label>
      {err && <div class="error">{err}</div>}
      {rows && (
        <div class="card stack" data-testid="etf-photo-review">
          <b>和截圖對帳後，要補記這些成交</b>
          <div class="muted" style={{ fontSize: "12px", lineHeight: 1.6 }}>
            多出來的股數記成買進、變少的記成賣出；成交價由截圖的平均成本推算，請對照證券 App 的成交紀錄修正。不在 Claude 建議裡的股票（可能是你其他的持股）預設不勾。截圖沒出現的股票不會自動賣出。
          </div>
          {note && <div class="muted" style={{ fontSize: "12px" }}>{note}</div>}
          {rows.map((r, i) => (
            <div class="import-row" style={{ padding: "8px 0" }}>
              <label class="check"><input type="checkbox" checked={r.keep} onChange={(e) => upd(i, { keep: (e.target as HTMLInputElement).checked })} />
                <span class={r.side === "buy" ? "up" : "down"}>{r.side === "buy" ? "買進" : "賣出"}</span> {r.name} <span class="muted num">{r.code}</span>{!r.suggested && <span class="muted" style={{ fontSize: "12px" }}>（不在建議裡）</span>}</label>
              <label class="field">股數<input inputMode="numeric" value={r.sharesText} onInput={(e) => upd(i, { sharesText: (e.target as HTMLInputElement).value })} /></label>
              <label class="field">成交價<input inputMode="decimal" value={r.priceText} onInput={(e) => upd(i, { priceText: (e.target as HTMLInputElement).value })} /></label>
            </div>
          ))}
          <div class="row"><button class="btn" style={{ flex: 1 }} onClick={save} data-testid="etf-photo-save">儲存勾選的成交</button><button class="btn secondary" onClick={() => setRows(null)}>取消</button></div>
        </div>
      )}
    </>
  );
}

/** 修改持股（12/2 使用者）：持股列按「修改」→ 直接改這一檔的股數與均價。記成兩筆對帳用的成交（見 engine/aiEtf.ts editPositionTrades），已實現損益不變，現金變動「舊成本 − 新成本」 */
function EditPosition({ draft, cash }: { draft?: { code: string; n: number }; cash: number }) {
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState(""), [shares, setShares] = useState(""), [avg, setAvg] = useState(""), [avg0, setAvg0] = useState("");
  const [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  const cur = open ? positions(getState().aiEtf.trades).find((p) => p.code === code && p.shares > 0) : undefined;
  useEffect(() => {
    if (!draft) return;
    const p = positions(getState().aiEtf.trades).find((x) => x.code === draft.code && x.shares > 0);
    if (!p) return;
    const a = String(Number(p.avgCost.toFixed(4)));
    setCode(draft.code); setShares(String(p.shares)); setAvg(a); setAvg0(a); setErr(""); setOpen(true);
    setTimeout(() => document.querySelector('[data-testid="pos-edit-form"]')?.scrollIntoView({ behavior: "smooth", block: "center" }), 80);
  }, [draft?.n]);
  if (!open || !cur) return null;
  const n = Number(shares.replace(/,/g, "")), a = avg === avg0 ? cur.avgCost : Number(avg.replace(/,/g, ""));
  const ok = Number.isInteger(n) && n >= 1 && Number.isFinite(a) && a > 0 && (n !== cur.shares || Math.abs(a - cur.avgCost) > 1e-6);
  const delta = ok ? cur.shares * cur.avgCost - n * a : 0; // 現金變動：舊成本 − 新成本（正＝現金增加）
  const save = async () => {
    if (!ok || busy) return;
    setBusy(true);
    try { await editEtfPosition(code, n, a); setOpen(false); }
    catch (e: any) { setErr(`儲存失敗：${e?.message ?? e}`); }
    finally { setBusy(false); }
  };
  const money = (x: number) => Math.round(Math.abs(x)).toLocaleString();
  return (
    <div class="card stack" data-testid="pos-edit-form">
      <b>修改 {cur.name} {code} 的持股</b>
      <div class="formgrid">
        <label class="field">股數<input inputMode="numeric" value={shares} onInput={(e) => setShares((e.target as HTMLInputElement).value)} data-testid="pos-edit-shares" /></label>
        <label class="field">均價（含手續費的每股成本）<input inputMode="decimal" value={avg} onInput={(e) => setAvg((e.target as HTMLInputElement).value)} data-testid="pos-edit-avg" /></label>
      </div>
      <div class="muted num" style={{ fontSize: "12.5px", lineHeight: 1.6 }} data-testid="pos-edit-preview">
        目前 {cur.shares.toLocaleString()} 股・均價 {fmtPrice(cur.avgCost)}（成本 {money(cur.shares * cur.avgCost)} 元）
        {ok && <><br />改成 {n.toLocaleString()} 股・均價 {fmtPrice(a)}（成本 {money(n * a)} 元）<br />
          {Math.abs(delta) < 1 ? "現金不變。" : <>現金會{delta > 0 ? "增加" : "減少"} <b>{money(delta)}</b> 元（目前 {money(cash)} 元 → {money(cash + delta)} 元）；要對上券商的現金，到上面資金水位按「改現金」。</>}</>}
      </div>
      <div class="muted" style={{ fontSize: "12px", lineHeight: 1.6 }}>只改這一檔現在的股數與均價，已實現的賺賠不變；成交紀錄會多兩列「✎ 修改持股」留底。要賣出請用「賣出」，這裡的股數至少 1 股。</div>
      {err && <div class="error">{err}</div>}
      <div class="row" style={{ gap: "8px" }}>
        <button class="btn" disabled={!ok || busy} onClick={() => void save()} data-testid="pos-edit-save">{busy ? "儲存中…" : "儲存修改"}</button>
        <button class="btn secondary" onClick={() => setOpen(false)} data-testid="pos-edit-cancel">取消</button>
      </div>
    </div>
  );
}

export interface SellDraft { code: string; shares: number; price?: number; n: number; side?: "buy" | "sell" }

function ManualTrade({ draft }: { draft?: SellDraft }) {
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState(tradeDay()), [busy, setBusy] = useState(false), [suggest, setSuggest] = useState<{ code: string; name: string } | undefined>();
  const [code, setCode] = useState(""), [side, setSide] = useState<"buy" | "sell">("buy"), [shares, setShares] = useState(""), [price, setPrice] = useState("");
  const [err, setErr] = useState(""), [done, setDone] = useState("");
  // 按持股列的「賣出」：打開表單，帶入代號、全部股數與現價，捲到表單
  useEffect(() => {
    if (!draft) return;
    setDate(tradeDay()); setSuggest(undefined); setOpen(true); setSide(draft.side ?? "sell"); setCode(draft.code); setShares(draft.side === "buy" ? "" : String(draft.shares)); setPrice(draft.price ? String(draft.price) : ""); setErr("");
    setTimeout(() => document.querySelector('[data-testid="etf-trade-form"]')?.scrollIntoView({ behavior: "smooth", block: "center" }), 80);
  }, [draft?.n]);
  if (!open) return <>
    {done && <div class="notice" style={{ fontSize: "13px" }} data-testid="manual-done">✅ {done}</div>}
    <button class="btn secondary block" onClick={() => { setSide("buy"); setCode(""); setShares(""); setPrice(""); setErr(""); setDone(""); setDate(tradeDay()); setSuggest(undefined); setOpen(true); }}>手動新增一筆成交</button>
  </>;
  const save = async () => {
    const r = checkTrade({ code, side, shares, price, date }, getState().prices, getState().aiEtf.trades, taipeiToday());
    setSuggest(r.ok ? undefined : r.suggest);
    if (!r.ok) return setErr(r.err);
    if (busy) return;
    setBusy(true);
    try { await addEtfTrades([{ date: r.date, code: r.code, name: r.name, side, shares: r.shares, price: r.price, benchPrice: await benchCloseOn(r.date) }]); } finally { setBusy(false); }
    setDone(doneText(side, r));
    setOpen(false); setCode(""); setShares(""); setPrice(""); setErr("");
  };
  return (
    <div class="card stack" data-testid="etf-trade-form">
      <div class="seg" role="group"><button aria-pressed={side === "buy"} onClick={() => setSide("buy")}>買進</button><button aria-pressed={side === "sell"} onClick={() => setSide("sell")}>賣出</button></div>
      <div class="formgrid">
        <label class="field">代號<input id="etf-code" value={code} onInput={(e) => { const v = (e.target as HTMLInputElement).value; setCode(v); const p = etfPrice(v.trim().toUpperCase()); if (p && !price) setPrice(String(p)); }} placeholder="例如 2330" /></label>
        <label class="field">股數<input id="etf-shares" inputMode="numeric" value={shares} onInput={(e) => setShares((e.target as HTMLInputElement).value)} /></label>
        <label class="field">成交價<input id="etf-price" inputMode="decimal" value={price} onInput={(e) => setPrice((e.target as HTMLInputElement).value)} /></label>
        <label class="field">{side === "buy" ? "購買金額" : "賣出金額"}（元）<input id="etf-amount" data-testid="etf-amount" readOnly tabIndex={-1} value={tradeAmount(shares, price)} placeholder="股數×成交價" style={{ color: "var(--muted)" }} /></label>
      </div>
      <button class="linkbtn" style={{ alignSelf: "flex-start" }} onClick={async () => { const c = code.trim().toUpperCase(); if (!c) return setErr("先填代號"); const { px, note } = await nowPrices([c]); if (px[c]) { setPrice(String(px[c])); setErr(""); } else setErr(note); }} data-testid="etf-px-manual">↻ 帶入現價</button>
      {side === "sell" && <div class="muted" style={{ fontSize: "12px", lineHeight: 1.6 }}>在券商 App 賣掉之後，把實際成交的股數和價格填在這裡；這裡只是記錄，不會真的下單。</div>}
      <TradeDate date={date} setDate={setDate} />
      {err && <div class="error">{err}</div>}
      {suggest && <button class="btn secondary" onClick={() => { setCode(suggest.code); setSuggest(undefined); setErr(""); }} data-testid="trade-suggest">改成 {suggest.code} {suggest.name}</button>}
      <div class="row"><button class="btn" style={{ flex: 1 }} onClick={save} data-testid="etf-trade-save">儲存</button><button class="btn secondary" onClick={() => setOpen(false)}>取消</button></div>
    </div>
  );
}

/** 自組 ETF 分頁：Claude 虛擬操作（預設）／我的實單紀錄 */
/** 點持股打開個股頁（和選股、持股頁同一個畫面）；左右箭頭切換同一組持股的上一檔、下一檔 */
let openStock: ((s: Scored, list?: Scored[]) => void) | undefined;
const ignoreClick = (e: any) => !!(e.target as HTMLElement)?.closest?.("button,input,select,a,label,summary");
function openPos(code: string, codes: string[], e?: any) {
  if (e && ignoreClick(e)) return;
  const s = findScored(code, "TW");
  if (!s || !openStock) return;
  openStock(s, codes.map((c) => findScored(c, "TW")).filter((x): x is Scored => !!x));
}

export function AiEtfScreen({ open }: { open?: (s: Scored, list?: Scored[]) => void } = {}) {
  openStock = open;
  type Mode = "compare" | "virtual" | "regime" | "ai" | "rule" | "realkeep" | "turn" | "turnplus" | "turnv2" | "turnrev" | "dual" | "dualplus" | "mom" | "fii" | "big" | "weekly" | "dualReal" | "turnReal" | "real";
  const [mode, setMode] = useState<Mode>(() => { try { const m = localStorage.getItem("aietfMode"); return m === "real" || m === "dualReal" || m === "turnReal" || m === "rule" || m === "realkeep" || m === "turn" || m === "turnplus" || m === "turnv2" || m === "turnrev" || m === "dual" || m === "dualplus" || m === "mom" || m === "fii" || m === "big" || m === "weekly" || m === "regime" || m === "ai" || m === "compare" ? m : "virtual"; } catch { return "virtual"; } });
  const pick = (m: Mode) => { setMode(m); try { localStorage.setItem("aietfMode", m); } catch { /* 不重要 */ } };
  // 11/18 使用者：底部「自組ETF」的紅點看不出在指哪裡。紅點是「我的實單」有持股跌破停損／被評離場，所以在子分頁「我的實單」按鈕上也標紅點與檔數
  useStore((s) => ({ e: s.aiEtf, p: s.prices, l: s.live, a: s.tw.asOf }));
  const realAlertN = new Set(etfAlertsNow().map((a) => a.code)).size;
  return (
    <div>
      <div class="seg tight" role="group" style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gridAutoFlow: "row", marginBottom: "10px" }}>
        <button aria-pressed={mode === "compare"} onClick={() => pick("compare")} data-testid="mode-compare">總評比</button>
        <button aria-pressed={mode === "weekly"} onClick={() => pick("weekly")} data-testid="mode-weekly">週報</button>
        <button aria-pressed={mode === "virtual"} onClick={() => pick("virtual")} data-testid="mode-virtual">Claude 虛擬</button>
        <button aria-pressed={mode === "regime"} onClick={() => pick("regime")} data-testid="mode-regime">攻守輪動</button>
        <button aria-pressed={mode === "ai"} onClick={() => pick("ai")} data-testid="mode-ai">AI 供應鏈</button>
        <button aria-pressed={mode === "rule"} onClick={() => pick("rule")} data-testid="mode-rule">實單規則</button>
        <button aria-pressed={mode === "realkeep"} onClick={() => pick("realkeep")} data-testid="mode-realkeep">實單＋續抱</button>
        <button aria-pressed={mode === "turn"} onClick={() => pick("turn")} data-testid="mode-turn">剛轉強</button>
        <button aria-pressed={mode === "turnplus"} onClick={() => pick("turnplus")} data-testid="mode-turnplus">剛轉強＋</button>
        <button aria-pressed={mode === "turnv2"} onClick={() => pick("turnv2")} data-testid="mode-turnv2">剛轉強 v2</button>
        <button aria-pressed={mode === "turnrev"} onClick={() => pick("turnrev")} data-testid="mode-turnrev">剛轉強 營收版</button>
        <button aria-pressed={mode === "dual"} onClick={() => pick("dual")} data-testid="mode-dual">雙引擎</button>
        <button aria-pressed={mode === "dualplus"} onClick={() => pick("dualplus")} data-testid="mode-dualplus">雙引擎＋（停用）</button>
        <button aria-pressed={mode === "mom"} onClick={() => pick("mom")} data-testid="mode-mom">強勢股</button>
        <button aria-pressed={mode === "fii"} onClick={() => pick("fii")} data-testid="mode-fii">外資買超</button>
        <button aria-pressed={mode === "big"} onClick={() => pick("big")} data-testid="mode-big">大型股</button>
        <button aria-pressed={mode === "real"} onClick={() => pick("real")} data-testid="mode-real" style={{ position: "relative" }}>我的實單{realAlertN > 0 && <span class="mode-dot" data-testid="mode-real-dot" aria-label={`有 ${realAlertN} 檔需要注意`}>{realAlertN}</span>}</button>
        <button aria-pressed={mode === "dualReal"} onClick={() => pick("dualReal")} data-testid="mode-dualreal">雙引擎實單</button>
        <button aria-pressed={mode === "turnReal"} onClick={() => pick("turnReal")} data-testid="mode-turnreal">剛轉強實單</button>
      </div>
      {(mode === "real" || mode === "dualReal" || mode === "turnReal") && <ReviewExport />}
      {(mode === "real" || mode === "dualReal" || mode === "turnReal") && <TrailSync />}
      {mode === "real" ? <RealEtfScreen /> : mode === "dualReal" ? <DualRealScreen /> : mode === "turnReal" ? <TurnAcctScreen /> : mode === "compare" ? <CompareView /> : mode === "weekly" ? <WeeklyView /> : <VirtualView key={mode} kind={mode} />}
    </div>
  );
}



// 11/28 使用者選範本 B＋C：上方「贏／輸 0050 排行」橫條，下方每組一張小走勢（原本全部疊在一起的大圖收進摺疊）
/** 範本 B：各組到今天為止贏／輸「自己同期、同進出的 0050」幾個百分點，由多到少 */
function CompareRank({ rows }: { rows: GroupRow[] }) {
  const rs = rows.filter((r) => r.ready && r.all).sort((a, b) => b.all!.diff - a.all!.diff);
  if (!rs.length) return null;
  const mx = Math.max(0.005, ...rs.map((r) => Math.abs(r.all!.diff)));
  return (
    <div class="card stack" style={{ padding: "10px 12px", gap: "7px" }} data-testid="compare-rank">
      {rs.map((r) => {
        const d = r.all!.diff, w = (Math.abs(d) / mx) * 50;
        return (
          <div key={r.key} class="row" style={{ gap: "8px", alignItems: "center", flexWrap: "nowrap", fontSize: "13px" }} data-testid="compare-rank-row">
            <span style={{ width: "6.2em", flexShrink: 0, overflow: "hidden", whiteSpace: "nowrap", textOverflow: "ellipsis" }}>{r.label}</span>
            <span class="muted num" style={{ width: "8.6em", flexShrink: 0, fontSize: "11px", whiteSpace: "nowrap" }}>{fmtPct(r.all!.ret, 1)}／{fmtPct(r.all!.bench, 1)}</span>
            <span style={{ flex: 1, minWidth: "40px", position: "relative", height: "14px" }}>
              <span style={{ position: "absolute", left: "50%", top: 0, bottom: 0, width: "1px", background: "var(--muted)" }} />
              <span style={{ position: "absolute", top: "2px", height: "10px", borderRadius: "3px", background: d >= 0 ? "var(--up)" : "var(--down)", width: `${Math.max(w, 0.8)}%`, ...(d >= 0 ? { left: "50%" } : { right: "50%" }) }} />
            </span>
            <b class={`num ${d >= 0 ? "up" : "down"}`} style={{ width: "4.4em", textAlign: "right", flexShrink: 0, fontSize: "12px" }}>{fmtPct(d, 1)}</b>
          </div>
        );
      })}
      <div class="muted" style={{ fontSize: "11.5px", lineHeight: 1.5 }}>右邊＝贏（紅）或輸（綠）同期、同進出的 0050 幾個百分點；名字旁是「組合報酬／同操作 0050」，和下面表格的「報酬」「同操作0050」一致。</div>
    </div>
  );
}

type MiniSeries = { label: string; pts: { date: string; r: number }[]; own: { date: string; r: number }[] };
/** 範本 C：每組一張小走勢，紫線＝組合、橘線＝同進出的 0050，兩線之間紅＝領先、綠＝落後 */
function CompareMinis({ series, rows }: { series: MiniSeries[]; rows: GroupRow[] }) {
  const diffOf = (label: string) => rows.find((r) => r.label === label)?.all?.diff ?? 0;
  const list = series.filter((x) => x.pts.length >= 1).sort((a, b) => diffOf(b.label) - diffOf(a.label));
  if (!list.length) return null;
  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: "8px" }} data-testid="compare-minis">
      {list.map((x) => {
        const own = new Map(x.own.map((p) => [p.date, p.r]));
        const pts = x.pts.map((p) => ({ d: p.date, a: p.r, b: own.get(p.date) ?? NaN })).filter((p) => Number.isFinite(p.b));
        const last = pts.at(-1), diff = last ? last.a - last.b : 0;
        const W = 160, H = 64, P = 3, n = pts.length;
        const vs = [0, ...pts.flatMap((p) => [p.a, p.b])];
        let lo = Math.min(...vs), hi = Math.max(...vs); const m = (hi - lo) * 0.08 || 0.01; lo -= m; hi += m;
        const X = (i: number) => P + (n > 1 ? i / (n - 1) : 0.5) * (W - 2 * P), Y = (v: number) => P + (1 - (v - lo) / (hi - lo)) * (H - 2 * P);
        const line = (k: "a" | "b") => pts.map((p, i) => `${i ? "L" : "M"}${X(i).toFixed(1)},${Y(p[k]).toFixed(1)}`).join("");
        return (
          <div key={x.label} class="card" style={{ padding: "8px", margin: 0, minWidth: 0 }} data-testid="compare-mini">
            <div class="row" style={{ justifyContent: "space-between", gap: "6px", fontSize: "12.5px", fontWeight: 700, flexWrap: "nowrap" }}>
              <span style={{ overflow: "hidden", whiteSpace: "nowrap", textOverflow: "ellipsis" }}>{x.label}</span>
              <span class={`num ${diff >= 0 ? "up" : "down"}`}>{fmtPct(diff, 1)}</span>
            </div>
            <div class="muted num" style={{ fontSize: "11px" }}>{pts[0] ? `${prettyW(pts[0].d).replace(/（.）/, "")} 起 ` : ""}{last ? `${fmtPct(last.a, 1)}／0050 ${fmtPct(last.b, 1)}` : ""}</div>
            {n >= 2 ? (
              <svg viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", height: "auto", display: "block" }} aria-label={`${x.label} 走勢`}>
                {pts.slice(1).map((p, k) => { const q = pts[k], win = q.a - q.b + p.a - p.b >= 0; return <path key={k} d={`M${X(k)},${Y(q.a)}L${X(k + 1)},${Y(p.a)}L${X(k + 1)},${Y(p.b)}L${X(k)},${Y(q.b)}Z`} fill={win ? "var(--up)" : "var(--down)"} fill-opacity="0.18" />; })}
                <line x1={P} x2={W - P} y1={Y(0)} y2={Y(0)} stroke="var(--line)" stroke-width="1" />
                <path d={line("b")} fill="none" stroke="var(--bench)" stroke-width="1.6" />
                <path d={line("a")} fill="none" stroke="var(--accent)" stroke-width="1.8" />
              </svg>
            ) : <div class="muted" style={{ fontSize: "11px", padding: "18px 0" }}>明天收盤後開始畫線</div>}
          </div>
        );
      })}
    </div>
  );
}

/** 週報（11/28 使用者：要在 App 裡看每週檢視）：讀 WEEKLY.md，最新一週直接展開，往下是歷史週報（點開看）。兩本實單是私人資料，不在這裡 */
function WeeklyView() {
  const wk = useStore((s) => s.weekly);
  const [busy, setBusy] = useState(false);
  const reload = async () => { setBusy(true); await refreshWeekly(); setBusy(false); };
  useEffect(() => { if (!wk || Date.now() - wk.fetchedAt > 30 * 60_000) void reload(); }, []);
  const weeks = useMemo(() => (wk?.text ?? "").split(/\n(?=## )/).filter((x) => x.startsWith("## ")), [wk?.text]);
  return (
    <div data-testid="weekly-view">
      <div class="card stack">
        <b>每週檢視（週報）</b>
        <div class="muted" style={{ fontSize: "12.5px", lineHeight: 1.6 }}>每週六 09:50 由 Claude 檢視後更新。內容：一、Claude 虛擬自組 ETF；四、影子評分；五、四因子名單；六、推薦實績；七、給你的建議。「我的實單」「雙引擎實單」「剛轉強實單」是你的私人資料，只在和 Claude 的對話裡檢視，不放在這裡。</div>
        {wk?.error && <div class="muted" style={{ fontSize: "12px" }}>{wk.error}</div>}
        <button class="btn secondary" onClick={reload} disabled={busy} data-testid="weekly-reload">{busy ? "下載中…" : "重新下載"}</button>
      </div>
      {!weeks.length ? <div class="card empty">{busy || !wk ? "週報下載中…" : "還沒有週報"}</div> : <>
        {/* 11/28 使用者：每週一筆、都可以收合展開；最新一週預設展開 */}
        <div class="section-title"><span>每週一筆（點標題收合／展開）</span><span>共 {weeks.length} 週</span></div>
        {weeks.map((w, i) => (
          <details key={w.split("\n")[0]} open={i === 0} class="card" style={{ fontSize: "13.5px", lineHeight: 1.7 }} data-testid={i === 0 ? "weekly-latest" : "weekly-old"}>
            <summary style={{ cursor: "pointer", fontWeight: 700, fontSize: "14.5px" }} data-testid="weekly-title">{i === 0 ? "🆕 " : ""}{w.split("\n")[0].replace(/^##\s*/, "")}</summary>
            <div style={{ marginTop: "8px" }}><Markdown text={w.split("\n").slice(1).join("\n")} /></div>
          </details>
        ))}
      </>}
    </div>
  );
}

/** 11/28 使用者：週六週檢視也要看「我的實單」「雙引擎實單」；12/4 再加「剛轉強實單」，變三本。三本帳只存在手機裡，所以按一下把三本帳複製成一段文字，貼給 Claude 對話 */
function ReviewExport() {
  const real = useStore((s) => s.aiEtf), dual = useStore((s) => s.dualReal), turn = useStore((s) => s.turnAcct);
  const [copied, setCopied] = useState<"" | "ok" | "fail">("");
  const pack = (e?: AiEtf, turnBook = false) => e && packBook(e, turnBook);
  const text = () => `【金雷達實單匯出・給週檢視】${new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 16).replace("T", " ")}（台北）\n請用這份資料做「我的實單」「雙引擎實單」「剛轉強實單」三本實單週檢視。trades 欄位：日期、代號、名稱、買賣、股數、成交價、當時 0050 價；effStops＝每檔持股目前實際停損價。\n` + JSON.stringify({ v: 2, real: pack(real), dual: pack(dual), turn: pack(turn, true) });
  return (
    <div class="row" style={{ gap: "8px", alignItems: "center", flexWrap: "wrap", margin: "0 0 10px" }}>
      <button class="btn secondary mini" onClick={() => copyText(text(), (ok) => setCopied(ok ? "ok" : "fail"))} data-testid="review-export">📋 複製三本實單給週檢視</button>
      <span class="muted" style={{ fontSize: "12px" }}>{copied === "ok" ? "已複製，貼到和 Claude 的對話就好" : copied === "fail" ? "複製失敗，請再按一次" : "週六檢視前貼給 Claude（只在對話裡分析，不會上傳到公開的地方）"}</span>
    </div>
  );
}

const SERIES_COLORS = ["#e5484d", "#3b8bef", "#2fb457", "#f0a020", "#a46be0", "#14b8c4", "#d9468f", "#8a7a2e", "#5b6ee1", "#111111", "#c2410c", "#0f766e", "#64748b"];
/** 總評比的走勢圖：全部組合（各自累積報酬）加一條 0050 對照，一張圖看每天誰領先 */
function CompareChart({ series, waiting = [] }: { series: { label: string; pts: { date: string; r: number }[]; own: { date: string; r: number }[]; hold: { date: string; r: number }[] }[]; waiting?: { label: string; note: string }[] }) {
  const [mode, setMode] = useState<"own" | "hold">("own");
  const [hide, setHide] = useState<Record<string, boolean>>({});
  const [sel, setSel] = useState("");
  const ok = series.filter((x) => x.pts.length >= 1);
  // 虛線 0050 是「被選取那一組」自己的對照（跟著該組買賣、現金一起算），預設第一組 Claude 虛擬
  const ref = ok.find((x) => x.label === sel) ?? ok[0];
  const bench = (mode === "hold" ? ref?.hold : ref?.own) ?? [];
  const dates = [...new Set([...ok.flatMap((x) => x.pts.map((p) => p.date)), ...bench.map((p) => p.date)])].sort();
  if (dates.length < 2) return <div class="card muted" style={{ fontSize: "13px" }} data-testid="compare-chart">走勢圖要至少兩天的資料，明天收盤後就會畫出來。{waiting.map((w) => <div key={w.label} data-testid="compare-waiting">{w.label}：{w.note}</div>)}</div>;
  const W = 340, H = 220, padL = 40, padR = 8, padT = 10, padB = 20, n = dates.length;
  const vis = ok.filter((x) => !hide[x.label]);
  const all = [...vis.flatMap((x) => x.pts.map((p) => p.r)), ...(hide["0050"] ? [] : bench.map((p) => p.r)), 0];
  let lo = Math.min(...all), hi = Math.max(...all);
  const m = (hi - lo) * 0.12 || 0.005; lo -= m; hi += m;
  const x = (d: string) => padL + (dates.indexOf(d) / (n - 1)) * (W - padL - padR);
  const y = (v: number) => padT + (1 - (v - lo) / (hi - lo)) * (H - padT - padB);
  const path = (pts: { date: string; r: number }[]) => pts.map((p, i) => `${i ? "L" : "M"}${x(p.date).toFixed(1)},${y(p.r).toFixed(1)}`).join("");
  const ticks = [0, 1, 2, 3].map((k) => lo + ((hi - lo) * k) / 3);
  const dateIdx = [...new Set([0, 1, 2, 3].map((k) => Math.round(((n - 1) * k) / 3)))];
  const last = (pts: { r: number }[]) => pts[pts.length - 1]?.r;
  const legend = [...ok.map((sx, i) => ({ label: sx.label, color: SERIES_COLORS[i % SERIES_COLORS.length], v: last(sx.pts), dash: false })), { label: "0050", color: "var(--fg)", v: last(bench), dash: true }];
  const pickRef = (label: string) => { setSel(label); setHide((h) => (h["0050"] ? { ...h, "0050": false } : h)); };
  return (
    <div class="card stack" style={{ padding: "12px" }} data-testid="compare-chart">
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="全部虛擬 ETF 與 0050 累積報酬走勢">
        {ticks.filter((t) => Math.abs(y(t) - y(0)) > 12).map((t) => <g key={t}>
          <line x1={padL} x2={W - padR} y1={y(t)} y2={y(t)} stroke="var(--line)" />
          <text x={padL - 4} y={y(t) + 3} font-size="10" fill="var(--muted)" text-anchor="end">{fmtPct(t, 1)}</text>
        </g>)}
        <line x1={padL} x2={W - padR} y1={y(0)} y2={y(0)} stroke="var(--fg)" stroke-opacity="0.5" stroke-dasharray="3 3" />
        <text x={padL - 4} y={y(0) + 3} font-size="10" font-weight="700" fill="var(--fg)" text-anchor="end">0%</text>
        {!hide["0050"] && bench.length > 0 && <path d={path(bench)} fill="none" stroke="var(--fg)" stroke-width="1.6" stroke-dasharray="5 3" />}
        {ok.map((sx, i) => !hide[sx.label] && <g key={sx.label}>
          <path d={path(sx.pts)} fill="none" stroke={SERIES_COLORS[i % SERIES_COLORS.length]} stroke-width="2" />
          {sx.pts.length === 1 && <circle cx={x(sx.pts[0].date)} cy={y(sx.pts[0].r)} r="3" fill={SERIES_COLORS[i % SERIES_COLORS.length]} />}
        </g>)}
        {dateIdx.map((i) => <text key={i} x={Math.min(W - padR - 8, Math.max(padL + 6, padL + (i / (n - 1)) * (W - padL - padR)))} y={H - 4} font-size="10" fill="var(--muted)" text-anchor="middle">{pretty(dates[i])}</text>)}
      </svg>
      <div class="muted" style={{ fontSize: "11px" }}>虛線 0050 是「目前選取那一組」自己的對照（跟著該組買賣、現金一起算）；點下面的組名就換成那一組的；「同操作」＝跟著該組每次買賣、現金一起算的 0050，「全買抱著」＝該組起始日把全部資金買 0050 抱著（不含手續費）。實線在虛線上方＝贏過 0050，和表格紅字一致。按 👁 可以顯示／隱藏那條線。</div>
      <div class="row" style={{ gap: "8px", alignItems: "center", fontSize: "12.5px" }} role="group" aria-label="0050 對照方式" data-testid="bench-mode">
        <span class="muted">0050 虛線：</span>
        <button class="chip" aria-pressed={mode === "own"} onClick={() => setMode("own")} data-testid="bench-own">同操作</button>
        <button class="chip" aria-pressed={mode === "hold"} onClick={() => setMode("hold")} data-testid="bench-hold">全買抱著</button>
      </div>
      <div class="row" style={{ gap: "8px 12px", flexWrap: "wrap", fontSize: "12.5px" }}>
        {legend.map((l) => {
          const isRef = !l.dash && l.label === ref?.label;
          return (
            <span key={l.label} class="chip" style={{ opacity: hide[l.label] ? 0.4 : 1, display: "inline-flex", alignItems: "center", gap: "6px", ...(isRef ? { outline: "2px solid var(--fg)", outlineOffset: "1px" } : {}) }} data-testid="compare-legend" data-ref={isRef ? "1" : undefined}>
              <button style={{ all: "unset", cursor: l.dash ? "default" : "pointer" }} onClick={() => { if (!l.dash) pickRef(l.label); }} data-testid="compare-pick" aria-pressed={isRef}>
                <b style={{ color: l.color }}>{l.dash ? "┅" : "━"}</b> {l.dash ? `0050（${ref?.label ?? ""}・${mode === "hold" ? "全買抱著" : "同操作"}）` : l.label} <span class={`num ${l.v !== undefined ? cls(l.v) : ""}`}>{l.v !== undefined ? fmtPct(l.v, 2) : "—"}</span>
              </button>
              <button style={{ all: "unset", cursor: "pointer", fontSize: "12px" }} onClick={() => setHide({ ...hide, [l.label]: !hide[l.label] })} aria-label={hide[l.label] ? `顯示 ${l.label}` : `隱藏 ${l.label}`} data-testid="compare-hide">👁</button>
            </span>
          );
        })}
        {waiting.map((w) => <span key={w.label} class="chip muted" style={{ display: "inline-flex", alignItems: "center", gap: "6px" }} data-testid="compare-waiting"><b style={{ color: "var(--muted)" }}>━</b> {w.label} <span>{w.note}</span></span>)}
      </div>
    </div>
  );
}

/** 虛擬 ETF 的更新時間：資料日、雲端什麼時候算好、手機什麼時候下載的、下次大約幾點更新 */
function UpdateStamp({ asOf, updatedAt, fetchedAt, lagging, stopped }: { asOf?: string; updatedAt?: number; fetchedAt?: number; lagging?: string[]; stopped?: string }) {
  const today = taipeiToday();
  const stamp = (t: number) => `${taipeiToday(t) === today ? "今天" : prettyW(taipeiToday(t))} ${taipeiClock(t)}`;
  // 今天是交易日、資料還停在之前：17:00 前說「今天約 17:00～17:30」，18:00 後還沒有就是延遲
  const todayPending = !!asOf && asOf < today && isTradingDay(today);
  const late = todayPending && taipeiHour() >= 18;
  const next = todayPending ? "今天" : asOf ? prettyW(addWeekdays(asOf, 1)) : "今天";
  return (
    <div class="date-hint" style={{ lineHeight: 1.6 }} data-testid="update-stamp">
      🕒 {asOf ? <>資料日 <b>{prettyW(asOf)}</b> 收盤</> : "還沒有收盤資料"}
      {updatedAt ? <>・更新於 <b class="num">{stamp(updatedAt)}</b></> : null}
      {fetchedAt ? <span class="muted">（手機下載 {stamp(fetchedAt)}）</span> : null}
      <br />
      {stopped ? <span data-testid="update-stopped">{stopped}</span> : late ? <span class="warn">今天的收盤更新比平常晚（通常 17:00～17:30），可以稍後按 ↻ 或「重新下載」</span>
        : <>下次更新：約 <b>{next} 17:00～17:30</b>（已跳過休市日；臨時休市順延）</>}
      {lagging?.length ? <><br /><span class="muted">還沒更新到最新資料日：{lagging.join("、")}</span></> : null}
    </div>
  );
}

/** 總評比：Claude 虛擬操作（第一組）和三個規則自動計算的觀察組合放在一起看，也和 0050 比 */
function CompareView() {
  const ruleG = useStore((s) => s.rule), keepG = useStore((s) => s.realKeep), turnG = useStore((s) => s.turn), turnPlusG = useStore((s) => s.turnPlus), turnV2G = useStore((s) => s.turnV2), turnRevG = useStore((s) => s.turnRev), momG = useStore((s) => s.mom), fiiG = useStore((s) => s.fii), bigG = useStore((s) => s.big), dualG = useStore((s) => s.dual), dualPlusG = useStore((s) => s.dualPlus);
  const myEtf = useStore((s) => s.aiEtf);
  const dualRealEtf = useStore((s) => s.dualReal); // 雙引擎實單（11/15 使用者要加進總評比）
  const turnRealEtf = useStore((s) => s.turnAcct); // 剛轉強實單（12/3 新增，12/3 使用者要在總評比看到）
  const myPrices = useStore((s) => s.prices);
  const realG = useMemo(() => { const v = valuate(myEtf, etfPrice); return realAsGroup(myEtf, { date: taipeiToday(), nav: Math.round(v.nav), bench: Math.round(v.bench) }); }, [myEtf, myPrices]);
  const dualRealG = useMemo(() => { if (!dualRealEtf) return undefined; const v = valuate(dualRealEtf, etfPrice); return realAsGroup(dualRealEtf, { date: taipeiToday(), nav: Math.round(v.nav), bench: Math.round(v.bench) }); }, [dualRealEtf, myPrices]);
  const turnRealG = useMemo(() => { if (!turnRealEtf) return undefined; const v = valuate(turnRealEtf, etfPrice); return realAsGroup(turnRealEtf, { date: taipeiToday(), nav: Math.round(v.nav), bench: Math.round(v.bench) }); }, [turnRealEtf, myPrices]);
  const virtual = useStore((s) => s.virtual), regime = useStore((s) => s.regime), aiG = useStore((s) => s.ai), steady = useStore((s) => s.steady);
  const [busy, setBusy] = useState(false);
  const reload = async () => { setBusy(true); await Promise.all([refreshVirtual(), refreshRegime(), refreshAi(), refreshRule(), refreshRealKeep(), refreshTurn(), refreshTurnPlus(), refreshTurnV2(), refreshTurnRev(), refreshMom(), refreshFii(), refreshBig(), refreshDual(), refreshDualPlus(), refreshSteady()]); setBusy(false); };
  useEffect(() => { const old = (x?: { fetchedAt: number }) => !x || Date.now() - x.fetchedAt > 10 * 60_000; if (old(virtual) || old(regime) || old(aiG) || old(ruleG) || old(keepG) || old(turnG) || old(turnPlusG) || old(turnV2G) || old(turnRevG) || old(momG) || old(fiiG) || old(bigG) || old(dualG) || old(dualPlusG) || !steady) reload(); }, []);
  const groups = [
    { key: "virtual", label: "Claude 虛擬操作（第一組，Claude 每天判斷）", short: "Claude 虛擬", v: virtual?.data, bt: undefined as string | undefined },
    { key: "regime", label: "攻守輪動（Claude 自訂規則）", short: "攻守輪動", v: regime?.data, bt: "R1_regime" },
    { key: "ai", label: "AI 供應鏈（Claude 設計，不放 0050）", short: "AI 供應鏈", v: aiG?.data, bt: "AI5_min1" },
    { key: "rule", label: "實單規則（我的實單的選股規則）", short: "實單規則", v: ruleG?.data, bt: "U1_real" },
    { key: "realkeep", label: "實單規則＋續抱（換股時賺錢且在 60 日線上的留著，11/30 新增）", short: "實單＋續抱", v: keepG?.data, bt: undefined as string | undefined },
    { key: "turn", label: "剛轉強（買進價 −8% 停損＋最高價 −12% 移動停損，12/3 起）", short: "剛轉強", v: turnG?.data, bt: "S1_trail12" },
    { key: "turnplus", label: "剛轉強＋Claude 否決（同規則，Claude 查新聞否決的新股票不買，11/30 新增）", short: "剛轉強＋", v: turnPlusG?.data, bt: undefined as string | undefined },
    { key: "turnv2", label: "剛轉強 v2（40 日線濾網＋移動停損 12%＋每天最多 4 檔，11/30 新增）", short: "剛轉強 v2", v: turnV2G?.data, bt: "T4_turnV2" },
    { key: "turnrev", label: "剛轉強 營收版 TURN+（剛轉強 v2＋近 3 月營收年增 > 0＋每天最多 2 檔，12/6 新增）", short: "剛轉強 營收版", v: turnRevG?.data },
    { key: "dual", label: "雙引擎（成長組五成＋低波動組五成，11/13 起算）", short: "雙引擎", v: dualG?.data, bt: "D1_dual" },
    { key: "dualplus", label: "雙引擎＋（12/19 使用者停用，只留停用前的歷史；外資條件＋Claude 新聞否決＋候選限定選股頁買入，11/17 起算）", short: "雙引擎＋", v: dualPlusG?.data, bt: "D4_dualPlus" },
    { key: "mom", label: "強勢股（20 日漲 20%＋創新高＋量增，移動停損 8%，大盤濾網）", short: "強勢股", v: momG?.data, bt: "M7_momRegime40" },
    { key: "fii", label: "外資買超組（近 20 日外資買超最多前 10 檔，每 5 日換）", short: "外資買超", v: fiiG?.data, bt: "F1_fii20" },
    { key: "big", label: "大型股組（成交金額前 50 大等權，每 5 日換，0050 跌破 60 日線放現金）", short: "大型股", v: bigG?.data, bt: "B1_big50" },
    { key: "real", label: "我的實單（你實際的買賣，從第一筆成交起算）", short: "我的實單", v: realG, bt: undefined as string | undefined, real: true },
    { key: "dualreal", label: "雙引擎實單（你照雙引擎＋實際的買賣，從第一筆成交起算）", short: "雙引擎實單", v: dualRealG, bt: undefined as string | undefined, real: true },
    { key: "turnreal", label: "剛轉強實單（你照剛轉強＋實際的買賣，從第一筆成交起算）", short: "剛轉強實單", v: turnRealG, bt: undefined as string | undefined, real: true },
  ].filter((g) => !g.real || g.v) as { key: string; label: string; short: string; v?: VirtualEtf; bt?: string; real?: boolean }[];
  const cmp = compareGroups(groups.map((g) => ({ key: g.key, label: g.short, v: g.v, noCommon: g.real })));
  const asOf = cmp.rows.filter((r) => r.key !== "real" && r.key !== "dualreal" && r.key !== "turnreal").map((r) => r.asOf ?? "").sort().at(-1);
  // AI5_min1 是 11/9 新增的回測鍵：雲端回測還沒重算前先用原本的 AI2_cap
  const bt = (key?: string) => steady?.data.strategies.find((x) => x.key === key) ?? (key === "AI5_min1" ? steady?.data.strategies.find((x) => x.key === "AI2_cap") : undefined);
  const th = { padding: "4px 6px", textAlign: "right" as const, fontWeight: 600, whiteSpace: "nowrap" as const };
  const td = { padding: "6px", textAlign: "right" as const, whiteSpace: "nowrap" as const };
  const Row = ({ r, same }: { r: GroupRow; same: boolean }) => {
    const p = same ? r.same : r.all;
    return (
      <tr style={{ borderTop: "1px solid var(--line)" }}>
        <td style={{ ...td, textAlign: "left", whiteSpace: "normal", fontWeight: 600 }}>{r.label}</td>
        {r.ready && p ? <>
          <td class={`num ${cls(p.ret)}`} style={td}>{fmtPct(p.ret, 2)}</td>
          <td class={`num ${cls(p.bench)}`} style={td}>{fmtPct(p.bench, 2)}</td>
          <td class={`num ${cls(p.diff)}`} style={td}>{fmtPct(p.diff, 2)}</td>
          <td class={`num ${cls(p.holdRet ?? 0)}`} style={td} data-testid="hold-cell">{p.holdRet !== undefined ? <>{fmtPct(p.holdRet, 2)}<div class={`num ${cls(p.holdDiff ?? 0)}`} style={{ fontSize: "11px" }}>{(p.holdDiff ?? 0) >= 0 ? "贏 " : "輸 "}{fmtPct(p.holdDiff ?? 0, 2)}</div></> : "—"}</td>
          <td class={`num ${cls(p.maxDd)}`} style={td}>{fmtPct(p.maxDd, 2)}</td>
          <td class="num muted" style={td}>{p.days}</td>
        </> : <td colSpan={6} class="muted" style={{ ...td, textAlign: "left" }}>{r.ready ? "同期還沒有資料" : r.start ? `${prettyW(r.start)} 起算，第一批成交後開始累積` : "尚未下載"}</td>}
      </tr>
    );
  };
  const readyAll = cmp.rows.filter((r) => r.ready && r.all);
  const lead = [...readyAll].sort((a, b) => (b.all!.diff) - (a.all!.diff))[0];
  return (
    <div data-testid="compare-view">
      <div class="card stack" data-testid="compare-summary">
        <b>虛擬 ETF 總評比</b>
        <UpdateStamp asOf={asOf} updatedAt={Math.max(0, ...groups.filter((g) => !g.real).map((g) => g.v?.updatedAt ?? 0)) || undefined} fetchedAt={Math.max(0, ...[virtual, regime, aiG, ruleG].map((x) => x?.fetchedAt ?? 0)) || undefined} lagging={groups.filter((g) => !g.real && g.v?.asOf && asOf && g.v.asOf < asOf).map((g) => `${g.short}（${prettyW(g.v!.asOf)}）`)} />
        <div class="muted" style={{ fontSize: "12px", lineHeight: 1.6 }}>
          十組虛擬組合各用虛擬 50 萬，每組也和「同樣的錢買 0050」比。{realG ? <>「我的實單」是你實際的買賣，從第一筆成交 {prettyW(realG.start)} 起算（中途存提款用時間加權報酬扣掉，淨值是你打開 App 時記下的，沒打開的日子會跳過）。</> : <>「我的實單」有成交紀錄後會一起列進來。</>}{dualRealG ? <>「雙引擎實單」是你照雙引擎＋實際的買賣，從第一筆成交 {prettyW(dualRealG.start)} 起算，可以和「雙引擎＋」（同樣規則的模擬）直接比，差距就是零股、成交價與手續費的影響。</> : <>「雙引擎實單」有成交紀錄後也會一起列進來。</>}{turnRealG ? <>「剛轉強實單」是你照剛轉強規則實際的買賣，從第一筆成交 {prettyW(turnRealG.start)} 起算，可以和「剛轉強」（同樣規則的模擬）直接比。</> : <>「剛轉強實單」有成交紀錄後也會一起列進來（目前還沒有成交）。</>}{asOf ? <>資料日 {prettyW(asOf)} 收盤。</> : null}
          {lead && readyAll.length > 1 ? <> 目前比 0050 領先最多的是 <b>{lead.label}</b>（{fmtPct(lead.all!.diff, 2)}）。</> : null}
          起算日不同（Claude 虛擬 10/19；雙引擎 11/13 起、第一批成交 11/16（雙引擎＋ 11/17 起）；其他七組 10/23 起、第一批成交約 10/26），累積天數少時差距主要是雜訊，不要當結論。
        </div>
        <button class="btn secondary" onClick={reload} disabled={busy} data-testid="compare-reload">{busy ? "更新中…" : "重新下載全部"}</button>
      </div>

      <div class="section-title"><span>贏／輸 0050 排行</span><span>到今天為止</span></div>
      <CompareRank rows={cmp.rows} />

      {/* 11/28 使用者：原本的疊圖要保留、直接顯示（不收摺疊），放在排行和每組小走勢之間 */}
      <div class="section-title" data-testid="compare-all-lines"><span>每天走勢圖（全部疊在一起）</span><span>累積報酬</span></div>
      <CompareChart
        waiting={groups.filter((g) => g.v && !g.v.nav.length && !g.real).map((g) => ({ label: g.short, note: `${prettyW(g.v!.asOf ? addWeekdays(g.v!.asOf, 1) : g.v!.start)} 收盤後開始畫線` }))}
        series={groups.filter((g) => g.v && g.v.nav.length).map((g) => ({ label: g.short, pts: g.v!.nav.map((p) => ({ date: p.date, r: g.v!.budget ? p.nav / g.v!.budget - 1 : 0 })), own: g.v!.nav.map((p) => ({ date: p.date, r: g.v!.budget ? p.bench / g.v!.budget - 1 : 0 })), hold: (() => { const c = cmp.closes, p0 = c.get(g.v!.nav[0].date); return p0 ? g.v!.nav.filter((p) => c.has(p.date)).map((p) => ({ date: p.date, r: c.get(p.date)! / p0 - 1 })) : []; })() }))}
      />

<div class="muted" style={{ fontSize: "12px", lineHeight: 1.6, margin: "6px 4px 0" }}>圖上每條線都從自己的起始日 0% 出發；虛線 0050 預設是 Claude 虛擬組的對照（10/19 起）；點下面的組名，虛線會換成那一組自己的 0050 對照，實線在虛線上方＝贏過 0050（和表格紅字一致）。線的右端數字＝下面表格第一欄「報酬」。</div>

      <div class="section-title"><span>每組走勢</span><span>實線組合・虛線同操作 0050</span></div>
      <CompareMinis rows={cmp.rows} series={groups.filter((g) => g.v && g.v.nav.length).map((g) => ({ label: g.short, pts: g.v!.nav.map((p) => ({ date: p.date, r: g.v!.budget ? p.nav / g.v!.budget - 1 : 0 })), own: g.v!.nav.map((p) => ({ date: p.date, r: g.v!.budget ? p.bench / g.v!.budget - 1 : 0 })) }))} />



      <div class="section-title"><span>各組從自己的起始日算起</span><span>報酬為相對起始資金</span></div>
      <div class="card" style={{ padding: "6px 8px", overflowX: "auto" }} data-testid="compare-all">
        <table style={{ width: "100%", fontSize: "13px", borderCollapse: "collapse" }}>
          <thead><tr class="muted"><th style={{ ...th, textAlign: "left" }}>組合</th><th style={th}>報酬</th><th style={th}>同操作0050</th><th style={th}>贏/輸</th><th style={th}>全買0050</th><th style={th}>最大回檔</th><th style={th}>天數</th></tr></thead>
          <tbody>{cmp.rows.map((r) => <Row r={r} same={false} />)}</tbody>
        </table>
      </div>

<div class="muted" style={{ fontSize: "12px", lineHeight: 1.6, margin: "6px 4px 0" }}>「同操作0050」：每次買賣都把同樣金額同時買賣 0050，現金部分也一樣放著不動。所以每組買進的比例、買賣的時間不同，數字不會一樣；「贏/輸」是和這個對照比的。「全買0050」＝該組起始日把全部資金一次買 0050 抱著（不含手續費），下面小字是組合報酬和它的差，所有組用同一條 0050 價格，只差在起始日。</div>

      {cmp.commonFrom && cmp.rows.filter((r) => r.same).length >= 2 && <>
        <div class="section-title"><span>同期比較</span><span>{prettyW(cmp.commonFrom)} 起</span></div>
        <div class="card" style={{ padding: "6px 8px", overflowX: "auto" }} data-testid="compare-same">
          <table style={{ width: "100%", fontSize: "13px", borderCollapse: "collapse" }}>
            <thead><tr class="muted"><th style={{ ...th, textAlign: "left" }}>組合</th><th style={th}>報酬</th><th style={th}>同操作0050</th><th style={th}>贏/輸</th><th style={th}>全買0050</th><th style={th}>最大回檔</th><th style={th}>天數</th></tr></thead>
            <tbody>{cmp.rows.map((r) => <Row r={r} same />)}</tbody>
          </table>
        </div>
      </>}

      <div class="section-title"><span>規則的 2 年回測（參考）</span><span>{steady ? `${pretty(steady.data.from)}～${pretty(steady.data.to)}` : "下載中…"}</span></div>
      <div class="card" style={{ padding: "6px 8px", overflowX: "auto" }} data-testid="compare-bt">
        <table style={{ width: "100%", fontSize: "13px", borderCollapse: "collapse" }}>
          <thead><tr class="muted"><th style={{ ...th, textAlign: "left" }}>組合</th><th style={th}>年化</th><th style={th}>最大回檔</th><th style={th}>夏普</th></tr></thead>
          <tbody>
            {groups.filter((g) => !g.real).map((g) => { const b = bt(g.bt); return (
              <tr style={{ borderTop: "1px solid var(--line)" }}>
                <td style={{ ...td, textAlign: "left", whiteSpace: "normal", fontWeight: 600 }}>{g.short}</td>
                {g.bt ? (b ? <>
                  <td class={`num ${cls(b.cagr)}`} style={td}>{fmtPct(b.cagr, 1)}</td><td class={`num ${cls(b.maxDd)}`} style={td}>{fmtPct(b.maxDd, 1)}</td><td class="num" style={td}>{b.sharpe.toFixed(2)}</td>
                </> : <td colSpan={3} class="muted" style={{ ...td, textAlign: "left" }}>下載中…</td>) : <td colSpan={3} class="muted" style={{ ...td, textAlign: "left" }}>{g.key === "virtual" ? "沒有回測：由 Claude 每天判斷，不是固定規則" : "還沒有雲端回測，回測結果寫在該分頁的說明裡"}</td>}
              </tr>
            ); })}
            {(() => { const b = bt("0050"); return b && (
              <tr style={{ borderTop: "1px solid var(--line)" }}>
                <td style={{ ...td, textAlign: "left", fontWeight: 600 }}>只抱 0050</td>
                <td class={`num ${cls(b.cagr)}`} style={td}>{fmtPct(b.cagr, 1)}</td><td class={`num ${cls(b.maxDd)}`} style={td}>{fmtPct(b.maxDd, 1)}</td><td class="num" style={td}>{b.sharpe.toFixed(2)}</td>
              </tr>
            ); })()}
          </tbody>
        </table>
      </div>
      <div class="muted" style={{ fontSize: "12px", lineHeight: 1.6, marginTop: "6px" }}>回測是用過去約 2 年的實際行情模擬（含手續費與證交稅），規則是看過回測後才定的，而且這段時間大多是多頭，不保證未來。Claude 虛擬操作每天依消息與判斷調整，沒有固定規則，所以沒有回測。上面「實際觀察」才是之後真正的成績。</div>
    </div>
  );
}

/** Claude 每個交易日自動操作的虛擬資金（唯讀） */
/** 調整時程：多久判斷一次、最近一次與下次的判斷日與成交日、原則（規則組合與 Claude 虛擬操作都有，讓每一組都標清楚） */
function SchedulePlanView({ v, isClaude }: { v: VirtualEtf; isClaude: boolean }) {
  const md = (d: string) => prettyW(d);
  let body: preact.ComponentChildren;
  if (isClaude) {
    const next = v.asOf ? addWeekdays(v.asOf, 1) : undefined;
    body = <>
      <div><b>調整頻率</b>：不固定，Claude 每個交易日收盤後檢視一次，沒有明確理由就不動</div>
      {v.asOf && <div><b>最近一次檢視</b>：{md(v.asOf)} 收盤後・<b>下次檢視</b>：約 {md(next!)} 收盤後</div>}
      <div class="muted"><b>原則</b>：前一天收盤後下委託，隔天以開盤價成交（限價沒碰到就不買）；單日換股不超過 2 檔；收盤跌破停損價就排隔天開盤賣出；已計手續費與證交稅。</div>
    </>;
  } else if (v.plan) {
    const { every, lastDecision, band } = v.plan;
    const freq = every === 1 ? "每個交易日" : `每 ${every} 個交易日（約${every === 5 ? "每週" : every === 20 ? "每月" : ""}）`;
    const nextDecide = lastDecision ? addWeekdays(lastDecision, every) : undefined;
    body = <>
      <div><b>調整頻率</b>：{freq}收盤後重新判斷一次</div>
      {lastDecision && <div><b>最近一次判斷</b>：{md(lastDecision)} 收盤後 → {md(addWeekdays(lastDecision, 1))} 收盤價成交</div>}
      {nextDecide && <div><b>下次判斷</b>：約 {md(nextDecide)} 收盤後 → 約 {md(addWeekdays(nextDecide, 1))} 收盤價成交</div>}
      <div class="muted"><b>原則</b>：從 {pretty(v.start)} 起算，第一次判斷在開始日後的第一個交易日；每次判斷當天收盤後算出目標持股，隔一個交易日以收盤價成交；目標和現有持股差距小於淨值 {(band * 100).toFixed(1)}% 就不動（避免零碎交易）；已計手續費與證交稅。下次日期只排除週末，遇國定假日會順延。</div>
    </>;
  } else {
    body = <div class="muted">調整時程要等下一次更新（約 17:00）才會顯示。</div>;
  }
  return <div class="muted" style={{ fontSize: "12px", lineHeight: 1.7 }} data-testid="virtual-schedule">📅 {body}</div>;
}

/** 每日損益：組合和同樣的錢買 0050 每天賺賠多少（金額與 %），差距就是當天贏或輸 0050 多少；盤中有即時價時多一列「今日盤中」 */
function DailyCompare({ v, liveNav, liveBench }: { v: VirtualEtf; liveNav?: number; liveBench?: number }) {
  const pts = v.nav;
  if (!pts.length) return null;
  const rows = pts.map((p, i) => {
    const prev = i > 0 ? pts[i - 1] : { nav: v.budget, bench: v.budget };
    return { date: p.date, d: p.nav - prev.nav, dp: prev.nav ? p.nav / prev.nav - 1 : 0, b: p.bench - prev.bench, bp: prev.bench ? p.bench / prev.bench - 1 : 0, live: false };
  });
  const lastP = pts[pts.length - 1];
  if (liveNav !== undefined && liveBench !== undefined && lastP.date < taipeiToday()) {
    rows.push({ date: taipeiToday(), d: liveNav - lastP.nav, dp: lastP.nav ? liveNav / lastP.nav - 1 : 0, b: liveBench - lastP.bench, bp: lastP.bench ? liveBench / lastP.bench - 1 : 0, live: true });
  }
  const today = rows[rows.length - 1];
  const diff = today.dp - today.bp;
  const sign = (x: number) => `${x > 0 ? "+" : ""}${Math.round(x).toLocaleString("zh-TW")}`;
  return (
    <div class="card stack" style={{ marginTop: "12px" }} data-testid="daily-compare">
      <div class="row" style={{ justifyContent: "space-between" }}>
        <b>每日損益 vs 0050</b>
        <span class="muted" style={{ fontSize: "12px" }}>{today.live ? "今日盤中即時" : `${prettyW(today.date)} 收盤`}</span>
      </div>
      <div style={{ fontSize: "14px", lineHeight: 1.7 }} data-testid="daily-today">
        組合 <b class={`num ${cls(today.d)}`}>{sign(today.d)} 元（{fmtPct(today.dp, 2)}）</b>・0050 <b class={`num ${cls(today.b)}`}>{sign(today.b)} 元（{fmtPct(today.bp, 2)}）</b>・{Math.abs(diff) < 0.00005 ? "和 0050 一樣" : diff > 0 ? <span class="up">當天贏 0050 {fmtPct(diff, 2)}</span> : <span class="down">當天輸 0050 {fmtPct(-diff, 2)}</span>}
      </div>
      <div class="muted" style={{ fontSize: "11px", lineHeight: 1.5 }}>每天損益 = 今天收盤淨值 − 前一天收盤淨值（第一天和起始資金比）；0050 是同樣的錢買 0050 的對照。已扣手續費與證交稅。每天的走勢往下看「報酬走勢」。</div>
    </div>
  );
}

/** 剛轉強觀察組滿檔提示（12/4 使用者）：持股已滿 10 檔就不會換股，寫出離停損最近的幾檔 */
function TurnFullHint({ v }: { v: VirtualEtf }) {
  const pos = positions(v.trades).filter((p) => p.shares > 0);
  if (pos.length < TURN_REAL.maxN) return null;
  const near = pos.map((p) => { const c = v.last[p.code]?.close, st = v.stops?.[p.code]; return c && st ? { name: p.name || v.last[p.code]?.name || p.code, gap: c / st - 1 } : undefined; })
    .filter((x): x is { name: string; gap: number } => !!x).sort((a, b) => a.gap - b.gap).slice(0, 3);
  return (
    <div class="notice" style={{ marginTop: "12px", fontSize: "13px", lineHeight: 1.7 }} data-testid="turn-full">
      <b>持股 {pos.length}/{TURN_REAL.maxN} 已滿</b>：只有收盤跌破停損才會賣出換股，所以沒有新的買進訊號是正常的。
      {near.length > 0 && <>離停損最近：{near.map((x) => `${x.name} ${(x.gap * 100).toFixed(1)}%`).join("、")}。</>}
    </div>
  );
}

/** 剛轉強實單試算（12/1 使用者）：自己輸入要投入的金額，按確定後照剛轉強重新算要買哪些、每檔多少錢、幾股（規則見 engine/turnReal.ts） */
function TurnRealCalc({ v }: { v: VirtualEtf }) {
  const saved = (() => { try { return Number(localStorage.getItem("turnRealCapital")) || 0; } catch { return 0; } })();
  const [text, setText] = useState(saved ? String(saved) : "");
  const [capital, setCapital] = useState(saved);
  const [busy, setBusy] = useState(false);
  const [stamp, setStamp] = useState("");
  const live = useStore((s) => s.live);
  const newBuys = v.pending.filter((o) => o.side === "buy").map((o) => ({ code: o.code, name: o.name }));
  const selling = new Set(v.pending.filter((o) => o.side === "sell").map((o) => o.code));
  const held = positions(v.trades).filter((p) => p.shares > 0 && !selling.has(p.code)).map((p) => ({ code: p.code, name: p.name, entry: p.avgCost }));
  const codes = [...new Set([...newBuys.map((b) => b.code), ...held.map((h) => h.code), "0050"])];
  const px = (c: string) => { const q = live[c]; return q && q.date && v.asOf && q.date >= v.asOf && q.price > 0 ? q.price : v.last[c]?.close; };
  const b40 = v.plan?.bench40;
  const num = Number(text.replace(/[,\s]/g, ""));
  const ok = Number.isFinite(num) && num >= 1000;
  const apply = async () => {
    if (!ok || busy) return;
    setBusy(true);
    try {
      setCapital(Math.round(num)); try { localStorage.setItem("turnRealCapital", String(Math.round(num))); } catch { /* 記不住沒關係 */ }
      await Promise.all([refreshTurn(), refreshLive(codes, [], true)]);
      setStamp(`已重新計算（${taipeiClock(Date.now())}）：用最新的剛轉強名單，價格用${codes.some((c) => { const q = getState().live[c]; return q && q.date && v.asOf && q.date >= v.asOf; }) ? "即時價" : "最近收盤價"}`);
    } finally { setBusy(false); }
  };
  const plan = capital > 0 ? turnRealPlan({ capital, newBuys, held, price: px, weak: !!b40 && !b40.above }) : undefined;
  return (
    <div class="card stack" style={{ marginTop: "12px" }} data-testid="turnreal">
      <b>照剛轉強下單試算</b>
      <div class="muted" style={{ fontSize: "12px", lineHeight: 1.6 }}>輸入要投入的金額按「確定」，照剛轉強重新算要買哪些、每檔多少錢、幾股（零股）。規則：每檔 9%、最多 10 檔；明天的新買進訊號優先，剛轉強已持有的只買離它買進價還不到 +5% 的（漲遠的不追、接近停損的不買）；0050 在 40 日線下時每檔只買一半；停損設自己的買進價 −8%。只是試算，不會記帳。</div>
      <div class="row" style={{ gap: "8px" }}>
        <label class="field" style={{ flex: 1, margin: 0 }}>要投入的金額（元）
          <input inputMode="numeric" placeholder="例如 200000" value={text} onInput={(e) => setText((e.target as HTMLInputElement).value)} data-testid="turnreal-input" /></label>
        <button class="btn" style={{ alignSelf: "flex-end" }} disabled={!ok || busy} onClick={() => void apply()} data-testid="turnreal-ok">{busy ? "計算中…" : "確定"}</button>
      </div>
      {stamp && <div class="muted" style={{ fontSize: "12px" }} data-testid="turnreal-stamp">{stamp}</div>}
      {b40 ? <div class={b40.above ? "muted" : "notice"} style={{ fontSize: "12.5px", lineHeight: 1.6 }} data-testid="turnreal-regime">{b40.above ? `大盤：0050 ${prettyW(b40.date)} 收盤 ${b40.close} 在 40 日線（${b40.ma}）之上，每檔買足 9%。` : `大盤偏弱：0050 ${prettyW(b40.date)} 收盤 ${b40.close} 在 40 日線（${b40.ma}）之下，每檔只買一半（4.5%），其餘留現金；站回 40 日線後再補足。`}</div>
        : <div class="muted" style={{ fontSize: "12px" }}>大盤（0050 與 40 日線）資料要等今天傍晚雲端更新後才有，先照每檔 9% 算。</div>}
      {plan && <>
        <div class="num" style={{ fontSize: "13.5px" }} data-testid="turnreal-sum">投入 <b>{fmtMoney(capital)}</b>・每檔約 <b>{fmtMoney(plan.perStock)}</b>・買 <b>{plan.items.length}</b> 檔共 <b>{plan.used.toLocaleString()}</b> 元（含手續費）・留現金 <b>{Math.round(plan.cash).toLocaleString()}</b> 元</div>
        {plan.items.length ? <div style={{ fontSize: "13px" }}>
          {plan.items.map((x) => <div class="row" style={{ justifyContent: "space-between", gap: "8px", padding: "6px 0", borderTop: "1px solid var(--line)", flexWrap: "nowrap" }} data-testid="turnreal-row">
            <span style={{ flex: 1, minWidth: 0 }}><b>買</b> {x.name} <span class="muted num">{x.code}</span><br /><span class="muted" style={{ fontSize: "11.5px" }}>{x.note}・停損 {x.stop}</span></span>
            <span class="num" style={{ textAlign: "right", whiteSpace: "nowrap" }}>{x.shares.toLocaleString()} 股 × {x.price}<br /><span class="muted" style={{ fontSize: "11.5px" }}>{x.amount.toLocaleString()} 元</span></span>
          </div>)}
        </div> : <div class="muted" style={{ fontSize: "13px" }} data-testid="turnreal-empty">目前沒有可以買的：剛轉強明天沒有新訊號，持有中的也都已經漲遠或接近停損。錢先放著，等有新訊號再按一次「確定」。</div>}
        {plan.skipped.length > 0 && <div class="muted" style={{ fontSize: "12px", lineHeight: 1.6 }} data-testid="turnreal-skipped">不買：{plan.skipped.map((x) => `${x.name}（${x.why}）`).join("、")}</div>}
        <div class="muted" style={{ fontSize: "11.5px", lineHeight: 1.6 }}>買了之後照剛轉強的規則出場：停損價＝max（買進價 −8%，買進後最高收盤 ×（1 − 12%）），收盤跌破就賣，價格創高停損價自動往上拉（12/3 起各組都一樣）。實際成交記在「剛轉強實單」或「我的實單」。不是投資建議。</div>
      </>}
    </div>
  );
}

/** 剛轉強三組條件比較（11/30 使用者：把條件表放進剛轉強分頁）：共同的買進訊號、三組不同的地方、回測與 10/23 起實際報酬（數字從各組資料檔與雲端回測讀，不寫死） */
function TurnRules({ current }: { current: string }) {
  const turnG = useStore((s) => s.turn), plusG = useStore((s) => s.turnPlus), v2G = useStore((s) => s.turnV2), steady = useStore((s) => s.steady);
  useEffect(() => { if (!turnG) void refreshTurn(); if (!plusG) void refreshTurnPlus(); if (!v2G) void refreshTurnV2(); if (!steady) void refreshSteady(); }, []);
  const ret = (v?: VirtualEtf) => { const n = v?.nav.at(-1); return n && v ? { r: n.nav / v.budget - 1, b: n.bench / v.budget - 1, trades: v.trades.length } : undefined; };
  const bt = (key: string) => steady?.data.strategies.find((x) => x.key === key);
  const cols = [
    { key: "turn", name: "剛轉強", live: ret(turnG?.data), bt: bt("S1_trail12") },
    { key: "turnplus", name: "剛轉強＋", live: ret(plusG?.data), bt: undefined },
    { key: "turnv2", name: "剛轉強 v2", live: ret(v2G?.data), bt: bt("T4_turnV2") },
  ];
  const td = { padding: "6px 4px", borderTop: "1px solid var(--line)", verticalAlign: "top", lineHeight: 1.5 } as const;
  const th = { ...td, fontWeight: 700, textAlign: "left" } as const;
  const hd = (k: string) => ({ ...td, fontWeight: 700, textAlign: "center", background: k === current ? "var(--hold-bg)" : undefined } as const);
  const cell = (k: string) => ({ ...td, background: k === current ? "var(--hold-bg)" : undefined } as const);
  const diff: [string, string, string, string][] = [
    ["每天最多新增", "2 檔", "2 檔", "4 檔"],
    ["大盤濾網", "無", "無", "0050 跌破 40 日線不買新的"],
    ["Claude 新聞否決", "無", "有：每天 16:40 查明天要買的，有明確重大利空就跳過、改買下一檔", "無"],
    ["停損", "買進價 −8%", "買進價 −8%", "買進價 −8%"],
    ["其他出場", "移動停損：從買進後最高收盤跌 12%（12/3 起）", "同剛轉強", "移動停損：從買進後最高收盤跌 12%"],
    ["誰判斷", "規則自動", "規則＋Claude 只擋新買進", "規則自動"],
    ["加入日期", "11/04", "11/30", "11/30"],
  ];
  return (
    <details class="card" style={{ marginTop: "12px" }} data-testid="turn-rules">
      <summary style={{ cursor: "pointer", fontWeight: 700, listStyle: "revert" }}>剛轉強三組條件比較</summary>
      <div class="stack" style={{ gap: "10px", marginTop: "8px", fontSize: "12.5px" }}>
        <div>
          <b>共同的買進訊號（三組都一樣）</b>
          <div style={{ lineHeight: 1.7, marginTop: "4px" }}>
            ・收盤站上 20 日線、離 20 日線 0～5%（剛站上、還沒漲遠）<br />・MACD 柱狀體 5 天內由負轉正<br />・RSI 低於 70（不過熱）<br />・收盤不低於 60 日線的 98%<br />・外資＋投信近 5 日合計買超<br />・當天成交金額 ≥ 5 千萬，只買普通股（不含 ETF）<br />・成交金額大的優先；每檔 9%、最多 10 檔、每個產業最多 3 檔，其餘現金<br />・收盤後判斷，下一個交易日收盤價成交
          </div>
        </div>
        <div style={{ overflowX: "hidden" }}>
          <b>三組不同的地方</b>
          <table style={{ width: "100%", borderCollapse: "collapse", marginTop: "4px", tableLayout: "fixed" }} data-testid="turn-rules-table">
            <colgroup><col style={{ width: "22%" }} /><col /><col /><col /></colgroup>
            <thead><tr><th style={th}></th>{cols.map((c) => <th style={hd(c.key)}>{c.name}</th>)}</tr></thead>
            <tbody>
              {diff.map(([k, ...vs]) => <tr><td style={th}>{k}</td>{vs.map((x, i) => <td style={cell(cols[i].key)}>{x}</td>)}</tr>)}
              <tr><td style={th}>回測（2 年）</td>{cols.map((c) => <td style={cell(c.key)} class="num">{c.bt ? <>年化 <span class={cls(c.bt.cagr)}>{fmtPct(c.bt.cagr, 0)}</span><br />回檔 <span class={cls(c.bt.maxDd)}>{fmtPct(c.bt.maxDd, 0)}</span></> : c.key === "turnplus" ? <span class="muted">無法回測（模擬不出當時 Claude 怎麼判斷）</span> : <span class="muted">下載中…</span>}</td>)}</tr>
              <tr><td style={th}>10/23 起實際</td>{cols.map((c) => <td style={cell(c.key)} class="num">{c.live ? <><span class={cls(c.live.r)}>{fmtPct(c.live.r, 2)}</span><br /><span class="muted">0050 {fmtPct(c.live.b, 2)}・{c.live.trades} 筆</span></> : <span class="muted">下載中…</span>}</td>)}</tr>
            </tbody>
          </table>
        </div>
        <div class="muted" style={{ lineHeight: 1.6 }}>
          看什麼：原版是對照組；剛轉強＋和原版的差距就是「Claude 查新聞擋股票」的貢獻（可能是正的，也可能是負的）；v2 看「大盤濾網＋移動停損」實際是不是像回測那樣比較好，0050 在 40 日線下時它不買新的，所以可能有一段時間都是現金。回測是看過資料才挑的條件，實際多半會比回測差。
        </div>
      </div>
    </details>
  );
}

/** 規則組合的資金水位：目前股票與現金比重、明天調整後的目標，以及這個規則怎麼留現金 */
function CashReserve({ v, nav, marketValue, kind, price }: { v: VirtualEtf; nav: number; marketValue: number; kind: string; price: (code: string) => number | undefined }) {
  const pct = (x: number) => `${Math.round(x * 100)}%`;
  const nextStock = v.plan?.nextStock;
  const wl = waterLevel(v as unknown as AiEtf, price);
  const policy: Record<string, string> = {
    turnrev: "和剛轉強 v2 一樣：每檔 9%、最多 10 檔，沒有符合條件（含營收年增 > 0）的就放現金；0050 跌破 40 日線時不買新的，持股賣掉後就變現金。",
    turnv2: "每檔 9%、最多 10 檔，沒有符合條件的就放現金；0050 跌破 40 日線時不買新的，持股賣掉後就變現金，所以大盤轉弱時現金會慢慢變多。",
    turnplus: "和剛轉強一樣：每檔 9%、最多 10 檔，沒有符合條件的就放現金；被 Claude 否決的股票跳過，改買下一檔符合條件的（沒有就放現金）。",
    realkeep: "和實單規則一樣，8 檔等權、留約 4% 現金；續抱中的持股不賣也不減碼，所以換股時新買的只用剩下的現金，買不滿的部分就是現金。",
    watch: "0050 固定五成；另一半是方案 A，沒有符合條件的檔數時那部分先放現金。",
    wide: "不限檔數、全部是個股：凡是符合條件的才持有，條件不符的不買，沒買的部分就是現金；不會為了補水位硬買。",
    regime: "進攻（0050 站上 60 日線）：0050 七成＋方案 A 三成；防守（跌破 60 日線）：0050 四成＋方案 A 四成，其餘約兩成現金。",
    lead: "永遠滿倉：趨勢轉弱的權重轉給其他權值股，不留現金（回測顯示留現金在多頭少賺很多），現金只剩買不整的零頭。",
    ai: "依市值配置 AI 供應鏈 51 檔，單檔上限 35%；基本上滿倉，現金只剩零頭與手續費。",
    dualplus: "成長組、低波動組各五成；被新聞否決的股票那一份先放現金，不會改買別檔。",
    dual: "成長組、低波動組各五成；哪一組沒有符合條件的股票（或月營收資料沒下載到），那部分就先放現金，不會硬買。",
  };
  return (
    <div class="card stack" style={{ marginTop: "12px" }} data-testid="cash-reserve">
      <div class="row" style={{ justifyContent: "space-between" }}>
        <b>資金水位</b>
        <span class="num" style={{ fontSize: "14px" }}><span class="muted">總值 </span><b style={{ fontSize: "17px" }}>{fmtMoney(nav)}</b></span>
      </div>
      <FxWaterBar w={wl} tid={`rule-${kind}`} target={nextStock} />
      <WaterEq w={wl} tid={`rule-${kind}`} />
      <div style={{ fontSize: "14px", lineHeight: 1.6 }} data-testid="cash-reserve-next">
        {nextStock !== undefined ? <>明天調整後的規則目標：股票約 <b>{pct(nextStock)}</b>・現金約 <b>{pct(1 - nextStock)}</b>（金色虛線）</> : <span class="muted">這個資料日沒有新的判斷，目標沿用上一次調整後的持股</span>}
      </div>
      <div class="muted" style={{ fontSize: "12px", lineHeight: 1.6 }}>{policy[kind] ?? ""}</div>
    </div>
  );
}

function VirtualView({ kind = "virtual" }: { kind?: "virtual" | "watch" | "wide" | "regime" | "lead" | "ai" | "rule" | "realkeep" | "turn" | "turnplus" | "turnv2" | "turnrev" | "dual" | "dualplus" | "cons" | "mom" | "fii" | "big" }) {
  const [vTradesOpen, setVTradesOpen] = useState(() => { try { return localStorage.getItem("vTradesOpen") === "1"; } catch { return false; } }); // 12/4 使用者：所有成交紀錄都能收合展開（預設收合，記住上次的選擇）
  const isTurnRev = kind === "turnrev", isTurnV2 = kind === "turnv2", isTurnPlus = kind === "turnplus", isKeep = kind === "realkeep", isWide = kind === "wide", isRegime = kind === "regime", isLead = kind === "lead", isAi = kind === "ai", isRule = kind === "rule", isTurn = kind === "turn", isCons = kind === "cons", isMom = kind === "mom", isFii = kind === "fii", isBig = kind === "big", isPlus = kind === "dualplus", isDual = kind === "dual";
  const isWatch = kind !== "virtual"; // 三個規則自動計算的觀察組合共用版面
  const vt = useStore((s) => (isTurnRev ? s.turnRev : isTurnV2 ? s.turnV2 : isTurnPlus ? s.turnPlus : isKeep ? s.realKeep : isFii ? s.fii : isBig ? s.big : isMom ? s.mom : isCons ? s.cons : isPlus ? s.dualPlus : isDual ? s.dual : isTurn ? s.turn : isRule ? s.rule : isAi ? s.ai : isLead ? s.lead : isWide ? s.wide : isRegime ? s.regime : isWatch ? s.watch : s.virtual));
  const live = useStore((s) => s.live);
  const [busy, setBusy] = useState(false);
  const reload = async () => { setBusy(true); await (isTurnRev ? refreshTurnRev() : isTurnV2 ? refreshTurnV2() : isTurnPlus ? refreshTurnPlus() : isKeep ? refreshRealKeep() : isFii ? refreshFii() : isBig ? refreshBig() : isMom ? refreshMom() : isCons ? refreshCons() : isPlus ? refreshDualPlus() : isDual ? refreshDual() : isTurn ? refreshTurn() : isRule ? refreshRule() : isAi ? refreshAi() : isLead ? refreshLead() : isWide ? refreshWide() : isRegime ? refreshRegime() : isWatch ? refreshWatch() : refreshVirtual()); setBusy(false); };
  useEffect(() => { if (!vt || Date.now() - vt.fetchedAt > 10 * 60_000) reload(); }, []);
  // 即時價：打開時抓一次，交易時段每 30 秒更新
  const codes = vt ? [...positions(vt.data.trades).filter((p) => p.shares > 0).map((p) => p.code), ...vt.data.pending.map((o) => o.code), "0050"] : [];
  const codeKey = codes.join(",");
  useEffect(() => {
    if (!codes.length) return;
    refreshLive(codes);
    const t = setInterval(() => { if (livePolling()) refreshLive(codes); }, LIVE_MS);
    return () => clearInterval(t);
  }, [codeKey]);
  const who = isTurnRev ? "剛轉強 營收版（TURN+）觀察組合" : isTurnV2 ? "剛轉強 v2 觀察組合" : isTurnPlus ? "剛轉強＋觀察組合" : isKeep ? "實單規則＋續抱觀察組合" : isFii ? "外資買超觀察組合" : isBig ? "大型股觀察組合" : isMom ? "強勢股觀察組合" : isCons ? "共識股觀察組合" : isPlus ? "雙引擎＋觀察組合" : isDual ? "雙引擎觀察組合" : isTurn ? "剛轉強觀察組合" : isRule ? "實單規則觀察組合" : isAi ? "AI 供應鏈觀察組合" : isLead ? "權值強化觀察組合" : isRegime ? "攻守輪動觀察組合" : isWide ? "全個股觀察組合" : isWatch ? "N5 觀察組合" : "Claude 的虛擬操作";
  if (!vt) return <div class="empty">{busy ? `下載${who}紀錄中…` : `還沒有下載到${who}紀錄，請確認網路後再試一次。`}<div><button class="btn secondary" onClick={reload} disabled={busy} style={{ marginTop: "8px" }}>重新下載</button></div></div>;
  const v = vt.data;
  // 即時報價比 Claude 最後一次收盤更新還新，就用即時價（盤中＝現價，收盤後＝當天收盤）
  const fresh = (c: string): LiveQuote | undefined => { const q = live[c]; return q && q.date && q.date >= (v.asOf || v.start) ? q : undefined; };
  const px = (c: string) => fresh(c)?.price ?? v.last[c]?.close;
  const intraday = Object.values(live).find((q) => q.date === taipeiToday() && !q.final && codes.includes(q.code));
  const val = valuate(v, px);
  const tradePnl = tradePnls(v.trades, px);
  const overV = oversold(v.trades);
  const pos = positions(v.trades).filter((p) => p.shares > 0);
  const nextDay = v.asOf ? orderDay(v.asOf) : undefined;
  const notes = [...v.notes].reverse();
  return (
    <div data-testid="virtual-view">
      <div class="card stack" data-testid="virtual-summary">
        <div class="row" style={{ justifyContent: "space-between" }}>
          <b>{isTurnRev ? "剛轉強 營收版（TURN+）觀察組合（剛轉強 v2＋營收年增 > 0＋每天最多 2 檔）" : isTurnV2 ? "剛轉強 v2 觀察組合（40 日線濾網＋移動停損）" : isTurnPlus ? "剛轉強＋觀察組合（剛轉強＋Claude 新聞否決）" : isKeep ? "實單規則＋續抱觀察組合（賺錢且在 60 日線上就續抱）" : isFii ? "外資買超觀察組合（外資近 20 日買超前 10 檔）" : isBig ? "大型股觀察組合（成交金額前 50 大＋60 日線濾網）" : isMom ? "強勢股觀察組合（個股＋ETF，移動停損）" : isCons ? "共識股觀察組合（綜合各規則組，不放 0050）" : isPlus ? "雙引擎＋觀察組合（雙引擎＋外資條件＋Claude 新聞否決）" : isDual ? "雙引擎觀察組合（成長組＋低波動組各半，不放 0050）" : isTurn ? "剛轉強觀察組合（規則自動，不放 0050）" : isRule ? "實單規則觀察組合（我的實單的選股規則）" : isAi ? "AI 供應鏈觀察組合（Claude 設計，不放 0050）" : isLead ? "權值強化觀察組合（Claude 設計，不放 0050）" : isRegime ? "攻守輪動觀察組合（Claude 自訂規則）" : isWide ? "全個股觀察組合（不放 0050、不限檔數）" : isWatch ? "N5 觀察組合（0050 五成＋方案 A 五成）" : "Claude 虛擬自組 ETF"}</b>
          <span class="muted" style={{ fontSize: "12px" }}>虛擬資金 {fmtMoney(v.budget)}・{pretty(v.start)} 開始</span>
        </div>
        <UpdateStamp asOf={v.asOf || undefined} updatedAt={v.updatedAt} fetchedAt={vt?.fetchedAt} stopped={isPlus ? "已停用（使用者 12/19），之後不再更新" : undefined} />
        {isPlus && <div class="notice" style={{ fontSize: "12.5px", lineHeight: 1.6 }} data-testid="dualplus-stopped">使用者 12/19 停用：「雙引擎＋」不再每天記帳、不再產生委託，下面是停用前（最後資料日 {v.asOf ? prettyW(v.asOf) : "—"}）的歷史紀錄，只供回顧。原版「雙引擎」觀察組合與「雙引擎實單」照常更新。</div>}
        <div class="grid2">
          <div class="metric"><div class="k">淨值（現金＋股票）</div><div class="v num">{fmtMoney(val.nav)}</div><div class={`d num ${cls(val.ret)}`}>報酬 {fmtPct(val.ret, 2)}<TotalPnl now={val.nav} budget={v.budget} /></div></div>
          <div class="metric"><div class="k">同樣的錢買 0050</div><div class="v num">{fmtMoney(val.bench)}</div><div class={`d num ${cls(val.benchRet)}`}>報酬 {fmtPct(val.benchRet, 2)}<TotalPnl now={val.bench} budget={v.budget} /></div></div>
        </div>
        <div style={{ fontSize: "14px" }}>
          {val.missing.length ? <span class="muted">收盤價更新後再比較輸贏</span> : Math.abs(val.ret - val.benchRet) < 0.00005 ? <span class="muted">和 0050 持平</span> : val.ret >= val.benchRet ? <span class="up">贏過 0050 {fmtPct(val.ret - val.benchRet, 2)}</span> : <span class="down">落後 0050 {fmtPct(val.ret - val.benchRet, 2)}</span>}
          <span class="muted">・現金 {moneyU(val.cash)}・股票市值 {moneyU(val.marketValue)}</span>
        </div>
        {(() => {
          const b = beforeTopUp(v);
          return b && <div class="muted" style={{ fontSize: "12px", lineHeight: 1.6 }} data-testid="virtual-topup">
            💰 {prettyW(b.date)} 起資金由 {fmtMoney(b.from)} 加到 {fmtMoney(b.to)}（加入的錢之前算閒置現金，所以上面的報酬率會被稀釋）。加碼前 {b.days} 天以 {fmtMoney(b.from)} 操作：組合 <span class={cls(b.ret)}>{fmtPct(b.ret, 2)}</span>、0050 <span class={cls(b.benchRet)}>{fmtPct(b.benchRet, 2)}</span>
          </div>;
        })()}
        <SchedulePlanView v={v} isClaude={!isWatch} />
        {intraday && <div class="date-hint" data-testid="virtual-live">⏱ {intraday.trial ? "開盤前試搓價估算" : "盤中即時估算"}（{intraday.time.slice(0, 5)}），每 30 秒更新；收盤後改用收盤價</div>}
        <div class="muted" style={{ fontSize: "12px", lineHeight: 1.6 }}>
          {v.asOf ? <>資料日 {prettyW(v.asOf)} 收盤・</> : <>今天收盤後第一次更新・</>}{isTurnRev
            ? "由規則自動計算（不需要 Claude），每個交易日收盤後更新（約 17:00）。這是研究結論的觀察組：買賣規則和「剛轉強 v2」完全一樣（站上 20 日線 0～5%、MACD 5 天內翻正、RSI<70、外資＋投信 5 日買超；0050 跌破 40 日線不買新的；買進價 −8% 或最高收盤 −12% 取較高者停損），只多兩條：① 近 3 個月累計營收年增率要大於 0（沒有營收資料的不買）；② 每天最多新增 2 檔（v2 是 4 檔）。每檔 9%、最多 10 檔，其餘現金。2017～2026 回測（7 個不同起始點）年化 26～28%、夏普 1.6～1.8、最大回撤約 −20%，勝過原版剛轉強與 0050；但條件是看過歷史才組出來的、起始點彼此高度重疊，前瞻驗證還在進行，實際多半會比回測差，只是觀察，不影響實單。12/6 新增，和其他組一樣 10/23 起算；12/6 以前的買賣是用 TURN+ 規則回填重算的歷史（不是真的成交）。「前瞻驗證」才是從 12/7 起累積。"
            : isTurnV2
            ? "由規則自動計算（不需要 Claude），每個交易日收盤後更新（約 17:00）。選股訊號和「剛轉強」一樣（站上 20 日線 0～5%、MACD 5 天內翻正、RSI<70、外資＋投信 5 日買超），改三條：① 大盤濾網：0050 收盤跌破 40 日線時不買新的（持股照停損出場）；② 出場改成移動停損：從買進後最高收盤價跌 12% 才賣（漲多了等於自動停利），買進價 −8% 照樣停損，不再看「滿 20 天跌破 20 日線」；③ 每天最多新增 4 檔（原版 2 檔）。每檔 9%、最多 10 檔、每產業最多 3 檔，其餘現金。11/30 條件搜尋（2025/7～2026/11）：總報酬 +208% 對原版 +73%、0050 +79%，最大回檔 −8% 對原版 −23%，前後兩段都贏；這兩條（濾網＋移動停損）在停損 6～10%、每天 2～4 檔都贏原版，不是剛好調到的數字。但條件是看過資料才挑的、只有 1.4 年、以多頭為主，實際多半會比回測差。和其他組一樣 10/23 起算，11/30 以前是回填。"
            : isTurnPlus
            ? "由規則自動計算，加上 Claude 每天查新聞。買賣規則和「剛轉強」完全一樣（站上 20 日線 0～5%、MACD 5 天內翻正、RSI<70、外資＋投信 5 日買超；停損：買進價 −8% 與最高收盤 −12% 取較高者（移動停損，12/3 起）；每天最多新增 2 檔、每檔 9%、最多 10 檔），只多一條：Claude 每個交易日 16:40 查明天要買的新股票的新聞、法人與重大訊息，有明確重大利空（處置股、大幅增資稀釋、公告重大虧損、違約停工等，寫得出日期與來源）就否決、不買；已持有的照原規則出場，Claude 不能叫它提早賣或延後停損。用來看「Claude 看新聞」對剛轉強有沒有幫助。11/30 新增，10/23～11/30 還沒有否決，和剛轉強一模一樣，之後才會開始不同。"
            : isKeep
            ? "由規則自動計算（不需要 Claude），每個交易日收盤後更新（約 17:00）。選股和「實單規則」一樣（App「買入」候選、每產業最多 3 檔、分數前 8 檔等權、每 5 個交易日換、收盤跌破成本 10% 隔天賣），只多一條：換股時原本要換掉的持股，如果現價高於成本、收盤在 60 日線之上，就留著不賣（新買的只用剩下的現金）；之後收盤跌破 60 日線才隔天賣。11/30 回測（2025/7～2026/11）：總報酬 +101% 對原版 +52%、0050 +79%，換手從 43 倍降到 9 倍，最大回檔差不多（−32%）；但好處集中在前半段多頭，後半段（含 11 月大跌）略輸原版，所以先當觀察組。和其他組一樣 10/23 起算，11/30 以前是回填。"
            : isFii
            ? "由規則自動計算（不需要 Claude），每個交易日收盤後更新（約 17:00）。每 5 個交易日換一次：把每檔普通股近 20 個交易日的外資買超股數乘上當天收盤價，取買超金額最多的前 10 檔，每檔 10%，下一個交易日收盤價成交。11/28 從 685 種規則的回測（2025/6～2026/11，前段挑、後段驗證）選出：全期 +149% 對 0050 +93%，前後兩段都贏 0050，最大回檔 -33%（0050 -27.5%）；回測只有約 1.5 年、以多頭為主，是看過資料才挑的，實際多半會比回測差。和其他組一樣 10/23 起算，11/28 以前是回填。"
            : isBig
            ? "由規則自動計算（不需要 Claude），每個交易日收盤後更新（約 17:00）。每 5 個交易日換一次：0050 收盤在 60 日線之上時，買當天成交金額前 50 大的普通股，每檔約 2%；0050 跌破 60 日線時全部賣出放現金，下一個交易日收盤價成交。11/28 從 685 種規則的回測（2025/6～2026/11，前段挑、後段驗證）選出：全期 +147% 對 0050 +93%，最大回檔只有 -17.7%（0050 -27.5%），前後兩段都贏；改成每 20 日換股後段就輸，對換股頻率較敏感。回測只有約 1.5 年、以多頭為主，實際多半會比回測差。和其他組一樣 10/23 起算，11/28 以前是回填。"
            : isMom
            ? "由規則自動計算（不需要 Claude），每個交易日收盤後更新（約 17:00）。每天找正在噴出的強勢股，個股和 ETF 都可（不含槓桿、反向）：當天成交金額 ≥ 2 億、近 20 日漲 20% 以上、收盤創 20 日新高、當天成交金額是近 20 日平均的 1.5 倍以上（量能放大），依近 20 日漲幅排序、最強的先買；大盤濾網：0050 收盤跌破 40 日線時不買新的（手上的照移動停損處理；11/27 從 60 日改 40 日：回測 5～60 日線，40～50 日最好，20 日以下會被假反彈來回停損），每天最多新增 3 檔、每檔 10%、最多 10 檔、每個產業最多 3 檔，其餘現金。出場只看移動停損：收盤跌破「買進後最高收盤價 −8%」就隔天賣（一開始是買進價 −8%，之後每創新高停損價就往上拉，所以漲多了跌回 8% 就是停利）；賣掉的 5 個交易日內不買回（之後條件達標就可買回）；持有中的不加碼也不減碼。每檔下方的「停損」就是目前的停損價。2 年回測見總評比。規則 11/27 訂，和其他組一樣 10/23 起算，11/27 以前是回填。"
            : isCons
            ? "由規則自動計算（不需要 Claude），每個交易日收盤後更新（約 17:00）。綜合其他規則組：每天收盤看 N5、全個股、攻守輪動、權值強化、AI 供應鏈、實單規則、剛轉強、雙引擎、雙引擎＋ 這 9 組當天的持股，被 2 組以上同時持有的個股才買（不含 ETF、不放 0050）；票數多的優先、同票數成交金額大的優先，最多 10 檔、每檔 1/檔數（不到 5 檔時每檔 20%、其餘放現金），下一個交易日收盤價調整。規則 11/27 訂，和其他組一樣從 10/23 起算，所以 11/27 以前是回填、不是事後觀察；各組大多以方案 A 為底，投票會偏向方案 A 的股票。"
            : isPlus
            ? "由規則自動計算，加上 Claude 每天查新聞（不需要你操作），每個交易日收盤後更新（約 17:00～18:00）。和「雙引擎」一樣是成長組五成＋低波動組五成，多兩條：①法人：低波動組也要外資近 60 日沒有賣超才選（成長組本來就看外資 60 日）；②新聞否決：每個交易日 16:40 Claude 查名單內股票的新聞、法人與重大訊息，有明確重大利空（例如財報大幅轉虧、被列處置、重大訴訟或增資稀釋）就列入否決，否決期間不買、已持有的隔天收盤賣出，那部分先放現金。法人那一條回測（約 1.5 年）年化 +91%、最大回檔 −18.5%（原版 +84%、−18.9%；0050 +71%、−20.6%），但這份資料在訂規則前看過、偏樂觀；新聞否決沒有歷史資料，無法回測，要靠和原版「雙引擎」並排比較才知道有沒有幫助。規則和原版雙引擎相比多三樣，11/17 起算（使用者 11/18 要求乾淨重新開始，虛擬 50 萬重算，不含 11/17 以前的舊規則紀錄）：成長組與低波動組的候選都限定「當天選股頁評為買入」的個股，11/17 收盤的判斷是第一次，成長組當天也重選、兩組同一天換完，之後每 5 個交易日判斷、成長組每 20 個交易日重選；11/17 長期回測（2019～2021 與封存的 2022/1～2025/1）顯示這樣比原版雙引擎年化較高、回撤較淺，但仍落後 0050，持股會變少（約 10 多檔）、現金變多，外資條件與新聞否決是否加分無法回測。12/4 起再加一條（使用者 12/3 選方案 C）：成長組除了「買入」名單，還要近 3 個月營收年增 ≥ 20%，12/4 收盤成長組強制重選；原因是 11/17～12/3 成長組被「買入」限定後選到營收年增只有 5～8% 的 4 檔金融股（華南金、兆豐金、第一金、合庫金），合計虧約 1.8 萬，超過組合總虧損。12/4 以前的紀錄不重算，仍是舊規則的觀察結果。"
            : isDual
            ? "由規則自動計算（不需要 Claude），每個交易日收盤後更新（約 17:00）。全部是個股、不放 0050，資金分兩半。成長組（五成）：20 日平均成交金額 ≥ 5 億的個股，依「近 3 個月營收年增率、月營收創近 12 個月新高、外資近 60 日買超佔成交量」三項排名平均取前 20 檔（已持有且還在前 40 名就續抱、每個產業最多 6 檔），依市值平方根配置，每 20 個交易日重選；月營收每月 10 日前公布，11 日起才採用。低波動組（五成）：方案 A，波動最小的一半股票裡挑站上且上彎 60 日線、年化趨勢 0～100% 的 10 檔，每 5 個交易日重選。與目標差距小於淨值 0.5% 不動。成交規則：決定當天收盤後判斷，下一個交易日收盤價成交；已計手續費與證交稅。為什麼各放一半：回測中兩種風格輪流有效，成長股大漲時低波動股落後、成長股回檔時低波動股撐住，單獨用任何一種都有一段大輸 0050。約 1.5 年回測年化 +84%、最大回檔 −18.9%（0050 為 +71%、−20.6%）。⚠️ 這個「各半」的組合是 11/14 看完全部資料後才組出來的（成長組單獨在保留驗證的後段是失敗的），回測偏樂觀，而且這段期間都是多頭、沒有經歷過空頭；所以從 11/13 起算（不是其他組的 10/23），要靠之後的實際表現才知道有沒有用。"
            : isTurn
            ? "由規則自動計算（不需要 Claude），每個交易日收盤後更新（約 17:00）。全部是個股、不放 0050：每天找 App 的「剛轉強」股票（收盤站上 20 日線 0～5%、MACD 柱狀體 5 天內由負轉正、RSI 低於 70、不低於 60 日線 2% 以上、外資＋投信近 5 日買超、成交金額 ≥ 5 千萬），成交金額大的優先，每天最多新增 2 檔、每檔 9%、最多 10 檔、每個產業最多 3 檔，其餘放現金。出場（12/3 起，使用者要求各組一致）：停損價＝max（買進價 −8%，買進後最高收盤 ×（1 − 12%）），收盤跌破就賣，價格創高停損價自動往上拉；不再看「滿 20 天後跌破 20 日線」。回測（2025/6～2026/12，約 1.5 年）同樣進場、移動 12%：年化 +61.6%、最大回檔 −12.1%（舊的「滿 20 天後跌破 20 日線」出場：年化 +62.9%、最大回檔 −22.6%；0050 為 +67.7%、−27.5%），是看過回測後選的規則，不保證未來。和其他組一樣 10/23 起算。"
            : isRule
            ? "由規則自動計算（不需要 Claude），每個交易日收盤後更新（約 17:00）。這是「我的實單」按「請 Claude 建議」時用的候選規則：App 評為「買入」的個股、依分數排序、每個產業最多 3 檔、只留成交金額達門檻的大型股；Claude 會從裡面挑，這裡改用固定規則代替：取分數最高的 8 檔平均分配、留 4% 現金、單檔 ≤ 25%，每 5 個交易日重新選；每天收盤跌破成本 10% 就隔天賣出。和其他組一樣 10/23 起算，用來比較實單規則的績效（Claude 實際怎麼挑沒辦法這樣模擬）。"
            : isAi
            ? "由規則自動計算（不需要 Claude），每個交易日收盤後更新（約 17:00）。全部是個股、不放 0050：只買 AI 供應鏈相關的 51 檔（AI 伺服器代工、晶圓代工與 IC 設計、封測與設備、載板與 PCB、散熱電源與連接、記憶體、網通與光通訊），依市值配置，單檔上限 35%（台積電通常會碰到上限），每 20 個交易日調整一次，差距小於淨值 0.5% 不動。成交規則：決定當天收盤後判斷，下一個交易日收盤價成交；已計手續費與證交稅。2 年回測年化 +118%（0050 為 +88%、一般電子股對照 +104%），但這份清單是用今天的眼光挑的，回測偏樂觀；波動也比 0050 大（最差一天 −7.8%、0050 為 −5.9%），夏普和 0050 差不多，AI 族群一起修正時會跌得更重。要靠接下來的實際觀察。"
            : isLead
            ? "由規則自動計算（不需要 Claude），每個交易日收盤後更新（約 17:00）。規則由 Claude 設計，全部是個股、不放 0050：0050 會贏是因為大的買最多，所以核心照市值買市值最大的 50 檔，再調整權重：①趨勢：站上且上彎 60 日線全拿、60 日線下彎打 7 折、跌破 60 日線打 3 折、60 和 120 日線都跌破就不持有，減掉的權重轉給其他權值股（永遠滿倉，不留現金：回測顯示留現金在多頭少賺很多）；②外資近 20 日買超佔成交量前 1/3 加 3 成、後 1/3 打 8 折；③投信買超最多的 1/10 打 8 折（過去常是買完就回落）；④近 90 日走勢穩定上升的前 1/3 加 2 成。單檔上限 6 成，每 5 個交易日調整，差距小於淨值 0.5% 不動。成交規則：決定當天收盤後判斷，下一個交易日收盤價成交；已計手續費與證交稅。目標是往贏 0050 的方向前進，但不保證，要靠觀察。"
            : isRegime
            ? "由規則自動計算（不需要 Claude），每個交易日收盤後更新（約 17:00）。規則由 Claude 訂：每 5 個交易日看一次 0050 和 60 日線。進攻（站上 60 日線）：0050 七成＋方案 A 三成；防守（跌破 60 日線）：0050 四成＋方案 A 四成、其餘現金。方案 A 是波動最小的一半股票裡挑站上且上彎 60 日線、年化趨勢 0～100% 的 10 檔（每產業最多 2 檔、越穩買越多）。為了不在 60 日線附近來回切換，要跌破 98% 才轉防守、站回 102% 才轉進攻。理由：A 挑的是低波動股，大盤轉弱時比 0050 抗跌，所以轉弱時把一部分從 0050 換到 A 並留現金。成交規則：決定當天收盤後判斷，下一個交易日收盤價成交；已計手續費與證交稅。這是新規則，還沒有長期紀錄，要靠觀察。"
            : isWide
            ? "由規則自動計算（不需要 Claude），每個交易日收盤後更新（約 17:00）。全部是個股、不放 0050，也不限檔數：成交金額 ≥ 3 億的股票裡，波動最小的一半、站上且上彎 60 日線、年化趨勢 0～100%、走勢夠像直線（R² ≥ 0.6）的都持有，越穩買越多，單一產業合計 ≤ 25%。每天重新判斷，已持有的用較寬鬆的條件才賣，與目標差距小於淨值 0.5% 就不動，只做局部修正。成交規則：當天收盤後決定，下一個交易日收盤價成交；已計手續費與證交稅。這個「不限檔數、每天修正」的規則是新的，還沒有長期紀錄，要靠觀察。"
            : isWatch
            ? "由規則自動計算（不需要 Claude），每個交易日收盤後更新（約 17:00）。一半買 0050；另一半是方案 A：波動最小的一半股票裡，挑站上且上彎 60 日線、年化趨勢 0～100%、走勢最像直線的 10 檔（每產業最多 2 檔、越穩買越多），每天重新選股（10/29 起，原本每 5 個交易日），與目標差距小於淨值 0.2% 就不動。成交規則：選股當天收盤後決定，下一個交易日收盤價成交；已計手續費與證交稅。2 年回測（每 5 個交易日調整的版本；改成每天調整後還沒重新回測）：年化 +78%、最大回檔 −10.6%（0050 為 +91%、−18.6%）。"
            : "Claude 每個交易日收盤後自動更新（約 16:40～17:30）。虛擬成交規則：前一天收盤後下單，隔天買進以開盤價成交（開盤高於限價就等盤中碰到限價，沒碰到就不買），賣出以開盤價成交；已計手續費與證交稅。"}
        </div>
        {vt.error && <div class="muted" style={{ fontSize: "12px" }}>{vt.error}</div>}
        {(isPlus || isTurnPlus) && <div class="notice" style={{ fontSize: "12.5px", lineHeight: 1.6 }} data-testid={isTurnPlus ? "turnplus-vetoes" : "dualplus-vetoes"}>
          <b>目前的新聞否決（{v.vetoes?.length ?? 0} 檔）</b>
          {v.vetoes?.length ? v.vetoes.map((x) => <div>・{x.name ?? x.code} {x.code}：{x.reason}（{pretty(x.from)} 起{x.until ? `，到 ${pretty(x.until)}` : ""}）{x.source && <span class="muted">　來源：{x.source}</span>}</div>) : <div class="muted">{isTurnPlus ? "目前沒有。Claude 每個交易日 16:40 查明天要買的新股票，有明確重大利空才會列在這裡，被否決的就不買。" : "目前沒有。Claude 每個交易日 16:40 查名單內股票的新聞與重大訊息，有明確重大利空才會列在這裡。"}</div>}
        </div>}
        {isTurnPlus && <div class="card stack" style={{ fontSize: "12.5px", lineHeight: 1.6, gap: "6px" }} data-testid="turnplus-same">
          <b>為什麼和「剛轉強」一樣？</b>
          <div>剛轉強＋和剛轉強是同一套買賣規則、同一天（10/23）起算，唯一差別是 Claude 否決：剛轉強明天要買新股票時，Claude 先查新聞與重大訊息，有明確重大利空就不買。否決從 11/30 才開始，所以 11/30 以前兩組的每一筆交易都相同；之後也要等 Claude 真的否決某一檔，兩組才會分開（標準是寧可少否決）。{(v.vetoEver ?? 0) === 0 ? <b> 到目前 Claude 還沒有否決過任何一檔，所以兩組完全一樣是正常的。</b> : <> 到目前累計否決 {v.vetoEver} 檔，兩組報酬的差距就是否決造成的。</>}</div>
          {v.vetoChecks?.length ? <div data-testid="turnplus-checks"><b>Claude 最近的檢查</b>{v.vetoChecks.slice().reverse().slice(0, 5).map((c) => <div>・{pretty(c.date)}：{c.items.length ? c.items.map((x) => `${x.name ?? x.code} ${x.code} ${x.veto ? "否決" : "不否決"}（${x.why}）`).join("；") : c.note || "剛轉強沒有新的買進訊號，沒有股票要查"}</div>)}</div>
            : <div class="muted" data-testid="turnplus-checks">Claude 的每日檢查紀錄從 12/2 起顯示在這裡。</div>}
        </div>}
        <button class="btn secondary" onClick={reload} disabled={busy} data-testid="virtual-reload">{busy ? "更新中…" : "重新下載最新紀錄"}</button>
      </div>

      {!isWatch && <CashGauge fx={{ etf: v as unknown as AiEtf, price: px, tid: "virtual" }} plan={v.cashPlan} nav={val.nav} marketValue={val.marketValue} pendingNet={v.pending.reduce((t, o) => t + (o.side === "buy" ? 1 : -1) * o.shares * (o.limit ?? px(o.code) ?? 0), 0)} />}
      {isTurn && <TurnFullHint v={v} />}
      {isTurn && <TurnRealCalc v={v} />}
      {(isTurn || isTurnPlus || isTurnV2 || isTurnRev) && <TurnRules current={kind} />}
      {isWatch && <CashReserve v={v} nav={val.nav} marketValue={val.marketValue} kind={kind} price={px} />}
      <DailyCompare v={v} liveNav={intraday ? val.nav : undefined} liveBench={intraday ? val.bench : undefined} />
      <PnlCard etf={v} nav={val.nav} bench={val.bench} tid="pnl" />

      {v.nav.length >= 2 && <><div class="section-title"><span>報酬走勢</span><span>{v.nav.length} 天</span></div><NavChart points={v.nav} budget={v.budget} mine={isTurnV2 ? "剛轉強 v2 組合" : isTurnPlus ? "剛轉強＋組合" : isKeep ? "實單＋續抱組合" : isFii ? "外資買超組合" : isBig ? "大型股組合" : isMom ? "強勢股組合" : isCons ? "共識股組合" : isPlus ? "雙引擎＋組合" : isDual ? "雙引擎組合" : isTurn ? "剛轉強組合" : isRule ? "實單規則組合" : isAi ? "AI 供應鏈組合" : isLead ? "權值強化組合" : isRegime ? "攻守輪動組合" : isWide ? "全個股組合" : isWatch ? "N5 觀察組合" : "Claude 虛擬組合"} /></>}

      {isWatch && !isPlus && v.asOf && v.pending.length === 0 && (
        <div class="card" style={{ marginTop: "12px" }} data-testid="virtual-pending">
          <b>📅 {nextDay ? `${prettyW(nextDay)} ` : "下一個交易日"}沒有要調整的股票</b>
          <div class="muted" style={{ fontSize: "12px", lineHeight: 1.6 }}>{v.plan && v.plan.lastDecision === v.asOf ? `${prettyW(v.asOf)} 收盤後已判斷，目標和現有持股差距小於淨值 ${(v.plan.band * 100).toFixed(1)}%，所以不動。` : `${prettyW(v.asOf)} 不是這組的判斷日（每 ${v.plan?.every ?? "?"} 個交易日判斷一次），持股照上一次的目標，不調整。`}</div>
        </div>
      )}
      {v.pending.length > 0 && !isPlus && (
        <div class="card stack" style={{ marginTop: "12px" }} data-testid="virtual-pending">
          <b>📅 {nextDay ? `${prettyW(nextDay)} ` : "下一個交易日"}{isWatch ? "要調整的股票" : "預計操作"}</b>
          {isWatch && <div class="muted" style={{ fontSize: "12px", lineHeight: 1.6 }} data-testid="pending-note">{prettyW(v.asOf)} 收盤後判斷、{nextDay ? `${prettyW(nextDay)} ` : "下一個交易日"}收盤價成交（遇國定假日順延）；股數依 {prettyW(v.asOf)} 收盤價估算，實際以成交日收盤價為準。</div>}
          {v.pending.map((o) => (
            <div style={{ fontSize: "14px", lineHeight: 1.6 }}>
              <span class={o.side === "buy" ? "up" : "down"}>{o.side === "buy" ? "買進" : "賣出"}</span> <b>{o.name}</b> <span class="muted num">{o.code}</span><GroupTag groups={v.groups} code={o.code} /><ActiveTag code={o.code} /> {o.shares.toLocaleString()} 股{o.limit ? `・限價 ${o.limit}` : isWatch ? "・收盤價" : "・開盤價"}
              <div class="muted" style={{ fontSize: "12px" }}>{o.reason}</div>
            </div>
          ))}
        </div>
      )}

      {pos.length > 0 && (
        <>
          <div class="section-title"><span>目前持股</span><span>{pos.length} 檔</span></div>
          <div class="list">
            {pos.map((p) => {
              const c = px(p.code);
              const q = fresh(p.code);
              const label = q && !q.final && q.date === taipeiToday() ? `${q.trial ? trialLabel() : "現價"} ${q.time.slice(0, 5)}` : "收盤";
              return (
                <div class="item" style={{ cursor: "pointer" }} onClick={(e) => openPos(p.code, pos.map((x) => x.code), e)} data-testid="pos-item">
                  <div style={{ minWidth: 0 }}>
                    <div class="name">{p.name} <span class="muted num" style={{ fontWeight: 400, fontSize: "13px" }}>{p.code}</span> <span class="muted" style={{ fontWeight: 400 }}>›</span></div>
                    <div class="sub num" style={{ whiteSpace: "normal" }} data-testid="virtual-pos-line">{p.shares.toLocaleString()} 股・均價 {fmtPrice(p.avgCost)}・<TwdPnl shares={p.shares} avgCost={p.avgCost} price={c} /><span style={{ whiteSpace: "nowrap" }}>佔 {c ? `${((p.shares * c / val.nav) * 100).toFixed(1)}%` : "—"}</span></div>
                    <CostValue shares={p.shares} avgCost={p.avgCost} price={c} />
                    {(() => {
                      // 12/3 使用者：剛轉強的個股要標停損價，各組都是移動停損 12%：停損價＝max（買進價 −8%，買進後最高收盤 −12%）。
                      // 雲端資料有逐檔的停損價（v.stops）就用它；舊資料還沒更新時退回「買進價 −8%」
                      const st = v.stops?.[p.code] ?? (isTurn || isTurnPlus || isTurnV2 || isTurnRev ? Math.round(p.avgCost * (1 - TURN_REAL.stop) * 100) / 100 : undefined);
                      if (!st) return null;
                      const note = isTurn || isTurnPlus || isTurnV2 || isTurnRev ? "移動停損：max（買進價 −8%，最高收盤 −12%），收盤跌破隔天賣" : v.trailed?.[p.code] && Math.abs(trailStopPx(v.trailed[p.code]) - st) < 0.006 ? `移動停損：最高收盤 ${fmtPrice(v.trailed[p.code])} −${TRAIL * 100}%，收盤跌破隔天賣` : "收盤跌破隔天賣";
                      return <div class="sub num" style={{ whiteSpace: "normal" }} data-testid="virtual-pos-stop">停損 <b>{fmtPrice(st)}</b>{c ? <>（現價距停損 {fmtPct(c / st - 1)}）</> : null}{note && <span class="muted">・{note}</span>}</div>;
                    })()}
                  </div>
                  <div class="px">
                    <div class="p num" data-testid="virtual-price"><span class="lbl">{label}</span><LimitPx s={q?.limit}>{c ? fmtPrice(c) : "—"}</LimitPx></div>
                    {q && Number.isFinite(q.prevClose) && <div class={`num ${cls(q.price - q.prevClose)}`} style={{ fontSize: "12px" }}>今日 {fmtPct(q.price / q.prevClose - 1)}</div>}
                    <div class={`c num ${cls(c ? c - p.avgCost : 0)}`}><span class="lbl">累計損益</span>{c ? fmtPct(c / p.avgCost - 1) : "—"}</div>
                  </div>
                  <div />
                </div>
              );
            })}
          </div>
        </>
      )}

      {notes.length > 0 && (
        <>
          <div class="section-title"><span>{isWatch ? "每次選股說明" : "Claude 每日操作說明"}</span><span>{prettyW(notes[0].date)}</span></div>
          <div class="card stack" data-testid="virtual-notes">
            <div style={{ fontSize: "14px", lineHeight: 1.7, whiteSpace: "pre-line" }}>{notes[0].text}</div>
          </div>
        </>
      )}

      {v.trades.length > 0 && (
        <>
          <details open={vTradesOpen} onToggle={(e) => { const o = (e.currentTarget as HTMLDetailsElement).open; setVTradesOpen(o); try { localStorage.setItem("vTradesOpen", o ? "1" : "0"); } catch { /* 記不住沒關係 */ } }} data-testid="virtual-trades-box">
          <summary class="section-title" style={{ cursor: "pointer", listStyle: "none" }} data-testid="virtual-trades-toggle"><span>{vTradesOpen ? "▾" : "▸"} 虛擬成交紀錄</span><span>{v.trades.length} 筆・{vTradesOpen ? "點一下收合" : "點一下展開"}</span></summary>
          {vTradesOpen && <div class="card" style={{ padding: "6px 10px" }} data-testid="virtual-trades">
            {[...v.trades].reverse().map((t) => (
              <div class="row" style={{ justifyContent: "space-between", padding: "6px 0", borderBottom: "1px solid var(--line)", fontSize: "13px" }}>
                <TradeLine t={t} pnl={tradePnl[t.id]} over={overV[t.id]} />
              </div>
            ))}
            {(v.cancelled ?? []).slice(-5).reverse().map((c) => (
              <div class="muted" style={{ padding: "6px 0", fontSize: "12px" }}>{pretty(c.date)} {c.name} 委託未成交：{c.reason}</div>
            ))}
          </div>}
          </details>
          {vTradesOpen && <div class="muted" style={{ fontSize: "12px", lineHeight: 1.6, marginTop: "6px" }}>{TRADE_HINT}</div>}
        </>
      )}
      <div class="muted" style={{ fontSize: "11px", lineHeight: 1.6, marginTop: "12px" }}>{isWatch ? "這是用虛擬資金照固定規則的模擬，用來觀察規則的效果；回測只有約 1.5 年且多頭，不保證未來；不是真的下單，也不是投資建議。" : "這是 Claude 用虛擬資金的模擬操作，用來觀察建議的效果；不是真的下單，也不是投資建議。"}</div>
    </div>
  );
}

/** 我的實單：今日下單清單（做什麼＋為什麼＋「如果…就…」條件；不動的持股也列出續抱理由與條件） */
interface OrderRow { side: "buy" | "sell"; code: string; name: string; shares: number; price?: number; stop?: number; reason: string; src: string; rank?: number; cond: string[]; note?: string }
interface HoldRow { code: string; name: string; shares: number; price?: number; stop: number; why: string; cond: string[]; src: string; addOk?: boolean } // addOk＝規則檢查「可加碼」

function OrderItem({ kind, rank, name, code, main, sub, whyLabel, why, cond, src, testid, addOk }: { kind: "buy" | "sell" | "hold"; addOk?: boolean; rank?: number; name: string; code: string; main: string; sub: string; whyLabel: string; why: string; cond: string[]; src: string; testid: string }) {
  const pill = kind === "buy" ? { cls: "pill buy", t: "買" } : kind === "sell" ? { cls: "pill exit", t: "賣" } : addOk ? { cls: "pill buy", t: "可加碼" } : { cls: "pill none", t: "續抱" };
  return (
    <div style={{ borderTop: "1px solid var(--line)", padding: "10px 0" }} data-testid={testid}>
      <div class="row" style={{ flexWrap: "nowrap", gap: "6px", alignItems: "center" }}>
        <span class={pill.cls} style={{ minWidth: "auto", padding: "2px 7px", flex: "none" }}>{pill.t}</span>
        {rank ? <span class="num" style={{ flex: "none", display: "inline-block", width: "19px", height: "19px", lineHeight: "19px", borderRadius: "50%", background: "var(--fg)", color: "var(--bg)", fontSize: "11px", fontWeight: 700, textAlign: "center" }} title={`買進優先第 ${rank} 順位`} data-testid="order-rank">{rank}</span> : null}
        <span style={{ minWidth: 0 }}><b style={{ fontSize: "15px" }}>{name}</b> <span class="muted num" style={{ fontSize: "12px" }}>{code}</span></span>
        <span class="num" style={{ marginLeft: "auto", textAlign: "right", whiteSpace: "nowrap", fontSize: "13.5px", flex: "none" }}>{main}<span class="muted" style={{ display: "block", fontSize: "11px" }}>{sub}</span></span>
      </div>
      <div style={{ fontSize: "12.5px", lineHeight: 1.55, margin: "6px 0 4px" }} data-testid="order-why"><span class="muted" style={{ fontWeight: 600, marginRight: "4px" }}>{whyLabel}</span>{why}</div>
      {kind === "buy" && <MaGapWarn code={code} always />}
      {cond.length > 0 && (
        <div style={{ background: "var(--surface-2, rgba(183,122,7,0.07))", borderRadius: "10px", padding: "6px 8px", fontSize: "12px", lineHeight: 1.6 }} data-testid="order-cond">
          {cond.map((c) => <div class="row" style={{ flexWrap: "nowrap", gap: "6px", alignItems: "flex-start" }}><span style={{ color: "#b77a07", fontWeight: 700, flex: "none" }}>{/^(剩下|全部賣出)/.test(c) ? "之後" : /^已跌破/.test(c) ? "注意" : "如果"}</span><span>{c}</span></div>)}
        </div>
      )}
      <div class="muted" style={{ fontSize: "11px", marginTop: "3px" }}>{src}</div>
    </div>
  );
}

export interface WaitInfo { n: number; once: { name: string; code: string; side: "buy" | "sell"; count: number }[]; low: { name: string; code: string; side: "buy" | "sell" }[] }
export function OrderList({ rows, holds, cash, asOf, planAsOf, hasPlan, wait, canAsk, busy, onAsk }: { rows: OrderRow[]; holds: HoldRow[]; cash: number; asOf?: string; planAsOf?: string; hasPlan: boolean; wait?: WaitInfo; canAsk: boolean; busy: boolean; onAsk: () => void }) {
  const amt = (r: OrderRow) => (r.price ? r.shares * r.price : NaN);
  const sells = rows.filter((r) => r.side === "sell"), buys = rows.filter((r) => r.side === "buy");
  const buy = buys.reduce((a, r) => a + (amt(r) || 0), 0);
  const sell = sells.reduce((a, r) => a + (amt(r) || 0), 0);
  const day = asOf ? prettyW(orderDay(asOf)) : "";
  const sec = (t: string) => <div class="muted" style={{ fontSize: "12px", fontWeight: 600, margin: "12px 0 2px" }}>{t}</div>;
  const money = (r: OrderRow) => (Number.isFinite(amt(r)) ? `約 ${fmtMoney(amt(r))}` : "");
  const item = (r: OrderRow) => (
    <OrderItem key={`${r.side}-${r.code}`} kind={r.side} rank={r.rank} name={r.name} code={r.code} testid="order-row"
      main={`${r.shares.toLocaleString()} 股・${r.side === "buy" ? "限價 " : ""}${r.price ? fmtPrice(r.price) : "—"}`}
      sub={[money(r), r.note, r.side === "buy" && r.stop ? `停損 ${fmtPrice(r.stop)}` : ""].filter(Boolean).join("・")}
      whyLabel="為什麼" why={r.reason} cond={r.cond} src={r.src} />
  );
  const holdItem = (h: HoldRow) => (
    <OrderItem key={`hold-${h.code}`} kind="hold" addOk={h.addOk} name={h.name} code={h.code} testid="order-hold"
      main={`${h.shares.toLocaleString()} 股・${h.price ? fmtPrice(h.price) : "—"}`} sub={`停損 ${fmtPrice(h.stop)}`}
      whyLabel={h.addOk ? "續抱，想加碼也可以" : "為什麼續抱"} why={h.why} cond={h.cond} src={h.src} />
  );
  // 可收合（11/24 使用者）：記住上次的開合；收起時只留標題與買賣合計
  const [open, setOpen] = useState(() => { try { return localStorage.getItem("orderListOpen") !== "0"; } catch { return true; } });
  const toggle = () => { const v = !open; setOpen(v); try { localStorage.setItem("orderListOpen", v ? "1" : "0"); } catch { /* 無法儲存就只影響這次 */ } };
  return (
    <div class="card stack" data-testid="order-list">
      <div class="row" style={{ justifyContent: "space-between", alignItems: "baseline" }}>
        <b style={{ fontSize: "16px" }}>今日下單清單</b>
        <span class="row" style={{ gap: "10px", alignItems: "baseline" }}>
          <span class="muted" style={{ fontSize: "12px" }}>{day ? `建議 ${day} 盤中下單` : ""}</span>
          <button class="linkbtn" onClick={toggle} data-testid="order-list-toggle">{open ? "收起" : "展開"}</button>
        </span>
      </div>
      {open && <>
      {rows.length === 0 && <div class="muted" style={{ fontSize: "13px", lineHeight: 1.6 }} data-testid="order-empty">今天沒有要賣的持股（規則檢查都沒觸發出場或減碼）{hasPlan ? "" : "，也還沒有買進建議"}。{!hasPlan && "要買進建議可以按下面「請 Claude 建議」。"}</div>}
      <div>
        {sells.length > 0 && <>{sec("賣出（先做，賣出的錢拿來買）")}{sells.map(item)}</>}
        {buys.length > 0 && <>{sec("買進（依優先順位，1＝最先買）")}{buys.map(item)}</>}
        {holds.length > 0 && <>
          {sec(holds.some((h) => h.addOk) ? "續抱（今天不用賣；標「可加碼」的，有多的現金想加碼也可以，不加也沒關係）" : "續抱（今天不用下單）")}
          {holdItem(holds[0])}
          {holds.length > 1 && (
            <details data-testid="order-holds-more">
              <summary style={{ cursor: "pointer", color: "#b77a07", fontSize: "12.5px", margin: "2px 0 6px" }}>其他 {holds.length - 1} 檔續抱持股（{holds.slice(1, 4).map((h) => h.name).join("、")}{holds.length > 4 ? "…" : ""}）</summary>
              {holds.slice(1).map(holdItem)}
            </details>
          )}
        </>}
      </div>
      </>}
      {rows.length > 0 && <>
        <div class="row" style={{ justifyContent: "space-between", fontSize: "13px", flexWrap: "wrap", gap: "4px 12px", borderTop: "1px solid var(--line)", paddingTop: "10px" }} data-testid="order-total">
          <span>賣出 <b class="num down">{fmtMoney(sell)}</b>（{sells.length} 檔）</span>
          <span>買進 <b class="num up">{fmtMoney(buy)}</b>（{buys.length} 檔）</span>
          {holds.length > 0 && <span>續抱 {holds.length} 檔{holds.some((h) => h.addOk) ? `（${holds.filter((h) => h.addOk).length} 檔可加碼）` : ""}</span>}
          <span>下單後現金約 <b class="num">{fmtMoney(cash - buy * 1.001425 + sell * (1 - 0.001425 - 0.003))}</b></span>
        </div>
        {open && <div class="muted" style={{ fontSize: "11.5px", lineHeight: 1.6 }}>{buys.some((r) => r.rank) ? "買進依 Claude 的優先順位排（黑底數字，1＝最先買），只想先買幾檔就從上往下買。" : ""}參考價是最新價{planAsOf ? `（Claude 建議依 ${prettyW(planAsOf)} 收盤）` : ""}；「如果…」的條件一部分是 Claude 寫的，其餘是 App 規則自動算的（限價 +1.5% 不追、停損、漲多後把停損價調高）。成交後到下方「填入實際成交」記錄。</div>}
      </>}
      {open && wait && (wait.once.length > 0 || wait.low.length > 0) && (
        <div class="warn-box" style={{ fontSize: "13px", lineHeight: 1.7 }} data-testid="order-wait">
          <b>先不執行</b>（{wait.n} 份 Claude 回覆比對）
          {wait.once.length > 0 && <div>只出現 1 次，等再問一次確認：{wait.once.map((x) => `${x.side === "buy" ? "買" : "賣"}${x.name}`).join("、")}</div>}
          {wait.low.length > 0 && <div>Claude 信心低，先不做：{wait.low.map((x) => `${x.side === "buy" ? "買" : "賣"}${x.name}`).join("、")}</div>}
          {wait.n < 2 && <div class="muted">同樣的問題再問 Claude 1～2 次（用 Claude App 免費：再按一次「在 Claude App 檢視調整」，把新回覆貼回來），重複出現的交易才會列進下單清單。</div>}
        </div>
      )}
      {!hasPlan && <button class="btn secondary block" disabled={!canAsk} onClick={onAsk} data-testid="order-ask">{busy ? "Claude 建議產生中…" : "請 Claude 建議要買哪些（約台幣 20～30 元）"}</button>}
    </div>
  );
}

/** 我的實單：今日持股建議（規則自動檢查，免費） */
function HoldCheckCard({ checks, asOf, priceNote }: { checks: HoldCheck[]; asOf?: string; priceNote: string }) {
  const color: Record<string, string> = { 出場: "exit", 減碼: "hold", 可加碼: "buy", 續抱: "none" };
  const count = (k: string) => checks.filter((c) => c.verdict === k).length;
  // 可收合（11/24 使用者）：記住上次的開合；收起時仍顯示各建議的檔數
  const [open, setOpen] = useState(() => { try { return localStorage.getItem("holdCheckOpen") !== "0"; } catch { return true; } });
  const toggle = () => { const v = !open; setOpen(v); try { localStorage.setItem("holdCheckOpen", v ? "1" : "0"); } catch { /* 無法儲存就只影響這次 */ } };
  return (
    <div class="card stack" data-testid="hold-check">
      <div class="row" style={{ justifyContent: "space-between", alignItems: "baseline" }}>
        <b>今日持股建議（規則自動檢查）</b>
        <button class="linkbtn" onClick={toggle} data-testid="hold-check-toggle">{open ? "收起" : "展開"}</button>
      </div>
      <div class="muted" style={{ fontSize: "12px" }}>出場 {count("出場")}・減碼 {count("減碼")}・可加碼 {count("可加碼")}・續抱 {count("續抱")}{asOf ? `　評分 ${prettyW(asOf)}` : ""}{priceNote ? `　價格：${priceNote}` : ""}</div>
      {open && <>
      {checks.map((c) => (
        <div style={{ borderTop: "1px solid var(--line)", paddingTop: "8px" }} data-testid="hold-check-row">
          <div class="row" style={{ justifyContent: "space-between", alignItems: "baseline" }}>
            <span><b>{c.name}</b> <span class="muted num" style={{ fontSize: "12px" }}>{c.code}</span></span>
            <span class={`pill ${color[c.verdict]}`} style={{ fontWeight: 700 }} data-testid="hold-check-verdict">{c.verdict}</span>
          </div>
          <div class="muted num" style={{ fontSize: "12px" }}>{c.shares.toLocaleString()} 股・均價 {fmtPrice(c.avgCost)}{c.price !== undefined ? `・現價 ${fmtPrice(c.price)}` : ""}{c.pnl !== undefined ? `（${c.pnl >= 0 ? "+" : ""}${(c.pnl * 100).toFixed(1)}%）` : ""}・停損 {fmtPrice(c.stop)}</div>
          <ul style={{ margin: "4px 0 0 18px", padding: 0, fontSize: "13px", lineHeight: 1.6 }}>{c.reasons.map((r) => <li>{r}</li>)}</ul>
        </div>
      ))}
      <div class="muted" style={{ fontSize: "11px", lineHeight: 1.6 }}>每天收盤後 App 更新評分時自動重算，不花錢、不呼叫 Claude。規則：跌破停損或評為「離場」→ 出場；外資連賣 3 天且一週下跌、虧損超過 8%、近 1 月跌超過 10%、單一持股超過淨值 30% → 減碼；評為「買入」70 分以上且賺錢、一週沒漲過 15% → 可加碼。要更深入的建議再按「請 Claude 建議」。</div>
      </>}
    </div>
  );
}

function RealEtfScreen() {
  useEffect(() => { void refreshModelViews(); }, []);
  const [tradesOpen, setTradesOpen] = useState(() => { try { return localStorage.getItem("etfTradesOpen") === "1"; } catch { return false; } }); // 成交紀錄預設收合（11/14 使用者）
  const [showHiddenReal, setShowHiddenReal] = useState(false);
  const st = useStore((s) => ({ asOf: s.tw.asOf, etf: s.aiEtf, prices: s.prices, scored: s.tw.scored, reports: s.reports, jobs: s.aiJobs, apiKey: s.settings.apiKey, twReady: s.tw.status === "ready" }));
  const { etf } = st;
  // 價格：盤中（或今天收盤後）用證交所即時價，沒有就用最近收盤；開著這頁每 30 秒更新
  const live = useStore((s) => s.live);
  const livePx = (c: string) => { const q = live[c]; return usableQuote(q, st.asOf) ? q!.price : etfPrice(c); };
  // 12/14 使用者：「達標離場」改成收盤後才判斷。盤中（含開盤前試搓）用最近一個收盤價與那天以前的 4 根收盤；今天 13:30 收盤後才用今天的收盤價
  const tpAt = (c: string): { px: number | undefined; day: string } => {
    const q = live[c], today = taipeiToday();
    const t = new Date(Date.now() + 8 * 3600_000), hm = t.getUTCHours() * 100 + t.getUTCMinutes();
    if (q && q.date === today && q.price > 0 && (q.final || hm >= 1330)) return { px: q.price, day: today };
    return { px: etfPrice(c), day: st.asOf ?? today };
  };
  // 今日漲跌幅（11/9 使用者要求）：即時價對昨收；沒有即時價就用最近一個交易日的收盤漲跌
  const dayChg = (c: string): number | undefined => {
    const q = live[c];
    // 開盤前即時報價還沒有成交（量 0、也不是試搓）：用上一個交易日的漲跌，不要顯示 0.0%
    const traded = q && (q.trial || (q.volume ?? 0) > 0);
    if (q && traded && q.date && q.date >= (st.asOf ?? "") && q.price > 0 && q.prevClose > 0) return q.price / q.prevClose - 1;
    const x = findScored(c)?.chg1d;
    return Number.isFinite(x) ? x : undefined;
  };
  const liveCodes = positions(etf.trades).filter((p) => p.shares > 0).map((p) => p.code);
  const codeKey = liveCodes.join(",");
  useEffect(() => {
    if (!liveCodes.length) return;
    refreshLive([...liveCodes, "0050"]);
    const t = setInterval(() => { if (livePolling()) refreshLive([...liveCodes, "0050"]); }, LIVE_MS);
    return () => clearInterval(t);
  }, [codeKey]);
  const liveQ = liveCodes.map((c) => live[c]).find((q) => q && q.date && q.date >= (st.asOf ?? ""));
  const priceNote = liveQ ? (liveQ.final ? `${prettyW(liveQ.date)} 收盤價` : `盤中 ${liveQ.time?.slice(0, 5) ?? ""} 即時價`) : st.asOf ? `${prettyW(st.asOf)} 收盤價` : "";
  const v = valuate(etf, livePx);
  const cashPlanMkt = useStore((s) => s.virtual?.data.cashPlan); // 大盤跌深的資金水位目標（Claude 虛擬組每天收盤後判斷）
  const tradePnl = tradePnls(etf.trades, livePx);
  const overM = oversold(etf.trades);
  // 每天的持股規則檢查（免費）：評分資料每天收盤後更新，打開就重算
  const checks = dailyHoldingCheck(etf, livePx, (c) => { const s = getState().tw.scored.find((x) => x.code === c) ?? getState().etf.scored.find((x) => x.code === c); return s && { rating: s.refOnly ? undefined : s.rating, score: s.score, ret1w: s.ret1w, ret1m: s.ret1m, foreignStreak: s.foreignStreak, foreign5: s.foreign5, refOnly: s.refOnly }; });
  const pos = positions(etf.trades).filter((p) => p.shares > 0);
  // 達標離場綠燈要 5 日線：持股的近期日收盤（手機裡有快取，一天只補新的）
  const [closesBy, setClosesBy] = useState<Record<string, { date: string; close: number }[]>>({});
  const posKey = pos.map((p) => p.code).join(",");
  useEffect(() => {
    let alive = true;
    (async () => {
      for (const p of pos) {
        if (!/^\d{4,6}[A-Z]?$/.test(p.code)) continue;
        const s = getState().tw.scored.find((x) => x.code === p.code) ?? getState().etf.scored.find((x) => x.code === p.code);
        try {
          const bars = await twHistory(getFetcher(), getKv(), p.code, s?.market === "TPEX" ? "TPEX" : "TWSE", 2, Date.now(), undefined, true);
          if (alive) setClosesBy((m) => ({ ...m, [p.code]: bars.map((b) => ({ date: b.date, close: b.close })) }));
        } catch { /* 抓不到就不亮燈 */ }
      }
    })();
    return () => { alive = false; };
  }, [posKey]);
  (window as any).__srTp = Object.fromEntries(pos.map((p) => { const { px, day } = tpAt(p.code); const t = takeProfitSignal(p.avgCost, px, closesBy[p.code] ?? [], day); return [p.code, { ...t, price: px, day, live: livePx(p.code), bars: closesBy[p.code]?.length ?? 0, stop: stopOf(p, etf.stops).stop, avgCost: p.avgCost }]; })); // 自動測試核對綠燈
  const job = etf.planKey ? st.jobs[etf.planKey] : undefined;
  const busy = job?.status === "running";
  const plan = etf.planKey ? st.reports[etf.planKey] : undefined;
  const parsed = plan ? parsePlan(plan.text) : undefined;
  const pro = etf.proKey ? st.reports[etf.proKey] : undefined;
  const proParsed = pro ? parsePlan(pro.text) : undefined;
  const nameOf = (c: string) => getState().prices[c]?.name ?? c;
  // 要照哪一份填成交：選了 Pro 而且有 Pro 回覆就用 Pro，否則用付費 API 版
  const fillSrc: "api" | "pro" = (etf.fillFrom === "pro" && pro) || (!plan && pro) ? "pro" : "api";
  const fillKey = fillSrc === "pro" ? etf.proKey : etf.planKey;
  const fillParsed = fillSrc === "pro" ? proParsed : parsed;
  // 同一個資料日的所有回覆（付費版＋貼回的 Claude App 回覆）：至少 2 份都出現、信心不是「低」的交易才列入下單（11/12 使用者要求）
  const fillAsOf = fillSrc === "pro" ? etf.proAsOf : etf.planAsOf;
  const sameReplies: ReplyInfo[] = [
    ...(parsed && plan && etf.planAsOf === fillAsOf ? [{ label: "付費版", at: plan.at, p: parsed }] : []),
    ...(etf.proAsOf === fillAsOf ? (etf.proKeys ?? (etf.proKey ? [etf.proKey] : [])).map((k) => st.reports[k]).filter(Boolean).map((r, i) => ({ label: `第 ${i + 1} 份`, at: r!.at, p: parsePlan(r!.text) })) : []),
  ];
  const samePlans = sameReplies.map((r) => r.p.items);
  // 付費版維持問一次就照做（11/12 使用者）；Claude App 版才要求多份回覆重複出現
  const agreedRaw = fillParsed ? agreePlans(samePlans.length ? samePlans : [fillParsed.items], fillParsed.items, { single: fillSrc === "api" }) : undefined;
  // 12/8 使用者：換股門檻 10 分改成程式強制（只限我的實單）。收盤跌破停損的原持股照賣
  const swapGate = agreedRaw ? applySwapGate(agreedRaw.go, new Set(pos.map((p) => p.code)), (c) => findScored(c)?.score, (c) => {
    const p = pos.find((x) => x.code === c); const px = etfPrice(c);
    if (!p || px === undefined) return false;
    const peak = etf.trailed?.[c];
    return px <= Math.max(stopOf(p, etf.stops).stop, peak !== undefined ? trailStopPx(peak) : 0);
  }) : undefined;
  const agreed = agreedRaw && swapGate ? { ...agreedRaw, go: swapGate.go } : agreedRaw;
  const swapBlocked = swapGate?.blocked ?? [];
  const pendingPlan = !busy && !!fillParsed && fillParsed.items.length > 0 && etf.appliedKey !== fillKey;
  const showFill = pendingPlan && !!agreed && agreed.go.length > 0;
  const [view, setView] = useState<"api" | "pro">("pro");
  const [budgetText, setBudgetText] = useState(String(etf.budget));
  const [editBudget, setEditBudget] = useState(false);
  const [sellDraft, setSellDraft] = useState<SellDraft | undefined>();
  const [editDraft, setEditDraft] = useState<{ code: string; n: number } | undefined>(); // 12/2 持股列的「修改」：改股數與均價
  useEffect(() => { if (st.twReady) snapshotEtfNav(); }, [st.twReady]);

  const ask = () => {
    if (!window.confirm(`請 Claude ${pos.length ? "檢視並調整" : "建議建倉"}，約花台幣 20～30 元，需要 2～4 分鐘。確定嗎？`)) return;
    startEtfAdvice();
  };

  const auto = isAuto(etf); // 1/2：自動買賣的參考帳，不顯示要使用者動手的清單與按鈕
  const alerts = etfAlertsNow();
  // 今日下單清單：買進＝最近一份還沒填成交的 Claude 建議（依現金調整股數）；賣出＝Claude 建議的賣出＋規則檢查的出場／減碼；
  // 每檔附「為什麼」與「如果…就…」條件（Claude 寫的優先，不足的用規則自動補，最多 3 句）；其他持股列在「不動」
  const top3 = (a: string[], b: string[]) => [...a.slice(0, 2), ...b].filter((x, i, arr) => arr.indexOf(x) === i).slice(0, 3);
  const orderRows: OrderRow[] = (() => {
    const nm = (c: string) => getState().prices[c]?.name ?? pos.find((p) => p.code === c)?.name ?? c;
    const out: OrderRow[] = [];
    if (showFill && fillParsed) for (const it of fitBudget(agreed!.go, livePx, v.cash)) {
      const px = livePx(it.code), ck = checks.find((c) => c.code === it.code);
      const auto = it.side === "buy" ? (px ? buyConds(px, it.stop) : []) : sellConds({ ref: px, byRule: false, stopHit: !!ck && !!px && px <= ck.stop, held: ck?.shares, shares: it.shares, stop: ck?.stop });
      const half = it.side === "sell" && ck && it.shares < ck.shares ? `減碼（持有 ${ck.shares.toLocaleString()} 股）` : undefined;
      out.push({ side: it.side, code: it.code, name: nm(it.code), shares: it.shares, price: px, stop: it.side === "buy" ? it.stop : undefined, reason: it.reason, src: fillSrc === "pro" ? `Claude Pro 建議（${agreed!.n} 份回覆中重複出現${it.conf ? `・信心${it.conf}` : ""}）` : `Claude 建議${it.conf ? `（信心${it.conf}）` : ""}`, rank: it.side === "buy" ? it.rank : undefined, cond: top3(it.cond ?? [], auto), note: half });
    }
    for (const c of checks) {
      if (out.some((r) => r.code === c.code)) continue;
      if (c.verdict !== "出場" && c.verdict !== "減碼") continue;
      const shares = c.verdict === "出場" ? c.shares : Math.max(1, Math.floor(c.shares / 2));
      out.push({ side: "sell", code: c.code, name: c.name, shares, price: c.price, reason: c.reasons.join("；"), src: `App 規則檢查：${c.verdict}`, cond: sellConds({ ref: c.price, byRule: true, stopHit: !!c.price && c.price <= c.stop, held: c.shares, shares, stop: c.stop }), note: c.verdict === "減碼" ? "減碼一半" : undefined });
    }
    // 賣出在前；買進依 Claude 給的優先順位（1＝最先買）
    return out.sort((a, b) => (a.side !== b.side ? (a.side === "sell" ? -1 : 1) : (a.rank ?? 999) - (b.rank ?? 999)));
  })();
  const holdRows: HoldRow[] = checks.filter((c) => !orderRows.some((r) => r.code === c.code)).map((c) => {
    const note = showFill ? fillParsed?.holds?.[c.code] : undefined;
    return { code: c.code, name: c.name, shares: c.shares, price: c.price, stop: c.stop, addOk: c.verdict === "可加碼", why: note?.why || c.reasons[0], cond: top3(note?.cond ?? [], holdConds({ price: c.price, avgCost: c.avgCost, stop: c.stop, verdict: c.verdict })), src: note ? `Claude 建議＋App 規則檢查：${c.verdict}` : `App 規則檢查：${c.verdict}` };
  });

  return (
    <div>
      <AutoCard kind="real" etf={etf} />
      {!auto && <><ProResume />
      {fillSrc === "pro" && agreed && sameReplies.length > 0 && <ConsensusCard replies={sameReplies} agreed={agreed} held={new Set(pos.map((p) => p.code))} heldVal={Object.fromEntries(pos.map((p) => [p.code, p.shares * (etfPrice(p.code) ?? 0)]))} nav={v.nav} blocked={swapBlocked} />}
      <OrderList rows={orderRows} holds={holdRows} cash={v.cash} asOf={st.asOf} planAsOf={fillSrc === "pro" ? etf.proAsOf : etf.planAsOf} hasPlan={showFill} wait={pendingPlan && agreed ? { n: agreed.n, once: agreed.once.map((x) => ({ name: nameOf(x.code), code: x.code, side: x.side, count: x.count })), low: agreed.low.map((x) => ({ name: nameOf(x.code), code: x.code, side: x.side })) } : undefined} canAsk={!busy && !!st.apiKey && st.twReady} busy={busy} onAsk={ask} />
      <AlertCard alerts={alerts} onAsk={ask} canAsk={!busy && !!st.apiKey && st.twReady} asOf={st.asOf} /></>}
      <div class="card stack" data-testid="etf-summary">
        <div class="row" style={{ justifyContent: "space-between" }}>
          <b>我的自組 ETF{auto ? "（自動）" : ""}</b>
          <span class="muted" style={{ fontSize: "12px", textAlign: "right" }}>起始資金 {fmtMoney(etf.budget)}{etf.flows?.length ? <><br /><span data-testid="invested">投入本金 {fmtMoney(v.invested)}</span></> : null}</span>
        </div>
        <div class="grid2">
          <div class="metric"><div class="k">淨值（現金＋股票）</div><div class="v num">{fmtMoney(v.nav)}</div><div class={`d num ${cls(v.ret)}`}>報酬 {fmtPct(v.ret, 2)}<TotalPnl now={v.nav} budget={v.invested} /></div></div>
          <div class="metric"><div class="k">同樣的錢買 0050</div><div class="v num">{fmtMoney(v.bench)}</div><div class={`d num ${cls(v.benchRet)}`}>報酬 {fmtPct(v.benchRet, 2)}<TotalPnl now={v.bench} budget={v.invested} /></div></div>
        </div>
        {etf.trades.length > 0 && (
          <div style={{ fontSize: "14px" }}>
            {v.missing.length ? <span class="muted">價格更新後再比較輸贏</span> : Math.abs(v.ret - v.benchRet) < 0.00005 ? <span class="muted">和 0050 持平</span> : v.ret >= v.benchRet ? <span class="up">贏過 0050 {fmtPct(v.ret - v.benchRet, 2)}</span> : <span class="down">落後 0050 {fmtPct(v.ret - v.benchRet, 2)}</span>}
            <span class="muted">・現金 {moneyU(v.cash)}・股票市值 {moneyU(v.marketValue)}</span>
          </div>
        )}
        {v.missing.length > 0 && <div class="muted" style={{ fontSize: "12px" }}>{v.missing.join("、")} 沒有最新價格，先用成本計算</div>}
        {v.cash < -1 && (
          <div class="error" data-testid="over-budget">
            實際買進的金額比起始資金多 {fmtMoney(-v.cash)}，現金變成負的，報酬率和佔比都會算錯。請把起始資金改成你實際投入的錢。
            <button class="btn block" style={{ marginTop: "8px" }} onClick={() => { const n = Math.ceil((etf.budget - v.cash) / 1000) * 1000; setBudgetText(String(n)); setEtfBudget(n); }} data-testid="fix-budget">
              起始資金改成 {fmtMoney(Math.ceil((etf.budget - v.cash) / 1000) * 1000)}
            </button>
          </div>
        )}
        {etf.trades.length > 0 && !editBudget && <button class="linkbtn" style={{ alignSelf: "flex-start" }} onClick={() => { setBudgetText(String(etf.budget)); setEditBudget(true); }}>修改起始資金 ✎</button>}
        {(!etf.trades.length || editBudget) && (
          <div class="row">
            <label class="field" style={{ flex: 1 }}>起始資金（元）<input inputMode="numeric" value={budgetText} onInput={(e) => setBudgetText((e.target as HTMLInputElement).value)} /></label>
            <button class="btn secondary" style={{ alignSelf: "flex-end" }} onClick={() => { const n = Number(budgetText.replace(/,/g, "")); if (n >= 1000) { setEtfBudget(n); setEditBudget(false); } }}>設定</button>
          </div>
        )}
        <FlowEditor cash={v.cash} flows={etf.flows ?? []} nav={v.nav} bench={v.bench} />
        <div class="muted" style={{ fontSize: "11px", lineHeight: 1.6 }}>已估算手續費 0.1425% 與賣出證交稅 0.3%（未計券商折扣）。對照組：每次買賣時，用同樣金額買賣 0050，價格用成交當天的 0050 收盤價（當天收盤前先用最新價，收盤後自動更正）。{etf.flows?.length ? "有中途存入／提領：總損益＝淨值－投入本金；報酬率用時間加權（基金常用的算法），存提款的錢不算賺賠，報酬率只反映操作好壞；0050 對照組同一天存提同樣的錢。" : ""}</div>
      </div>

      {(() => {
        const gauge = (embedded: boolean) => <CashGauge embedded={embedded} plan={cashPlanMkt} nav={v.nav} marketValue={v.marketValue}
          pendingNet={orderRows.reduce((t, r) => t + (r.side === "buy" ? 1 : -1) * r.shares * (r.price ?? 0), 0)} pendingLabel="今日下單清單照做"
          note="目標和 Claude 虛擬組合用同一套規則（每天收盤後依加權指數距 20 日高點的跌幅判斷），只是參考：要不要加碼由你決定，不用為了補水位硬買。" />;
        // 11/22 使用者：兩張資金水位合成一張（成本／賺賠／現金橫條＋目標比重與加碼空間）
        if (etf.trades.length > 0) return <DualWater etf={etf} v={v} price={livePx} tid="real" showMetrics={false} onFlow={(d) => addEtfFlow(d, { nav: v.nav, bench: v.bench })} onReserve={setEtfReserve}>{gauge(true)}</DualWater>;
        return pos.length > 0 || v.cash < v.invested ? <CashGauge fx={{ etf, price: livePx, tid: "real-empty" }} plan={cashPlanMkt} nav={v.nav} marketValue={v.marketValue} note="目標和 Claude 虛擬組合用同一套規則，只是參考：要不要加碼由你決定。" /> : null;
      })()}

      <PnlCard etf={etf} nav={v.nav} bench={v.bench} tid="real-pnl" />

      {etf.nav.length >= 2 && <><div class="section-title"><span>報酬走勢</span><span>{etf.nav.length} 天</span></div><NavChart points={etf.nav} budget={etf.budget} flows={etf.flows} mine="我的實單" hold /></>}

      {pos.length > 0 && (
        <>
          <div class="section-title"><span>目前持股</span><span>{pos.length} 檔</span></div>
          <ModelCaveat codes={pos.map((p) => p.code)} />
        <ModelAnalysisButton codes={pos.map((p) => p.code)} name={(c) => pos.find((p) => p.code === c)?.name ?? c} kind="我的實單・持股" label="現有持股分析" tid="model-analysis-real-hold" paste />
          <div class="list">
            {pos.map((p) => {
              const px = livePx(p.code);
              const mv = px ? p.shares * px : NaN;
              const rating = etfRating(p.code);
              return (
                <div class="item" style={{ cursor: "pointer" }} onClick={(e) => openPos(p.code, pos.map((x) => x.code), e)} data-testid="real-pos-item">
                  <div style={{ minWidth: 0 }}>
                    <div class="name" style={{ whiteSpace: "normal" }}>{p.name} <span class="muted num" style={{ fontWeight: 400, fontSize: "13px" }}>{p.code}</span> <span class="muted" style={{ fontWeight: 400 }}>›</span><PxPill code={p.code} q={live[p.code]?.date && live[p.code].date >= (st.asOf ?? "") ? live[p.code] : undefined} close={etfPrice(p.code)} tid="real-pxpill" /><ModelTag code={p.code} note /><ModelNoteText code={p.code} /></div>
                    <div class="sub num" style={{ whiteSpace: "normal" }}>{p.shares.toLocaleString()} 股・均價 {fmtPrice(p.avgCost)}・<TwdPnl shares={p.shares} avgCost={p.avgCost} price={px} /><span style={{ whiteSpace: "nowrap" }}>佔 {Number.isFinite(mv) ? `${((mv / v.nav) * 100).toFixed(1)}%` : "—"}</span></div>
                    <CostValue shares={p.shares} avgCost={p.avgCost} price={px} />
                    <div class="sub row" style={{ gap: "8px" }}><StopEdit locked={auto} p={p} stops={etf.stops} peak={etf.trailed?.[p.code]} /><span class="row" style={{ gap: "6px", flexWrap: "nowrap", ...(auto ? { display: "none" } : {}) }} data-testid={`pos-actions-${p.code}`}><button class="btn secondary mini" onClick={() => setSellDraft({ code: p.code, shares: p.shares, price: px, n: Date.now() })} data-testid={`sell-btn-${p.code}`}>賣出</button><button class="btn secondary mini" onClick={(e) => { e.stopPropagation(); setSellDraft({ code: p.code, shares: 0, price: px, n: Date.now(), side: "buy" }); }} data-testid={`buy-btn-${p.code}`}>加買</button><button class="btn secondary mini" onClick={(e) => { e.stopPropagation(); setEditDraft({ code: p.code, n: Date.now() }); }} data-testid={`edit-btn-${p.code}`}>修改</button></span>{(() => {
                      const { px: cp, day: cday } = tpAt(p.code); // 12/14：只用收盤價判斷（盤中不亮新的燈）
                      const tp = takeProfitSignal(p.avgCost, cp, closesBy[p.code] ?? [], cday);
                      // 停損價高於均價（跌到那裡還是賺）＝停利價：跌破時也算「達標離場」，和 5 日線條件併成一顆紅燈（11/16 使用者選）
                      const { stop } = stopOf(p, etf.stops);
                      const lockHit = stop > p.avgCost && cp !== undefined && Number.isFinite(cp) && cp <= stop;
                      if (auto || (!tp.hit && !lockHit)) return null;
                      const dl = `${Number(cday.slice(4, 6))}/${Number(cday.slice(6, 8))} 收盤`;
                      const reasons = [
                        tp.hit ? `累計報酬 ${fmtPct(tp.gain)}（已過停利 +${Math.round(TAKE_PROFIT * 100)}%），${dl} ${fmtPrice(cp!)} 跌破 5 日線 ${fmtPrice(tp.ma5!)}，開始回落` : "",
                        lockHit ? `${dl} ${fmtPrice(cp!)} 跌破你設的停利價 ${fmtPrice(stop)}（高於均價 ${fmtPrice(p.avgCost)}，累計仍 ${fmtPct(cp! / p.avgCost - 1)}）` : "",
                      ].filter(Boolean);
                      const why = `達標離場：${reasons.join("；")}。只用收盤價判斷（盤中漲跌不算），可以考慮先賣、把獲利放進口袋。這只是提醒，不是投資建議。`;
                      return <button class="tp-light" title={why} onClick={(e) => { e.stopPropagation(); window.alert(why); }} data-testid={`tp-${p.code}`}><span class="light" />達標離場</button>;
                    })()}{(() => {
                      // 跌破停損（11/13 使用者：也要亮燈）：現價 ≤ 停損價亮紅燈
                      const { stop, isDefault } = stopOf(p, etf.stops);
                      if (auto || px === undefined || !Number.isFinite(px) || px > stop || stop > p.avgCost) return null; // 停損價高於均價的已併入「達標離場」
                      const why = `跌破停損：現價 ${fmtPrice(px)} 已低於${isDefault ? "預設（均價 −10%）" : "你設的"}停損價 ${fmtPrice(stop)}，累計 ${fmtPct(px / p.avgCost - 1)}。照紀律應該賣出、控制虧損；若要續抱，請重新設停損價。這只是提醒，不是投資建議。`;
                      return <button class="tp-light sl" title={why} onClick={(e) => { e.stopPropagation(); window.alert(why); }} data-testid={`sl-${p.code}`}><span class="light" />跌破停損</button>;
                    })()}</div>
                  </div>
                  <div class="px">
                    <div class="p num"><span class="lbl">現價</span>{fmtPrice(px ?? NaN)}</div>
                    {(() => { const d = dayChg(p.code); return <div class={`c num ${cls(d ?? 0)}`} data-testid="pos-day-chg"><span class="lbl">今日</span>{d !== undefined ? fmtPct(d) : "—"}</div>; })()}
                    <div class={`c num ${cls(px ? px - p.avgCost : 0)}`} data-testid="pos-total-pnl"><span class="lbl">累計損益</span>{px ? fmtPct(px / p.avgCost - 1) : "—"}</div>
                    {/* 12/20 使用者：評等移到累計損益下面（原本跟賣出／加買／修改同一排） */}
                    {rating && <div style={{ marginTop: "6px" }}><span class={`pill ${rating === "買入" ? "buy" : rating === "離場" ? "exit" : "hold"}`} style={{ fontSize: "11px", cursor: "pointer" }} data-testid={`pos-rating-${p.code}`} onClick={(e) => { e.stopPropagation(); window.alert(`App 評等：${rating}。這是金雷達依規則給這檔的評等（買入＝動能籌碼仍強、觀望＝中性、離場＝轉弱），只是標示，不是下單按鈕。要加買請按「加買」，要賣請按「賣出」。`); }}>評等 {rating}</span></div>}
                  </div>
                  <div />
                </div>
              );
            })}
          </div>
        </>
      )}

      <div style={{ marginTop: "12px" }}><CandidateCard /></div>
      {!auto && <><StaleNote codes={pos.filter((p) => p.shares > 0)} tid="real-stale" />
      {checks.length > 0 && <HoldCheckCard checks={checks} asOf={st.asOf} priceNote={priceNote} />}
      <div class="section-title"><span>Claude 建議</span>{(plan || pro) && <span>{fmtAt(Math.max(plan?.at ?? 0, pro?.at ?? 0))}</span>}</div>
      {job?.status === "error" && <div class="error">{job.error}</div>}
      {busy && <AiProgressView job={job!} />}
      {!busy && parsed && proParsed && <CompareCard api={parsed.items} pro={proParsed.items} fillFrom={fillSrc} apiAt={plan!.at} proAt={pro!.at} />}
      {!busy && (plan || pro) && (
        <>
          {plan && pro && (
            <div class="seg" role="group" style={{ margin: "10px 0" }}>
              <button aria-pressed={view === "api"} onClick={() => setView("api")}>付費 API 版報告</button>
              <button aria-pressed={view === "pro"} onClick={() => setView("pro")} data-testid="view-pro">Claude Pro 版報告</button>
            </div>
          )}
          {(view === "pro" || !plan) && pro && proParsed
            ? <><DateHint asOf={etf.proAsOf} latest={st.asOf} what="Claude Pro 版" /><AiReportView r={{ ...pro, text: planReadable(proParsed, nameOf) }} /></>
            : plan && parsed && <><DateHint asOf={etf.planAsOf} latest={st.asOf} what="付費版" /><AiReportView r={{ ...plan, text: planReadable(parsed, nameOf) }} /></>}
        </>
      )}
      {showFill && fillSrc === "api" && <div style={{ marginTop: "10px" }}><SwapBlockedNotice blocked={swapBlocked} name={(c) => getState().prices[c]?.name ?? c} /></div>}
      {showFill && agreed && agreed.go.length > 0 && <div style={{ marginTop: "10px" }}><ModelAnalysisButton codes={[...new Set(agreed.go.filter((x) => x.side === "buy").map((x) => x.code))]} name={(c) => getState().prices[c]?.name ?? c} tid="model-analysis-real-buy2" kind="我的實單・待買進" label="待買進分析" paste /></div>}
      {showFill && (
        <div style={{ marginTop: "10px" }}><PlanFill key={fillKey} items={agreed!.go} planKey={fillKey!} cash={Math.max(0, v.cash - Math.max(0, etf.cashReserve ?? 0))} stops={fillParsed!.stops} source={fillSrc === "pro" ? "Claude Pro" : "Claude API"} asOf={fillSrc === "pro" ? etf.proAsOf : etf.planAsOf} at={fillSrc === "pro" ? etf.proAt : etf.planAt} /></div>
      )}
      {!busy && fillParsed && !fillParsed.items.length && <div class="notice" style={{ marginTop: "10px" }}>這份建議沒有要買賣（維持不變），或回覆最後沒有附上 JSON 清單。</div>}
      {!busy && !plan && !pro && (
        <div class="notice">Claude 會從今天的「買入」名單出發，上網查最近新聞、營收與外資報告，挑 4～8 檔、決定每檔買幾股（可買零股），控制在你的資金內並說明理由。之後可以隨時請 Claude 檢視調整。</div>
      )}
      <div class="stack" style={{ marginTop: "12px" }}>
        <button class="btn block" disabled={busy || !st.apiKey || !st.twReady} onClick={ask} data-testid="etf-ask">
          {busy ? "Claude 分析中，可以先去看別的…" : pos.length ? "請 Claude 檢視調整（API 付費）" : "請 Claude 建議建倉（API 付費）"}
        </button>
        {!st.apiKey && <div class="muted" style={{ fontSize: "13px", textAlign: "center" }}>先到「設定」貼上 Claude API 金鑰才能使用</div>}
        {st.apiKey && <BalanceHint />}
        <ProReview disabled={!st.twReady} review={pos.length > 0} />
        <PhotoImport suggested={new Set([...(parsed?.items ?? []), ...(proParsed?.items ?? [])].map((x) => x.code))} planKey={fillKey} />
        <EditPosition draft={editDraft} cash={v.cash} />
        <ManualTrade draft={sellDraft} />
      </div>
      </>}

      {etf.trades.length > 0 && (
        <>
          <details open={tradesOpen} onToggle={(e) => { const o = (e.currentTarget as HTMLDetailsElement).open; setTradesOpen(o); try { localStorage.setItem("etfTradesOpen", o ? "1" : "0"); } catch { /* 不重要 */ } }} data-testid="etf-trades-box">
          <summary class="section-title" style={{ cursor: "pointer", listStyle: "none" }} data-testid="etf-trades-toggle"><span>{tradesOpen ? "▾" : "▸"} 成交紀錄</span><span>{etf.trades.filter((t) => !t.hidden).length} 筆・{tradesOpen ? "點一下收合" : "點一下展開"}</span></summary>
          <div class="card" style={{ padding: "6px 10px" }} data-testid="etf-trades">
            {[...etf.trades].reverse().filter((t) => showHiddenReal || !t.hidden).map((t) => (
              <div class="row" style={{ justifyContent: "space-between", padding: "6px 0", borderBottom: "1px solid var(--line)", fontSize: "13px", flexWrap: "nowrap", opacity: t.hidden ? 0.55 : 1 }} data-testid={t.hidden ? "etf-trade-hidden" : "etf-trade"}>
                <TradeLine t={t} pnl={tradePnl[t.id]} over={overM[t.id]} />{t.hidden && <span class="muted" style={{ fontSize: "11px", whiteSpace: "nowrap" }}>已隱藏・仍計入</span>}
                {/* 11/28 使用者：✕ 先問是不是記錯（確定＝真的刪除、持股現金還原），否則才只隱藏 */}
                <button class="iconbtn" style={{ width: "28px", height: "28px" }} aria-label="刪除這筆" onClick={() => {
                  if (window.confirm(`${prettyW(t.date)} ${t.side === "buy" ? "買" : "賣"} ${t.name} ${t.shares.toLocaleString()} 股：這筆是記錯、其實沒有成交嗎？\n\n按「確定」＝真的刪除，持股、現金和損益一起還原。\n按「取消」＝不是記錯（下一步可選擇只從列表隱藏）。`)) void removeEtfTrade(t.id);
                  else if (!t.hidden && window.confirm("只把這一列從列表隱藏？\n\n持股、現金和損益照這筆計算，不會變。")) void hideEtfTrade(t.id);
                }} data-testid="trade-hide">✕</button>
              </div>
            ))}
            {etf.trades.some((t) => t.hidden) && <button class="linkbtn" style={{ fontSize: "12px", marginTop: "6px" }} onClick={() => setShowHiddenReal(!showHiddenReal)} data-testid="etf-show-hidden">{showHiddenReal ? "收起已隱藏的成交" : `顯示已隱藏的 ${etf.trades.filter((t) => t.hidden).length} 筆（仍計入持股與現金；記錯的可在這裡真的刪除）`}</button>}
          </div>
          </details>
          <div class="muted" style={{ fontSize: "12px", lineHeight: 1.6, marginTop: "6px" }}>{TRADE_HINT}　按 ✕ 會先問是不是記錯：記錯（其實沒成交）就真的刪除，持股、現金和損益一起還原；不是記錯可選擇只從列表隱藏（帳照算）。</div>
          <button class="btn danger block" style={{ marginTop: "12px" }} onClick={() => window.confirm("清空整個自組 ETF（成交紀錄與走勢）重新開始？") && resetAiEtf()}>清空重新開始</button>
        </>
      )}
      <p class="muted" style={{ fontSize: "12px", lineHeight: 1.6 }}>自組 ETF 和「持股」分開記錄，專門用來檢驗照 Claude 建議操作的效果。以上為研究參考，非投資建議。</p>
    </div>
  );
}

