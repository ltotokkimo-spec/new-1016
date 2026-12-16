// 盤中資金／族群輪動（12/16 模型對話需求）：公開運算庫 intraday 分支的 intraday.json，台灣 09:00～13:50 約每 10～20 分鐘更新。
// 只做顯示：用即時成交量 × 價格推估成交金額、用漲跌判斷方向，不是精確資金流，也不是買賣訊號。
export const INTRADAY_FLOW_URL = "https://raw.githubusercontent.com/ltotokkimo-spec/gold-radar-compute/intraday/app/intraday.json";

export interface FlowStock { code: string; name: string; price?: number; chg?: number; value_e8?: number; core?: boolean }
export interface FlowGroup {
  name: string; n?: number; value_e8?: number; share?: number; normal_share?: number; vol_ratio?: number;
  up_ratio?: number; down_ratio?: number; chg_med?: number; heat?: number; int_delta?: number; d5_delta?: number; ret5?: number;
  stocks: FlowStock[]; now_stocks?: FlowStock[]; related?: FlowStock[];
}
export interface FlowMove { name: string; delta?: number; chg_med?: number; stocks: FlowStock[] }
export interface FlowRotation { headline: string; now_in: FlowMove[]; now_out: FlowMove[]; d5_in: FlowMove[]; d5_out: FlowMove[] }
export type FlowKind = "theme" | "industry";
export interface IntradayFlow {
  updated: string; date: string; session: string; interval_min?: number | null;
  market: { value_e8?: number; avg20_e8?: number; up?: number; down?: number; tracked?: number };
  views: Record<FlowKind, FlowGroup[]>;
  rotation: Record<FlowKind, FlowRotation>;
  explain: { heat?: string; vol_ratio?: string; int_delta?: string; d5_delta?: string; note?: string; core?: string };
}

const arr = <T,>(x: unknown, f: (y: any) => T | null): T[] => (Array.isArray(x) ? x.map(f).filter((y): y is T => y !== null) : []);
const num = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : undefined);
const stock = (s: any): FlowStock | null => (s && typeof s.code === "string" ? { code: s.code, name: String(s.name ?? s.code), price: num(s.price), chg: num(s.chg), value_e8: num(s.value_e8), core: typeof s.core === "boolean" ? s.core : undefined } : null);
const group = (g: any): FlowGroup | null => (g && typeof g.name === "string" ? {
  name: g.name, n: num(g.n), value_e8: num(g.value_e8), share: num(g.share), normal_share: num(g.normal_share), vol_ratio: num(g.vol_ratio),
  up_ratio: num(g.up_ratio), down_ratio: num(g.down_ratio), chg_med: num(g.chg_med), heat: num(g.heat), int_delta: num(g.int_delta), d5_delta: num(g.d5_delta), ret5: num(g.ret5),
  stocks: arr(g.stocks, stock), now_stocks: arr(g.now_stocks, stock), related: arr(g.related, stock),
} : null);
const move = (m: any): FlowMove | null => (m && typeof m.name === "string" ? { name: m.name, delta: num(m.delta), chg_med: num(m.chg_med), stocks: arr(m.stocks, stock) } : null);
const rot = (r: any): FlowRotation => ({ headline: String(r?.headline ?? ""), now_in: arr(r?.now_in, move), now_out: arr(r?.now_out, move), d5_in: arr(r?.d5_in, move), d5_out: arr(r?.d5_out, move) });

/** 檢查並整理 intraday.json；格式不對就丟錯（沿用上次的） */
export function parseIntradayFlow(j: any): IntradayFlow {
  if (!j || typeof j !== "object" || !/^\d{8}$/.test(String(j.date ?? "")) || !j.views) throw new Error("格式不對");
  return {
    updated: String(j.updated ?? ""), date: String(j.date), session: String(j.session ?? ""), interval_min: num(j.interval_min) ?? null,
    market: { value_e8: num(j.market?.value_e8), avg20_e8: num(j.market?.avg20_e8), up: num(j.market?.up), down: num(j.market?.down), tracked: num(j.market?.tracked) },
    views: { theme: arr(j.views.theme, group), industry: arr(j.views.industry, group) },
    rotation: { theme: rot(j.rotation?.theme), industry: rot(j.rotation?.industry) },
    explain: { heat: j.explain?.heat, vol_ratio: j.explain?.vol_ratio, int_delta: j.explain?.int_delta, d5_delta: j.explain?.d5_delta, note: j.explain?.note, core: j.explain?.core },
  };
}

/** 「1,234 億」；成交金額大於 1 億取整數，小於 1 億留 1 位小數（避免顯示 0 億） */
export const fmtE8 = (x?: number) => (x === undefined ? "—" : x >= 10 ? `${Math.round(x).toLocaleString()} 億` : `${x.toFixed(x >= 1 ? 1 : 2)} 億`);
