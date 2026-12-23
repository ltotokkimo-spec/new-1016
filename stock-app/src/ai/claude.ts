import { repairJson } from "../engine/aiEtf";
// Claude AI：照片辨識持股、個股深度解析、國內外數據解讀。
// 金鑰只存在你的手機裡，直接從手機呼叫 Anthropic API。
import Anthropic from "@anthropic-ai/sdk";
import type { Holding, Scored, SectorStat } from "../engine/score";
import type { MacroQuote } from "../data/us";
import { isEtf } from "../data/tw";

export const MODEL = "claude-opus-5-5";
const BETAS = ["server-side-fallback-2026-07-01"];

export class AiError extends Error {
  /** 這次呼叫已經被收的費用（失敗也要記帳） */
  costUsd?: number;
}

export function client(apiKey: string) {
  if (!apiKey) throw new AiError("尚未設定 Claude API 金鑰，請到「設定」貼上金鑰");
  return new Anthropic({ apiKey, dangerouslyAllowBrowser: true, timeout: 5 * 60_000, maxRetries: 2 });
}

/** 把 SDK 的錯誤轉成看得懂的中文 */
export function explainError(e: unknown): string {
  if (e instanceof AiError) return e.message;
  if (e instanceof Anthropic.AuthenticationError) return "API 金鑰無效，請到「設定」確認金鑰是否貼對";
  if (e instanceof Anthropic.PermissionDeniedError) return "這把 API 金鑰沒有使用權限，請到 Anthropic Console 檢查";
  if (e instanceof Anthropic.RateLimitError) return "請求太頻繁或額度用完，請稍後再試，或到 Anthropic Console 查看用量";
  if (e instanceof Anthropic.BadRequestError) return `請求格式有誤：${e.message}`;
  if (e instanceof Anthropic.APIConnectionError) return "連不到 Anthropic，請確認手機網路";
  if (e instanceof Anthropic.APIError && (e.status ?? 0) >= 500) return "Anthropic 服務暫時忙碌，請稍後再試";
  return e instanceof Error ? e.message : String(e);
}

export interface Source { title: string; url: string }
export interface AiReport { text: string; sources: Source[]; model: string; at: number; costUsd?: number; queries?: string[]; fetched?: string[] }

// Claude Opus 5.5 價格：輸入 $4、輸出 $20（每百萬 tokens），快取讀取 $0.20、寫入 $5；網路搜尋每次 $0.01
export function costOf(u: any): number {
  if (!u) return NaN;
  return ((u.input_tokens ?? 0) * 4 + (u.output_tokens ?? 0) * 20 + (u.cache_read_input_tokens ?? 0) * 0.2 + (u.cache_creation_input_tokens ?? 0) * 5) / 1e6
    + (u.server_tool_use?.web_search_requests ?? 0) * 0.01;
}

export function collect(msg: Anthropic.Beta.BetaMessage): AiReport {
  if (msg.stop_reason === "refusal") throw new AiError("Claude 這次沒有回答，請換個方式再試一次");
  let text = "";
  const sources = new Map<string, Source>();
  const queries: string[] = [], fetched: string[] = [];
  for (const b of msg.content as any[]) {
    // 記下 Claude 搜尋過的關鍵字與讀過的網頁，報告最後列出來
    if (b.type === "server_tool_use" && b.name === "web_search" && typeof b.input?.query === "string") queries.push(b.input.query);
    if (b.type === "server_tool_use" && b.name === "web_fetch" && typeof b.input?.url === "string") fetched.push(b.input.url);
    if (b.type === "text") {
      text += b.text;
      for (const c of b.citations ?? []) {
        if (c.type === "web_search_result_location") sources.set(c.url, { title: c.title ?? c.url, url: c.url });
      }
    } else if (b.type === "web_search_tool_result" && Array.isArray(b.content)) {
      for (const r of b.content) if (r.type === "web_search_result" && !sources.has(r.url)) sources.set(r.url, { title: r.title, url: r.url });
    }
  }
  if (!text.trim()) { const err = new AiError("Claude 沒有產生內容，請再試一次"); err.costUsd = costOf(msg.usage); throw err; }
  // 回覆被截斷或搜尋次數用完而中斷：照存，但要明講內容可能不完整
  if (msg.stop_reason === "max_tokens" || (msg.stop_reason as string) === "pause_turn") text += "\n\n⚠️ 這份回覆在中途被截斷（超過長度或搜尋次數上限），內容可能不完整，建議重新產生一次。";
  return { text: text.trim(), sources: [...sources.values()].slice(0, 12), model: msg.model, at: Date.now(), costUsd: costOf(msg.usage), queries, fetched };
}

