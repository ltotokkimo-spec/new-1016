import type { DisposalWatchData } from "./engine/disposalWatch";
import { parseHighWin, type HighWinData } from "./engine/highWin";
import type { FlowTagsData, IndexPosData } from "./engine/refTags";
import { validThemeTags, type ThemeTagsData } from "./engine/themeTags";
import { BOOK_INFO, type PickBook, type PickPerfFile } from "./engine/pickLog";
import { INTRADAY_FLOW_URL, parseIntradayFlow, type IntradayFlow } from "./data/intradayFlow";
import { adjustReturns, type ExMap } from "./engine/exdiv";
import { noScoreWhy } from "./engine/unscored";
import { applyHolidays, isTradingDay } from "./lib/marketDays";
// App 狀態：資料快照、評分結果、持股、設定。全部存在手機的 IndexedDB。
import { useEffect, useState } from "preact/hooks";
import { indexedKV, type KV } from "./lib/kv";
import { fetchJson, fetchText, postJson, type Fetcher, type TextFetcher } from "./lib/net";
import { TwLoader, TW_SNAPSHOT_VERSION, type TwSnapshot } from "./data/twLoader";
import { isEtf, parseEsbLatest, twUrls, type EsbQuote } from "./data/tw";
import { fromChart, mergeQuotes, needRescue, tpeMs, usableQuote } from "./engine/quoteAge";
import { limitFromChg } from "./lib/limit";
import { UsLoader, type UsSnapshot } from "./data/usLoader";
import { FNG_URL, parseFng, cnnFngUrl, parseCnnFng, type Fng } from "./data/fng";
import { loadNews } from "./data/news";
import type { NewsItem } from "./engine/news";
import { cnbcUrl, isUsSymbol, MACRO_SYMBOLS, parseCnbcQuotes, US_UNIVERSE, type MacroQuote, type UsExtra } from "./data/us";
import { indexLiveUrl, parseIndexLive, type IndexLive } from "./data/twIndexLive";
import { twTurnoverUrl, parseTurnover, twTurnoverLiveUrl, parseTurnoverLive } from "./data/twTurnover";
import { ETF_NAV_URL, parseEtfNav, type EtfNav } from "./data/etfNav";
import { CNYES_FUT_URL, fillFut, parseCnyesFut, TAIFEX_URL, keepFut, parseTaifex, taifexBody, type FutMiss, type FutQuote } from "./data/taifexLive";
import { scoreStocks, reviewHolding, unscoredStub, type Holding, type HoldingView, type Scored, type SectorStat } from "./engine/score";
import { AiError, aiEtfAdvice, explainError, type AiProgress, type EtfAdviceInput, type AiReport, type OnProgress } from "./ai/claude";
import { recommendedWeight } from "./engine/holdWeight";
import { addDays, nextWeekday, orderDay, prettyW, taipeiHour, taipeiToday, twNeedsRefresh, usNeedsRefresh } from "./lib/dates";
import { parseUsLive, usLiveUrl } from "./data/usLive";
import * as upd from "./lib/update";
import type { BacktestResult } from "./engine/backtest";
import type { VirtualEtf } from "./engine/virtualEtf";
import { closedOnly, parseMisUnits, UNITS_URL, type EtfUnitsFile, type LiveUnit } from "./lib/etfUnits";
import { mergeLive, parseMoneyDjHoldings, type ActiveEtfData } from "./lib/activeEtf";
import type { ActiveTrack } from "./engine/activeTrack";
import { loadIntraday } from "./data/intraday";
import { marketOpen, dropPreOpen, liveAge, liveUrl, parseLive, preOpen, type LiveQuote } from "./data/twLive";
import { esbLiveUrl, parseEsbLive } from "./data/esb";
import { twHistory } from "./data/history";
import { stampHoldings } from "./engine/holdStop";
import { setAlertWatch, type AlertWatchItem } from "./lib/alerts";
import { parseRevenue, revenueUrls, type Revenue } from "./data/revenue";
import { DUAL_REAL } from "./engine/dualReal";
import { TURN_ACCT, DEFAULT_TURN_RULE, halfSold, holdSince, pinStops, turnAcctStop, turnAcctStopNow, type TurnRule } from "./engine/turnRealAcct";
import { applyTrail, editPositionTrades, emptyEtf, etfAlerts, isOffList, liquidityCut, pickCandidates, positions as etfPositions, recordNav, stopOf, TAKE_PROFIT_DUAL, trailPeak, valuate, type AiEtf, type EtfTrade } from "./engine/aiEtf";

// Claude 每個交易日收盤後更新的虛擬自組 ETF（存在 GitHub 分支上，App 只讀取顯示）
export const WEEKLY_URL = "https://raw.githubusercontent.com/ltotokkimo-spec/new-1016/claude/ui-calculator-interface-t3x9kh/stock-app/virtual/WEEKLY.md"; // 週報（11/28：每週六檢視）
/** 12/8：研究對話每晚算好的「依波動調整的建議部位」（只顯示參考，不影響下單股數）；放在研究對話的公開庫 */
export const SIZING_URL = "https://raw.githubusercontent.com/ltotokkimo-spec/gold-radar-compute/main/app/sizing.json";
export interface SizingData { version: number; asOf: string; poolMedianVol: number; weights: Record<string, number> }
/** 12/8：研究對話分析過的「模型判讀」（買進／觀望／賣出），標在我的實單的待買進與持股旁；資料由研究對話公開庫提供，只顯示不影響下單 */
export const MODELVIEWS_URL = "https://raw.githubusercontent.com/ltotokkimo-spec/gold-radar-compute/main/app/model-views.json";
/** 12/18：研究對話每天收盤後算的「處置倒數」（注意股最快幾日進處置、處置中出關日）；併入處置／注意標籤 */
export const INDEX_POS_URL = "https://raw.githubusercontent.com/ltotokkimo-spec/gold-radar-compute/main/app/index-position.json";
export const THEME_TAGS_URL = "https://raw.githubusercontent.com/ltotokkimo-spec/gold-radar-compute/main/app/theme-tags.json"; // 12/19 題材標籤（試驗 62，只做顯示）
export const FLOW_TAGS_URL = "https://raw.githubusercontent.com/ltotokkimo-spec/gold-radar-compute/main/app/flow-tags.json";
export const DISPOSAL_WATCH_URL = "https://raw.githubusercontent.com/ltotokkimo-spec/gold-radar-compute/main/app/disposal-watch.json";
/** 12/28：研究對話每個交易日晚上算好的「高勝率組合」名單（選股頁，只做顯示） */
export const HIGH_WIN_URL = "https://raw.githubusercontent.com/ltotokkimo-spec/gold-radar-compute/main/app/high-win.json";
/** 12/8：研究對話每晚算好的「大盤提醒」與逐檔 SHAP 原因（整個模型池，不含實單資料）；只當參考顯示，不接任何下單或換股規則 */
export const INSIGHTS_URL = "https://raw.githubusercontent.com/ltotokkimo-spec/gold-radar-compute/main/app/insights.json";
export interface InsightsData {
  version: number; asOf?: string; caveat?: string;
  market?: {
    risk?: { asOf?: string; score?: number; bucket?: string; bucketNo?: number; level?: string; fomc3d?: boolean; crash3?: boolean; text?: string; caveat?: string };
    poly?: { asOf?: string; composite?: number; bucket?: string; text?: string; caveat?: string };
    overnight?: { level?: string; reasons?: string[]; usDate?: string; caveat?: string };
    ma40?: { asOf?: string; below?: boolean; gap?: number; caveat?: string };
  };
  shap?: Record<string, { plus?: string[]; minus?: string[]; plus_d?: string[]; minus_d?: string[] }>;
}
import type { ModelNote } from "./engine/aiEtf";
import { insertTrades } from "./engine/tradeCheck";
import { BENCH50_KEY, emptyBench50, fillBench50, type Bench50 } from "./data/bench50";
import { withDefFill } from "./engine/defensive";
import { AUTO_START, isAuto, needSig, parseSig, runAutoBook, type AutoKind, type AutoSig } from "./engine/autoBook";
import { asOfDay, fixBench, type Closes } from "./engine/benchFix";
import { syncBackoff, syncError, syncKey, syncPayload } from "./engine/syncPayload";
import { syncClear, syncConfigure, syncInfo, syncPending, syncPnl, syncPush, syncTest } from "./lib/holdSync";
import { pnlError, readPnl } from "./engine/pnlBook";
import { addDone, applyPending, readPending, type PendingDone, type PendingItem } from "./engine/holdPending";
import type { CodeBook } from "./engine/codeCheck";
export interface ModelView { stance: "buy" | "watch" | "sell"; votes?: number; of?: number; rank?: number; note?: string; date?: string; vol_pct?: number }
export interface ModelViewsData { version: number; asOf: string; caveat?: string; views: Record<string, ModelView>; research_url?: string; research_title?: string }
export const HOLIDAYS_URL = "https://raw.githubusercontent.com/ltotokkimo-spec/new-1016/claude/ui-calculator-interface-t3x9kh/stock-app/virtual/market-holidays.json"; // 台股休市日（內建表的更新版）
export const VIRTUAL_URL = "https://raw.githubusercontent.com/ltotokkimo-spec/new-1016/claude/ui-calculator-interface-t3x9kh/stock-app/virtual/v-2wy3g7efad1c.json";
// N5 觀察組合（0050 五成＋方案 A 五成）：每天回測工作流程跑完後發布，同樣的格式
export const WATCH_URL = "https://github.com/ltotokkimo-spec/new-1016/releases/download/radar-data-vug13iw701/n5.json";
export const WIDE_URL = "https://github.com/ltotokkimo-spec/new-1016/releases/download/radar-data-vug13iw701/wide.json"; // 全個股觀察組合
export const REGIME_URL = "https://github.com/ltotokkimo-spec/new-1016/releases/download/radar-data-vug13iw701/regime.json"; // 攻守輪動觀察組合
export const ACTIVE_URL = "https://github.com/ltotokkimo-spec/new-1016/releases/download/radar-data-vug13iw701/active-etf.json"; // 主動式 ETF 個股買賣超
export const AI_URL = "https://github.com/ltotokkimo-spec/new-1016/releases/download/radar-data-vug13iw701/ai.json"; // AI 供應鏈觀察組合
// 推薦績效追蹤（每天收盤後更新）：台股、ETF、美股各一份
const RADAR_DATA = "https://github.com/ltotokkimo-spec/new-1016/releases/download/radar-data-vug13iw701/";
export const picksUrl = (b: PickBook) => RADAR_DATA + BOOK_INFO[b].files.perf;
export const picksCsvUrl = (b: PickBook) => RADAR_DATA + BOOK_INFO[b].files.csv;
export interface ExFile { version: 1; asOf: string; from: string; source: string; ev: ExMap }
export type PicksPerfEntry = { data: PickPerfFile; fetchedAt: number; error?: string };
const ppKey = (b: PickBook) => (b === "TW" ? "picksPerf" : `picksPerf:${b}`); // 台股沿用 1.0.283 的鍵
export const AUTOSIG_URL = "https://github.com/ltotokkimo-spec/new-1016/releases/download/radar-data-vug13iw701/autosig.json"; // 三本實單自動買賣的名單（1/2）
export const MA_GAP_URL = "https://github.com/ltotokkimo-spec/new-1016/releases/download/radar-data-vug13iw701/magap.json"; // 離月線太遠的追高提醒（12/23）
export const QUAD_URL = "https://github.com/ltotokkimo-spec/new-1016/releases/download/radar-data-vug13iw701/quad.json"; // 四因子選股名單（11/15）
export const DUALPLUS_URL = "https://github.com/ltotokkimo-spec/new-1016/releases/download/radar-data-vug13iw701/dualplus.json"; // 雙引擎＋（11/15）
export const DUAL_URL = "https://github.com/ltotokkimo-spec/new-1016/releases/download/radar-data-vug13iw701/dual.json"; // 雙引擎觀察組合（11/14）
export const CONS_URL = "https://github.com/ltotokkimo-spec/new-1016/releases/download/radar-data-vug13iw701/consensus.json"; // 共識股觀察組合（11/27）
export const ACTIVE_TRACK_URL = "https://github.com/ltotokkimo-spec/new-1016/releases/download/radar-data-vug13iw701/active-track.json"; // 主動式 ETF 主動加碼追蹤（11/27）
export const REALKEEP_URL = "https://github.com/ltotokkimo-spec/new-1016/releases/download/radar-data-vug13iw701/realkeep.json"; // 實單規則＋續抱（11/30）
export const TURNPLUS_URL = "https://github.com/ltotokkimo-spec/new-1016/releases/download/radar-data-vug13iw701/turnplus.json"; // 剛轉強＋Claude 否決（11/30）
export const TURNPLUSREV_URL = "https://github.com/ltotokkimo-spec/new-1016/releases/download/radar-data-vug13iw701/turnplusrev.json"; // 剛轉強實單 TURN+（12/6）
export const TURNREV_URL = "https://github.com/ltotokkimo-spec/new-1016/releases/download/radar-data-vug13iw701/turnrev.json"; // 剛轉強 TURN+（12/6）
export const TURNV2_URL = "https://github.com/ltotokkimo-spec/new-1016/releases/download/radar-data-vug13iw701/turnv2.json"; // 剛轉強 v2（11/30）
export const FII_URL = "https://github.com/ltotokkimo-spec/new-1016/releases/download/radar-data-vug13iw701/fii.json"; // 外資買超組（11/28）
export const BIG_URL = "https://github.com/ltotokkimo-spec/new-1016/releases/download/radar-data-vug13iw701/big.json"; // 大型股組（11/28）
export const MOM_URL = "https://github.com/ltotokkimo-spec/new-1016/releases/download/radar-data-vug13iw701/mom.json"; // 強勢股觀察組合（11/27）
export const TURN_URL = "https://github.com/ltotokkimo-spec/new-1016/releases/download/radar-data-vug13iw701/turn.json"; // 剛轉強觀察組合
export const RULE_URL = "https://github.com/ltotokkimo-spec/new-1016/releases/download/radar-data-vug13iw701/real.json"; // 實單規則觀察組合（「我的實單」的選股規則）
export const LEAD_URL = "https://github.com/ltotokkimo-spec/new-1016/releases/download/radar-data-vug13iw701/lead.json"; // 權值強化觀察組合
export const STEADY_URL = "https://github.com/ltotokkimo-spec/new-1016/releases/download/radar-data-vug13iw701/steady.json"; // 觀察組合規則的 2 年回測結果
export const BACKTEST_URL = "https://github.com/ltotokkimo-spec/new-1016/releases/download/radar-data-vug13iw701/backtest.json";

/** steady.json 裡總評比用到的欄位 */
import type { QuadResult } from "./engine/quad";
import type { MaGapData } from "./engine/maGap";
export interface SteadyLite { from: string; to: string; strategies: { key: string; label: string; cagr: number; maxDd: number; sharpe: number; vol: number }[] }

export type Market = "TW" | "ETF" | "US";

export interface MarketState {
  status: "idle" | "loading" | "ready" | "error";
  progress?: { done: number; total: number; label: string };
  error?: string;
  warning?: string;
  asOf?: string;
  scored: Scored[];
  sectors: SectorStat[];
  fetchedAt?: number;
  flowDate?: string; // 三大法人最新資料日（台股／ETF）
}

export interface Settings {
  apiKey: string;
  balance?: { usd: number; at: number }; // 使用者從官網抄下來的餘額與時間
  holdingAlerts?: boolean; // 持股警示推播（11/23）：false＝關閉；沒設定＝開啟
  lineAlerts?: boolean; // 持股警示也推到 LINE（11/24）：權杖和 User ID 只存在原生端，這裡只記開關
}

/** 估計剩餘額度＝使用者填的餘額 − 填寫之後這支手機的花費 */
export function estimatedBalance(s: State = state): number | undefined {
  const b = s.settings.balance;
  if (!b) return undefined;
  return b.usd - s.spend.filter((x) => x.at > b.at).reduce((a, x) => a + x.usd, 0);
}

