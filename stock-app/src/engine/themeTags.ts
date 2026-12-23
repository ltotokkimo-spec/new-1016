// 12/19 使用者要求（研究對話提供 app/theme-tags.json，試驗 62 題材雷達）：選股小卡顯示「題材＋目前熱度」，點標籤看該題材的相關股。
// 只做顯示，不進任何選股條件或分數（未驗證）。
import { weekdaysAfter } from "./disposalWatch";

export type ThemeRole = "core" | "related" | "edge";
export interface ThemeInfo { stage: string; vr?: number | null; br?: number | null; ex20?: number | null; ex5?: number | null; n?: number }
export interface ThemeMember { code: string; name: string; role: ThemeRole; heat?: number | null; ex20?: number | null; vr?: number | null; corr?: number }
export interface StockHeat { heat?: number | null; ex20?: number | null; vr?: number | null; industry?: string }
/** 12/20 官方產業別熱度（跟人工題材分開）；top＝熱度前 15 檔 */
export interface IndustryInfo { n?: number; heat?: number | null; vr?: number | null; br?: number | null; ex20?: number | null; stage?: string; top?: { code: string; name: string; heat?: number | null; ex20?: number | null; vr?: number | null }[] }
export interface ThemeTagsData { asOf: string; note?: string; themes: Record<string, ThemeInfo>; stocks: Record<string, { theme: string; role: ThemeRole }[]>; members?: Record<string, ThemeMember[]>; stockHeat?: Record<string, StockHeat>; industries?: Record<string, IndustryInfo> }

export const THEME_CAVEAT = "題材雷達只做顯示，不是買賣規則（試驗 62 驗證中）。歷史上🌱起步常是假突破，🔥主升較有延續性，⚠️過熱不宜追高。";
export const EDGE_NOTE = "沾邊＝走勢跟這個題材很像，但不在題材名單，是程式依股價算出來的，不代表公司真的做這個題材。";

/** 階段 → 顏色類別與熱度排序（過熱 > 主升 > 起步 > 平淡 > 退燒） */
export function stageKind(stage: string): { kind: "hot" | "up" | "start" | "flat" | "cool"; rank: number } {
  if (/過熱/.test(stage)) return { kind: "hot", rank: 5 };
  if (/主升/.test(stage)) return { kind: "up", rank: 4 };
  if (/起步/.test(stage)) return { kind: "start", rank: 3 };
  if (/退燒/.test(stage)) return { kind: "cool", rank: 1 };
  return { kind: "flat", rank: 2 };
}
const ROLE_RANK: Record<ThemeRole, number> = { core: 3, related: 2, edge: 1 };

/** asOf 可能是 2026-12-17 或 20261217，統一成 YYYYMMDD；格式不對回 "" */
export function themeAsOf(d: { asOf?: unknown } | undefined): string {
  const a = typeof d?.asOf === "string" ? d.asOf.replace(/-/g, "") : "";
  return /^\d{8}$/.test(a) ? a : "";
}

export function validThemeTags(d: any): d is ThemeTagsData {
  return !!d && !!themeAsOf(d) && !!d.themes && typeof d.themes === "object" && !!d.stocks && typeof d.stocks === "object";
}

/** 一檔股票的題材標籤：依 role（主要＞相關＞沾邊）、再依題材熱度排序；最多 max 個，其餘算 more。
 *  stale＝資料日比最近的台股資料日舊（標籤旁註明題材資料日；12/19 使用者要求不用淡色）；超過 5 個交易日就不顯示 */
export function themeTagsOf(d: ThemeTagsData | undefined, code: string, latest: string, max = 2): { tags: { theme: string; role: ThemeRole; stage: string; kind: ReturnType<typeof stageKind>["kind"] }[]; more: number; stale: boolean; asOf: string } | undefined {
  if (!d || !validThemeTags(d)) return undefined;
  const asOf = themeAsOf(d);
  const ref = /^\d{8}$/.test(latest) ? latest : asOf;
  if (weekdaysAfter(asOf, ref) > 5) return undefined;
  const list = (Array.isArray(d.stocks[code]) ? d.stocks[code] : []).filter((x) => x && typeof x.theme === "string" && d.themes[x.theme]);
  if (!list.length) return undefined;
  const all = list.map((x) => { const st = d.themes[x.theme].stage ?? ""; const k = stageKind(st); return { theme: x.theme, role: (ROLE_RANK[x.role] ? x.role : "related") as ThemeRole, stage: st, kind: k.kind, rank: k.rank }; })
    .sort((a, b) => ROLE_RANK[b.role] - ROLE_RANK[a.role] || b.rank - a.rank);
  return { tags: all.slice(0, max).map(({ rank: _r, ...t }) => t), more: Math.max(0, all.length - max), stale: asOf < ref, asOf };
}

