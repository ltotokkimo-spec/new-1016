// 模型判讀（12/8）：研究對話每天收盤後算好的「模型：買進／觀望／不看好」標籤、使用者貼回的逐檔評語、「模型分析」按鈕。
// 自組ETF 的三本實單與「持股」分頁共用；獨立成一個檔案，避免 screens.tsx 和 aiEtf.tsx 互相引用。
import { useEffect, useState } from "preact/hooks";
import { refreshInsights, saveModelNotes, useStore } from "../store";
import { parseModelNotes, type ModelNote } from "../engine/aiEtf";
import { taipeiToday } from "../lib/dates";
import { copyText } from "../lib/copy";
import { readClipboard } from "../lib/clip";

/** 12/8 使用者：把最後的實單選股清單交給研究對話的模型解讀。只複製股名與代號（不含股數、價格、金額），再開研究對話，不經第三方。 */
// 12/17 使用者：研究對話換新時連結要跟著換、不必發版 → 由研究對話寫在 model-views.json 的 research_url（及 research_title）；
// 沒寫或格式不對才用這個預設（12/23 起的「金雷達AI模型-1223」）。
export const MODEL_ANALYSIS_URL = "https://claude.ai/code/session_01JrEEmZaN4TgWQQHgJdvucX";
export const RESEARCH_TITLE = "金雷達AI模型-1223";
export function researchLink(mv: { research_url?: string; research_title?: string } | undefined): { url: string; title: string; fromData: boolean } {
  const u = mv?.research_url;
  if (typeof u === "string" && /^https:\/\/claude\.ai\/code\/session_[A-Za-z0-9]{10,}$/.test(u)) return { url: u, title: (mv?.research_title || "").slice(0, 40) || u.slice(-8), fromData: true };
  return { url: MODEL_ANALYSIS_URL, title: RESEARCH_TITLE, fromData: false };
}
export function modelAnalysisText(codes: string[], name: (c: string) => string, today = taipeiToday(), kind?: string): string {
  const d = `${today.slice(0, 4)}-${today.slice(4, 6)}-${today.slice(6, 8)}`;
  return `【模型分析${kind ? `・${kind}` : ""}】${d} 名單：${codes.map((c) => `${name(c)}(${c})`).join("、")}`;
}
/** 12/17 研究對話要求（使用者同意，分帳戶列）：「模型分析・我的持股」複製文字附上每檔股數與均價，
 *  研究對話靠使用者貼上的文字算持股比例。只放進使用者自己複製的文字，App 不上傳。 */