export interface State {
  tw: MarketState;
  etf: MarketState; // 台股 ETF（和個股分開評分，跟台股一起下載）
  us: MarketState;
  esb: Record<string, true>; // 興櫃股票代號
  twIndices: TwSnapshot["indices"];
  twBreadth?: TwSnapshot["breadth"]; // 收盤漲跌家數
  usSectorEtfs: UsSnapshot["sectorEtfs"];
  macro: { status: "idle" | "loading" | "ready" | "error"; quotes: MacroQuote[]; error?: string; at?: number };
  fng?: Fng; // 虛擬幣恐懼貪婪指數
  fngUs?: Fng; // 美股恐懼貪婪指數（CNN）
  news: { items: NewsItem[]; at?: number; loading?: boolean; status?: { name: string; n: number; error?: string }[] }; // 數據頁「新聞」（每次打開 App 重抓）
  twIndexLive: Record<string, IndexLive>; // 台股指數盤中即時（證交所 MIS）
  etfNav: Record<string, EtfNav>; // ETF 即時預估淨值與折溢價（證交所，詳情頁用）
  etfNavAt?: number;
  etfUnitsLive?: Record<string, LiveUnit>; // 收盤後的 ETF 單位數（同一份 all_etf.txt）
  etfUnits?: { data: EtfUnitsFile; fetchedAt: number }; // 每日單位數（GitHub 每天收盤後整理）
  twTurnover?: { date: string; value: number; at: number }; // 最新交易日大盤成交金額（元，證交所「每日市場成交資訊」官方數字）
  twTurnoverLive?: { date: string; time: string; value: number; at: number }; // 盤中即時累計成交金額（元，證交所每 5 秒委託成交統計，上市）
  futures: { day?: FutQuote; night?: FutQuote; dayMiss?: FutMiss; nightMiss?: FutMiss; at?: number }; // 台指期近月日盤與夜盤（期交所 MIS）
  holdings: Holding[];
  settings: Settings;
  reports: Record<string, AiReport>; // key: "stock:2330:20261016" / "brief:20261016"
  holdPending?: { json: unknown; sig: string }; // 私人庫裡待確認的持股變更（只放記憶體，不存手機）
  pendingOpen?: boolean;
  pnlBook?: { json?: unknown; okAt?: number; err?: string }; // 損益表（私人庫的 pnl.json，只讀）；存手機，離線也看得到
  pendingDone: PendingDone[]; // 已套用／略過的（最近 100 筆）
  holdSync?: { on: boolean; key?: string; okAt?: number; err?: string; errAt?: number }; // 同步到私人庫的開關與上次結果（金鑰在原生端，不在這裡）
  prices: Record<string, { name: string; close: number; market?: "TWSE" | "TPEX"; sector?: string; value?: number; hasMonth?: boolean }>; // value 成交金額、hasMonth 一個月前有沒有收盤價：用來寫「為什麼沒評分」
  update: {
    status: "idle" | "checking" | "ready" | "error" | "downloading" | "installing" | "needPermission";
    info?: upd.UpdateInfo; error?: string; done?: number; total?: number;
  };
  spend: { at: number; usd: number; kind: string }[]; // 這支手機呼叫 Claude 的實際花費紀錄
  backtest?: { data: BacktestResult; fetchedAt: number };
  virtual?: { data: VirtualEtf; fetchedAt: number; error?: string };
  sizing?: { data: SizingData; fetchedAt: number };
  modelViews?: { data: ModelViewsData; fetchedAt: number };
  disposalWatch?: { data: DisposalWatchData; fetchedAt: number };
  highWin?: { data: HighWinData; fetchedAt: number };
  indexPos?: { data: IndexPosData; fetchedAt: number }; // 12/18 大盤位置（只是參考）
  themeTags?: { data: ThemeTagsData; fetchedAt: number }; // 12/19 題材標籤與相關股（只做顯示）
  themeOpen?: string; // 正在看哪個題材的相關股清單（點小卡上的題材標籤打開）
  flowTags?: { data: FlowTagsData; fetchedAt: number }; // 12/18 外資賣、投信買（只是參考）
  insights?: { data: InsightsData; fetchedAt: number };
  intraFlow?: { data: IntradayFlow; fetchedAt: number }; // 盤中資金／族群輪動（只做顯示）
  intraFlowError?: string;
  modelNotes?: Record<string, ModelNote>; // 12/8：使用者貼回的逐檔文字評語（只存本機，不進 git）
  watch?: { data: VirtualEtf; fetchedAt: number; error?: string };
  wide?: { data: VirtualEtf; fetchedAt: number; error?: string };
  regime?: { data: VirtualEtf; fetchedAt: number; error?: string };
  lead?: { data: VirtualEtf; fetchedAt: number; error?: string };
  ai?: { data: VirtualEtf; fetchedAt: number; error?: string };
  rule?: { data: VirtualEtf; fetchedAt: number; error?: string }; // 實單規則觀察組合
  turn?: { data: VirtualEtf; fetchedAt: number; error?: string }; // 剛轉強觀察組合
  cons?: { data: VirtualEtf; fetchedAt: number; error?: string }; // 共識股觀察組合（11/27）
  mom?: { data: VirtualEtf; fetchedAt: number; error?: string }; // 強勢股觀察組合（11/27）
  turnV2?: { data: VirtualEtf; fetchedAt: number; error?: string }; // 剛轉強 v2（11/30）
  turnRev?: { data: VirtualEtf; fetchedAt: number; error?: string }; // 剛轉強 TURN+（12/6）
  turnPlusRev?: { data: VirtualEtf; fetchedAt: number; error?: string }; // 剛轉強實單 TURN+（12/6：TURN+ 規則＋Claude 否決，實單用）
  turnRule?: TurnRule; turnRuleSince?: string; // 剛轉強實單選股規則（12/6 預設 TURN+，可一鍵退回舊規則；只存手機本機）
  turnPlus?: { data: VirtualEtf; fetchedAt: number; error?: string }; // 剛轉強＋Claude 否決（11/30）
  realKeep?: { data: VirtualEtf; fetchedAt: number; error?: string }; // 實單規則＋續抱（11/30）
  fii?: { data: VirtualEtf; fetchedAt: number; error?: string }; // 外資買超組（11/28）
  weekly?: { text: string; fetchedAt: number; error?: string }; // 週報（11/28）
  big?: { data: VirtualEtf; fetchedAt: number; error?: string }; // 大型股組（11/28）
  activeTrack?: { data: ActiveTrack; fetchedAt: number }; // 主動式 ETF 主動加碼追蹤（11/27）
  dual?: { data: VirtualEtf; fetchedAt: number; error?: string }; // 雙引擎觀察組合（成長組＋低波動組）
  dualPlus?: { data: VirtualEtf; fetchedAt: number; error?: string }; // 雙引擎＋（加外資條件與 Claude 新聞否決）
  picksPerf: Partial<Record<PickBook, PicksPerfEntry>>; // 推薦績效追蹤（台股、ETF、美股）
  /** 大盤強弱（11/24 使用者）：0050 收盤是否跌破 20 日線；weakDays＝近半年 0050 收盤在 20 日線下的日子（標記推薦績效用） */
  mktRegime?: { asOf: string; close: number; ma20: number; weak: boolean; weakDays: string[] };
  holidaysAt?: number; // 休市日雲端表套用的時間（變動時讓畫面重算日期）
  autoSig?: { data: AutoSig; fetchedAt: number }; // 三本實單自動買賣用的雲端名單與收盤價
  autoErr?: string;
  bench50?: Bench50; // 0050 收盤價長期快取（三本實單「一直抱著元大台灣50」共用）
  exdiv?: { data: ExFile; fetchedAt: number }; // 除權息事件（雲端每天整理）：評分還原除權息、ETF 配息資訊
  activeEtf?: { data: ActiveEtfData; fetchedAt: number; error?: string; liveAt?: number; liveProgress?: { done: number; total: number }; liveFound?: number; liveHoldings?: { code: string; name: string; date: string; shares: Record<string, number> }[] };
  steady?: { data: SteadyLite; fetchedAt: number };
  maGap?: { data: MaGapData; fetchedAt: number }; // 離月線 ≥ 20% 的個股（只做提醒）
  quad?: { data: QuadResult; fetchedAt: number }; // 四因子選股名單（追蹤中的候選，不是正式評等）
  live: Record<string, LiveQuote>; // 證交所即時報價（盤中每 30 秒更新）
  liveAt?: number;
  liveError?: string; // 最近一次台股即時價抓取失敗的原因（成功就清掉）
  usExtra: UsExtra[]; // 使用者自己加的美股
  usPending: string[]; // 正在下載的美股持股代號
  usNotFound: string[]; // Nasdaq 查不到的代號
  aiJobs: Record<string, AiJob>; // 背景執行中／剛完成的 Claude 解析（key 同 reports）
  aiEtf: AiEtf; // 自組 ETF（照 Claude 建議實際買進）
  turnAcct?: AiEtf; // 剛轉強實單（12/3：照剛轉強＋用真的錢下單，和我的實單、雙引擎實單分開記帳；只存在手機本機，不上傳）
  dualReal?: AiEtf; // 雙引擎實單（11/15：照雙引擎觀察組合的目標配置用真的錢下單，和我的實單分開記帳）
  usLookup?: { symbol: string; status: "loading" | "notfound" | "error"; error?: string };
  loaded: boolean;
}

const empty = (): MarketState => ({ status: "idle", scored: [], sectors: [] });
const starting = (): MarketState => ({ status: "loading", scored: [], sectors: [], progress: { done: 0, total: 1, label: "讀取手機裡的資料" } });

let state: State = {
  tw: starting(), etf: starting(), us: starting(), esb: {}, twIndices: [], usSectorEtfs: [],
  macro: { status: "idle", quotes: [] }, news: { items: [] }, twIndexLive: {}, futures: {}, etfNav: {}, pendingDone: [], holdings: [], settings: { apiKey: "" }, reports: {}, prices: {}, spend: [], update: { status: "idle" }, usExtra: [], usPending: [], usNotFound: [], aiJobs: {}, aiEtf: emptyEtf(), live: {}, picksPerf: {}, loaded: false,
};
const listeners = new Set<() => void>();

export function getState() { return state; }
/** 訂閱狀態變動（畫面以外的背景工作用，例如當沖排行）；回傳取消訂閱函式 */
export function subscribe(l: () => void): () => void { listeners.add(l); return () => { listeners.delete(l); }; }
function set(patch: Partial<State>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
  if (("aiEtf" in patch || "dualReal" in patch || "turnAcct" in patch || "tw" in patch || "settings" in patch || "holdings" in patch) && state.loaded) scheduleAlertSync();
  if (("aiEtf" in patch || "dualReal" in patch || "turnAcct" in patch || "holdings" in patch) && state.loaded && state.holdSync?.on) scheduleSync(10_000);
}

export function useStore<T>(pick: (s: State) => T): T {
  const [, force] = useState(0);
  useEffect(() => {
    const l = () => force((n) => n + 1);
    listeners.add(l);
    return () => { listeners.delete(l); };
  }, []);
  return pick(state);
}

let kv: KV = indexedKV();
let fetcher: Fetcher = fetchJson;
/** 測試用：換掉儲存與網路 */
export function _inject(k: KV, f: Fetcher) { kv = k; fetcher = f; }

/** 雲端資料（GitHub Releases）下載：偶爾逾時或 5xx，失敗時等一下再試，最多 3 次（11/9 CI 連續遇到回測、配息資料下載不到） */
async function fetchData(url: string): Promise<any> {
  for (let i = 0; ; i++) {
    try { return await fetcher(`${url}?t=${Date.now()}`); }
    catch (e) { if (i >= 2) throw e; await new Promise((r) => setTimeout(r, (i + 1) * 4000)); }
  }
}
/** 測試用：直接改狀態 */
export function _setState(p: Partial<State>) { set(p); }
let textFetcher: TextFetcher = fetchText;
export function _injectText(f: TextFetcher) { textFetcher = f; }

const timings: Record<string, number> = ((globalThis as any).__srTimings = {});
const mark = (k: string) => { timings[k] = Math.round(performance.now()); };

export async function init() {
  try { await initInner(); }
  catch (e) {
    // 手機的儲存空間讀不出來也要讓 App 能用（空資料），不能永遠停在「讀取手機裡的資料」
    console.error("init 失敗", e);
    set({ loaded: true });
    autoRefresh();
  }
}

async function initInner() {
  mark("init");
  const [holdings, settings, reports, twSnap0, usSnap, spend, esbSnap] = await Promise.all([
    kv.get<Holding[]>("holdings"), kv.get<Settings>("settings"), kv.get<Record<string, AiReport>>("reports"),
    kv.get<TwSnapshot>("snap:tw"), kv.get<UsSnapshot>("snap:us"), kv.get<State["spend"]>("spend"),
    kv.get<EsbSnapshot>("snap:esb"),
  ]);
  set({ usExtra: (await kv.get<UsExtra[]>("usExtra")) ?? [], aiEtf: (await kv.get<AiEtf>("aiEtf")) ?? emptyEtf(), fng: (await kv.get<Fng>("fng")) ?? undefined, fngUs: (await kv.get<Fng>("fngUs")) ?? undefined });
  // 今天的台股即時報價（11/16 使用者：重開 App 都先看到前一個交易日，要等一陣子才變今天）：官方收盤資料傍晚才有，這段時間今天的價格只靠即時報價
  const lv = await kv.get<{ date: string; q: Record<string, LiveQuote> }>("liveToday");
  // 開盤前存下的試搓價，開盤後（9:00 起）重開 App 就不再沿用（11/24 使用者：盤中還一直顯示「試搓」），等重抓盤中價
  if (lv?.date === taipeiToday() && lv.q && !Object.keys(state.live).length) set({ live: preOpen() ? lv.q : Object.fromEntries(Object.entries(lv.q).filter(([, x]) => !x.trial)), liveAt: Date.now() });
  const nc = await kv.get<State["news"]>("news");
  if (nc?.items?.length) set({ news: { items: nc.items, at: nc.at } });
  const mn = await kv.get<State["modelNotes"]>("modelNotes");
  if (mn) set({ modelNotes: mn });
  const vt = await kv.get<State["virtual"]>("virtual");
  if (vt) set({ virtual: vt });
  const wt = await kv.get<State["watch"]>("watch");
  if (wt) set({ watch: wt });
  const wd = await kv.get<State["wide"]>("wide");
  if (wd) set({ wide: wd });
  const rg = await kv.get<State["regime"]>("regime");
  if (rg) set({ regime: rg });
  const ld = await kv.get<State["lead"]>("lead");
  if (ld) set({ lead: ld });
  const ae = await kv.get<State["activeEtf"]>("activeEtf");
  if (ae) set({ activeEtf: ae });
  const eu = await kv.get<State["etfUnits"]>("etfUnits");
  if (eu) set({ etfUnits: eu });
  const ai0 = await kv.get<State["ai"]>("ai");
  if (ai0) set({ ai: ai0 });
  const rule0 = await kv.get<State["rule"]>("rule");
  if (rule0) set({ rule: rule0 });
  const turn0 = await kv.get<State["turn"]>("turn");
  if (turn0) set({ turn: turn0 });
  const cons0 = await kv.get<State["cons"]>("cons");
  if (cons0) set({ cons: cons0 });
  const mom0 = await kv.get<State["mom"]>("mom");
  if (mom0) set({ mom: mom0 });
  const tv0 = await kv.get<State["turnV2"]>("turnV2");
  if (tv0) set({ turnV2: tv0 });
  const tr0 = await kv.get<State["turnRev"]>("turnRev");
  if (tr0) set({ turnRev: tr0 });
  const tpr0 = await kv.get<State["turnPlusRev"]>("turnPlusRev");
  if (tpr0) set({ turnPlusRev: tpr0 });
  { // 剛轉強實單規則：第一次更新到這版時預設 TURN+、記下生效日；使用者退回舊規則後下次開啟維持他的選擇
    const tr = await kv.get<{ rule: TurnRule; since: string }>("turnAcctRule");
    if (tr && (tr.rule === "turnrev" || tr.rule === "plus")) set({ turnRule: tr.rule, turnRuleSince: tr.since });
    else { const v = { rule: DEFAULT_TURN_RULE, since: taipeiToday() }; await kv.set("turnAcctRule", v); set({ turnRule: v.rule, turnRuleSince: v.since }); }
  }
  const tp0 = await kv.get<State["turnPlus"]>("turnPlus");
  if (tp0) set({ turnPlus: tp0 });
  const rk0 = await kv.get<State["realKeep"]>("realKeep");
  if (rk0) set({ realKeep: rk0 });
  const fii0 = await kv.get<State["fii"]>("fii");
  if (fii0) set({ fii: fii0 });
  const wk0 = await kv.get<State["weekly"]>("weekly");
  if (wk0) set({ weekly: wk0 });
  const big0 = await kv.get<State["big"]>("big");
  if (big0) set({ big: big0 });
  const mg0 = await kv.get<State["maGap"]>("maGap");
  if (mg0) set({ maGap: mg0 });
  const quad0 = await kv.get<State["quad"]>("quad");
  if (quad0) set({ quad: quad0 });
  const hsy0 = await kv.get<State["holdSync"]>("holdSync");
  if (hsy0) set({ holdSync: hsy0 });
  const pd0 = await kv.get<PendingDone[]>("pendingDone");
  if (pd0) set({ pendingDone: pd0 });
  const pn0 = await kv.get<State["pnlBook"]>("pnlBook");
  if (pn0 && state.holdSync?.on) set({ pnlBook: pn0 });
  const dr0 = await kv.get<AiEtf>("dualReal");
  if (dr0) set({ dualReal: dr0 });
  const ta0 = await kv.get<AiEtf>("turnAcct");
  if (ta0) set({ turnAcct: ta0 });
  const as0 = await kv.get<State["autoSig"]>("autoSig");
  if (as0?.data?.version === 1) set({ autoSig: as0 });
  await migrateAuto();
  const dp0 = await kv.get<State["dualPlus"]>("dualPlus");
  if (dp0) set({ dualPlus: dp0 });
  const dual0 = await kv.get<State["dual"]>("dual");
  if (dual0) set({ dual: dual0 });
  for (const b of ["TW", "ETF", "US", "TURN"] as PickBook[]) {
    const pp0 = await kv.get<PicksPerfEntry>(ppKey(b));
    if (pp0) set({ picksPerf: { ...state.picksPerf, [b]: pp0 } });
  }
  const sd = await kv.get<State["steady"]>("steady");
  if (sd) set({ steady: sd });
  const bt = await kv.get<State["backtest"]>("backtest");
  if (bt) set({ backtest: bt });
  const hd0 = await kv.get<unknown>("marketHolidays");
  if (hd0) applyHolidays(hd0);
  const ex0 = await kv.get<State["exdiv"]>("exdiv");
  if (ex0) set({ exdiv: ex0 });
  const b50 = await kv.get<Bench50>(BENCH50_KEY);
  if (b50?.c && Array.isArray(b50.full)) set({ bench50: b50 });
  // 舊版快照沒有 ETF，直接當作沒有資料重抓
  const twSnap = twSnap0?.version === TW_SNAPSHOT_VERSION ? twSnap0 : undefined;
  mark("kvRead");
  // 12/15：舊持股沒有加入日 → 記成今天（移動停損從今天起算），存回去
  const hs0 = holdings ?? [];
  const hs = stampHoldings(hs0, [], taipeiToday());
  if (hs.some((h, i) => h !== hs0[i])) void kv.set("holdings", hs);
  set({ holdings: hs, settings: settings ?? { apiKey: "" }, reports: reports ?? {}, spend: spend ?? [], loaded: true });
  resumeSync();
  if (twSnap) applyTw(twSnap);
  if (usSnap) applyUs(usSnap);
  if (esbSnap) applyEsb(esbSnap);
  esbFetchedAt = esbSnap?.fetchedAt;
  await introDone(); // 片頭播放時不開始連網更新，免得動畫卡住（1/1）
  autoRefresh();
  if (upd.isNative()) checkForUpdate();
}

/** 等片頭動畫（public/intro.js）播完或被點掉；最多等 7 秒，沒有片頭就不等 */
async function introDone(): Promise<void> {
  const on = () => typeof document !== "undefined" && !!document.getElementById("boot-intro");
  for (let i = 0; i < 70 && on(); i++) await new Promise((r) => setTimeout(r, 100));
}