/** 標籤上的字（12/24 使用者：縮短題材標籤）：「機器人 ⚠️過熱 題材93・相關」。平淡不寫階段（灰色標籤就是平淡）；「題材N」＝題材熱度，和「個股N」分開 */
export function themeTagText(t: { theme: string; stage: string; role: ThemeRole }, heat: number | null): string {
  const st = t.stage.replace(/^・/, "").trim();
  return [t.theme, st === "平淡" ? "" : st, heat === null ? "" : `題材${Math.round(heat)}`].filter(Boolean).join(" ") + (t.role === "core" ? "" : t.role === "edge" ? "・沾邊" : "・相關");
}
export const TAG_NOTE = "標籤縮寫：「題材N」＝題材熱度、「個股N」＝這檔自己的個股熱度（都是 0～100）；沒寫階段的灰色標籤＝平淡；「相關／沾邊」＝不是這個題材的主要股。";

/** 題材的數字說明：「量能 4.2 倍、89% 站上月線、20 日比 0050 多漲 57%」 */
export function themeStatsText(t: ThemeInfo | undefined): string {
  if (!t) return "";
  const out: string[] = [];
  if (typeof t.vr === "number" && Number.isFinite(t.vr)) out.push(`量能 ${t.vr.toFixed(1)} 倍`);
  if (typeof t.br === "number" && Number.isFinite(t.br)) out.push(`${Math.round(t.br * 100)}% 站上月線`);
  if (typeof t.ex20 === "number" && Number.isFinite(t.ex20)) out.push(`20 日比 0050 ${t.ex20 >= 0 ? "多漲" : "少漲"} ${Math.round(Math.abs(t.ex20) * 100)}%`);
  return out.join("、");
}

/** 題材相關股分三段（照檔案順序，已排好） */
export function themeGroups(d: ThemeTagsData | undefined, theme: string): { role: ThemeRole; label: string; rows: ThemeMember[] }[] {
  const ms = Array.isArray(d?.members?.[theme]) ? d!.members![theme].filter((m) => m && typeof m.code === "string") : [];
  return ([["core", "主要"], ["related", "相關"], ["edge", "沾邊"]] as const).map(([role, label]) => ({ role, label, rows: ms.filter((m) => m.role === role) })).filter((g) => g.rows.length);
}

/** 12/19 使用者：題材清單裡的股票依熱度高到低排（主要／相關／沾邊混排，每列標角色）；熱度相同時主要在前 */
export function themeMembersByHeat(d: ThemeTagsData | undefined, theme: string): ThemeMember[] {
  const ms = Array.isArray(d?.members?.[theme]) ? d!.members![theme].filter((m) => m && typeof m.code === "string") : [];
  const h = (m: ThemeMember) => (typeof m.heat === "number" && Number.isFinite(m.heat) ? m.heat : -1);
  return [...ms].sort((a, b) => h(b) - h(a) || ROLE_RANK[b.role] - ROLE_RANK[a.role]);
}

/** 題材熱度＝主要股熱度平均（沒有主要股時用全部相關股）；沒有任何熱度回 null */
export function themeHeat(d: ThemeTagsData | undefined, theme: string): number | null {
  const ms = Array.isArray(d?.members?.[theme]) ? d!.members![theme] : [];
  const ok = (m: ThemeMember) => typeof m?.heat === "number" && Number.isFinite(m.heat);
  const core = ms.filter((m) => m?.role === "core" && ok(m));
  const use = core.length ? core : ms.filter(ok);
  return use.length ? use.reduce((s, m) => s + (m.heat as number), 0) / use.length : null;
}

/** 族群頁「題材熱度」：全部題材依題材熱度高到低（相同時依階段：過熱＞主升＞起步＞平淡＞退燒） */
export function themeHeatList(d: ThemeTagsData | undefined): { theme: string; info: ThemeInfo; heat: number | null; kind: ReturnType<typeof stageKind>["kind"]; members: number }[] {
  if (!d?.themes) return [];
  return Object.entries(d.themes).filter(([, t]) => t && typeof t === "object").map(([theme, info]) => ({ theme, info, heat: themeHeat(d, theme), kind: stageKind(String(info.stage ?? "")).kind, rank: stageKind(String(info.stage ?? "")).rank, members: Array.isArray(d.members?.[theme]) ? d.members![theme].length : 0 }))
    .sort((a, b) => (b.heat ?? -1) - (a.heat ?? -1) || b.rank - a.rank).map(({ rank: _r, ...x }) => x);
}