export function holdingDetailText(rows: { account: string; name: string; code: string; shares: number; cost: number }[]): string {
  const ok = rows.filter((r) => r.shares > 0);
  if (!ok.length) return "";
  const cost = (x: number) => (Number.isFinite(x) ? String(Math.round(x * 100) / 100) : "—");
  return ["持股明細（帳戶｜股名(代號)｜股數｜均價）：", ...ok.map((r) => `${r.account}｜${r.name}(${r.code})｜${Math.round(r.shares)}｜${cost(r.cost)}`)].join("\n");
}
/** 貼回的評語 5 天內才算有效 */
export function freshNote(n: ModelNote | undefined, today = taipeiToday()): ModelNote | undefined {
  if (!n) return undefined;
  const ms = (x: string) => Date.parse(`${x.slice(0, 4)}-${x.slice(4, 6)}-${x.slice(6, 8)}`);
  return (ms(today) - ms(n.date)) / 86_400_000 <= 5 ? n : undefined;
}
/** 使用者貼回的逐檔文字評語（只存本機）：顯示在股名下面，超過 5 天不顯示 */
export function ModelNoteText({ code, card = false }: { code: string; card?: boolean }) {
  const n = useStore((s) => s.modelNotes?.[code]);
  if (!n) return card ? null : <ShapLine code={code} />;
  if (!freshNote(n)) return null;
  const label = n.stance === "buy" ? "買進" : n.stance === "sell" ? "不看好" : "觀望";
  // 持股卡片：標籤、日期、評語接在同一段（整張卡片寬度）；「模型為什麼這樣排」由卡片放在最下面
  if (card) return <div class="hc-text" data-testid="model-note"><span class={`mvtag ${n.stance}`} style={{ marginLeft: 0 }}>評語：{label}</span> <span class="muted num">{Number(n.date.slice(4, 6))}/{Number(n.date.slice(6, 8))}</span>　{n.text}</div>;
  return (
    <div style={{ fontSize: "12px", lineHeight: 1.6, fontWeight: 400, whiteSpace: "normal", margin: "3px 0" }} data-testid="model-note">
      <span class={`mvtag ${n.stance}`} style={{ marginLeft: 0 }}>評語：{label}</span> <span class="muted num">{Number(n.date.slice(4, 6))}/{Number(n.date.slice(6, 8))}</span>
      <div>{n.text}</div>
      <ShapLine code={code} />
    </div>
  );
}
/** SHAP 白話版（12/11 研究對話）：有 plus_d／minus_d（白話方向）就用，缺漏退回欄位名稱；加分＝拉高排名、扣分＝拉低排名，不代表利多或利空 */
export function shapLists(sh?: { plus?: string[]; minus?: string[]; plus_d?: string[]; minus_d?: string[] }): { plus: string[]; minus: string[] } {
  const pick = (d?: string[], f?: string[]) => ((d ?? []).filter(Boolean).length ? d! : (f ?? [])).filter(Boolean);
  return { plus: pick(sh?.plus_d, sh?.plus), minus: pick(sh?.minus_d, sh?.minus) };
}
export function ShapLine({ code, card = false }: { code: string; card?: boolean }) {
  const sh = useStore((s) => s.insights?.data.shap?.[code]);
  const { plus, minus } = shapLists(sh);
  if (!plus.length && !minus.length) return null;
  return (
    <details style={{ fontSize: "11.5px", lineHeight: 1.6, fontWeight: 400, margin: "2px 0" }} data-testid="model-shap" onClick={(e) => e.stopPropagation()}>
      <summary class="muted">模型為什麼這樣排{card ? "" : "（參考）"}</summary>
      <div class="muted" data-testid="model-shap-intro">加分＝這一項讓模型更看好；扣分＝這一項讓模型比較不看好。只說明模型怎麼算分，不代表利多或利空。</div>
      {plus.length > 0 && <div><span class="up">✅ 拉高排名：</span>{plus.join("、")}</div>}
      {minus.length > 0 && <div style={{ color: "var(--warn, #b45309)" }} data-testid="model-shap-minus"><b>⚠ 拉低排名：</b>{minus.join("、")}</div>}
      <div class="muted" data-testid="model-shap-dip">模型喜歡「跌深」，加分裡出現「在60日線下方、跌深」不代表已止跌。</div>
    </details>
  );
}
const daysOld = (d?: string) => {
  if (!d || !/^\d{8}$/.test(d.replace(/-/g, ""))) return 0;
  const x = d.replace(/-/g, "");
  const ms = (v: string) => Date.parse(`${v.slice(0, 4)}-${v.slice(4, 6)}-${v.slice(6, 8)}`);
  return Math.floor((ms(taipeiToday()) - ms(x)) / 86_400_000);
};
/** 風險溫度計（12/15 使用者，經模型對話）：標籤「第 N 級・等級名稱」，不顯示分數與舊的「次高」名稱；舊資料沒有 level 就用 bucketNo 對照 */
export const RISK_LEVELS = ["低風險", "偏低", "中等", "偏高", "高風險"] as const;
export type RiskTone = "green" | "yellow" | "red";
export const RISK_TONE: Record<RiskTone, { bg: string; fg: string }> = { green: { bg: "#e7f6ec", fg: "#15803d" }, yellow: { bg: "#fdf6dc", fg: "#a16207" }, red: { bg: "#fde8e8", fg: "#b91c1c" } };
export function riskLabel(r: { level?: string; bucketNo?: number }): { label: string; tone: RiskTone } | null {
  const n = Number(r.bucketNo);
  const lvl = r.level && (RISK_LEVELS as readonly string[]).includes(r.level) ? r.level : Number.isInteger(n) && n >= 1 && n <= 5 ? RISK_LEVELS[n - 1] : undefined;
  if (!lvl) return null;
  const no = Number.isInteger(n) && n >= 1 && n <= 5 ? n : RISK_LEVELS.indexOf(lvl as any) + 1;
  const tone: RiskTone = lvl === "低風險" || lvl === "偏低" ? "green" : lvl === "高風險" ? "red" : "yellow";
  return { label: `第 ${no} 級・${lvl}`, tone };
}
/** 大盤提醒摺疊卡（12/8 研究對話）：風險溫度計、預測市場事件指標、隔夜美股、40 日線；全是參考，不接任何下單規則 */
export function MarketAlertCard() {
  useEffect(() => { void refreshInsights(); }, []);
  const m = useStore((s) => s.insights?.data.market);
  const rows: { k: string; stale: boolean; node: any }[] = [];
  const old = (d?: string) => daysOld(d) > 3;
  const cv = (t?: string) => (t ? <div class="muted" style={{ fontSize: "11px" }}>{t}</div> : null);
  const when = (d?: string, stale = false) => (d ? <span class="muted num" style={{ fontSize: "11px", marginLeft: "4px" }}>{stale ? "資料過舊・" : ""}{d.length === 8 ? `${Number(d.slice(4, 6))}/${Number(d.slice(6, 8))}` : d}</span> : stale ? <span class="muted" style={{ fontSize: "11px" }}> 資料過舊</span> : null);
  if (m?.risk) { const rl = riskLabel(m.risk); rows.push({ k: "risk", stale: old(m.risk.asOf), node: <div><b>風險溫度計：</b>{rl && <span class="mvtag" style={{ marginLeft: 0, background: RISK_TONE[rl.tone].bg, color: RISK_TONE[rl.tone].fg, borderColor: RISK_TONE[rl.tone].fg }} data-testid="risk-level" data-tone={rl.tone}>{rl.label}</span>}{when(m.risk.asOf, old(m.risk.asOf))}<div data-testid="risk-text">{m.risk.text}</div>{cv(m.risk.caveat)}</div> }); }
  if (m?.poly) rows.push({ k: "poly", stale: old(m.poly.asOf), node: <div><b>預測市場事件指標：</b>{m.poly.bucket ?? ""}（只預測震盪大小，不預測方向）{when(m.poly.asOf, old(m.poly.asOf))}<div>{m.poly.text}</div>{cv(m.poly.caveat)}</div> });
  if (m?.overnight?.level) rows.push({ k: "overnight", stale: old(m.overnight.usDate), node: <div><b>隔夜美股燈號：</b>{m.overnight.level === "綠" ? "🟢" : m.overnight.level === "黃" ? "🟡" : m.overnight.level === "紅" ? "🔴" : ""}{m.overnight.level}{when(m.overnight.usDate, old(m.overnight.usDate))}{(m.overnight.reasons?.length ?? 0) > 0 && <div>{m.overnight.reasons!.join("、")}</div>}{cv(m.overnight.caveat)}</div> });
  if (m?.ma40?.below) rows.push({ k: "ma40", stale: old(m.ma40.asOf), node: <div><b>大盤 40 日線：</b>0050 在 40 日線下方{when(m.ma40.asOf, old(m.ma40.asOf))}{cv(m.ma40.caveat)}</div> });
  return (
    <div style={{ margin: "2px 0 8px" }} data-testid="market-alert">
      {rows.length > 0 && (
        <details style={{ fontSize: "12.5px", lineHeight: 1.6 }}>
          <summary class="muted" data-testid="market-alert-sum">大盤提醒（參考）：{rows.length} 項{rows.some((r) => r.stale) ? "・部分資料過舊" : ""}</summary>
          <div class="stack" style={{ gap: "6px", marginTop: "4px" }}>{rows.map((r) => <div key={r.k} data-testid={`market-alert-${r.k}`}>{r.node}</div>)}</div>
        </details>
      )}
      <div class="muted" style={{ fontSize: "11.5px", lineHeight: 1.6 }} data-testid="validation-note">已通過驗證的只有：依波動決定部位大小、換股門檻10分。其餘（模型票數、SHAP、風險溫度計、預測市場指標）都未通過交易驗證，僅供參考，不是買賣建議。</div>
    </div>
  );
}
export function ModelNotePaste() {
  const [msg, setMsg] = useState("");
  const [manual, setManual] = useState("");
  const apply = async (text: string) => {
    const p = parseModelNotes(text);
    if (!p) { setMsg("找不到評語：回覆最後要有 type 是 model-notes 的 json 區塊。可以請研究對話再附一次。"); return false; }
    await saveModelNotes(p);
    setMsg(`已存下 ${Object.keys(p.notes).length} 檔的評語（只存在這支手機）。`);
    setManual("");
    return true;
  };
  const paste = async () => {
    setMsg("正在讀剪貼簿…");
    try { await apply(await readClipboard(true)); } catch { setMsg("這支手機不讓 App 讀剪貼簿，請把回覆貼到下面的輸入框。"); }
  };
  return (
    <div class="stack" style={{ gap: "4px" }} data-testid="model-note-paste">
      <button class="btn secondary block" onClick={() => void paste()} data-testid="model-note-paste-btn">📥 貼上模型評語（從研究對話複製回覆後按）</button>
      {msg && <div class="muted" style={{ fontSize: "12.5px" }} data-testid="model-note-msg">{msg}</div>}
      <details><summary class="muted" style={{ fontSize: "12px" }}>讀不到剪貼簿時手動貼上</summary>
        <textarea rows={4} style={{ width: "100%" }} value={manual} onInput={(e) => setManual((e.currentTarget as HTMLTextAreaElement).value)} data-testid="model-note-manual" />
        <button class="btn secondary mini" disabled={!manual.trim()} onClick={() => void apply(manual)} data-testid="model-note-manual-save">儲存評語</button>
      </details>
    </div>
  );
}
export function ModelAnalysisButton({ codes, name, tid = "model-analysis", paste = false, kind, label = "模型分析", prefix, suffix }: { codes: string[]; name: (c: string) => string; tid?: string; paste?: boolean; kind?: string; label?: string; prefix?: string; suffix?: string }) {
  if (!codes.length) return null; // 這一種名單是空的就不顯示按鈕
  const [msg, setMsg] = useState("");
  // 12/17：「待買進分析」最前面一行放綜合首選，研究對話用來記錄成效
  const text = (prefix ? `${prefix}\n` : "") + modelAnalysisText(codes, name, undefined, kind) + (suffix ? `\n${suffix}` : "");
  const rl = researchLink(useStore((s) => s.modelViews?.data));
  return (
    <div class="stack" style={{ gap: "4px" }} data-testid="model-analysis-box">
      <a class="btn secondary block" href={rl.url} target="_blank" rel="noreferrer" data-testid={tid} data-research={rl.title}
        onClick={() => copyText(text, (ok) => setMsg(ok ? "已複製名單，貼到研究對話送出即可" : "複製失敗，請長按下面的文字手動複製"))}><ModelIcon />{label}（{codes.length} 檔・複製名單並開研究對話）</a>
      <div class="muted" style={{ fontSize: "11.5px" }} data-testid="model-analysis-target">開啟的研究對話：{rl.title}</div>
      {msg && <div class="muted" style={{ fontSize: "12.5px" }} data-testid="model-analysis-msg">{msg}</div>}
      <div class="muted num" style={{ fontSize: "11.5px", overflowWrap: "anywhere", whiteSpace: "pre-line" }} data-testid={`${tid}-text`}>{text}</div>
      {paste && <ModelNotePaste />}
    </div>
  );
}