let esbFetchedAt: number | undefined;
let lastAuto = 0;

/**
 * 開 App 或從背景切回來時：資料過時就自動重抓（快取會讓已下載的日子不重抓）。
 * 台股：沒資料、不是今天抓的、超過 3 小時，或 16:30 後但資料是 16:30 前抓的（當天評分已公布）。
 * 美股：紐約 17:00（台北清晨）後還沒抓過當天收盤就重抓。
 */
export function autoRefresh() {
  if (Date.now() - lastAuto < 60_000) return; // 一分鐘內切來切去不重複檢查
  lastAuto = Date.now();
  if (twNeedsRefresh(state.tw.fetchedAt)) refreshTw();
  if (usNeedsRefresh(state.us.fetchedAt, Date.now(), state.us.asOf)) refreshUs();
  else ensureUsHoldings(); // 今天的美股已下載過，但持股裡可能有還沒下載的代號
  if (twNeedsRefresh(esbFetchedAt)) refreshEsb();
  refreshMacro(); refreshTwIndex(); refreshFutures(); refreshTurnover(); void refreshNews();
  if (!state.virtual || Date.now() - state.virtual.fetchedAt > 10 * 60_000) refreshVirtual();
  if (!state.backtest || Date.now() - state.backtest.fetchedAt > 6 * 3600_000) refreshBacktest();
  if (!state.maGap || Date.now() - state.maGap.fetchedAt > 3 * 3600_000) void refreshMaGap();
  if (!state.quad || Date.now() - state.quad.fetchedAt > 3 * 3600_000) void refreshQuad();
  if (!state.exdiv || Date.now() - state.exdiv.fetchedAt > 6 * 3600_000) refreshExdiv();
  if (!state.holidaysAt || Date.now() - state.holidaysAt > 6 * 3600_000) void refreshHolidays();
}

function pricesOf(stocks: { code: string; name: string; close: number; market?: string; sector?: string; value?: number; ret1m?: number }[]) {
  const out: State["prices"] = { ...state.prices };
  for (const x of stocks) out[x.code] = { name: x.name, close: x.close, ...(x.market === "TWSE" || x.market === "TPEX" ? { market: x.market } : {}), ...(x.sector ? { sector: x.sector } : {}), ...(x.value !== undefined ? { value: x.value, hasMonth: Number.isFinite(x.ret1m) } : {}) };
  return out;
}

let lastTwSnap: TwSnapshot | undefined;
function applyTw(snap: TwSnapshot) {
  lastTwSnap = snap;
  // 近 1 週／1 月／3 月漲跌幅還原除權息（除息不算成下跌；11/9 加）。除權息資料還沒下載到就先用原始收盤，下載到後重算
  const stocks = snap.ref ? adjustReturns(snap.stocks, state.exdiv?.data.ev, snap.ref, snap.asOf) : snap.stocks;
  const common = stocks.filter((x) => !isEtf(x.code));
  const etfs = stocks.filter((x) => isEtf(x.code));
  const a = scoreStocks(common), b = scoreStocks(etfs);
  const meta = { status: "ready" as const, asOf: snap.asOf, fetchedAt: snap.fetchedAt, flowDate: snap.dates?.[0] };
  set({ prices: pricesOf(snap.stocks) });
  // ETF 回測顯示規則分辨不出好壞，只給分數當參考，不給買入／觀望／離場
  const etfScored = b.scored.map((x) => ({ ...x, refOnly: true }));
  set({ tw: { ...meta, scored: a.scored, sectors: a.sectors }, etf: { ...meta, scored: etfScored, sectors: b.sectors }, twIndices: snap.indices, twBreadth: snap.breadth });
  void snapshotEtfNav(snap.asOf).then(fixBenchAll).then(() => refreshAuto());
  scheduleHistoryPrefetch();
}

/**
 * K 線預載：持股和評分最高的「買入」幾檔，在背景先把日 K 的月資料下載好存在手機裡，之後打開圖表就是即時的。
 * 慢慢下載（證交所每 3 秒一次）、使用者正在看圖時會讓路；每個交易日每檔只做一次。
 */
let prefetchTimer: ReturnType<typeof setTimeout> | undefined;
let prefetchedKey = "";
let prefetching = false;
function scheduleHistoryPrefetch() {
  if (prefetchTimer || prefetching) return;
  prefetchTimer = setTimeout(() => { prefetchTimer = undefined; void runHistoryPrefetch(); }, 30_000);
}
export async function runHistoryPrefetch() {
  const asOf = state.tw.asOf;
  if (!asOf || prefetching) return;
  const list: { code: string; market: "TWSE" | "TPEX" }[] = [];
  const seen = new Set<string>();
  const add = (code: string, market: string) => { if ((market === "TWSE" || market === "TPEX") && !seen.has(code) && !state.esb[code]) { seen.add(code); list.push({ code, market }); } };
  for (const h of state.holdings) add(h.code, h.market);
  [...state.tw.scored].filter((x) => x.rating === "買入").sort((x, y) => y.score - x.score).slice(0, 10).forEach((x) => add(x.code, x.market));
  const key = `${asOf}:${list.map((x) => x.code).join(",")}`;
  if (!list.length || key === prefetchedKey) return;
  prefetching = true;
  try {
    for (const x of list) {
      try { await twHistory(fetcher, kv, x.code, x.market, 6, Date.now(), undefined, true); } catch { /* 預載失敗不影響，打開圖表時再下載 */ }
    }
    prefetchedKey = key;
  } finally { prefetching = false; }
}

interface EsbSnapshot { quotes: EsbQuote[]; fetchedAt: number }

function applyEsb(snap: EsbSnapshot) {
  const esb: State["esb"] = {};
  for (const q of snap.quotes) esb[q.code] = true;
  // 上市櫃的價格優先，興櫃只補沒有的代號
  const prices = { ...state.prices };
  for (const q of snap.quotes) if (!prices[q.code]) prices[q.code] = { name: q.name, close: q.close };
  set({ esb, prices });
}

export async function refreshEsb() {
  try {
    const quotes = parseEsbLatest(await fetcher(twUrls.esbLatest()));
    if (!quotes.length) return;
    const snap = { quotes, fetchedAt: Date.now() };
    esbFetchedAt = snap.fetchedAt;
    await kv.set("snap:esb", snap);
    applyEsb(snap);
  } catch { /* 興櫃只是補充報價，失敗時沿用上次的資料 */ }
}

/** 一定要評分的美股：自己加的＋持股裡的 */
const usKeep = () => new Set([...state.usExtra.map((x) => x.symbol), ...state.holdings.filter((h) => h.market === "US").map((h) => h.code)]);

function applyUs(snap: UsSnapshot) {
  const { scored, sectors } = scoreStocks(snap.stocks, usKeep());
  set({ prices: pricesOf(snap.stocks) });
  const warning = snap.failed?.length ? `${snap.failed.join("、")} 這次下載失敗，按右上角重新整理可重試` : undefined;
  set({ us: { status: "ready", scored, sectors, asOf: snap.asOf, fetchedAt: snap.fetchedAt, warning }, usSectorEtfs: snap.sectorEtfs });
}

let twBusy = false;

export async function refreshTw() {
  if (twBusy) return;
  twBusy = true;
  const start = (m: MarketState): MarketState => ({ ...m, status: m.scored.length ? "ready" : "loading", progress: { done: 0, total: 1, label: "準備中" }, error: undefined });
  set({ tw: start(state.tw), etf: start(state.etf) });
  try {
    mark("twStart");
    const snap = await new TwLoader(fetcher, kv).load((done, total, label) => {
      if (!timings.twFirstProgress) mark("twFirstProgress");
      set({ tw: { ...state.tw, progress: { done, total, label } }, etf: { ...state.etf, progress: { done, total, label } } });
    });
    mark("twDone");
    await kv.set("snap:tw", snap);
    applyTw(snap);
  } catch (e: any) {
    const fail = (m: MarketState): MarketState => ({ ...m, status: m.scored.length ? "ready" : "error", error: `台股資料更新失敗：${e?.message ?? e}`, progress: undefined });
    set({ tw: fail(state.tw), etf: fail(state.etf) });
  } finally { twBusy = false; }
}

let usRun: Promise<void> | null = null, usQueued: Promise<void> | null = null;
/** 正在更新時再呼叫，會排一次在後面（例如剛加了一檔美股），回傳的 Promise 等到包含它的那次更新完成 */
export function refreshUs(): Promise<void> {
  if (usRun) return (usQueued ??= usRun.then(() => { usQueued = null; return refreshUs(); }));
  usRun = doRefreshUs().finally(() => { usRun = null; });
  return usRun;
}

async function doRefreshUs() {
  const prev = state.us;
  set({ us: { ...prev, status: prev.scored.length ? "ready" : "loading", progress: { done: 0, total: 1, label: "準備中" }, error: undefined } });
  try {
    const loader = new UsLoader(fetcher, kv);
    // 持股裡有、但清單沒有的美股，先查出名稱與產業再一起下載
    const known = new Set([...US_UNIVERSE.map((u) => u.symbol), ...state.usExtra.map((x) => x.symbol)]);
    const todo = [...new Set(state.holdings.filter((h) => h.market === "US" && !known.has(h.code) && isUsSymbol(h.code)).map((h) => h.code))];
    set({ usPending: todo });
    for (const code of todo) {
      const x = await loader.lookup(code).catch(() => undefined);
      if (x) await saveUsExtra([...state.usExtra, x]);
      else if (x === null) set({ usNotFound: [...new Set([...state.usNotFound, code])] }); // null＝確定查不到；undefined＝網路錯誤，下次再試
      set({ usPending: state.usPending.filter((c) => c !== code) });
    }
    const snap = await loader.load((done, total, label) =>
      set({ us: { ...state.us, progress: { done, total, label } } }), state.usExtra);
    const { bars, ...rest } = snap; // 日K 很大，快照只存計算結果
    await kv.set("snap:us", { ...rest, bars: {} });
    await kv.set("us:bars", bars);
    applyUs(snap);
  } catch (e: any) {
    set({ usPending: [], us: { ...state.us, status: state.us.scored.length ? "ready" : "error", error: `美股資料更新失敗：${e?.message ?? e}`, progress: undefined } });
  }
}

/** 台股指數盤中即時（加權、台灣50、半導體類、金融保險類…）；抓不到就沿用快照的收盤 */
export async function refreshTwIndex() {
  try {
    const got = parseIndexLive(await fetcher(indexLiveUrl()));
    if (Object.keys(got).length) set({ twIndexLive: { ...state.twIndexLive, ...got } });
  } catch { /* 盤中即時只是輔助 */ }
}

/** ETF 即時預估淨值與折溢價：全部 ETF 一次下載；20 秒內不重複抓，失敗就沿用上次的 */
export async function refreshEtfNav() {
  if (state.etfNavAt && Date.now() - state.etfNavAt < 20_000) return;
  try {
    const raw = await fetcher(ETF_NAV_URL), got = parseEtfNav(raw);
    const units = closedOnly(parseMisUnits(raw), taipeiToday(), new Date(Date.now() + 8 * 3600_000).toISOString().slice(11, 16));
    if (Object.keys(units).length) set({ etfUnitsLive: units });
    if (Object.keys(got).length) set({ etfNav: got, etfNavAt: Date.now() });
  } catch { /* 折溢價只是輔助 */ }
}

/** ETF 每日單位數（算 5 日增減用）：30 分鐘內不重抓，失敗就沿用上次的 */
let unitsBusy = false;
export async function refreshEtfUnits() {
  if (unitsBusy || (state.etfUnits && Date.now() - state.etfUnits.fetchedAt < 30 * 60_000)) return;
  unitsBusy = true;
  try {
    const data = (await fetchData(UNITS_URL)) as EtfUnitsFile;
    if (data?.version !== 1 || !Array.isArray(data.days) || !data.mis || !data.off || !Array.isArray(data.splits)) return;
    const v = { data, fetchedAt: Date.now() };
    set({ etfUnits: v });
    await kv.set("etfUnits", v);
  } catch { /* 沒有就顯示「—」或「累積中」 */ } finally { unitsBusy = false; }
}

/** 大盤成交金額：證交所每日市場成交資訊（本月，月初還沒有資料就看上個月）；5 分鐘內不重複抓 */
export async function refreshTurnover() {
  if (state.twTurnover && Date.now() - state.twTurnover.at < 5 * 60_000) return;
  // 1/1：抓失敗時整張卡片不見 → 先顯示手機存的最後一筆（卡片上寫著是哪一天的），抓到新的再換
  if (!state.twTurnover) { const old = await kv.get<{ date: string; value: number }>("twTurnover").catch(() => undefined); if (old && !state.twTurnover) set({ twTurnover: { ...old, at: 0 } }); }
  const today = taipeiToday(), get = (d: string) => fetcher(twTurnoverUrl(d)).then(parseTurnover).catch(() => undefined);
  const t = (await get(today)) ?? (await get(addDays(`${today.slice(0, 6)}01`, -1)));
  if (t && t.date >= (state.twTurnover?.date ?? "")) { set({ twTurnover: { ...t, at: Date.now() } }); kv.set("twTurnover", t).catch(() => {}); }
}

/** 盤中即時成交金額：開盤到收盤後 1 小時（官方每日資料出來前）每分鐘最多抓一次 */
export async function refreshTurnoverLive() {
  const now = Date.now(), d = new Date(now + 8 * 3600e3), m = d.getUTCHours() * 60 + d.getUTCMinutes();
  if (!isTradingDay(taipeiToday(now)) || m < 9 * 60 || m > 14 * 60 + 30) return;
  if (state.twTurnoverLive && now - state.twTurnoverLive.at < 55_000) return;
  try {
    const t = parseTurnoverLive(await fetcher(twTurnoverLiveUrl()));
    if (t) set({ twTurnoverLive: { ...t, date: t.date || taipeiToday(), at: now } });
  } catch { /* 只是輔助 */ }
}

/** 台指期近月：日盤與夜盤各抓一次，其中一個失敗不影響另一個。沒抓到新的就沿用手機上存的最後一筆（重開 App 也在），畫面寫明日期與原因 */
let futBlockedAt = 0; // 期交所回 403 後 30 分鐘內不再去敲，直接用備用來源
export async function refreshFutures() {
  const one = async (k: "day" | "night") => {
    let fresh: FutQuote | undefined, miss: FutMiss | undefined;
    if (Date.now() - futBlockedAt < 30 * 60_000) miss = "http403";
    else {
      try { fresh = parseTaifex(await postJson(TAIFEX_URL, taifexBody(k)), k); if (!fresh) miss = "empty"; }
      catch (e) { const st = (e as { status?: unknown })?.status; miss = typeof st === "number" ? `http${st}` : "fail"; if (st === 403) futBlockedAt = Date.now(); }
    }
    return { fresh, miss, prev: [state.futures[k], await kv.get<FutQuote>(k === "day" ? "futDay" : "futNight").catch(() => undefined)] };
  };
  const [d, n] = await Promise.all([one("day"), one("night")]);
  const backup = d.miss || n.miss ? await fetcher(CNYES_FUT_URL).then(parseCnyesFut).catch(() => undefined) : undefined;
  const pick = (k: "day" | "night", x: typeof d): { q?: FutQuote; miss?: FutMiss } => {
    const r: { q?: FutQuote; save?: FutQuote; miss?: FutMiss } = x.miss ? fillFut(k, x.miss, backup, x.prev) : keepFut(x.fresh, x.prev);
    if (r.save) kv.set(k === "day" ? "futDay" : "futNight", r.save).catch(() => {});
    return r;
  };
  const day = pick("day", d), night = pick("night", n);
  set({ futures: { day: day.q, night: night.q, dayMiss: day.miss, nightMiss: night.miss, at: Date.now() } });
}

/** 虛擬幣恐懼貪婪指數：失敗就沿用上次的（不影響其他國際指標） */
async function refreshFng() {
  try {
    const f = parseFng(await fetcher(`${FNG_URL}&t=${Date.now()}`));
    if (f) { set({ fng: f }); await kv.set("fng", f); }
  } catch { /* 留著上次的 */ }
}

/** 美股恐懼貪婪指數（CNN）：失敗就沿用上次的 */
async function refreshFngUs() {
  try {
    const f = parseCnnFng(await fetcher(cnnFngUrl()));
    if (f) { set({ fngUs: f }); await kv.set("fngUs", f); }
  } catch { /* 留著上次的 */ }
}

/** 新聞：所有來源同時抓，和上次的合併（保留 36 小時內），抓不到的來源略過 */
let newsBusy: Promise<void> | undefined;
export function refreshNews(): Promise<void> {
  if (newsBusy) return newsBusy;
  newsBusy = (async () => {
    set({ news: { ...state.news, loading: true } });
    try {
      const { items, status } = await loadNews();
      const cut = Date.now() - 36 * 3600_000;
      const byId = new Map<string, NewsItem>();
      for (const x of [...items, ...state.news.items]) if (x.at >= cut && !byId.has(x.id)) byId.set(x.id, x);
      const merged = [...byId.values()].sort((a, b) => b.at - a.at).slice(0, 600);
      const ok = status.some((x) => x.n > 0);
      const news = { items: merged, at: ok ? Date.now() : state.news.at, status };
      set({ news });
      if (ok) await kv.set("news", { items: merged, at: news.at });
    } catch (e: any) {
      set({ news: { ...state.news, loading: false, status: [{ name: "新聞", n: 0, error: String(e?.message ?? e) }] } });
    } finally { newsBusy = undefined; }
  })();
  return newsBusy;
}

export async function refreshMacro() {
  void refreshFng();
  void refreshFngUs();
  set({ macro: { ...state.macro, status: state.macro.quotes.length ? "ready" : "loading", error: undefined } });
  try {
    const quotes = parseCnbcQuotes(await fetcher(cnbcUrl(MACRO_SYMBOLS.map((m) => m.symbol))));
    if (!quotes.length) throw new Error("沒有取得報價");
    set({ macro: { status: "ready", quotes, at: Date.now() } });
  } catch (e: any) {
    set({ macro: { ...state.macro, status: state.macro.quotes.length ? "ready" : "error", error: `國際指標更新失敗：${e?.message ?? e}` } });
  }
}