/** 12/20 全市場個股熱度（stockHeat，0～100；不屬於任何題材的股票也有）；只做顯示。資料超過 5 個交易日舊就不顯示（和題材標籤同一規則） */
export function stockHeatOf(d: ThemeTagsData | undefined, code: string, latest: string): { heat: number; ex20?: number | null; vr?: number | null; stale: boolean } | undefined {
  const h = d?.stockHeat?.[code];
  if (!h || typeof h.heat !== "number" || !Number.isFinite(h.heat)) return undefined;
  const asOf = themeAsOf(d);
  const ref = /^\d{8}$/.test(latest) ? latest : asOf;
  if (!asOf || weekdaysAfter(asOf, ref) > 5) return undefined;
  return { heat: Math.max(0, Math.min(100, h.heat)), ex20: h.ex20, vr: h.vr, stale: asOf < ref };
}

/** 12/20 個股的官方產業別（stockHeat.industry）；資料超過 5 個交易日舊仍顯示（產業別不太會變） */
export function industryOf(d: ThemeTagsData | undefined, code: string): string | undefined {
  const v = d?.stockHeat?.[code]?.industry;
  return typeof v === "string" && v.trim() ? v.trim() : undefined;
}

/** 12/20 產業熱度清單：熱度高→低（同分看階段、再看檔數）；top 也依熱度高→低 */
export function industryHeatList(d: ThemeTagsData | undefined): { name: string; info: IndustryInfo; heat: number | null; kind: ReturnType<typeof stageKind>["kind"]; top: NonNullable<IndustryInfo["top"]> }[] {
  const num = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : null);
  return Object.entries(d?.industries ?? {})
    .filter(([, v]) => v && typeof v === "object")
    .map(([name, info]) => ({ name, info, heat: num(info.heat), kind: stageKind(info.stage ?? "").kind, rank: stageKind(info.stage ?? "").rank,
      top: (Array.isArray(info.top) ? info.top : []).filter((t) => t && t.code).slice().sort((a, b) => (num(b.heat) ?? -1) - (num(a.heat) ?? -1)) }))
    .sort((a, b) => (b.heat ?? -1) - (a.heat ?? -1) || a.rank - b.rank || (b.info.n ?? 0) - (a.info.n ?? 0))
    .map(({ rank: _r, ...x }) => x);
}

export interface ThemeSearchHit { code: string; name: string; heat: number | null; industry?: string; themes: { theme: string; role: ThemeRole; stage: string; kind: ReturnType<typeof stageKind>["kind"]; heat: number | null }[] }
/** 12/20 族群頁「題材熱度」的個股搜尋：輸入代號或名稱，列出這檔屬於哪些題材（角色、階段、題材熱度）與個股熱度；最多 limit 筆 */
export function themeSearch(d: ThemeTagsData | undefined, q: string, names: Record<string, string>, limit = 20): ThemeSearchHit[] {
  const k = q.trim().toUpperCase();
  if (!d || !k) return [];
  const nm: Record<string, string> = {};
  for (const ms of Object.values(d.members ?? {})) for (const m of ms ?? []) if (m?.code && m.name) nm[m.code] = m.name;
  for (const [c, n] of Object.entries(names)) if (n) nm[c] = n;
  const codes = new Set<string>([...Object.keys(d.stocks ?? {}), ...Object.keys(d.stockHeat ?? {})]);
  const hit = [...codes].filter((c) => c.toUpperCase().startsWith(k) || (nm[c] ?? "").toUpperCase().includes(k));
  hit.sort((a, b) => (a === k ? -1 : b === k ? 1 : 0) || ((nm[a] ?? "") === q.trim() ? -1 : (nm[b] ?? "") === q.trim() ? 1 : 0) || a.localeCompare(b));
  return hit.slice(0, limit).map((code) => {
    const h = d.stockHeat?.[code]?.heat;
    const themes = (d.stocks?.[code] ?? []).filter((x) => x && d.themes?.[x.theme]).map((x) => ({ theme: x.theme, role: x.role, stage: String(d.themes[x.theme].stage ?? ""), kind: stageKind(String(d.themes[x.theme].stage ?? "")).kind, heat: themeHeat(d, x.theme) }))
      .sort((a, b) => ROLE_RANK[b.role] - ROLE_RANK[a.role] || (b.heat ?? -1) - (a.heat ?? -1));
    return { code, name: nm[code] ?? code, heat: typeof h === "number" && Number.isFinite(h) ? h : null, industry: industryOf(d, code), themes };
  });
}