/** 12/8 使用者：模型分析過的股票，在股名右邊標「模型：買進／觀望／賣出」（紅／黃／綠）；沒分析過、或分析超過 5 天的不標。只是模型的意見，不影響下單。 */
export function modelViewOf(mv: { asOf: string; views: Record<string, { stance: string; date?: string }> } | undefined, code: string, today = taipeiToday()) {
  const v = mv?.views?.[code] as ({ stance: "buy" | "watch" | "sell"; votes?: number; of?: number; rank?: number; note?: string; date?: string; vol_pct?: number }) | undefined;
  if (!v || !["buy", "watch", "sell"].includes(v.stance)) return undefined;
  const d = v.date ?? mv!.asOf;
  const ms = (x: string) => Date.parse(`${x.slice(0, 4)}-${x.slice(4, 6)}-${x.slice(6, 8)}`);
  if (!/^\d{8}$/.test(d) || !(((ms(today) - ms(d)) / 86_400_000) <= 5)) return undefined;
  return v;
}
/** 12/9 試驗 44（研究對話）：高波動（vol_pct ≥ 0.9）扣 1 票，只改顯示；缺 vol_pct 或沒有票的不扣。不是買賣規則，僅供參考。 */
export function voteView(v: { votes?: number; vol_pct?: number }): { shown?: number; orig?: number; deducted: boolean } {
  if (v.votes === undefined) return { deducted: false };
  const deducted = v.votes >= 1 && typeof v.vol_pct === "number" && v.vol_pct >= 0.9;
  return { shown: deducted ? Math.max(0, v.votes - 1) : v.votes, orig: v.votes, deducted };
}
/** 「模型」圖示：神經網路大腦（紫→粉漸層，12/8 使用者選的 B 款）；漸層 id 加前綴避免和頁面其他 id 撞名 */
// 12/14：原本每個圖示都是一份內嵌 SVG（漸層、id 重複），我的實單一頁有幾十個；模擬器的軟體繪圖在這頁整台當掉（第 4 台 12/8 起每次）。
// 改成全頁共用同一張圖（data URI，瀏覽器只解碼一次），外觀不變
const MODEL_ICON_SRC = `data:image/svg+xml;charset=utf-8,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="sr-model-grad" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7c3aed" /><stop offset="1" stop-color="#ec4899" /></linearGradient></defs><path d="M32 7c-5-2-12 0-14 6-7 0-11 7-8 13-5 4-4 12 2 15 0 7 7 11 13 9 3 5 7 7 7 7s4-2 7-7c6 2 13-2 13-9 6-3 7-11 2-15 3-6-1-13-8-13-2-6-9-8-14-6z" fill="url(#sr-model-grad)" opacity=".15" /><path d="M32 7c-5-2-12 0-14 6-7 0-11 7-8 13-5 4-4 12 2 15 0 7 7 11 13 9 3 5 7 7 7 7s4-2 7-7c6 2 13-2 13-9 6-3 7-11 2-15 3-6-1-13-8-13-2-6-9-8-14-6z" fill="none" stroke="url(#sr-model-grad)" stroke-width="3" /><g stroke="url(#sr-model-grad)" stroke-width="1.8" fill="none"><path d="M20 20L32 16 44 20M20 20l-4 12 8 10M44 20l4 12-8 10M24 42l8 8 8-8M32 16v14M20 20l12 10 12-10M16 32h32M32 30l-8 12M32 30l8 12" /></g><g fill="#fff" stroke="url(#sr-model-grad)" stroke-width="2.2"><circle cx="32" cy="16" r="3.2" /><circle cx="20" cy="20" r="3.2" /><circle cx="44" cy="20" r="3.2" /><circle cx="16" cy="32" r="3.2" /><circle cx="48" cy="32" r="3.2" /><circle cx="32" cy="30" r="3.6" /><circle cx="24" cy="42" r="3.2" /><circle cx="40" cy="42" r="3.2" /><circle cx="32" cy="50" r="3.2" /></g></svg>')}`;
export function ModelIcon() {
  return <img src={MODEL_ICON_SRC} width={16} height={16} alt="" aria-hidden="true" style={{ width: "1.1em", height: "1.1em", verticalAlign: "-0.2em", marginRight: "3px", flex: "none", display: "inline-block" }} data-testid="model-icon" />;
}
/** 模型判讀的免責小字：這個投票沒有通過交易驗證，只供參考（有任何一檔被標時顯示一次） */
export function ModelCaveat({ codes }: { codes: string[] }) {
  const mv = useStore((s) => s.modelViews?.data);
  if (!codes.some((c) => modelViewOf(mv, c))) return <MarketAlertCard />;
  return <><MarketAlertCard /><div class="muted" style={{ fontSize: "11.5px", lineHeight: 1.6, margin: "2px 2px 6px" }} data-testid="model-caveat"><ModelIcon />模型判讀：{mv?.caveat || "參考用：兩模型投票未通過交易驗證"}。「不看好」＝兩個模型都沒排進前 30%，不是賣出訊號。歷史對照：2 票 52.9%、0 票 47.9%。</div></>;
}
export function ModelTag({ code, note = false, quiet = false, brief = false }: { code: string; note?: boolean; quiet?: boolean; brief?: boolean }) {
  const mv = useStore((s) => s.modelViews?.data);
  const v = modelViewOf(mv, code);
  // 12/18 使用者：美股也要模型評分 → 研究對話在 model-views.json 用美股代號（AAPL…）提供時才顯示；沒有就什麼都不顯示（quiet，不標「模型未評」）
  if (!v && quiet) return null;
  if (!v) return voteClass(mv, code) === "none" ? <><UnratedTag code={code} />{note && <div class="muted" style={{ fontSize: "11.5px", lineHeight: 1.5, fontWeight: 400 }} data-testid="model-view-note">模型未評：{unratedWhy(code)}</div>}</> : null;
  const vo = voteOf(mv, code); // 12/11：立場與顏色一律用「扣高波動 1 票後」的票數，和選股分頁同一個函式（只改顯示）
  const stance = vo?.stance ?? v.stance;
  const label = stance === "buy" ? "買進" : stance === "sell" ? "不看好" : "觀望"; // 0 票只是兩模型都沒排前 30%，不是賣出訊號（研究對話建議用「不看好」）
  const d = v.date ?? mv?.asOf ?? "";
  const vv = voteView(v);
  const extra = [d.length === 8 ? `${Number(d.slice(4, 6))}/${Number(d.slice(6, 8))} 收盤判讀` : "", vv.shown !== undefined && v.of ? `${v.of} 個模型 ${vv.shown} 個看多${vv.deducted ? `（高波動已扣 1 票，原 ${vv.orig} 票・試驗 44，僅供參考）` : ""}` : "", v.rank ? `名次 ${v.rank}` : "", v.note ?? ""].filter(Boolean).join("・");
  return (
    <>
      <span class={`mvtag ${stance}`} data-testid="model-view" data-stance={stance}><ModelIcon />模型：{label}{vo?.deducted && !brief ? <span style={{ fontWeight: 400, marginLeft: "3px" }} data-testid="model-view-deducted">（高波動已扣 1 票，原 {vo.orig} 票）</span> : null}</span>
      {note && extra && <div class="muted" style={{ fontSize: "11.5px", lineHeight: 1.5, fontWeight: 400 }} data-testid="model-view-note">{extra}</div>}
    </>
  );
}