/**
 * 12/18 使用者：貝爾威勒（當天由興櫃轉上市）持股卡片點不進去——沒有評分的上市櫃股票以前點了沒反應。
 * 有行情就做一份「未評分」的個股資料，讓個股頁照樣能看報價、K 線、法人（分數欄寫未評分與原因）。
 */
export function unscoredStock(code: string, name: string, price: number): Scored | undefined {
  if (state.esb[code]) return undefined;
  return unscoredStub(code, name, price, state.prices[code]);
}

export function findScored(code: string, market?: Market): Scored | undefined {
  // "TW" 代表台灣上市櫃，個股與 ETF 都找
  const lists = market === "US" ? [state.us.scored] : market === "TW" || market === "ETF" ? [state.tw.scored, state.etf.scored] : [state.tw.scored, state.etf.scored, state.us.scored];
  for (const l of lists) { const s = l.find((x) => x.code === code); if (s) return s; }
  return undefined;
}

/** 持股檢視；hs 預設全部持股（持股頁依券商分頁、統計頁合併後再傳進來） */
export function holdingViews(hs: Holding[] = state.holdings, livePrice?: (h: Holding) => number | undefined): HoldingView[] {
  return hs.map((h) => {
    const m = h.market === "US" ? state.us : isEtf(h.code) ? state.etf : state.tw;
    const esb = h.market !== "US" && !!state.esb[h.code];
    const v = reviewHolding(h, findScored(h.code, h.market === "US" ? "US" : "TW"), state.prices[h.code]?.close, { esb, livePrice: livePrice?.(h), noScoreWhy: h.market === "US" ? undefined : noScoreWhy(state.prices[h.code]) });
    if (v.scored && v.name === v.code) v.name = v.scored.name; // 自己加的美股，下載後換成公司名稱
    if (h.market === "US" && !v.scored && state.usPending.includes(h.code)) v.advice = ["正在從 Nasdaq 下載這檔美股…"];
    else if (h.market === "US" && !v.scored && state.usNotFound.includes(h.code)) v.advice = ["Nasdaq 查不到這個代號，請確認是否正確"];
    else if (h.market === "US" && !v.scored && Number.isFinite(v.price)) v.advice = ["上市時間短、資料還不夠評分，先只計算損益"];
    else if (!v.scored && !Number.isFinite(v.price) && m.status !== "ready") v.advice = [m.status === "error" ? "行情下載失敗" : "行情載入中…"];
    return v;
  });
}

export async function saveHoldings(next: Holding[]) {
  const holdings = stampHoldings(next, state.holdings, taipeiToday()); // 12/15：記下加入日，移動停損從這天起算
  set({ holdings });
  await kv.set("holdings", holdings);
  ensureUsHoldings(); // 照片匯入、手動新增都一樣：清單外的美股自動下載
}

/** 持股頁移動停損（12/15）：每檔個股從加入日起的最高收盤價（加上今天的即時價），只升不降，存在持股資料裡 */
let holdPeakBusy = false;
export async function syncHoldPeaks() {
  if (holdPeakBusy) return;
  holdPeakBusy = true;
  try {
    const today = taipeiToday();
    const peaks: Record<string, number> = {};
    for (const h of state.holdings) {
      const k = `${h.code}|${h.since}`;
      if (h.market === "US" || !/^[1-9]\d{3}$/.test(h.code) || !h.since || k in peaks) continue;
      let bars: { date: string; close: number }[] = [];
      try { bars = await twHistory(fetcher, kv, h.code, h.market === "TPEX" ? "TPEX" : "TWSE", 6, Date.now(), undefined, true); } catch { /* 抓不到日 K：只用即時價 */ }
      const q = state.live[h.code];
      const live = q && q.date === today && Number.isFinite(q.price) ? q.price : undefined;
      const pk = trailPeak(bars.map((b) => ({ date: b.date, close: b.close })), h.since, live);
      if (pk !== undefined) peaks[k] = pk;
    }
    let changed = false;
    const next = state.holdings.map((h) => {
      const pk = peaks[`${h.code}|${h.since}`];
      if (pk === undefined || (h.peak !== undefined && pk <= h.peak + 1e-9)) return h;
      changed = true;
      return { ...h, peak: pk };
    });
    if (changed) { set({ holdings: next }); await kv.set("holdings", next); }
  } finally { holdPeakBusy = false; }
}

/** 持股裡有、但還沒下載的美股代號 */
function missingUsHoldings(): string[] {
  const known = new Set([...US_UNIVERSE.map((u) => u.symbol), ...state.usExtra.map((x) => x.symbol), ...state.us.scored.map((x) => x.code)]);
  return [...new Set(state.holdings.filter((h) => h.market === "US" && isUsSymbol(h.code) && !known.has(h.code) && !state.usNotFound.includes(h.code)).map((h) => h.code))];
}

export function ensureUsHoldings(): Promise<void> {
  return missingUsHoldings().length ? refreshUs() : Promise.resolve();
}

export async function saveSettings(settings: Settings) {
  set({ settings });
  await kv.set("settings", settings);
}

const spendKind = (key: string) => (key.startsWith("brief") ? "數據解讀" : key.startsWith("aietfpro") ? "Claude App" : key.startsWith("aietf") ? "自組ETF建議" : "個股解析");

export async function recordSpend(usd: number | undefined, kind: string) {
  if (usd === undefined || !Number.isFinite(usd)) return;
  const spend = [...state.spend, { at: Date.now(), usd, kind }].slice(-2000);
  set({ spend });
  await kv.set("spend", spend);
}

export async function saveReport(key: string, report: AiReport) {
  await recordSpend(report.costUsd, spendKind(key));
  const reports = { ...state.reports, [key]: report };
  // 只留最近 40 份
  const keys = Object.keys(reports).sort((a, b) => reports[b].at - reports[a].at);
  for (const k of keys.slice(40)) delete reports[k];
  set({ reports });
  await kv.set("reports", reports);
}

export async function usBars(symbol: string) {
  const all = await kv.get<Record<string, any[]>>("us:bars");
  return all?.[symbol] ?? [];
}

export function getKv() { return kv; }
export function getFetcher() { return fetcher; }

export async function clearCache() {
  for (const k of await kv.keys()) if (/^(tw2?|us|snap):/.test(k)) await kv.del(k);
  set({ tw: empty(), etf: empty(), us: empty() });
  refreshTw(); refreshUs(); refreshEsb();
}

// ---------- App 內更新 ----------
export async function checkForUpdate() {
  set({ update: { ...state.update, status: "checking", error: undefined } });
  // GitHub 偶爾回 5xx（11/9 使用者看到 HTTP 504）：等一下自動再試，最多 3 次
  let err: any;
  for (let i = 0; i < 3; i++) {
    try { set({ update: { status: "ready", info: await upd.checkUpdate() } }); return; }
    catch (e: any) { err = e; if (i < 2) await new Promise((r) => setTimeout(r, (i + 1) * 3000)); }
  }
  const current = await upd.currentVersion().catch(() => undefined);
  const msg = String(err?.message ?? err);
  const busy = /HTTP 5\d\d|timeout|逾時|Failed to fetch|Network/i.test(msg);
  set({ update: { status: "error", info: { current, available: false }, error: busy ? `GitHub 暫時沒回應（${msg}），不是 App 的問題，等幾分鐘再按「檢查更新」` : `檢查更新失敗：${msg}` } });
}

export async function installUpdate() {
  const info = state.update.info;
  if (!(await upd.canInstall())) {
    set({ update: { status: "needPermission", info } });
    await upd.openInstallSettings();
    return;
  }
  set({ update: { status: "downloading", info, done: 0, total: 0 } });
  try {
    await upd.downloadAndInstall((done, total) => set({ update: { status: "downloading", info, done, total } }));
    set({ update: { status: "installing", info } });
  } catch (e: any) {
    set({ update: { status: "error", info, error: `下載更新失敗：${e?.message ?? e}` } });
  }
}

/** 重新打開已下載好的安裝畫面（12/2 使用者：下載完成卻沒有跳出更新選項——Android 14 會把「下載完自動跳出」的畫面擋掉，改由使用者點按再打開） */
export async function reopenInstaller() {
  const info = state.update.info;
  try { await upd.installDownloaded(); set({ update: { status: "installing", info } }); }
  catch (e: any) { set({ update: { status: "error", info, error: `打不開安裝畫面：${e?.message ?? e}` } }); }
}

/** 自動測試用：假裝有新版，測試下載與安裝流程（手機上一般不會用到） */
(globalThis as any).__srForceUpdate = () =>
  set({ update: { status: "ready", info: { current: state.update.info?.current, latest: { versionCode: 999999, versionName: "測試版", notes: "測試下載流程" }, available: true } } });

// ---------- 回測結果（GitHub Actions 算好，App 只下載） ----------
/** 抓幾檔的即時報價（失敗就保留上次的） */
/** 即時資料盤中更新間隔（毫秒）：30 秒（10/28 試過 10 秒，證交所資料本身約 30～60 秒才更新，使用者改回 30 秒） */
export const LIVE_MS = 30_000;
const liveBusy = { tw: false, us: false };
/** 即時價的單一請求最多等這麼久；證交所沒回應時不要卡著（原本最久會等 4～5 分鐘，這段時間整個更新都停住、畫面也沒有任何提示） */
const LIVE_FETCH_MS = 15_000;
const LIVE_RETRY_MS = 4_000;
const LIVE_BATCH = 10;
const withTimeout = <T,>(p: Promise<T>, ms: number): Promise<T> => {
  let t: ReturnType<typeof setTimeout>;
  return Promise.race([p, new Promise<T>((_, rej) => { t = setTimeout(() => rej(new Error("連線逾時")), ms); })]).finally(() => clearTimeout(t));
};
// 上一次還沒抓完時，新的要求先排隊，前一個一結束就補抓（合併成一次）；持股（priority）排在前面，
// 前一個還有幾批沒抓時也會先停下來處理持股。以前是直接略過：開 App 時選股頁正在抓 60 檔，切到持股頁的要求被丟掉，要等 30 秒才有即時價。
let liveQueue: { codes: Set<string>; esb: Set<string>; hi: Set<string> } | null = null;
let liveWait: ReturnType<typeof setInterval> | undefined;
let liveSaveT: ReturnType<typeof setTimeout> | undefined;
/** 即時報價存起來（只留今天的台股，最多 5 秒存一次），重開 App 不用等重抓 */
function saveLiveSoon() {
  if (liveSaveT) return;
  liveSaveT = setTimeout(() => {
    liveSaveT = undefined;
    const today = taipeiToday();
    const q = Object.fromEntries(Object.entries(state.live).filter(([, x]) => x.date === today && !x.session));
    kv.set("liveToday", { date: today, q }).catch(() => {});
  }, 5000);
}
/** 即時價抓取紀錄（最近 40 筆，給自動測試與除錯看；不含個人資料） */
const liveLog: { at: string; n: number; ok?: number; newest?: string; ms?: number; err?: string; q?: boolean }[] = [];
(globalThis as any).__srLiveLog = liveLog;
const logLive = (x: (typeof liveLog)[number]) => { liveLog.push(x); if (liveLog.length > 40) liveLog.shift(); };
const hms = () => new Date(Date.now() + 8 * 3600_000).toISOString().slice(11, 19);
/** 測試用：讓這幾檔的報價停在 N 分鐘前、之後也抓不到新的（傳空字串恢復） */
const staleTest = new Set<string>();
if (typeof window !== "undefined") (window as any).__srStale = (code: string, min = 0) => {
  if (!code) { staleTest.clear(); return; }
  staleTest.add(code);
  const q = state.live[code];
  if (q) { const at = marketOpen() ? Date.now() - min * 60_000 : tpeMs(q.date, "10:22"); set({ live: { ...state.live, [code]: { ...q, at, final: false, trial: undefined, src: undefined, time: new Date(at + 8 * 3600_000).toISOString().slice(11, 19) } } }); }
};
/** 走勢圖的分鐘線比手上的報價新（證交所逾時）：現價改用它，持股損益、停損提醒、帶入現價也一起更新 */
export function adoptChart(code: string, d: Parameters<typeof fromChart>[1], span = 270) {
  const q = fromChart(state.live[code], d, code, Date.now(), span);
  if (!q) return;
  if (span <= 270) q.limit = limitFromChg(q.price, q.prevClose > 0 ? q.price / q.prevClose - 1 : undefined, isEtf(code));
  set({ live: { ...state.live, [code]: q } });
  saveLiveSoon();
}
// 12/29：證交所連續擋下請求時拉長間隔（1 分鐘、之後 2 分鐘），一直重試只會被擋更久；這段時間持股改用走勢圖的分鐘價
let liveFails = 0, liveHoldUntil = 0;
/** 使用者按「更新報價」：不管間隔，馬上抓一次，等有結果（最多 25 秒）才回來 */
export async function forceLive(codes: string[]) {
  liveHoldUntil = 0;
  const t0 = Date.now();
  await refreshLive(codes, [], true);
  while ((liveBusy.tw || liveQueue) && Date.now() - t0 < 25_000) await new Promise((r) => setTimeout(r, 300));
}
let rescueBusy = false;
/** 盤中證交所的報價太舊或沒有：逐檔改看走勢圖的分鐘價（上市櫃；adoptChart 只在比較新時採用） */
export async function rescueQuotes(codes: string[]) {
  if (rescueBusy || !marketOpen()) return;
  rescueBusy = true;
  try {
    for (const c of codes) {
      const h = state.holdings.find((x) => x.code === c && x.market !== "US");
      if (!h || state.esb[c] || !needRescue(state.live[c]) || staleTest.has(c)) continue;
      const m = [...state.tw.scored, ...state.etf.scored].find((x) => x.code === c)?.market ?? h.market;
      try { adoptChart(c, await loadIntraday(fetcher, c, m, 50_000)); } catch { /* 走勢圖也抓不到：畫面會寫幾分鐘沒更新 */ }
    }
  } finally { rescueBusy = false; }
}
export async function refreshLive(codes: string[], esbHint: string[] = [], priority = false, retry = 0) {
  const list = [...new Set(codes.filter((c) => /^[0-9A-Z]{4,6}$/.test(c)))];
  if (!list.length) return;
  // 第一次下載台股資料時（還沒有任何評分）先不抓即時價：證交所會把同一個 IP 太頻繁的請求封鎖（請求一直不回應），
  // 即時價每 30 秒 3 批再加上三大法人逐日下載，常卡在「下載中：三大法人」好幾分鐘。先排隊，下載完再一次補抓。
  if (state.tw.status === "loading" && !state.tw.scored.length) {
    const q = (liveQueue ??= { codes: new Set(), esb: new Set(), hi: new Set() });
    list.forEach((c) => { q.codes.add(c); if (priority) q.hi.add(c); });
    esbHint.forEach((c) => q.esb.add(c));
    liveWait ??= setInterval(() => {
      if (state.tw.status === "loading" && !state.tw.scored.length) return;
      clearInterval(liveWait!); liveWait = undefined;
      const next = liveQueue; liveQueue = null;
      if (next && !liveBusy.tw) void refreshLive([...next.hi, ...[...next.codes].filter((c) => !next.hi.has(c))], [...next.esb], true);
      else if (next) liveQueue = next;
    }, 2000);
    return;
  }
  if (liveBusy.tw) {
    const q = (liveQueue ??= { codes: new Set(), esb: new Set(), hi: new Set() });
    list.forEach((c) => { q.codes.add(c); if (priority) q.hi.add(c); });
    esbHint.forEach((c) => q.esb.add(c));
    logLive({ at: hms(), n: list.length, q: true });
    return;
  }
  liveBusy.tw = true;
  const held = retry === 0 && Date.now() < liveHoldUntil;
  let failed = false, rest = list;
  try {
    const got: Record<string, LiveQuote> = {};
    // 已知上市／上櫃的只查一個頻道；每批 10 檔（以前 20 檔×2 頻道，12/16 盤中一直逾時，現價停在 9 點多）
    const mk = new Map<string, "TWSE" | "TPEX">();
    for (const x of [...state.tw.scored, ...state.etf.scored, ...state.holdings]) if (x.market === "TWSE" || x.market === "TPEX") mk.set(x.code, x.market);
    const B = LIVE_BATCH;
    for (let i = 0; i < list.length && !held; i += B) {
      rest = list.slice(i); // 失敗時只重抓還沒抓到的
      try {
        const t0 = Date.now(), at = hms();
        const raw = await withTimeout(fetcher(liveUrl(list.slice(i, i + B), (c) => mk.get(c))), LIVE_FETCH_MS);
        const part = dropPreOpen(parseLive(raw)), age = liveAge(raw);
        for (const q of Object.values(part)) q.at = Date.now() - age; // 伺服器給的是快取舊內容時，要算進去
        liveFails = 0; liveHoldUntil = 0;
        for (const c of staleTest) delete part[c];
        Object.assign(got, part);
        logLive({ at, n: Math.min(B, list.length - i), ok: Object.keys(part).length, newest: Object.values(part).map((x) => x.time).sort().at(-1), ms: Date.now() - t0 });
        set({ live: mergeQuotes(state.live, got), liveAt: Date.now(), liveError: undefined }); // 每一批抓到就先存，不要等全部批次
        saveLiveSoon();
      } catch (e: any) {
        failed = true;
        logLive({ at: hms(), n: list.length - i, err: String(e?.message ?? e).slice(0, 60) });
        set({ liveError: String(e?.message ?? e).slice(0, 60) });
        break;
      }
      if (liveQueue?.hi.size && i + B < list.length) { list.slice(i + B).forEach((c) => liveQueue!.codes.add(c)); break; } // 持股在排隊：先處理它，剩下的稍後
    }
    // 興櫃：證交所查不到，改用櫃買中心每分鐘更新的當日行情表（一次下載全部，只取需要的代號）
    const esbCodes = failed || held ? list.filter((c) => state.esb[c]) : list.filter((c) => (state.esb[c] || esbHint.includes(c)) && !got[c]); // esbHint：詳情頁已知是興櫃，不用等興櫃名單下載完
    if (esbCodes.length) {
      try { const all = parseEsbLive(await withTimeout(fetcher(esbLiveUrl()), LIVE_FETCH_MS)); for (const c of esbCodes) if (all[c]) got[c] = { ...all[c], at: Date.now() }; set({ live: mergeQuotes(state.live, got), liveAt: Date.now() }); } catch { /* 興櫃抓不到就沿用收盤價 */ }
    }
  } finally {
    liveBusy.tw = false;
    const next = liveQueue; liveQueue = null;
    if (next) void refreshLive([...next.hi, ...[...next.codes].filter((c) => !next.hi.has(c))], [...next.esb], false);
    else if (failed && retry < 2) setTimeout(() => void refreshLive(rest, esbHint, priority, retry + 1), LIVE_RETRY_MS);
    if (failed && retry >= 2) { liveFails++; if (liveFails >= 2) liveHoldUntil = Date.now() + (liveFails === 2 ? 55_000 : 115_000); } // 失敗：幾秒後自動再試，不要等下一個 30 秒
  }
}