const SYSTEM = `你是台灣投資人的私人研究助理，用繁體中文、台灣慣用語回答。
- 先講結論，再講理由；數字要具體（日期、百分比、張數、金額）。
- 「籌碼與技術數據」是 App 從證交所、櫃買中心、Nasdaq 實際抓到的資料，以它為準；新聞與經濟數據用網路搜尋查證，並註明日期與來源。
- 搜尋時優先找最近 7 天的消息與數據發表（例如美國 CPI、非農、Fed 利率決議、台灣出口與外銷訂單、央行、法說會、月營收）。
- 評等只能是「買入」「觀望」「離場」三選一，寫在第一行，格式：評等：買入（ETF 例外：不給買賣評等，第一行寫「評等：參考」）
- 最後一行加上：以上為研究參考，非投資建議。`;

function fmtPct(x: number) {
  return Number.isFinite(x) ? `${x >= 0 ? "+" : ""}${(x * 100).toFixed(1)}%` : "無資料";
}

export function stockBrief(s: Scored, holding?: Holding): string {
  const lines = [
    `${isEtf(s.code) ? "ETF" : "股票"}：${s.name}（${s.code}，${s.market === "US" ? "美股" : s.market === "TPEX" ? "上櫃" : "上市"}，${s.sector}）`,
    `收盤價：${s.close}`,
    `當日成交金額：${s.market === "US" ? `${(s.value / 1e6).toFixed(0)} 百萬美元` : `${(s.value / 1e8).toFixed(2)} 億元`}`,
    ...(s.foreignRatio5 !== undefined && Number.isFinite(s.foreignRatio5) ? [`外資 5 日買賣超金額約佔 5 日成交金額 ${(s.foreignRatio5 * 100).toFixed(1)}%（以當日成交金額估算）`] : []),
    `報酬：近1週 ${fmtPct(s.ret1w)}、近1月 ${fmtPct(s.ret1m)}、近3月 ${fmtPct(s.ret3m)}`,
    `App 評分：${s.score}/100（動能 ${Math.round(s.momentum * 100)}、${s.market === "US" ? "趨勢" : "籌碼"} ${Math.round(s.flow * 100)}、族群 ${Math.round(s.sectorScore * 100)}），${s.refOnly ? "ETF 不給規則評等（分數只供參考）" : `規則評等：${s.rating}`}`,
    ...s.reasons.map((r) => `- ${r}`),
  ];
  if (holding) lines.push(`我持有 ${holding.shares} 股，平均成本 ${holding.cost}`);
  return lines.join("\n");
}

// ---------- 進度：從串流事件算出「正在做什麼」 ----------
export interface AiProgress {
  phase: "start" | "thinking" | "searching" | "fetching" | "reading" | "writing";
  searches: number; // 已送出的網路搜尋次數
  lastQuery?: string; // 最近一次搜尋的關鍵字
  chars: number; // 已寫出的字數
  section?: string; // 正在寫的段落，例如「3. 近期新聞與公司事件」
}
export type OnProgress = (p: AiProgress) => void;

export interface ProgressScratch { json: Record<number, string>; tail: string }
export const newProgress = (): { p: AiProgress; scratch: ProgressScratch } => ({ p: { phase: "start", searches: 0, chars: 0 }, scratch: { json: {}, tail: "" } });