/** 選股清單的票數：回傳「顯示票數」（高波動已扣 1 票）與對應的看好／觀望／不看好；不在 model-views（例如美股）或資料過期回 undefined。只顯示，不是買賣規則。 */
export function voteOf(mv: Parameters<typeof modelViewOf>[0], code: string, today?: string): { shown: number; orig: number; deducted: boolean; stance: "buy" | "watch" | "sell" } | undefined {
  const v = modelViewOf(mv, code, today) as ({ votes?: number; vol_pct?: number }) | undefined;
  if (!v) return undefined;
  const vv = voteView(v);
  if (vv.shown === undefined || vv.orig === undefined) return undefined;
  return { shown: vv.shown, orig: vv.orig, deducted: vv.deducted, stance: vv.shown >= 2 ? "buy" : vv.shown === 1 ? "watch" : "sell" };
}
export const UNRATED_WHY = "成交量不足（近 20 日平均成交金額未達 5,000 萬），模型池沒有收錄，不代表看好或不看好";
/** 12/24：槓桿、反向、期貨型 ETF（代號結尾 L／R／U）成交量再大也不在模型池，原因要寫對，不能說成交量不足 */
export const unratedWhy = (code: string) => (/^00\d{2,4}[LRU]$/.test(code) ? "模型池沒有收錄槓桿、反向與期貨型 ETF，不代表看好或不看好" : UNRATED_WHY);
/** 12/14：模型票數分類。表本身在（5 天內）但代號不在表裡＝「none」模型未評；表沒載入、過期或美股＝undefined（什麼都不顯示） */
export function voteClass(mv: Parameters<typeof modelViewOf>[0], code: string, today = taipeiToday()): "buy" | "watch" | "sell" | "none" | undefined {
  if (!mv?.views || /^[A-Z]/.test(code)) return undefined;
  const ms = (x: string) => Date.parse(`${x.slice(0, 4)}-${x.slice(4, 6)}-${x.slice(6, 8)}`);
  if (!/^\d{8}$/.test(mv.asOf ?? "") || !(((ms(today) - ms(mv.asOf)) / 86_400_000) <= 5)) return undefined;
  const vo = voteOf(mv, code, today);
  if (vo) return vo.stance;
  return mv.views[code] ? undefined : "none";
}
/** 灰色小標「模型未評」：不在模型池，不是 0 票 */
export function UnratedTag({ code }: { code: string }) {
  return <span class="mvtag none" data-testid="vote-unrated" title={unratedWhy(code)}><ModelIcon />模型未評</span>;
}
/** 選股列的小標籤「2票／1票／0票」；高波動扣票時加註原票數。與原本買入／觀望／離場評等分開。 */
export function VoteTag({ code }: { code: string }) {
  const mv = useStore((s) => s.modelViews?.data);
  const v = voteOf(mv, code);
  if (!v) return voteClass(mv, code) === "none" ? <UnratedTag code={code} /> : null;
  return <span class={`mvtag ${v.stance}`} data-testid="vote-tag" data-votes={v.shown} data-stance={v.stance} title="模型票數：參考用，未通過交易驗證，不是買賣建議"><ModelIcon />{v.shown}票{v.deducted ? <span style={{ fontWeight: 400, marginLeft: "3px" }} data-testid="vote-deducted">（高波動已扣 1 票，原 {v.orig} 票）</span> : null}</span>;
}