/** 美股即時報價（CNBC）：盤中最新價、收盤後收盤價，附盤前／盤後成交 */
export async function refreshUsLive(symbols: string[]) {
  const list = [...new Set(symbols.filter((c) => /^[A-Z][A-Z.\-]{0,9}$/.test(c)))];
  if (!list.length || liveBusy.us) return;
  liveBusy.us = true;
  try {
    const got: Record<string, LiveQuote> = {};
    for (let i = 0; i < list.length; i += 20) Object.assign(got, parseUsLive(await fetcher(usLiveUrl(list.slice(i, i + 20)))));
    set({ live: { ...state.live, ...got }, liveAt: Date.now() });
  } catch { /* 抓不到就顯示最近收盤 */ }
  finally { liveBusy.us = false; }
}

/** 存使用者貼回的逐檔評語（同一檔以新的為準；超過 14 天的丟掉）；只存本機 */
export async function saveModelNotes(p: { date: string; notes: Record<string, ModelNote> }) {
  const cutoff = (() => { const d = new Date(Date.now() + 8 * 3600_000 - 14 * 86_400_000); return `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, "0")}${String(d.getUTCDate()).padStart(2, "0")}`; })();
  const merged: Record<string, ModelNote> = { ...(state.modelNotes ?? {}), ...p.notes };
  for (const k of Object.keys(merged)) if (merged[k].date < cutoff) delete merged[k];
  await kv.set("modelNotes", merged);
  set({ modelNotes: merged });
}

/** 下載模型判讀；失敗就沿用上次的（沒有就不顯示標籤） */
export async function refreshModelViews() {
  if (state.modelViews && Date.now() - state.modelViews.fetchedAt < 10 * 60_000) return;
  try {
    const data = (await fetchData(MODELVIEWS_URL)) as ModelViewsData;
    if (data?.version !== 1 || !data.views || typeof data.views !== "object") throw new Error("格式不對");
    set({ modelViews: { data, fetchedAt: Date.now() } });
  } catch { /* 沒有檔案或格式不對：不顯示 */ }
}

/** 下載「高勝率組合」；10 分鐘內不重抓，失敗就沿用上次的。回傳有沒有名單可顯示 */
export async function refreshHighWin(force = false): Promise<boolean> {
  if (!force && state.highWin && Date.now() - state.highWin.fetchedAt < 9 * 60_000) return true;
  try {
    const data = parseHighWin(await fetchData(HIGH_WIN_URL));
    if (!data) throw new Error("格式不對");
    set({ highWin: { data, fetchedAt: Date.now() } });
  } catch { /* 沿用上次的 */ }
  return !!state.highWin;
}

/** 下載處置倒數；10 分鐘內不重抓，失敗就沿用上次的（沒有就只用交易所名單） */
let dwRun: Promise<void> | null = null;
export function refreshDisposalWatch(): Promise<void> {
  if (state.disposalWatch && Date.now() - state.disposalWatch.fetchedAt < 10 * 60_000) return Promise.resolve();
  return (dwRun ??= (async () => {
    try {
      const data = (await fetchData(DISPOSAL_WATCH_URL)) as DisposalWatchData;
      if (data?.version !== 1 || !data.stocks || typeof data.stocks !== "object") throw new Error("格式不對");
      set({ disposalWatch: { data, fetchedAt: Date.now() } });
    } catch { /* 沒下載到就不顯示倒數 */ }
  })().finally(() => { dwRun = null; }));
}

/** 12/18 下載大盤位置與「外資賣、投信買」名單；10 分鐘內不重抓，失敗就不顯示（或沿用上次的） */
let rtRun: Promise<void> | null = null;
export function refreshRefTags(): Promise<void> {
  if (state.indexPos && state.flowTags && Date.now() - Math.min(state.indexPos.fetchedAt, state.flowTags.fetchedAt) < 10 * 60_000) return Promise.resolve();
  return (rtRun ??= (async () => {
    await Promise.all([
      (async () => { try { const data = (await fetchData(INDEX_POS_URL)) as IndexPosData; if (!data || typeof data.text !== "string" || !/^\d{8}$/.test(data.asOf)) throw new Error("格式不對"); set({ indexPos: { data, fetchedAt: Date.now() } }); } catch { /* 不顯示 */ } })(),
      (async () => { try { const data = (await fetchData(FLOW_TAGS_URL)) as FlowTagsData; if (!data || !data.stocks || typeof data.stocks !== "object" || !/^\d{8}$/.test(data.asOf)) throw new Error("格式不對"); set({ flowTags: { data, fetchedAt: Date.now() } }); } catch { /* 不顯示 */ } })(),
    ]);
  })().finally(() => { rtRun = null; }));
}

/** 12/19 題材標籤（theme-tags.json，研究對話每個交易日約 21:30 更新）；30 分鐘內不重抓，失敗沿用上次的（或不顯示） */
let ttRun: Promise<void> | null = null;
export function refreshThemeTags(force = false): Promise<void> {
  if (!force && state.themeTags && Date.now() - state.themeTags.fetchedAt < 30 * 60_000) return Promise.resolve();
  return (ttRun ??= (async () => {
    try { const data = await fetchData(THEME_TAGS_URL); if (!validThemeTags(data)) throw new Error("格式不對"); set({ themeTags: { data, fetchedAt: Date.now() } }); } catch { /* 不顯示 */ }
  })().finally(() => { ttRun = null; }));
}

export function openTheme(theme: string | undefined) { set({ themeOpen: theme }); if (theme) void refreshThemeTags(); }

/** 下載盤中資金／族群輪動（intraday.json）；1 分鐘內抓過就不抓；失敗沿用上次的 */
export async function refreshIntradayFlow(force = false) {
  if (!force && state.intraFlow && Date.now() - state.intraFlow.fetchedAt < 60_000) return;
  try {
    const data = parseIntradayFlow(await fetchData(INTRADAY_FLOW_URL));
    set({ intraFlow: { data, fetchedAt: Date.now() }, intraFlowError: undefined });
  } catch (e: any) { set({ intraFlowError: String(e?.message ?? e).slice(0, 60) }); }
}

/** 下載大盤提醒與 SHAP；失敗就沿用上次的（沒有就不顯示，所有欄位都可能缺） */
export async function refreshInsights() {
  if (state.insights && Date.now() - state.insights.fetchedAt < 10 * 60_000) return;
  try {
    const data = (await fetchData(INSIGHTS_URL)) as InsightsData;
    if (data?.version !== 1 || typeof data !== "object") throw new Error("格式不對");
    set({ insights: { data, fetchedAt: Date.now() } });
  } catch { /* 沒有檔案或格式不對：不顯示 */ }
}

/** 下載建議部位表；失敗就沿用上次的（沒有就不顯示） */
export async function refreshSizing() {
  if (state.sizing && Date.now() - state.sizing.fetchedAt < 10 * 60_000) return;
  try {
    const data = (await fetchData(SIZING_URL)) as SizingData;
    if (data?.version !== 1 || !data.weights || typeof data.weights !== "object") throw new Error("格式不對");
    set({ sizing: { data, fetchedAt: Date.now() } });
  } catch { /* 沒下載到就不顯示建議部位 */ }
}

/** 台股休市日雲端表；抓不到就沿用上次存的或內建表 */
export async function refreshHolidays() {
  try {
    const f = await fetchData(HOLIDAYS_URL);
    if (!applyHolidays(f)) return;
    await kv.set("marketHolidays", f);
    set({ holidaysAt: Date.now() });
  } catch { /* 用內建表 */ }
}

/** 下載 Claude 的虛擬自組 ETF；失敗就沿用上次下載的 */
export async function refreshVirtual() {
  try {
    const data = (await fetchData(VIRTUAL_URL)) as VirtualEtf;
    if (data?.version !== 1 || !Array.isArray(data.trades)) throw new Error("格式不對");
    const v = { data, fetchedAt: Date.now() };
    await kv.set("virtual", v);
    set({ virtual: v });
  } catch (e) {
    if (state.virtual) set({ virtual: { ...state.virtual, error: "這次沒下載到最新資料，顯示上次的內容" } });
    else set({ virtual: undefined });
  }
}

/** 下載 N5 觀察組合；失敗就沿用上次下載的 */
export async function refreshWatch() {
  try {
    const data = (await fetchData(WATCH_URL)) as VirtualEtf;
    if (data?.version !== 1 || !Array.isArray(data.trades)) throw new Error("格式不對");
    const v = { data, fetchedAt: Date.now() };
    await kv.set("watch", v);
    set({ watch: v });
  } catch {
    if (state.watch) set({ watch: { ...state.watch, error: "這次沒下載到最新資料，顯示上次的內容" } });
    else set({ watch: undefined });
  }
}

/** 下載全個股觀察組合；失敗就沿用上次下載的 */
export async function refreshWide() {
  try {
    const data = (await fetchData(WIDE_URL)) as VirtualEtf;
    if (data?.version !== 1 || !Array.isArray(data.trades)) throw new Error("格式不對");
    const v = { data, fetchedAt: Date.now() };
    await kv.set("wide", v);
    set({ wide: v });
  } catch {
    if (state.wide) set({ wide: { ...state.wide, error: "這次沒下載到最新資料，顯示上次的內容" } });
    else set({ wide: undefined });
  }
}

/** 下載攻守輪動觀察組合；失敗就沿用上次下載的 */
export async function refreshRegime() {
  try {
    const data = (await fetchData(REGIME_URL)) as VirtualEtf;
    if (data?.version !== 1 || !Array.isArray(data.trades)) throw new Error("格式不對");
    const v = { data, fetchedAt: Date.now() };
    await kv.set("regime", v);
    set({ regime: v });
  } catch {
    if (state.regime) set({ regime: { ...state.regime, error: "這次沒下載到最新資料，顯示上次的內容" } });
    else set({ regime: undefined });
  }
}

/** 下載權值強化觀察組合；失敗就沿用上次下載的 */
export async function refreshLead() {
  try {
    const data = (await fetchData(LEAD_URL)) as VirtualEtf;
    if (data?.version !== 1 || !Array.isArray(data.trades)) throw new Error("格式不對");
    const v = { data, fetchedAt: Date.now() };
    await kv.set("lead", v);
    set({ lead: v });
  } catch {
    if (state.lead) set({ lead: { ...state.lead, error: "這次沒下載到最新資料，顯示上次的內容" } });
    else set({ lead: undefined });
  }
}

/** 下載剛轉強觀察組合（規則自動算，每天收盤後更新）；失敗就沿用上次下載的 */
/** 下載推薦績效追蹤（雲端每天收盤後更新）；失敗就沿用上次下載的 */
export async function refreshPicksPerf(b: PickBook = "TW") {
  try {
    const data = (await fetchData(picksUrl(b))) as PickPerfFile;
    if (data?.version !== 1 || !Array.isArray(data.rows)) throw new Error("格式不對");
    const v = { data, fetchedAt: Date.now() };
    await kv.set(ppKey(b), v);
    set({ picksPerf: { ...state.picksPerf, [b]: v } });
  } catch (e: any) {
    const old = state.picksPerf[b];
    if (old) set({ picksPerf: { ...state.picksPerf, [b]: { ...old, error: "這次沒下載到最新資料，顯示上次的內容" } } });
    throw e;
  }
}

export async function refreshTurn() {
  try {
    const data = (await fetchData(TURN_URL)) as VirtualEtf;
    if (data?.version !== 1 || !Array.isArray(data.trades)) throw new Error("格式不對");
    const v = { data, fetchedAt: Date.now() };
    await kv.set("turn", v);
    set({ turn: v });
  } catch {
    if (state.turn) set({ turn: { ...state.turn, error: "這次沒下載到最新資料，顯示上次的內容" } });
    else set({ turn: undefined });
  }
}

export async function refreshActiveTrack() {
  try {
    const data = (await fetchData(ACTIVE_TRACK_URL)) as ActiveTrack;
    if (data?.version !== 1 || !data.buy) throw new Error("格式不對");
    set({ activeTrack: { data, fetchedAt: Date.now() } });
  } catch { /* 沒有就不顯示 */ }
}