/** 純函式：吃一個串流事件，回傳新的進度（方便單元測試） */
export function nextProgress(p: AiProgress, ev: any, scratch: ProgressScratch): AiProgress {
  if (ev?.type === "content_block_start") {
    const b = ev.content_block;
    if (b?.type === "thinking" || b?.type === "redacted_thinking") return { ...p, phase: "thinking" };
    if (b?.type === "server_tool_use" && b.name === "web_search") {
      scratch.json[ev.index] = "";
      const q = typeof b.input?.query === "string" && b.input.query ? b.input.query : undefined;
      return { ...p, phase: "searching", searches: p.searches + 1, lastQuery: q ?? p.lastQuery };
    }
    if (b?.type === "server_tool_use" && b.name === "web_fetch") return { ...p, phase: "fetching" };
    if (b?.type === "web_search_tool_result" || b?.type === "web_fetch_tool_result") return { ...p, phase: "reading" };
    if (b?.type === "text") return { ...p, phase: "writing" };
    return p;
  }
  if (ev?.type === "content_block_delta") {
    const d = ev.delta;
    if (d?.type === "input_json_delta" && ev.index in scratch.json) { scratch.json[ev.index] += d.partial_json ?? ""; return p; }
    if (d?.type === "text_delta" && typeof d.text === "string") {
      scratch.tail = (scratch.tail + d.text).slice(-600);
      // 找最後一個段落標題：「3. 近期新聞…」「### 3. …」「**3. …**」
      const heads = [...scratch.tail.matchAll(/(?:^|\n)\s*(?:#{1,4}\s*)?\**\s*(\d{1,2})[.、．]\s*([^\n*]{2,24})/g)];
      const h = heads[heads.length - 1];
      const section = h ? `${h[1]}. ${h[2].trim().replace(/[：:]$/, "")}` : p.section;
      return { ...p, phase: "writing", chars: p.chars + d.text.length, section };
    }
    return p;
  }
  if (ev?.type === "content_block_stop" && ev.index in scratch.json) {
    try {
      const q = JSON.parse(scratch.json[ev.index] || "{}")?.query;
      delete scratch.json[ev.index];
      if (typeof q === "string" && q) return { ...p, lastQuery: q };
    } catch { delete scratch.json[ev.index]; }
    return p;
  }
  return p;
}

async function run(apiKey: string, prompt: string, maxSearches: number, onProgress?: OnProgress, fetchUrls: string[] = []): Promise<AiReport> {
  const c = client(apiKey);
  const stream = c.beta.messages.stream({
    model: MODEL,
    max_tokens: 32000,
    betas: BETAS,
    fallbacks: "default",
    thinking: { type: "adaptive" },
    output_config: { effort: "medium" },
    system: SYSTEM,
    tools: [
      { type: "web_search_20260209", name: "web_search", max_uses: maxSearches, user_location: { type: "approximate", country: "TW", timezone: "Asia/Taipei" } },
      // 使用者貼的新聞網址：讓 Claude 直接讀那篇文章（只能讀對話裡出現過的網址）
      ...(fetchUrls.length ? [{ type: "web_fetch_20260209" as const, name: "web_fetch" as const, max_uses: fetchUrls.length + 1 }] : []),
    ],
    messages: [{ role: "user", content: prompt }],
  });
  if (onProgress) {
    let { p, scratch } = newProgress();
    let last = 0;
    onProgress(p);
    for await (const ev of stream) {
      const n = nextProgress(p, ev, scratch);
      // 文字每個 token 都會來，畫面最多每 0.4 秒更新一次；階段、搜尋、段落變了就馬上更新
      const changed = n.phase !== p.phase || n.searches !== p.searches || n.lastQuery !== p.lastQuery || n.section !== p.section;
      p = n;
      if (changed || Date.now() - last > 400) { last = Date.now(); onProgress(p); }
    }
  }
  return collect(await stream.finalMessage());
}

/** 使用者貼的網址：只留 http(s)，最多 3 個 */
export function parseUrls(text: string): string[] {
  // 分享出來的網址都是英數字（中文會被編碼成 %XX），遇到中文或全形標點就是網址結束
  return [...new Set((text.match(/https?:\/\/[A-Za-z0-9\-._~:/?#@!$&'*+,;=%]+/g) ?? []).map((u) => u.replace(/[.,;:!?]+$/, "")))].slice(0, 3);
}

const urlBlock = (urls: string[]) => urls.length
  ? `\n\n【我想請你一起讀的新聞】\n${urls.map((u) => `- ${u}`).join("\n")}\n請先用 web_fetch 讀完這些文章，把重點（日期、來源、和這檔股票有關的內容）寫進第 3 段，並說明是否影響評等。`
  : "";

export function analyzeStock(apiKey: string, s: Scored, today: string, holding?: Holding, onProgress?: OnProgress, urls: string[] = []) {
  if (s.refOnly) return analyzeEtf(apiKey, s, today, holding, onProgress, urls);
  const prompt = `今天是 ${today}。請分析這檔股票，並給我評等。

【籌碼與技術數據】
${stockBrief(s, holding)}

請用以下段落回答（每段 2~5 點，條列）：
1. 評等與一句話結論
2. 動能與籌碼解讀（用上面的數據，說明外資／族群是否支持）
3. 近期新聞與公司事件（搜尋最近消息：法說會、營收、訂單、產品；也要搜尋提到這檔股票的產業文章、外資或投信報告與目標價。以最近 3 天的台灣財經媒體為優先，例如工商時報、經濟日報、鉅亨網、MoneyDJ，並寫出每則新聞的日期與來源）
4. 國內外數據發表的影響（搜尋最近一週發表的總經數據與央行動態，說明對這檔股票的影響）
5. 風險與觀察重點（什麼情況要改變評等，例如跌破哪個價位或外資轉賣）${holding ? "\n6. 針對我的持股：續抱、加碼、減碼或停損的建議" : ""}${urlBlock(urls)}`;
  return run(apiKey, prompt, 12, onProgress, urls);
}

/** ETF：不給買入／觀望／離場，改說明成分、配息、適合的持有方式 */
function analyzeEtf(apiKey: string, s: Scored, today: string, holding?: Holding, onProgress?: OnProgress, urls: string[] = []) {
  const prompt = `今天是 ${today}。請分析這檔 ETF。這是 ETF，不要給「買入／觀望／離場」評等，第一行固定寫：評等：參考

【籌碼與技術數據】
${stockBrief(s, holding)}

請用以下段落回答（每段 2~5 點，條列）：
1. 一句話說明這檔 ETF 的特性（追蹤什麼、適合長期還是波段）
2. 成分股與產業集中度、費用率、規模（搜尋最新資料）
3. 配息：最近幾次配息金額、殖利率、除息日，以及是否有填息
4. 近期表現與外資動向解讀（用上面的數據），和同類 ETF 比較
5. 國內外數據發表的影響與主要風險（例如利率、匯率、成分股集中）${holding ? "\n6. 針對我的持股：是否適合續抱、要注意什麼（不要給買入／離場評等）" : ""}${urlBlock(urls)}`;
  return run(apiKey, prompt, 12, onProgress, urls);
}

export function marketBrief(apiKey: string, today: string, sectorsTw: SectorStat[], sectorsUs: SectorStat[], macro: MacroQuote[], top: Scored[], onProgress?: OnProgress) {
  const sec = (xs: SectorStat[]) =>
    xs.slice(0, 12).map((s) => `${s.sector}：近1週 ${fmtPct(s.ret1w)}、近1月 ${fmtPct(s.ret1m)}、${s.rotation}${Number.isFinite(s.foreignValue5) ? `、外資5日 ${(s.foreignValue5 / 1e8).toFixed(1)} 億` : ""}`).join("\n");
  const prompt = `今天是 ${today}。請幫我整理今天的國內外市場重點。

【台股族群強弱（App 計算）】
${sec(sectorsTw) || "無資料"}

【美股產業強弱（App 計算）】
${sec(sectorsUs) || "無資料"}

【國際指標報價】
${macro.map((m) => `${m.name}：${m.last}${Number.isFinite(m.changePct) ? `（${m.changePct >= 0 ? "+" : ""}${m.changePct}%）` : "（尚未開盤）"}`).join("\n") || "無資料"}

【App 評分前段班】
${top.slice(0, 10).map((s) => `${s.name}(${s.code}) ${s.score}分 ${s.rating}`).join("、")}

請用以下段落回答（條列、具體）：
1. 一句話總結今天的市場氣氛
2. 最近一週國內外重要數據發表與解讀（搜尋：美國 CPI/PCE/非農/零售銷售、Fed 與台灣央行、台灣出口與外銷訂單、PMI；寫出公布日期、實際值與預期值）
3. 接下來一週要注意的數據與事件（日期）
4. 族群輪動解讀：資金從哪裡流到哪裡、外資動向
5. 操作建議：哪些族群偏多、哪些要避開`;
  return run(apiKey, prompt, 12, onProgress);
}

// ---------- 照片辨識持股 ----------
const HOLDING_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["holdings", "note"],
  properties: {
    holdings: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["code", "name", "market", "shares", "cost"],
        properties: {
          code: { type: "string", description: "台股 4 碼代號或美股代號，如 2330、AAPL；看不到代號時填空字串" },
          name: { type: "string" },
          market: { type: "string", enum: ["TW", "US"] },
          shares: { type: "number", description: "持有股數（1 張 = 1000 股；截圖寫張數要換算成股）" },
          cost: { type: "number", description: "每股平均成本；只有總成本時除以股數；看不到時填 0" },
        },
      },
    },
    note: { type: "string", description: "辨識不確定的地方，沒有就填空字串" },
  },
} as const;

export interface ImportedHolding { code: string; name: string; market: "TW" | "US"; shares: number; cost: number }

export async function holdingsFromImage(apiKey: string, base64: string, mediaType: "image/jpeg" | "image/png" | "image/webp"): Promise<{ holdings: ImportedHolding[]; note: string; costUsd: number }> {
  const c = client(apiKey);
  const msg = await c.beta.messages.create({
    model: MODEL,
    max_tokens: 16000,
    betas: BETAS,
    fallbacks: "default",
    output_config: { effort: "medium", format: { type: "json_schema", schema: HOLDING_SCHEMA as any } },
    messages: [{
      role: "user",
      content: [
        { type: "image", source: { type: "base64", media_type: mediaType, data: base64 } },
        { type: "text", text: "這是我的證券 App 庫存截圖。請列出每一檔持股的代號、名稱、市場、股數與每股平均成本。只列截圖裡看得到的股票，不要猜。" },
      ],
    }],
  });
  if (msg.stop_reason === "refusal") throw new AiError("Claude 無法辨識這張圖片，請換一張清楚的庫存截圖");
  const text = msg.content.map((b) => (b.type === "text" ? b.text : "")).join("");
  try {
    const parsed = JSON.parse(text);
    return { holdings: parsed.holdings ?? [], note: parsed.note ?? "", costUsd: costOf(msg.usage) };
  } catch {
    throw new AiError("辨識結果格式不正確，請再試一次");
  }
}

/** 用 Claude App（使用者的訂閱，免費）辨識庫存截圖的提問（11/12 使用者：拿掉付費的照片匯入） */
export function holdingsAppPrompt(broker: string): string {
  return `我附上一張${broker}證券 App 的「庫存」截圖（可以一次附多張）。請辨識每一檔持股的代號、名稱、市場、股數與每股平均成本，只列截圖裡看得到的股票，不要猜。
- 股數：1 張 = 1000 股；截圖寫張數要換算成股。
- 每股平均成本：只有總成本時除以股數；看不到就填 0。
- 市場：台股填 TW，美股填 US。
- 看不清楚的地方寫在 note。

只回這個 JSON（不用其他說明）：
\`\`\`json
{"holdings":[{"code":"2330","name":"台積電","market":"TW","shares":1000,"cost":580.5}],"note":""}
\`\`\``;
}

/** 解析 Claude App 回覆的持股 JSON（複製時被截斷或格式小錯也盡量讀出來） */
export function parseHoldingsReply(text: string): { holdings: ImportedHolding[]; note: string } | null {
  const blocks = [...text.matchAll(/```(?:json)?\s*([\s\S]*?)(?:```|$)/g)].map((m) => m[1]);
  const cands = [...blocks, text.slice(text.indexOf("{"))].filter((x) => x && x.includes("{"));
  for (const c of cands.reverse()) {
    let j: any;
    try { j = JSON.parse(c.trim()); } catch { const r = repairJson(c.trim()); if (!r) continue; try { j = JSON.parse(r.json); } catch { continue; } }
    const arr = Array.isArray(j) ? j : j?.holdings ?? j?.stocks ?? j?.持股;
    if (!Array.isArray(arr)) continue;
    const holdings: ImportedHolding[] = arr.map((x: any) => {
      const code = String(x?.code ?? x?.代號 ?? "").trim().toUpperCase();
      const lots = Number(x?.lots ?? x?.張數);
      const shares = Number(x?.shares ?? x?.股數) || (lots > 0 ? lots * 1000 : 0);
      const market: "TW" | "US" = String(x?.market ?? "").toUpperCase() === "US" || /^[A-Z][A-Z.]{0,5}$/.test(code) ? "US" : "TW";
      return { code, name: String(x?.name ?? x?.名稱 ?? code).trim(), market, shares: Math.max(0, Math.round(shares)), cost: Number(x?.cost ?? x?.avgCost ?? x?.均價 ?? x?.成本) || 0 };
    }).filter((x: ImportedHolding) => x.code || x.name);
    if (holdings.length) return { holdings, note: String(j?.note ?? "").trim() };
  }
  return null;
}

/** 在手機上把照片縮到長邊 1600px、轉成 JPEG，省流量也省費用 */
export async function shrinkImage(file: File, maxSide = 1600): Promise<{ base64: string; mediaType: "image/jpeg" }> {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bmp.width * scale);
  canvas.height = Math.round(bmp.height * scale);
  canvas.getContext("2d")!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  const url = canvas.toDataURL("image/jpeg", 0.88);
  return { base64: url.slice(url.indexOf(",") + 1), mediaType: "image/jpeg" };
}

// ---------- 交給 Claude App（用使用者的訂閱，不扣 API 額度） ----------
/** 產生一段完整提問，帶著 App 的數據，請 Claude App 用網路搜尋與已連接的台股工具（MCP）查證 */
export function claudeAppPrompt(s: Scored, today: string, holding?: Holding): string {
  const etf = !!s.refOnly;
  const tools = s.market === "US"
    ? "請用網路搜尋查最近 7 天的新聞、財報與分析師看法。"
    : "如果你有連接台股資料工具（MCP，例如證交所／櫃買資料），請用它查這檔的每月營收、三大法人、融資融券與重大訊息；並用網路搜尋查最近 7 天的新聞與法說會。";
  const d = /^\d{8}$/.test(today) ? `${today.slice(0, 4)}/${today.slice(4, 6)}/${today.slice(6)}` : today;
  return `今天是 ${d}。我用「金雷達」App 篩選股票，請幫我分析這檔${etf ? " ETF" : "股票"}，用繁體中文、台灣用語回答。

【App 的數據】
${stockBrief(s, holding)}

${tools}

請用以下段落回答（條列、具體、寫出日期與來源）：
1. ${etf ? "一句話說明這檔 ETF 的特性（不要給買入／離場評等）" : "評等（買入／觀望／離場三選一）與一句話結論"}
2. ${etf ? "成分股、費用率、配息與填息" : "動能與籌碼解讀（外資、投信、融資）"}
3. 近期新聞與公司／產業事件
4. 國內外經濟數據與央行動態的影響
5. 風險與觀察重點（什麼價位或情況要改變看法）${holding ? "\n6. 針對我的持股的建議" : ""}

最後加上：以上為研究參考，非投資建議。`;
}

/** 持股分頁「用 Claude Pro 解析持股」（11/15 使用者）：帶著全部持股與 App 數據打開 Claude App，使用者在 Claude 看解析、直接追問，不用貼回 App */
export interface HoldBrief { code: string; name: string; market: "TW" | "US"; shares: number; cost: number; price: number; pnlPct: number; chg?: number; scored?: Scored }
export function holdingsReviewPrompt(rows: HoldBrief[], today: string, label: string): string {
  const d = /^\d{8}$/.test(today) ? `${today.slice(0, 4)}/${today.slice(4, 6)}/${today.slice(6)}` : today;
  const p1 = (x?: number) => (x === undefined || !Number.isFinite(x) ? "—" : `${x >= 0 ? "+" : ""}${(x * 100).toFixed(1)}%`);
  const lots = (x?: number) => (x === undefined || !Number.isFinite(x) ? "—" : `${x >= 0 ? "+" : ""}${Math.round(x / 1000).toLocaleString("en-US")}張`);
  const head = "| 代號 | 名稱 | 市場 | 股數 | 成本 | 現價 | 損益 | 今日 | 近1月 | App評等/分數 | 外資5日 | 族群 |";
  const line = (r: HoldBrief) => {
    const s = r.scored;
    const rate = !s ? "無評分" : s.refOnly ? `參考/${s.score}` : `${s.rating}/${s.score}`;
    return `| ${r.code} | ${r.name} | ${r.market === "US" ? "美股" : "台股"} | ${r.shares} | ${r.cost} | ${Number.isFinite(r.price) ? r.price : "—"} | ${p1(r.pnlPct)} | ${p1(r.chg)} | ${p1(s?.ret1m)} | ${rate} | ${r.market === "US" ? "—" : lots(s?.foreign5)} | ${s?.sector ?? "—"} |`;
  };
  return `今天是 ${d}。這是我「${label}」的全部持股（從「金雷達」App 帶過來的數據），請用繁體中文、台灣用語幫我做持股健檢。

${head}
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
${rows.map(line).join("\n")}

如果你有連接台股資料工具（MCP，例如證交所／櫃買資料），請用它查這些股票最近的三大法人、每月營收與重大訊息；並用網路搜尋查最近 7 天的新聞。數據有缺就說查不到，不要猜。

請依序回答（條列、具體、寫出日期與來源）：
1. 整體：產業與個股的集中度、風險最大的地方、和大盤比的位置
2. 逐檔：續抱／減碼／加碼／停損 四選一，一句理由，加上停損價或觀察價位
3. 最需要先處理的 1～3 檔，為什麼
4. 接下來一週要注意的事件（法說會、營收公布、除權息、國內外數據）

最後加上：以上為研究參考，非投資建議。之後我會在這個對話繼續追問。`;
}

/** 個股頁「問 Claude」：只帶股名與代號（不帶持股、成本、股數、模型分數），請 Claude 上網整理這檔的資訊 */
export function askClaudePrompt(s: { name: string; code: string; market: string; refOnly?: boolean }, today: string): string {
  const d = /^\d{8}$/.test(today) ? `${today.slice(0, 4)}/${today.slice(4, 6)}/${today.slice(6)}` : today;
  const place = s.market === "US" ? "美股" : s.market === "TPEX" ? "台灣上櫃" : "台灣上市";
  const etf = !!s.refOnly || (s.market !== "US" && /^00\d{2,4}[A-Z]?$/.test(s.code));
  const what = etf ? `${place} ETF` : `${place}股票`;
  const items = etf
    ? ["近期淨值與股價走勢、折溢價", "主要成分股與產業配置（最新公布）", "配息紀錄與最近一次配息、殖利率", "經理費、保管費等費用率，追蹤指數與規模", "近一週相關新聞與資金流向", "其他值得注意的資訊（風險、適合的持有方式）"]
    : ["近期股價走勢（近 1 週、1 個月、3 個月）", "公司主要業務與相關題材", "未來展望：營收、獲利、法說會、產業趨勢", "近一週新聞（每則寫日期與來源）", "其他相關資訊（法人動向、重大訊息、風險）"];
  return `今天是 ${d}。請用網路搜尋幫我整理${what}「${s.name}」（代號 ${s.code}）的最新資訊，用繁體中文、台灣用語回答：
${items.map((t, i) => `${i + 1}. ${t}`).join("\n")}

請條列、具體，寫出資料日期與來源；查不到就說查不到，不要猜。最後加上：以上為研究參考，非投資建議。`;
}

// 網址太長時手機瀏覽器可能打不開，改成只開新對話、靠剪貼簿貼上
export const claudeAppUrl = (prompt: string) => {
  const q = encodeURIComponent(prompt);
  return q.length > 7000 ? "https://claude.ai/new" : `https://claude.ai/new?q=${q}`;
};

// ---------- 自組 ETF：請 Claude 建議要買哪些、買幾股 ----------
export interface EtfHoldingBrief { code: string; name: string; shares: number; avgCost: number; price?: number; stop?: number; rating?: string; score?: number }

export interface EtfAdviceInput {
  today: string; budget: number; cash: number; nav: number;
  dataDate?: string; orderDate?: string; // 例如「10/16（五）」：收盤資料日、建議下單日
  holdings: EtfHoldingBrief[]; candidates: Scored[];
  minValue?: number; // 候選股的成交金額門檻（台幣，當日）
}

export function aiEtfAdvice(apiKey: string, p: EtfAdviceInput, onProgress?: OnProgress) {
  return run(apiKey, aiEtfPrompt(p), 12, onProgress);
}

/** 自組 ETF 的提問；forApp＝交給 Claude App（Pro 訂閱）用，多一段說明工具與回貼方式。兩邊數據與規則完全相同，方便比較 */
export function aiEtfPrompt(p: EtfAdviceInput, forApp = false): string {
  const review = p.holdings.some((h) => h.shares > 0);
  const lots = (x: number | undefined) => (x === undefined ? "無" : `${x >= 0 ? "+" : ""}${Math.round(x / 1000).toLocaleString("en-US")}張`);
  const row = (cells: (string | number)[]) => `| ${cells.join(" | ")} |`;
  const cand = [row(["代號", "名稱", "產業", "評等", "收盤", "分數", "週", "月", "外資5日"]), row(["---", "---", "---", "---", "---", "---", "---", "---", "---"]),
    ...p.candidates.map((s) => row([s.code, s.name, s.sector, s.rating, s.close, s.score, fmtPct(s.ret1w), fmtPct(s.ret1m), lots(s.foreign5)]))].join("\n");
  const holds = p.holdings.filter((h) => h.shares > 0);
  const hold = [row(["代號", "名稱", "股數", "成本", "現價(損益)", "停損", "App評等", "分數"]), row(["---", "---", "---", "---", "---", "---", "---", "---"]),
    ...holds.map((h) => row([h.code, h.name, h.shares, h.avgCost.toFixed(1), h.price ? `${h.price}(${fmtPct(h.price / h.avgCost - 1)})` : "無價", h.stop ?? "—", h.rating ?? "—", h.score ?? "—"]))].join("\n");
  const prompt = `今天是 ${p.today}。我要用新台幣 ${p.budget.toLocaleString()} 元做「自組 ETF」，會照你的建議真的下單。${p.dataDate ? `\n下面的價格與籌碼是 ${p.dataDate} 收盤後的資料；我會在 ${p.orderDate} 盤中用限價單下單，請以這天下單為前提給建議（例如參考價、不要追高的價位）。` : ""}
${review ? `組合淨值 ${Math.round(p.nav).toLocaleString()}，可用現金 ${Math.round(p.cash).toLocaleString()}。

【持股】
${hold}

請檢視這個組合，建議賣出、減碼或加碼哪些（沒必要就說維持不變）。` : `可用現金 ${Math.round(p.cash).toLocaleString()}，目前沒有持股。請建議第一次建倉的組合。`}

【候選股（App 已篩過，共 ${p.candidates.length} 檔，依分數排序${p.minValue ? `；只留當日成交金額 ≥ ${(p.minValue / 1e8).toFixed(1)} 億的大型股` : ""}）】
${cand}
${p.candidates.some((s) => s.rating === "觀望") ? "評等「觀望」＝不符合買入條件（例如近 1 週漲太多），因「買入」不足 6 檔才補進來，不是買入建議；要選它請說明理由。\n" : ""}
規則：${review ? "\n- 換股門檻：每檔持股除非「收盤跌破停損價」，或「有候選股分數比它高 10 分以上」，否則維持不變（動作填「不動」）。沒有符合這兩個條件就不要賣、不要換。\n- 賺錢續抱（11/30 回測：每週換股時把賺錢、還在 60 日線上的持股留著，1.4 年總報酬由 +52% 變 +101%）：持股現價高於成本、且收盤在 60 日線之上，就算有分數更高的候選股也不要換掉，動作填「不動」；只有收盤跌破停損價或跌破 60 日線才賣。請先查每檔持股的 60 日線，「不動」的理由寫出「賺 x%、在 60 日線上」。" : ""}
- 以候選股為主，也可加其他台股，但要一句話說明理由。
- 4～8 檔、至少 3 個產業、單檔不超過總資金 25%；股數用「股」（可零股）。
- 買進總額含手續費 0.1425% 不超過可用現金${review ? "（賣出的錢可以拿來買）" : ""}，留約 3～5% 現金。
- 上網查近 7 天的新聞、營收、外資報告再決定；來源只寫「日期＋媒體名」。

請簡短回答，全部不超過 400 字（表格不算），格式：
1. 一句話總結（這次${review ? "調整" : "建倉"}的主軸）
2. Markdown 表格，每檔一行，只放這 6 欄（手機螢幕窄）：| 順位 | 股票（代號 名稱） | ${review ? "動作（買／賣／不動）" : "動作（買）"} | 股數 | 金額（佔比） | 停損價 |
   買進「依優先順序」排列，順位 1 是最該先買的（我可能只先買前幾檔，前面幾檔要能單獨成立）；賣出與不動的順位填「—」
3. 理由：每檔一行條列，格式「名稱（信心高／中／低）：理由」，20 字內；信心＝你對這筆買賣的把握，沒把握就標「低」
4. 風險與出場條件（一兩句）
不要長篇新聞摘要。

最後附上 JSON 區塊（trades 只放要執行的買賣，買進依優先順序排、每筆買進都要給順位 rank（1＝最先買）與停損價 stop；每筆都加 cond：1～2 句「如果…→…」的條件，例如開盤跳空怎麼辦、到什麼價位調整；每筆都加 conf：信心「高」「中」或「低」${review ? "；holds 放「不動」持股，每檔一句續抱理由 why 與 1～2 句條件 cond" : ""}${review ? "；stops 放「不動」持股要更新的停損價，不用更新就省略" : ""}）：
\`\`\`json
{"trades":[{"code":"2330","side":"buy","shares":10,"stop":900,"rank":1,"conf":"高","reason":"一句話","cond":["開盤高於 1,020 → 不追"]}]${review ? ',"stops":{"2454":1100},"holds":{"2454":{"why":"一句話","cond":["跌破 1,100 → 賣出"]}}' : ""}}
\`\`\``;
  if (!forApp) return prompt;
  return `${prompt}

（請用繁體中文、台灣用語回答。如果你有連接台股資料工具（MCP，例如證交所／櫃買資料），請用它查營收、三大法人與重大訊息；並用網路搜尋查最近新聞。回答完我會把整段回覆貼回「金雷達」App 和另一份建議比較，所以最後的 JSON 區塊一定要有。）`;
}