export async function refreshWeekly() {
  try {
    const text = await textFetcher(`${WEEKLY_URL}?t=${Date.now()}`);
    if (!/^# /.test(text.trim()) || !text.includes("## ")) throw new Error("格式不對");
    const v = { text, fetchedAt: Date.now() };
    await kv.set("weekly", v);
    set({ weekly: v });
  } catch {
    if (state.weekly) set({ weekly: { ...state.weekly, error: "這次沒下載到最新週報，顯示上次的內容" } });
    else set({ weekly: { text: "", fetchedAt: 0, error: "週報下載失敗，請稍後按「重新下載」" } });
  }
}

export async function refreshFii() { await refreshGroup("fii", FII_URL); }
export async function refreshRealKeep() { await refreshGroup("realKeep", REALKEEP_URL); }
export async function refreshTurnPlus() { await refreshGroup("turnPlus", TURNPLUS_URL); }
export async function refreshTurnV2() { await refreshGroup("turnV2", TURNV2_URL); }
export async function refreshTurnPlusRev() { await refreshGroup("turnPlusRev", TURNPLUSREV_URL); }
/** 剛轉強實單改選股規則（TURN+ ↔ 舊規則剛轉強＋）：只換清單來源，不動帳 */
export async function setTurnRule(rule: TurnRule) { const v = { rule, since: taipeiToday() }; set({ turnRule: rule, turnRuleSince: v.since }); await kv.set("turnAcctRule", v); }
export async function refreshTurnRev() { await refreshGroup("turnRev", TURNREV_URL); }
export async function refreshBig() { await refreshGroup("big", BIG_URL); }
async function refreshGroup(key: "fii" | "big" | "realKeep" | "turnPlus" | "turnV2" | "turnRev" | "turnPlusRev", url: string) {
  try {
    const data = (await fetchData(url)) as VirtualEtf;
    if (data?.version !== 1 || !Array.isArray(data.trades)) throw new Error("格式不對");
    const v = { data, fetchedAt: Date.now() };
    await kv.set(key, v);
    set({ [key]: v } as Partial<State>);
  } catch {
    const old = state[key];
    if (old) set({ [key]: { ...old, error: "這次沒下載到最新資料，顯示上次的內容" } } as Partial<State>);
    else set({ [key]: undefined } as Partial<State>);
  }
}

export async function refreshMom() {
  try {
    const data = (await fetchData(MOM_URL)) as VirtualEtf;
    if (data?.version !== 1 || !Array.isArray(data.trades)) throw new Error("格式不對");
    const v = { data, fetchedAt: Date.now() };
    await kv.set("mom", v);
    set({ mom: v });
  } catch {
    if (state.mom) set({ mom: { ...state.mom, error: "這次沒下載到最新資料，顯示上次的內容" } });
    else set({ mom: undefined });
  }
}

export async function refreshCons() {
  try {
    const data = (await fetchData(CONS_URL)) as VirtualEtf;
    if (data?.version !== 1 || !Array.isArray(data.trades)) throw new Error("格式不對");
    const v = { data, fetchedAt: Date.now() };
    await kv.set("cons", v);
    set({ cons: v });
  } catch {
    if (state.cons) set({ cons: { ...state.cons, error: "這次沒下載到最新資料，顯示上次的內容" } });
    else set({ cons: undefined });
  }
}

export async function refreshDual() {
  try {
    const data = (await fetchData(DUAL_URL)) as VirtualEtf;
    if (data?.version !== 1 || !Array.isArray(data.trades)) throw new Error("格式不對");
    const v = { data, fetchedAt: Date.now() };
    await kv.set("dual", v);
    set({ dual: v });
  } catch {
    if (state.dual) set({ dual: { ...state.dual, error: "這次沒下載到最新資料，顯示上次的內容" } });
    else set({ dual: undefined });
  }
}

export async function refreshDualPlus() {
  try {
    const data = (await fetchData(DUALPLUS_URL)) as VirtualEtf;
    if (data?.version !== 1 || !Array.isArray(data.trades)) throw new Error("格式不對");
    const v = { data, fetchedAt: Date.now() };
    await kv.set("dualPlus", v);
    set({ dualPlus: v });
  } catch {
    if (state.dualPlus) set({ dualPlus: { ...state.dualPlus, error: "這次沒下載到最新資料，顯示上次的內容" } });
    else set({ dualPlus: undefined });
  }
}

/** 下載實單規則觀察組合（「我的實單」的選股規則，用虛擬 50 萬照規則操作）；失敗就沿用上次下載的 */
export async function refreshRule() {
  try {
    const data = (await fetchData(RULE_URL)) as VirtualEtf;
    if (data?.version !== 1 || !Array.isArray(data.trades)) throw new Error("格式不對");
    const v = { data, fetchedAt: Date.now() };
    await kv.set("rule", v);
    set({ rule: v });
  } catch {
    if (state.rule) set({ rule: { ...state.rule, error: "這次沒下載到最新資料，顯示上次的內容" } });
    else set({ rule: undefined });
  }
}

/** 下載 AI 供應鏈觀察組合；失敗就沿用上次下載的 */
export async function refreshAi() {
  try {
    const data = (await fetchData(AI_URL)) as VirtualEtf;
    if (data?.version !== 1 || !Array.isArray(data.trades)) throw new Error("格式不對");
    const v = { data, fetchedAt: Date.now() };
    await kv.set("ai", v);
    set({ ai: v });
  } catch {
    if (state.ai) set({ ai: { ...state.ai, error: "這次沒下載到最新資料，顯示上次的內容" } });
    else set({ ai: undefined });
  }
}

/** 下載主動式 ETF 個股買賣超（每天由 GitHub Actions 比對各主動式 ETF 持股產生）；失敗就沿用上次的 */
export async function refreshActiveEtf() {
  try {
    const data = (await fetchData(ACTIVE_URL)) as ActiveEtfData;
    if (data?.version !== 1 || !Array.isArray(data.days) || !Array.isArray(data.etfs)) throw new Error("格式不對");
    // GitHub 那份每天只整理一次、比較舊：把上次 App 自己抓到的新持股重新套上去，不然打開就又退回舊資料、要再等一輪
    const kept = state.activeEtf?.liveHoldings;
    const v = { data: kept?.length ? mergeLive(data, kept) : data, fetchedAt: Date.now(), liveAt: state.activeEtf?.liveAt, liveHoldings: kept, liveFound: state.activeEtf?.liveFound };
    await kv.set("activeEtf", v);
    set({ activeEtf: v });
  } catch {
    if (state.activeEtf) set({ activeEtf: { ...state.activeEtf, error: "這次沒下載到最新資料，顯示上次的內容" } });
    else set({ activeEtf: { data: { version: 1, updatedAt: "", etfs: [], days: [] }, fetchedAt: 0, error: "主動式 ETF 資料下載失敗" } });
  }
}

// MoneyDJ 的手機版只有前 10 大持股，要用電腦版瀏覽器的 UA 才有完整持股與股數
const DESKTOP_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0 Safari/537.36";
let activeLiveRunning = false;
/** App 自己向 MoneyDJ 抓各主動式 ETF 的最新持股，比 GitHub 那份新的就併進來（持股一公布打開就看得到，不用等每天 16:40） */
export async function refreshActiveLive() {
  const cur = state.activeEtf;
  if (!cur?.data.latest || !cur.data.etfs.length || activeLiveRunning) return;
  activeLiveRunning = true;
  const codes = cur.data.etfs.map((e) => e.code);
  const fresh: NonNullable<ReturnType<typeof parseMoneyDjHoldings>>[] = [];
  let done = 0;
  const upd = () => { if (state.activeEtf) set({ activeEtf: { ...state.activeEtf, liveProgress: { done, total: codes.length } } }); };
  upd();
  try {
    await Promise.all(codes.map(async (c) => {
      try {
        const p = parseMoneyDjHoldings(await textFetcher(`https://www.moneydj.com/ETF/X/Basic/Basic0007B.xdjhtm?etfid=${c}.TW`, DESKTOP_UA));
        if (p && p.code === c) fresh.push(p);
      } catch { /* 單檔失敗就沿用 GitHub 的 */ }
      done++; upd();
    }));
    const base = state.activeEtf ?? cur;
    // 每檔 ETF 只留最新的一份，供 GitHub 資料更新後重新套用
    const byCode = new Map((base.liveHoldings ?? []).map((h) => [h.code, h]));
    for (const f of fresh) { const o = byCode.get(f.code); if (!o || f.date >= o.date) byCode.set(f.code, f); }
    const v = { ...base, data: mergeLive(base.data, fresh), liveAt: Date.now(), liveProgress: undefined, liveFound: fresh.length, liveHoldings: [...byCode.values()] };
    await kv.set("activeEtf", v);
    set({ activeEtf: v });
  } finally {
    activeLiveRunning = false;
    if (state.activeEtf?.liveProgress) set({ activeEtf: { ...state.activeEtf, liveProgress: undefined } });
  }
}

/** 下載觀察組合規則的 2 年回測結果（總評比用）；失敗就沿用上次的 */
export async function refreshSteady() {
  try {
    const data = (await fetchData(STEADY_URL)) as SteadyLite;
    if (!Array.isArray(data?.strategies)) throw new Error("格式不對");
    const v = { data: { from: data.from, to: data.to, strategies: data.strategies.map((x) => ({ key: x.key, label: x.label, cagr: x.cagr, maxDd: x.maxDd, sharpe: x.sharpe, vol: x.vol })) }, fetchedAt: Date.now() };
    await kv.set("steady", v);
    set({ steady: v });
  } catch { /* 沒下載到就沿用上次的 */ }
}

// 自動測試用：指定哪幾檔離月線太遠（真實名單每天不同，當天可能一檔都沒有）
if (typeof window !== "undefined") (window as any).__srMaGap = (stocks: Record<string, number>) => set({ maGap: { data: { version: 1, asOf: taipeiToday(), generatedAt: Date.now(), stocks }, fetchedAt: Date.now() } });

/** 離月線太遠的提醒名單（雲端每天收盤後算好）；沒下載到就沿用上次的 */
export async function refreshMaGap() {
  try {
    const data = (await fetchData(MA_GAP_URL)) as MaGapData;
    if (data?.version !== 1 || !/^\d{8}$/.test(data.asOf) || !data.stocks || typeof data.stocks !== "object") throw new Error("格式不對");
    const v = { data, fetchedAt: Date.now() };
    await kv.set("maGap", v);
    set({ maGap: v });
  } catch { /* 沒下載到就沿用上次的 */ }
}

/** 四因子選股名單（雲端每天收盤後算好）；沒下載到就沿用上次的 */
export async function refreshQuad() {
  try {
    const data = (await fetchData(QUAD_URL)) as QuadResult;
    if (data?.version !== 1 || !Array.isArray(data.picks)) throw new Error("格式不對");
    const v = { data, fetchedAt: Date.now() };
    await kv.set("quad", v);
    set({ quad: v });
  } catch { /* 沒下載到就沿用上次的 */ }
}

/** 下載除權息事件（雲端每天收盤後由每日行情整理）；有新資料就用還原後的漲跌幅重新評分 */
export async function refreshExdiv() {
  try {
    const data = (await fetchData(`${RADAR_DATA}exdiv.json`)) as ExFile;
    if (data?.version !== 1 || !data.ev) return;
    const v = { data, fetchedAt: Date.now() };
    await kv.set("exdiv", v);
    const changed = state.exdiv?.data.asOf !== data.asOf;
    set({ exdiv: v });
    if (changed && lastTwSnap) applyTw(lastTwSnap);
  } catch { /* 沒下載到就沿用上次的（或原始收盤） */ }
}

export async function refreshBacktest() {
  try {
    const data = (await fetchData(BACKTEST_URL)) as BacktestResult;
    if (data?.version !== 1 || !data.stocks) return;
    const bt = { data, fetchedAt: Date.now() };
    await kv.set("backtest", bt);
    set({ backtest: bt });
  } catch { /* 回測只是參考，下載失敗就沿用上次的結果 */ }
}

// ---------- 自己加美股 ----------
async function saveUsExtra(list: UsExtra[]) {
  set({ usExtra: list });
  await kv.set("usExtra", list);
}

/** 下載一檔不在清單裡的美股並加入評分（之後每天一起更新） */
export async function addUsSymbol(raw: string) {
  const symbol = raw.trim().toUpperCase();
  if (!isUsSymbol(symbol)) return;
  set({ usLookup: { symbol, status: "loading" } });
  try {
    if (!state.usExtra.some((x) => x.symbol === symbol)) {
      const x = await new UsLoader(fetcher, kv).lookup(symbol);
      if (!x) { set({ usLookup: { symbol, status: "notfound" } }); return; }
      await saveUsExtra([...state.usExtra, x]);
    }
    await refreshUs(); // 其他股票今天已經下載過（有快取），只會多抓這一檔
    set({ usLookup: undefined });
  } catch (e: any) {
    set({ usLookup: { symbol, status: "error", error: e?.message ?? String(e) } });
  }
}

export async function removeUsSymbol(symbol: string) {
  await saveUsExtra(state.usExtra.filter((x) => x.symbol !== symbol));
  const snap = await kv.get<UsSnapshot>("snap:us");
  if (snap) {
    const next = { ...snap, stocks: snap.stocks.filter((x) => x.code !== symbol) };
    await kv.set("snap:us", next); // 也要寫回，不然重開 App 後被移除的美股又出現
    applyUs(next);
  }
}

// ---------- 每月營收（免費解析用，每天下載一次） ----------
export async function revenueOf(code: string, market: "TWSE" | "TPEX"): Promise<Revenue | undefined> {
  const key = `rev:${market}:${taipeiToday()}`;
  let list = await kv.get<Revenue[]>(key);
  if (!list) {
    const t0 = Date.now();
    const dbg = ((globalThis as any).__srRevenue = { market, ms: 0, rows: 0, error: "" });
    try {
      const raw = await fetcher(market === "TWSE" ? revenueUrls.twse : revenueUrls.tpex);
      list = parseRevenue(typeof raw === "string" ? JSON.parse(raw) : raw);
      dbg.rows = list.length;
    } catch (e: any) { dbg.error = String(e?.message ?? e); return undefined; }
    finally { dbg.ms = Date.now() - t0; }
    if (!list.length) { dbg.error = "沒有解析到資料"; return undefined; }
    for (const k of await kv.keys()) if (k.startsWith(`rev:${market}:`)) await kv.del(k);
    await kv.set(key, list);
  }
  return list.find((r) => r.code === code);
}

// ---------- Claude 解析在背景執行 ----------
// 存在全域狀態裡，離開個股頁、切到別的分頁都會繼續跑；畫面最上方顯示進度，完成後點一下就能看。
export interface AiJob {
  key: string;
  kind: "stock" | "brief" | "aietf";
  title: string; // 例如「友達 2409」或「今日國內外數據」
  code?: string;
  market?: Market;
  status: "running" | "done" | "error";
  progress: AiProgress;
  startedAt: number;
  finishedAt?: number;
  error?: string;
}

function patchJob(key: string, patch: Partial<AiJob>) {
  const j = state.aiJobs[key];
  if (j) set({ aiJobs: { ...state.aiJobs, [key]: { ...j, ...patch } } });
}

export async function startAiJob(job: Pick<AiJob, "key" | "kind" | "title" | "code" | "market">, work: (onProgress: OnProgress) => Promise<AiReport>) {
  if (state.aiJobs[job.key]?.status === "running") return;
  set({ aiJobs: { ...state.aiJobs, [job.key]: { ...job, status: "running", progress: { phase: "start", searches: 0, chars: 0 }, startedAt: Date.now() } } });
  try {
    const report = await work((progress) => patchJob(job.key, { progress }));
    await saveReport(job.key, report);
    patchJob(job.key, { status: "done", finishedAt: Date.now() });
  } catch (e) {
    if (e instanceof AiError && e.costUsd) await recordSpend(e.costUsd, spendKind(job.key)).catch(() => {});
    patchJob(job.key, { status: "error", error: explainError(e), finishedAt: Date.now() });
  }
}

/** 看過結果或關掉提示 */
export function dismissAiJob(key: string) {
  if (!state.aiJobs[key] || state.aiJobs[key].status === "running") return;
  const { [key]: _, ...rest } = state.aiJobs;
  set({ aiJobs: rest });
}

// ---------- 自組 ETF ----------
export const etfPrice = (code: string) => state.prices[code]?.close;

// ---------- 雙引擎實單（11/15）：和我的實單同樣的記帳方式，另存一份 ----------
const dualRealOf = () => state.dualReal ?? emptyEtf(DUAL_REAL.budget);
async function saveDualReal(etf: AiEtf) { set({ dualReal: etf }); await kv.set("dualReal", etf); }
/** 用最新收盤價記下雙引擎實單今天的淨值（每天一筆，畫走勢用） */
export async function snapshotDualNav(date = state.tw.asOf ?? taipeiToday()) {
  const etf = state.dualReal;
  if (!etf?.trades.length) return;
  const day = asOfDay(etf, date); // 收盤資料還是前一天時，今天的成交先不算進前一天的淨值
  if (!day.trades.length) return;
  const v = valuate(day, etfPrice);
  if (v.missing.length) return;
  await saveDualReal(recordNav(etf, date, v));
}
/** 12/23 補登過去的成交：0050 對照用成交那天的收盤價；抓不到就用目前的價格 */
export async function benchCloseOn(date: string): Promise<number> {
  const now = etfPrice("0050") ?? NaN, today = taipeiToday();
  if (date >= today) return now;
  const months = (+today.slice(0, 4) - +date.slice(0, 4)) * 12 + (+today.slice(4, 6) - +date.slice(4, 6)) + 1;
  try {
    const bars = await withTimeout(twHistory(fetcher, kv, "0050", "TWSE", Math.min(months, 24)), 20_000);
    const b = bars.filter((x) => x.date <= date && x.close > 0).at(-1);
    return b && addDays(b.date, 10) >= date ? b.close : now;
  } catch { return now; }
}
/** 從 first 那個月到現在，每個交易日的 0050 收盤價 */
async function benchCloses(first: string): Promise<Closes> {
  const today = taipeiToday();
  const months = (+today.slice(0, 4) - +first.slice(0, 4)) * 12 + (+today.slice(4, 6) - +first.slice(4, 6)) + 1;
  const bars = await twHistory(fetcher, kv, "0050", "TWSE", Math.min(months, 24), Date.now(), undefined, true).catch(() => []);
  const closes: Closes = new Map(bars.filter((x) => x.close > 0).map((x) => [x.date, x.close]));
  const px = etfPrice("0050"), asOf = state.tw.asOf;
  if (asOf && px) closes.set(asOf, px);
  return closes;
}
/** 「一直抱著元大台灣50」用：在背後補齊從 first 那個月起的 0050 收盤價。畫面直接讀 state.bench50，有多少先畫多少；失敗時已有的都留著 */
let b50Run: Promise<void> | undefined;
export async function ensureBench50(first: string): Promise<void> {
  const px = etfPrice("0050"), asOf = state.tw.asOf, get = () => state.bench50 ?? emptyBench50();
  const put = async (b: Bench50) => { set({ bench50: b }); await kv.set(BENCH50_KEY, b); };
  if (asOf && px && get().c[asOf] !== px) void put({ ...get(), c: { ...get().c, [asOf]: px } });
  while (b50Run) await b50Run.catch(() => {}); // 三本同時打開只抓一次
  b50Run = fillBench50((u) => withTimeout(fetcher(u), 20_000), kv, get, put, first, isTradingDay(taipeiToday()));
  try { await b50Run; } finally { b50Run = undefined; }
}
// 模擬器測試用：暫時換上假帳看畫面，只在記憶體、不存進手機；回傳原本的內容供換回
if (typeof window !== "undefined") (window as unknown as Record<string, unknown>).__srBooks = (b: Partial<Pick<State, "aiEtf" | "dualReal" | "turnAcct" | "holdings">>) => {
  const old = { aiEtf: state.aiEtf, dualReal: state.dualReal, turnAcct: state.turnAcct, holdings: state.holdings };
  set(b); return old;
};
// 模擬器測試用：用真實的 0050 收盤價校正一本假帳，只回傳結果、不存
if (typeof window !== "undefined") (window as unknown as Record<string, unknown>).__srBenchFix = async (etf: AiEtf) => {
  const closes = await benchCloses(etf.trades[0].date);
  return { closes: [...closes], fixed: fixBench(etf, closes) };
};
/** 三本實單的 0050 對照價改用成交當天的收盤價（12/28 使用者）：每次收盤資料更新後檢查一次，舊紀錄也一起校正 */
let benchFixing = false, benchAgain = false;
async function fixBenchAll() {
  const books = () => [state.aiEtf, state.dualReal, state.turnAcct];
  const first = books().flatMap((b) => b?.trades.map((t) => t.date) ?? []).sort()[0];
  if (!first) return;
  if (benchFixing) { benchAgain = true; return; } // 執行中又有新的收盤資料：做完再跑一次
  benchFixing = true;
  try {
    const closes = await benchCloses(first);
    // 下載完才讀目前的紀錄，免得蓋掉等待期間新記的成交
    const a = fixBench(state.aiEtf, closes);
    if (a !== state.aiEtf) await saveAiEtf(a);
    const d = state.dualReal && fixBench(state.dualReal, closes);
    if (d && d !== state.dualReal) await saveDualReal(d);
    const t = state.turnAcct && fixBench(state.turnAcct, closes);
    if (t && t !== state.turnAcct) await saveTurnAcct(t);
  } finally { benchFixing = false; }
  if (benchAgain) { benchAgain = false; await fixBenchAll(); }
}
type NewTrade = Omit<EtfTrade, "id" | "benchPrice"> & { benchPrice?: number };
export async function addDualTrades(trades: NewTrade[], planDay?: string) {
  const bench = etfPrice("0050") ?? NaN;
  const etf = dualRealOf();
  await saveDualReal({ ...etf, trades: insertTrades(etf.trades, trades.map((t, i) => ({ ...t, id: `${Date.now()}-${i}-${t.code}`, benchPrice: t.benchPrice ?? bench }))), ...(planDay ? { appliedDay: planDay } : {}) });
  await snapshotDualNav();
}
export async function hideDualTrade(id: string) { const etf = dualRealOf(); await saveDualReal({ ...etf, trades: etf.trades.map((t) => (t.id === id ? { ...t, hidden: true } : t)) }); }
/** 雙引擎實單真正刪除一筆成交（11/28 使用者：開盤前誤記、其實沒成交的單）：持股、現金、損益一起還原；那天照清單記的都刪光就解除「同一天只能記一次」 */
export async function removeDualTrade(id: string) {
  const etf = dualRealOf();
  const trades = etf.trades.filter((t) => t.id !== id);
  const keepApplied = etf.appliedDay && trades.some((t) => t.date === etf.appliedDay); // 隱藏的仍算有成交
  await saveDualReal({ ...etf, trades, ...(etf.appliedDay && !keepApplied ? { appliedDay: undefined } : {}) });
}
export async function setDualBudget(budget: number) { if (budget > 0) await saveDualReal({ ...dualRealOf(), budget }); }
/** 雙引擎實單增加／減少投入資金（11/15 資金水位）：還沒有成交時直接改本金；有成交後記成存入／提領（報酬用時間加權，不會被存入的錢稀釋） */
export async function addDualFlow(amount: number) {
  const etf = dualRealOf();
  amount = Math.round(amount);
  if (!Number.isFinite(amount) || !amount) return;
  if (!etf.trades.length && !etf.flows?.length) { if (etf.budget + amount > 0) await saveDualReal({ ...etf, budget: etf.budget + amount }); return; }
  const date = state.tw.asOf ?? taipeiToday();
  const b = valuate(etf, etfPrice);
  if (b.cash + amount < 0) return; // 提領不能超過現金
  const flow = { id: `f${Date.now()}`, date, amount, navBefore: Math.round(b.nav), benchBefore: Math.round(b.bench) };
  const nav = etf.nav.map((x) => (x.date >= date ? { ...x, nav: x.nav + amount, bench: x.bench + amount } : x));
  await saveDualReal({ ...etf, flows: [...(etf.flows ?? []), flow], nav });
  await snapshotDualNav();
}
/** 雙引擎實單「保留現金」：要下的單買進時不動用這筆（0＝不保留） */
export async function setDualReserve(amount: number) { if (Number.isFinite(amount) && amount >= 0) await saveDualReal({ ...dualRealOf(), cashReserve: Math.round(amount) || undefined }); }
/** 雙引擎實單「先不買」：這次判斷不買某檔（例如盤中看到利空，傍晚的新聞否決還沒更新）；asOf＝目標配置日，下次判斷自動失效 */
export async function setDualSkip(code: string, on: boolean, asOf: string) {
  const etf = dualRealOf();
  const cur = etf.skipBuy?.asOf === asOf ? etf.skipBuy.codes : [];
  const codes = on ? [...new Set([...cur, code])] : cur.filter((c) => c !== code);
  await saveDualReal({ ...etf, skipBuy: codes.length ? { asOf, codes } : undefined });
}
export async function resetDualReal() { set({ dualReal: undefined }); await kv.del("dualReal"); }

// ---------- 三本實單自動買賣（1/2 使用者：「那三份實單就由你自動操作」）----------
const AUTO_BOOKS: [AutoKind, () => AiEtf | undefined, (e: AiEtf) => Promise<void>][] = [
  ["real", () => state.aiEtf, (e) => saveAiEtf(e)], ["dual", () => state.dualReal, (e) => saveDualReal(e)], ["turn", () => state.turnAcct, (e) => saveTurnAcct(e)],
];
/** 更新到這版時做一次：原本就有紀錄的三本改成自動，接著現有持股；更新前已經手動記過的日子不重複做 */
async function migrateAuto() {
  if (await kv.get("autoBooks1")) return;
  for (const [, get, save] of AUTO_BOOKS) {
    const e = get();
    if (!e?.trades.length || e.auto || !e.trades.some((t) => t.date <= AUTO_START.done)) continue;
    const last = e.trades.map((t) => t.date).sort().at(-1)!;
    await save({ ...e, auto: { on: true, since: AUTO_START.since, done: last > AUTO_START.done ? last : AUTO_START.done } });
  }
  await kv.set("autoBooks1", true);
}
export const autoWeight = (c: string) => recommendedWeight(state.sizing?.data, c, undefined, taipeiToday());
/** 自動／手動切換：改回自動時從下一個交易日開始，中間手動的日子不補 */
export async function setAuto(kind: AutoKind, on: boolean) {
  const [, get, save] = AUTO_BOOKS.find(([k]) => k === kind)!;
  const e = get() ?? emptyEtf(kind === "dual" ? DUAL_REAL.budget : kind === "turn" ? TURN_ACCT.budget : undefined), today = taipeiToday();
  const last = [state.tw.asOf ?? today, ...e.trades.map((t) => t.date)].sort().at(-1)!;
  await save({ ...e, auto: on ? { on, since: e.auto?.since ?? nextWeekday(last), done: last } : e.auto && { ...e.auto, on } });
  if (on) await refreshAuto(true);
}
let autoRun: Promise<void> | undefined, autoTried = 0;
/** 下載雲端名單（資料日落後、且 10 分鐘內沒試過才抓），把三本補算到最新；重複呼叫不會重複成交 */
export async function refreshAuto(force = false): Promise<void> {
  if (autoRun) return autoRun;
  autoRun = (async () => {
    if (!AUTO_BOOKS.some(([, get]) => isAuto(get()))) return;
    if (force || (needSig(state.autoSig?.data, state.tw.asOf ?? taipeiToday()) && Date.now() - autoTried > 10 * 60_000)) {
      autoTried = Date.now();
      try {
        if (!state.sizing) await refreshSizing().catch(() => undefined);
        const v = { data: parseSig(await fetchData(AUTOSIG_URL)), fetchedAt: Date.now() };
        if (!state.autoSig || v.data.asOf >= state.autoSig.data.asOf) { await kv.set("autoSig", v); set({ autoSig: v, autoErr: undefined }); }
      } catch { set({ autoErr: state.autoSig ? "這次沒下載到最新名單，晚點會自動再試" : "自動買賣的名單還沒下載到，晚點會自動再試" }); }
    }
    const sig = state.autoSig?.data;
    if (!sig) return;
    for (const [kind, get, save] of AUTO_BOOKS) {
      const e = get();
      if (!e || !isAuto(e)) continue;
      const r = runAutoBook(kind, e, sig, autoWeight);
      if (r !== e && get() === e) await save(r);
    }
  })();
  try { await autoRun; } finally { autoRun = undefined; }
}
// 模擬器測試用：直接放入一份名單（假資料），只在記憶體
if (typeof window !== "undefined") (window as unknown as Record<string, unknown>).__srAutoSig = (d: AutoSig) => set({ autoSig: { data: parseSig(d), fetchedAt: Date.now() } });

// ---------- 剛轉強實單（12/3）：和雙引擎實單同樣的記帳方式，另存一份 ----------
const turnAcctOf = () => state.turnAcct ?? emptyEtf(TURN_ACCT.budget);
async function saveTurnAcct(etf: AiEtf) { set({ turnAcct: etf }); await kv.set("turnAcct", etf); }
export async function snapshotTurnAcctNav(date = state.tw.asOf ?? taipeiToday()) {
  const etf = state.turnAcct;
  if (!etf?.trades.length) return;
  const day = asOfDay(etf, date); // 收盤資料還是前一天時，今天的成交先不算進前一天的淨值
  if (!day.trades.length) return;
  const v = valuate(day, etfPrice);
  if (v.missing.length) return;
  await saveTurnAcct(recordNav(etf, date, v));
}
export async function addTurnAcctTrades(trades: NewTrade[], planDay?: string) {
  const bench = etfPrice("0050") ?? NaN;
  const etf = turnAcctOf();
  const all = insertTrades(etf.trades, trades.map((t, i) => ({ ...t, id: `${Date.now()}-${i}-${t.code}`, benchPrice: t.benchPrice ?? bench })));
  await saveTurnAcct({ ...etf, trades: all, stops: pinStops(etf, all), ...(planDay ? { appliedDay: planDay } : {}) });
  await snapshotTurnAcctNav();
}
export async function hideTurnAcctTrade(id: string) { const etf = turnAcctOf(); await saveTurnAcct({ ...etf, trades: etf.trades.map((t) => (t.id === id ? { ...t, hidden: true } : t)) }); }
export async function removeTurnAcctTrade(id: string) {
  const etf = turnAcctOf();
  const trades = etf.trades.filter((t) => t.id !== id);
  const keepApplied = etf.appliedDay && trades.some((t) => t.date === etf.appliedDay);
  await saveTurnAcct({ ...etf, trades, ...(etf.appliedDay && !keepApplied ? { appliedDay: undefined } : {}) });
}
/** 增加／減少投入資金：還沒有成交時直接改本金；有成交後記成存入／提領（報酬用時間加權） */
export async function addTurnAcctFlow(amount: number) {
  const etf = turnAcctOf();
  amount = Math.round(amount);
  if (!Number.isFinite(amount) || !amount) return;
  if (!etf.trades.length && !etf.flows?.length) { if (etf.budget + amount > 0) await saveTurnAcct({ ...etf, budget: etf.budget + amount }); return; }
  const date = state.tw.asOf ?? taipeiToday();
  const b = valuate(etf, etfPrice);
  if (b.cash + amount < 0) return;
  const flow = { id: `f${Date.now()}`, date, amount, navBefore: Math.round(b.nav), benchBefore: Math.round(b.bench) };
  const nav = etf.nav.map((x) => (x.date >= date ? { ...x, nav: x.nav + amount, bench: x.bench + amount } : x));
  await saveTurnAcct({ ...etf, flows: [...(etf.flows ?? []), flow], nav });
  await snapshotTurnAcctNav();
}
export async function setTurnAcctReserve(amount: number) { if (Number.isFinite(amount) && amount >= 0) await saveTurnAcct({ ...turnAcctOf(), cashReserve: Math.round(amount) || undefined }); }
export async function resetTurnAcct() { set({ turnAcct: undefined }); await kv.del("turnAcct"); }

async function saveAiEtf(etf: AiEtf) {
  set({ aiEtf: etf });
  await kv.set("aiEtf", etf);
}

// ---------- 持股同步到使用者的私人庫（12/23）：單向，手機 → 庫；預設關閉 ----------
let syncTimer: ReturnType<typeof setTimeout> | undefined, syncFails = 0, syncRun: Promise<string> | null = null;
const syncBooks = () => ({ real: state.aiEtf, dual: state.dualReal, turn: state.turnAcct });
async function saveSync(p: Partial<NonNullable<State["holdSync"]>>) { const v = { on: false, ...state.holdSync, ...p }; set({ holdSync: v }); await kv.set("holdSync", v); }
/** 連續修改合併成一次：最後一次修改後過一段時間才傳 */
function scheduleSync(ms: number) { clearTimeout(syncTimer); syncTimer = setTimeout(() => { void syncNow(); }, ms); }
/** 打開 App、回到前景：上次沒傳成功的補傳（沒有變動不會傳） */
export function resumeSync() { if (state.loaded && state.holdSync?.on) { scheduleSync(3000); void checkPending(); } }

/** 查代號用的清單：上市、上櫃、興櫃。兩個市場都有夠多檔才算下載好（只有一部分時，不能說「查無此代號」） */
export function codeBook(): CodeBook {
  const names: Record<string, string> = {};
  let twse = 0, tpex = 0;
  for (const [c, p] of Object.entries(state.prices)) { names[c] = p.name; if (p.market === "TWSE") twse++; else if (p.market === "TPEX") tpex++; }
  for (const x of [...state.tw.scored, ...state.etf.scored]) names[x.code] ??= x.name;
  return { ready: twse > 700 && tpex > 500 && Object.keys(state.esb).length > 100, names };
}
export const twMarketOf = (code: string) => state.prices[code]?.market;

// ---------- 私人庫帶入持股變更（12/24）：只讀，使用者按「套用」才改我的持股 ----------
let pendingBusy = false, pendingAt = 0;
export const pendingView = () => (state.holdPending ? readPending(state.holdPending.json, state.pendingDone, state.holdings, codeBook(), twMarketOf) : { items: [] as PendingItem[] });
/** 有新的待確認內容才跳出來；按過「稍後再說」的同一份，要等下次重開 App 或內容有變 */
export function setPending(text: string) {
  let json: unknown;
  try { json = JSON.parse(text); } catch { json = null; }
  if (state.holdPending?.sig === text) return;
  set({ holdPending: { json, sig: text } });
  const v = pendingView();
  set({ pendingOpen: v.items.length > 0 || !!v.err });
}
export async function checkPending(force = false): Promise<string> {
  if (pendingBusy || !state.loaded || !state.holdSync?.on || (!force && Date.now() - pendingAt < 30_000)) return "";
  pendingBusy = true;
  try {
    const inf = await syncInfo();
    if (!inf?.tokenSet || !inf.repo) return "";
    const r = await syncPending();
    if (r.code === "ok" && r.json !== undefined) {
      pendingAt = Date.now();
      if (force && state.holdPending?.sig === r.json) set({ pendingOpen: pendingView().items.length > 0 });
      setPending(r.json);
      const v = pendingView();
      return v.err ?? (v.items.length ? `有 ${v.items.length} 筆持股變更待確認` : "");
    }
    if (r.code === "none") { pendingAt = Date.now(); set({ holdPending: undefined, pendingOpen: false }); }
    return ""; // 離線或連線失敗：不打擾，下次再讀
  } finally { pendingBusy = false; }
}
// ---------- 損益表（1/1）：只讀私人庫的 pnl.json；App 不自己記賣出，避免重複 ----------
let pnlBusy = false, pnlAt = 0;
async function savePnl(v: State["pnlBook"]) { set({ pnlBook: v }); await kv.set("pnlBook", v ?? null); }
const dropPnl = () => { pnlAt = 0; return savePnl(undefined); }; // 關掉同步、換庫、清金鑰：手機上的損益資料一起清掉
export async function loadPnl(force = false): Promise<void> {
  if (pnlBusy || !state.loaded || !state.holdSync?.on || (!force && Date.now() - pnlAt < 60_000)) return;
  pnlBusy = true;
  try {
    const inf = await syncInfo(), id = inf?.repo;
    let r: { code: string; json?: string } = inf && (!inf.tokenSet || !inf.repo) ? { code: "unset" } : await syncPnl(), json: unknown;
    if (r.code === "ok") { try { json = JSON.parse(r.json ?? ""); } catch { r = { code: "bad_data" }; } }
    if (!state.holdSync?.on || (await syncInfo())?.repo !== id) return; // 下載途中關掉同步或換庫
    const bad = r.code === "ok" ? readPnl(json).err : pnlError(r.code);
    if (!bad) { pnlAt = Date.now(); await savePnl({ json, okAt: Date.now() }); }
    else await savePnl({ ...state.pnlBook, err: bad }); // 讀不到：留著上次下載的，並說明原因
  } finally { pnlBusy = false; }
}
if (typeof window !== "undefined") (window as any).__srPnl = (json: string | null, err?: string) => { set({ pnlBook: json === null ? undefined : { json: JSON.parse(json), okAt: Date.now(), ...(err ? { err } : {}) } }); }; // 自動測試用：假資料看畫面，不存手機

/** 只處理畫面上勾選的；不能套用的只能略過 */
export async function resolvePending(items: PendingItem[], result: PendingDone["result"]) {
  // 以現在的持股重新判斷：畫面開著時持股可能已經改過
  const ids = new Set(items.map((x) => x.id)), now = pendingView().items.filter((x) => ids.has(x.id));
  const use = result === "applied" ? now.filter((x) => !x.bad && items.find((y) => y.id === x.id)?.cur?.shares === x.cur?.shares) : now;
  if (!use.length) return 0;
  if (result === "applied") await saveHoldings(applyPending(state.holdings, use));
  const pendingDone = addDone(state.pendingDone, use.map((x) => x.id), result);
  set({ pendingDone });
  await kv.set("pendingDone", pendingDone);
  if (!pendingView().items.length) set({ pendingOpen: false });
  if (state.holdSync?.on) void syncNow(true);
  return use.length;
}
export const openPending = (on: boolean) => set({ pendingOpen: on });
if (typeof window !== "undefined") (window as any).__srPending = (json: string) => { setPending(json); return { items: pendingView().items.length, ready: codeBook().ready, holdings: state.holdings, done: state.pendingDone, books: [state.aiEtf, state.dualReal, state.turnAcct] }; }; // 自動測試用：畫面與套用流程（讀取在原生端）
export async function setSyncOn(on: boolean) { clearTimeout(syncTimer); syncFails = 0; await saveSync({ on, ...(on ? {} : { err: undefined, errAt: undefined }) }); if (on) scheduleSync(3000); else { set({ holdPending: undefined, pendingOpen: false }); await dropPnl(); } }
export async function saveSyncConfig(o: { token?: string; repo?: string }) {
  const r = await syncConfigure(o);
  if (r) { syncFails = 0; pendingAt = 0; set({ holdPending: undefined, pendingOpen: false }); await dropPnl(); await saveSync({ key: undefined, err: undefined, errAt: undefined }); } // 換庫或換金鑰：下次一定重傳
  return r;
}
export async function clearSyncKey() { clearTimeout(syncTimer); const r = await syncClear(); set({ holdPending: undefined, pendingOpen: false }); await dropPnl(); await saveSync({ key: undefined, err: undefined, errAt: undefined }); return r; }
export async function testSync(): Promise<string> { const c = await syncTest(); return c === "ok" ? "連線成功，而且這個庫是私人的。按「立即同步」上傳一次，確認能寫入" : `連線失敗：${syncError(c).text.replace("，稍後自動重試", "")}`; }
export async function syncNow(force = false): Promise<string> {
  while (syncRun) { const last = await syncRun; if (!force) return last; }
  if (!state.loaded || !state.holdSync?.on) return "";
  syncRun = (async () => {
    clearTimeout(syncTimer);
    const key = syncKey(state.holdings, syncBooks(), state.pendingDone);
    if (!force && key === state.holdSync?.key) return "";
    const inf = await syncInfo();
    if (!inf?.tokenSet || !inf.repo) return "還沒填金鑰或庫名"; // 剛打開開關、還沒設定好：不算失敗
    const code = await syncPush(JSON.stringify(syncPayload(state.holdings, syncBooks(), Date.now(), state.pendingDone), null, 1));
    if (code === "ok") {
      syncFails = 0;
      await saveSync({ key, okAt: Date.now(), err: undefined, errAt: undefined });
      if (syncKey(state.holdings, syncBooks(), state.pendingDone) !== key) scheduleSync(10_000); // 上傳途中又改了
      return "已上傳最新的持股與三本實單";
    }
    const e = syncError(code);
    await saveSync({ err: e.text, errAt: Date.now() });
    if (e.retry && state.holdSync?.on) scheduleSync(syncBackoff(++syncFails));
    return `上傳失敗：${e.text}`;
  })().finally(() => { syncRun = null; });
  return syncRun;
}

/** 持股警示推播（11/23）：把「我的實單」「雙引擎實單」的持股交給手機背景檢查（見 lib/alerts.ts） */
let alertSyncKey = "", alertTimer: ReturnType<typeof setTimeout> | undefined;
/** 移動停損 12%（12/3 使用者：我的實單、雙引擎實單、剛轉強實單都一樣）：依買進後最高價（日 K 收盤加即時價）把停損價往上拉，只升不降 */
let trailBusy = false;
export async function applyTrailing() {
  if (trailBusy) return;
  trailBusy = true;
  try {
    const accts: ["aiEtf" | "dualReal" | "turnAcct", AiEtf | undefined][] = [["aiEtf", state.aiEtf], ["dualReal", state.dualReal], ["turnAcct", state.turnAcct]];
    for (const [key, etf] of accts) {
      if (!etf?.trades.length || isAuto(etf)) continue; // 自動買賣的帳只用收盤價逐日拉停損（autoBook.ts），提前拉會用到「還沒補算那天」之後的價格
      const peaks: Record<string, number | undefined> = {};
      for (const p of etfPositions(etf.trades)) {
        if (p.shares <= 0 || !/^\d{4,6}[A-Z]?$/.test(p.code)) continue;
        const entry = holdSince(etf.trades, p.code);
        if (!entry) continue;
        const s = state.tw.scored.find((x) => x.code === p.code) ?? state.etf.scored.find((x) => x.code === p.code);
        let bars: { date: string; close: number }[] = [];
        try { bars = await twHistory(fetcher, kv, p.code, s?.market === "TPEX" ? "TPEX" : "TWSE", 6, Date.now(), undefined, true); } catch { /* 抓不到日 K：只用即時價與買進價 */ }
        const q = state.live[p.code];
        const live = q && q.date === taipeiToday() && Number.isFinite(q.price) ? q.price : undefined;
        peaks[p.code] = trailPeak(bars.map((b) => ({ date: b.date, close: b.close })), entry, live ?? p.avgCost);
      }
      const cur = key === "aiEtf" ? state.aiEtf : key === "dualReal" ? state.dualReal : state.turnAcct;
      if (!cur) continue;
      const r = applyTrail(cur, peaks, key === "turnAcct" ? (p) => turnAcctStop(p.avgCost) : undefined);
      if (!r) continue;
      const next = { ...cur, ...r };
      if (key === "aiEtf") await saveAiEtf(next); else if (key === "dualReal") await saveDualReal(next); else await saveTurnAcct(next);
    }
  } finally { trailBusy = false; }
}

export async function syncAlertWatch() {
  await applyTrailing().catch(() => undefined); // 先把移動停損拉到最新，背景通知才用新的停損價
  // 1/2：自動買賣的參考帳不用使用者動手，不再跳停損通知（持股頁的真實持股照常提醒）
  const accts: [AlertWatchItem["acct"], AiEtf | undefined][] = [["real", state.aiEtf], ["dual", state.dualReal], ["turn", state.turnAcct]];
  const items: AlertWatchItem[] = [];
  const today = taipeiToday();
  const on = state.settings.holdingAlerts !== false; // 設定頁的開關：關閉時交空名單，背景檢查會停掉
  for (const [acct, etf] of on ? accts : []) {
    if (!etf || isAuto(etf)) continue;
    for (const p of etfPositions(etf.trades)) {
      if (p.shares <= 0 || !/^\d{4,6}[A-Z]?$/.test(p.code)) continue;
      const s = state.tw.scored.find((x) => x.code === p.code) ?? state.etf.scored.find((x) => x.code === p.code);
      const mkt = s?.market === "TPEX" ? "TPEX" : "TWSE";
      let ma4: number | undefined;
      try {
        const bars = await twHistory(fetcher, kv, p.code, mkt, 2, Date.now(), undefined, true);
        const past = bars.filter((b) => b.date < today && Number.isFinite(b.close)).slice(-4).map((b) => b.close);
        if (past.length === 4) ma4 = past.reduce((a, b) => a + b, 0) / 4;
      } catch { /* 沒有日 K 就只盯停損 */ }
      // 停損價含移動停損 12%（applyTrailing 已把 etf.stops 往上拉）；剛轉強實單的起始停損是買進價 −8%，其餘帳戶是自己設的或預設成本 −10%
      items.push({ code: p.code, name: p.name, acct, ex: mkt === "TPEX" ? "otc" : "tse", avg: p.avgCost, stop: acct === "turn" ? turnAcctStopNow(p.avgCost, etf.stops, p.code) : stopOf(p, etf.stops).stop, ...(acct === "turn" ? { half: Math.floor(p.shares / 2) >= 1 && !halfSold(etf.trades, p.code), since: holdSince(etf.trades, p.code) ?? "" } : { ma4 }), ...(acct === "dual" ? { tp: TAKE_PROFIT_DUAL } : {}) });
    }
  }
  // 12/21 起：持股頁新加入的個股（since ≥ 20261221）接上移動停損通知；停損＝max(成本×0.92, 加入後最高×0.88)，背景檢查自己也會用即時價把最高價往上更新
  if (on) {
    for (const h of state.holdings) {
      if (h.market === "US" || h.shares <= 0 || !/^[1-9]\d{3}$/.test(h.code) || !h.since || h.since < HOLD_ALERT_SINCE) continue;
      items.push({ code: h.code, name: h.name, acct: "hold", ex: h.market === "TPEX" ? "otc" : "tse", avg: h.cost, stop: Math.max(h.cost * 0.92, (h.peak ?? 0) * 0.88), since: h.since, peak: h.peak });
    }
  }
  (globalThis as any).__srWatch = items; // 自動測試用：確認交給背景檢查的門檻
  await setAlertWatch(items);
}
const HOLD_ALERT_SINCE = "20261221";
function scheduleAlertSync() {
  const key = [isAuto(state.aiEtf), isAuto(state.dualReal), isAuto(state.turnAcct), state.settings.holdingAlerts !== false, state.aiEtf.trades.length, JSON.stringify(state.aiEtf.stops ?? {}), state.dualReal?.trades.length ?? 0, JSON.stringify(state.dualReal?.stops ?? {}), state.turnAcct?.trades.length ?? 0, JSON.stringify(state.turnAcct?.stops ?? {}), state.tw.asOf ?? "", state.tw.scored.length > 0, state.holdings.filter((h) => h.since && h.since >= HOLD_ALERT_SINCE).map((h) => `${h.code}:${h.since}:${h.shares}:${h.cost}`).join(",")].join("|");
  if (key === alertSyncKey) return;
  alertSyncKey = key;
  clearTimeout(alertTimer);
  alertTimer = setTimeout(() => { void syncAlertWatch(); }, 3000);
}

/** 用最新收盤價記下今天的淨值（每天一筆，畫走勢用） */
export async function snapshotEtfNav(date = state.tw.asOf ?? taipeiToday()) {
  const etf = state.aiEtf;
  if (!etf.trades.length) return;
  const day = asOfDay(etf, date); // 收盤資料還是前一天時，今天的成交先不算進前一天的淨值
  if (!day.trades.length) return;
  const v = valuate(day, etfPrice);
  if (v.missing.length) return; // 價格還沒到齊就不記，免得走勢圖出現假的跳動
  await saveAiEtf(recordNav(etf, date, v));
}

/** 這檔現在不在 App 選股的「買入」清單裡嗎（只用來警告） */
export const offListNow = (code: string) => isOffList(findScored(code, "TW"));

export async function addEtfTrades(trades: NewTrade[], fromPlan?: string, stops: Record<string, number> = {}, planDay?: string) {
  const bench = etfPrice("0050") ?? NaN;
  const add = trades.map((t, i) => ({ ...t, id: `${Date.now()}-${i}-${t.code}`, benchPrice: t.benchPrice ?? bench, ...(t.side === "buy" ? { offList: offListNow(t.code) } : {}) }));
  const etf = state.aiEtf;
  await saveAiEtf({ ...etf, trades: insertTrades(etf.trades, add), appliedKey: fromPlan ?? etf.appliedKey, ...(planDay ? { appliedDay: planDay } : {}), stops: { ...etf.stops, ...stops } });
  await snapshotEtfNav();
}

/** 修改持股的股數與均價（12/2 使用者）：加兩筆對帳用的成交，見 engine/aiEtf.ts editPositionTrades；現金變動「舊成本 − 新成本」 */
export async function editEtfPosition(code: string, shares: number, avgCost: number) {
  const etf = state.aiEtf;
  const cur = etfPositions(etf.trades).find((p) => p.code === code && p.shares > 0);
  if (!cur) return;
  const add = editPositionTrades(cur, code, cur.name, Math.round(shares), avgCost, taipeiToday());
  if (!add.length) return;
  const bench = etfPrice("0050") ?? NaN;
  await saveAiEtf({ ...etf, trades: [...etf.trades, ...add.map((t, i) => ({ ...t, id: `${Date.now()}-adj${i}-${code}`, benchPrice: bench }))] });
  await snapshotEtfNav();
}

/** 從成交紀錄列表移除這一列；只是隱藏，這筆仍算在持股、現金與損益裡（持股不跟著消失） */
export async function hideEtfTrade(id: string) {
  await saveAiEtf({ ...state.aiEtf, trades: state.aiEtf.trades.map((t) => (t.id === id ? { ...t, hidden: true } : t)) });
}

/** 我的實單真正刪除一筆成交（11/28 使用者：和雙引擎實單一樣，記錯、沒成交的單要能刪掉，持股、現金、損益一起還原）；那天照建議記的都刪光就解除「同一天只能照建議記一次」 */
export async function removeEtfTrade(id: string) {
  const etf = state.aiEtf;
  const trades = etf.trades.filter((t) => t.id !== id);
  const keepApplied = etf.appliedDay && trades.some((t) => t.date === etf.appliedDay); // 隱藏的仍算有成交
  await saveAiEtf({ ...etf, trades, ...(etf.appliedDay && !keepApplied ? { appliedDay: undefined } : {}) });
}

/** 設定或清除（undefined）某檔的停損價 */
export async function setEtfStop(code: string, stop: number | undefined) {
  const stops = { ...state.aiEtf.stops };
  if (stop && stop > 0) stops[code] = stop; else delete stops[code];
  await saveAiEtf({ ...state.aiEtf, stops });
}

/** 自組 ETF 的免費提醒：跌破停損、被評為離場（不呼叫 Claude） */
/** 自組 ETF 裡每檔的 App 評等；ETF（0050 等）只當參考、不給評等 */
export function etfRating(code: string) {
  const s = findScored(code, "TW");
  return s && !s.refOnly ? s.rating : undefined;
}

/** 提醒用的價格和「我的實單」持股列一致：有比收盤資料新的即時價就用即時價（11/16：盤中跌破停損時，持股列亮燈但頂端提醒卡用前一天收盤價、沒出現） */
const alertPx = (c: string) => { const q = state.live[c]; return usableQuote(q, state.tw.asOf) ? q!.price : etfPrice(c); };
/** 目前價格：有比收盤資料新的即時價就用即時價，沒有就用收盤價（給「帶入現價」按鈕用） */
export const livePriceNow = alertPx;
export const etfAlertsNow = () => isAuto(state.aiEtf) ? [] : etfAlerts(state.aiEtf, alertPx, etfRating);

/** 改起始資金：已記錄的淨值走勢一起平移，報酬率才會連貫 */
export async function setEtfBudget(budget: number) {
  const etf = state.aiEtf;
  const d = budget - etf.budget;
  await saveAiEtf({ ...etf, budget, nav: etf.nav.map((x) => ({ ...x, nav: x.nav + d, bench: x.bench + d })) });
}

/** 我的實單中途存入（amount > 0）或提領（amount < 0）資金；記在目前的資料日，0050 對照組同時加減同樣的錢 */
export async function addEtfFlow(amount: number, before?: { nav: number; bench: number }) {
  const etf = state.aiEtf;
  if (!Number.isFinite(amount) || !amount) return;
  const date = state.tw.asOf ?? taipeiToday();
  // before：畫面上存提款前一刻的淨值（用即時價），沒給就用目前的價格算
  const b = before ?? valuate(etf, etfPrice);
  const flow = { id: `f${Date.now()}`, date, amount: Math.round(amount), navBefore: Math.round(b.nav), benchBefore: Math.round(b.bench) };
  // 同一天已經記過的淨值是存提款前的，先加上這筆（價格到齊後 snapshot 會用新的覆蓋），免得那天看起來像大漲大跌
  const nav = etf.nav.map((x) => (x.date >= date ? { ...x, nav: x.nav + flow.amount, bench: x.bench + flow.amount } : x));
  await saveAiEtf({ ...etf, flows: [...(etf.flows ?? []), flow], nav });
  await snapshotEtfNav();
}

/** 刪掉一筆存提款紀錄（當作沒發生過：之後的淨值紀錄也扣回這筆錢） */
export async function removeEtfFlow(id: string) {
  const etf = state.aiEtf;
  const f = (etf.flows ?? []).find((x) => x.id === id);
  if (!f) return;
  const nav = etf.nav.map((x) => (x.date >= f.date ? { ...x, nav: x.nav - f.amount, bench: x.bench - f.amount } : x));
  await saveAiEtf({ ...etf, flows: (etf.flows ?? []).filter((x) => x.id !== id), nav });
  await snapshotEtfNav();
}

/** 我的實單「保留現金」：Claude 建議與下單清單買進時不動用這筆（0＝不保留）；和雙引擎實單的水位標同一套 */
export async function setEtfReserve(amount: number) { if (Number.isFinite(amount) && amount >= 0) await saveAiEtf({ ...state.aiEtf, cashReserve: Math.round(amount) || undefined }); }

export async function resetAiEtf() {
  await saveAiEtf(emptyEtf(state.aiEtf.budget));
}

/** 候選股一覽（1/2 使用者）：不扣任何持股，和 LINE 晨報的名單一致；自動買賣另由雲端名單決定，不看這裡 */
export function candidateList(): { candidates: Scored[]; minValue: number } {
  const minValue = liquidityCut(state.tw.scored);
  return { candidates: pickCandidates(withDefFill(state.tw.scored, minValue), new Set(), 12, 3, 6, minValue), minValue };
}

/** 請 Claude 建議建倉或調整（背景執行，完成後在「自組」分頁看） */
/** Claude 建議用的資料（付費 API 和 Claude App 版用同一份，方便比較） */
export function etfAdviceInput(): EtfAdviceInput {
  const etf = state.aiEtf;
  const v = valuate(etf, etfPrice);
  const holdings = etfPositions(etf.trades).filter((p) => p.shares > 0)
    .map((p) => ({ ...p, price: etfPrice(p.code), stop: stopOf(p, etf.stops).stop, rating: etfRating(p.code), score: findScored(p.code)?.score }));
  const held = new Set(holdings.map((h) => h.code));
  // 候選：App「買入」的高分股，每個產業最多 3 檔、全部最多 12 檔，已持有的不重複（持股那邊有最新價格）
  const minValue = liquidityCut(state.tw.scored);
  const candidates = pickCandidates(withDefFill(state.tw.scored.filter((x) => !held.has(x.code)), minValue), held, 12, 3, 6, minValue);
  const today = taipeiToday();
  const asOf = state.tw.asOf;
  return {
    today: `${today.slice(0, 4)}/${today.slice(4, 6)}/${today.slice(6)}`, budget: v.invested, cash: Math.max(0, v.cash - Math.max(0, etf.cashReserve ?? 0)), nav: v.nav, holdings, candidates, minValue,
    dataDate: asOf ? prettyW(asOf) : undefined, orderDate: asOf ? prettyW(orderDay(asOf)) : undefined,
  };
}

export async function startEtfAdvice() {
  const input = etfAdviceInput();
  const key = `aietf:${Date.now()}`;
  const prev = state.aiEtf;
  await saveAiEtf({ ...prev, planKey: key, fillFrom: "api", planAsOf: state.tw.asOf, planAt: Date.now() });
  await startAiJob({ key, kind: "aietf", title: input.holdings.length ? "自組 ETF 檢視調整" : "自組 ETF 建倉建議" },
    async (onProgress) => {
      try { return await aiEtfAdvice(state.settings.apiKey, input, onProgress); }
      catch (e) {
        // 這次失敗：還沒套用的上一份建議要留著，不能被指向一份不存在的報告
        await saveAiEtf({ ...state.aiEtf, planKey: prev.planKey, fillFrom: prev.fillFrom, planAsOf: prev.planAsOf, planAt: prev.planAt });
        throw e;
      }
    });
}

/** 貼回 Claude App（Pro 訂閱）的回覆，存起來和付費 API 版比較 */
export async function saveProReply(text: string) {
  const key = `aietfpro:${Date.now()}`;
  await saveReport(key, { text: text.trim(), sources: [], model: "Claude App（Pro 訂閱）", at: Date.now() });
  // 同一個資料日貼的回覆都留著（最多 3 份），用來比對哪些交易重複出現；換了資料日就重新算
  const e = state.aiEtf, same = e.proAsOf === state.tw.asOf;
  const prevKeys = same ? (e.proKeys ?? (e.proKey ? [e.proKey] : [])) : [];
  await saveAiEtf({ ...e, proKey: key, proKeys: [...prevKeys, key].slice(-3), proAsOf: state.tw.asOf, proAt: Date.now() });
}

export async function setEtfFillFrom(fillFrom: "api" | "pro") {
  await saveAiEtf({ ...state.aiEtf, fillFrom });
}

// ---------- 大盤弱勢標註（11/24 使用者選）----------
// 2018～2021 回測：0050 收盤跌破 20 日線那天的「買入」推薦，持有 10 天平均 −0.41%（大盤強時 +1.00%），輸 0050 約 0.9%。
// 所以這時在選股「買入」清單上方提醒先觀察或減量，推薦績效也標出這些日子推薦的股票。
let regimeDay = "";
export async function ensureMarketRegime(): Promise<void> {
  const today = taipeiToday();
  if (regimeDay === today + (taipeiHour() >= 15 ? "c" : "")) return;
  regimeDay = today + (taipeiHour() >= 15 ? "c" : "");
  try {
    const bars = (await twHistory(fetcher, kv, "0050", "TWSE", 7, Date.now(), undefined, true)).filter((b) => Number.isFinite(b.close) && b.close > 0);
    if (bars.length < 21) return;
    const weakDays: string[] = [];
    let last: State["mktRegime"];
    for (let i = 19; i < bars.length; i++) {
      const ma20 = bars.slice(i - 19, i + 1).reduce((a, b) => a + b.close, 0) / 20;
      const weak = bars[i].close < ma20;
      if (weak) weakDays.push(bars[i].date);
      last = { asOf: bars[i].date, close: bars[i].close, ma20, weak, weakDays };
    }
    if (last) set({ mktRegime: { ...last, weakDays } });
  } catch { regimeDay = ""; /* 抓不到就不標註，下次再試 */ }
}

