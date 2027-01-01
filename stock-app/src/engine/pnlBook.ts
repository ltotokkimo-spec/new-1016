// 1/1 使用者：持股頁加「損益表」。資料是私人庫的 pnl.json（研究對話記帳），App 只讀不寫，也不自己記賣出，避免重複。
// 只算口袋與元大的真實買賣；三本實單不算進來。
import { BROKERS, type Broker } from "./score";

export type Span = "month" | "quarter" | "half" | "year";
export const SPANS: { key: Span; label: string }[] = [{ key: "month", label: "月" }, { key: "quarter", label: "季" }, { key: "half", label: "半年" }, { key: "year", label: "年" }];
export interface PnlTrade {
  id: string; date: string; broker: Broker; side: "buy" | "sell"; code: string; name: string; shares: number;
  price?: number; amount?: number; fee: number; tax: number; est: boolean; cost?: number; pnl?: number; ret?: number;
}
export interface PnlBook { trades: PnlTrade[]; updatedAt: string; since: string; bad: number }

const num = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : undefined);
export function readPnl(json: any): { book?: PnlBook; err?: string } {
  if (!json || typeof json !== "object" || !Array.isArray(json.trades)) return { err: "損益檔的格式不對，讀不出來" };
  if (json.version !== 1) return { err: "損益檔的版本這一版 App 不認得，請先更新 App" };
  const seen = new Set<string>(), trades: PnlTrade[] = [];
  let bad = 0;
  for (const t of json.trades) {
    const shares = num(t?.shares), id = String(t?.id ?? "");
    if (!t || !/^\d{8}$/.test(String(t.date)) || !(t.side === "buy" || t.side === "sell") || !BROKERS.some((b) => b.key === t.broker) || !t.code || !(shares! > 0)) { bad++; continue; }
    if (id && seen.has(id)) continue; // 同一筆寫兩次只算一次
    if (id) seen.add(id);
    const cost = num(t.cost), pnl = t.side === "sell" ? num(t.pnl) : undefined;
    const base = num(t.costAmount) ?? (cost !== undefined ? cost * shares! : undefined);
    trades.push({ id, date: String(t.date), broker: t.broker, side: t.side, code: String(t.code), name: String(t.name ?? t.code).slice(0, 40), shares: shares!, price: num(t.price), amount: num(t.amount),
      fee: num(t.fee) ?? 0, tax: num(t.tax) ?? 0, est: t.est === true, cost, pnl, ret: pnl !== undefined && base! > 0 ? pnl / base! : undefined }); // % 自己用成本算，不靠檔案裡的 ret（單位可能不同）
  }
  trades.sort((a, b) => b.date.localeCompare(a.date));
  return { book: { trades, updatedAt: String(json.updatedAt ?? ""), since: /^\d{8}$/.test(String(json.since)) ? String(json.since) : trades[trades.length - 1]?.date ?? "", bad } };
}

/** 期間代號和 pnl.json 的 summary 同一種寫法：2026-12、2026Q4、2026H2、2026 */
export function spanKey(date: string, s: Span): string {
  const y = date.slice(0, 4), m = Number(date.slice(4, 6));
  return s === "month" ? `${y}-${date.slice(4, 6)}` : s === "quarter" ? `${y}Q${Math.ceil(m / 3)}` : s === "half" ? `${y}H${m <= 6 ? 1 : 2}` : y;
}
export function shiftSpan(key: string, s: Span, by: number): string {
  const y = Number(key.slice(0, 4)), per = s === "month" ? 12 : s === "quarter" ? 4 : s === "half" ? 2 : 1;
  const i = y * per + (per === 1 ? 0 : Number(key.slice(5)) - 1) + by, yy = Math.floor(i / per), n = i - yy * per + 1;
  return s === "month" ? `${yy}-${String(n).padStart(2, "0")}` : s === "quarter" ? `${yy}Q${n}` : s === "half" ? `${yy}H${n}` : String(yy);
}
export function spanLabel(key: string, s: Span): string {
  const y = key.slice(0, 4);
  return s === "month" ? `${y} 年 ${Number(key.slice(5))} 月` : s === "quarter" ? `${y} 年第 ${key.slice(5)} 季` : s === "half" ? `${y} 年${key.slice(5) === "1" ? "上" : "下"}半年` : `${y} 年`;
}

export interface PnlSum { pnl?: number; sells: number; wins: number; unknown: number; est: number; fees: number }
/** 已實現損益：只加算得出損益的賣出；一筆都算不出來時 pnl 是 undefined（畫面寫「—」，不寫 0） */
export function sumPnl(ts: PnlTrade[]): PnlSum {
  const sells = ts.filter((t) => t.side === "sell"), known = sells.filter((t) => t.pnl !== undefined);
  return { pnl: known.length ? known.reduce((a, t) => a + t.pnl!, 0) : undefined, sells: sells.length, wins: known.filter((t) => t.pnl! > 0).length, unknown: sells.length - known.length, est: sells.filter((t) => t.est).length, fees: ts.reduce((a, t) => a + t.fee + t.tax, 0) };
}
export const inSpan = (b: PnlBook, key: string, s: Span, broker?: Broker) => b.trades.filter((t) => spanKey(t.date, s) === key && (!broker || t.broker === broker));

/** 1/1 使用者：自訂日期（含頭尾兩天）。起日空白＝從開始記帳算、迄日空白＝到今天；前後填反了自動對調 */
export function rangeOf(from: string, to: string, since: string, today: string): { from: string; to: string } {
  const a = from || since || today, b = to || today;
  return a <= b ? { from: a, to: b } : { from: b, to: a };
}
export const inRange = (b: PnlBook, r: { from: string; to: string }) => b.trades.filter((t) => t.date >= r.from && t.date <= r.to);

/** 1/1 使用者：賺賠相抵、只看賺、只看賠。剛好 0 元與算不出損益的賣出只列在賺賠相抵；只看賺、只看賠由金額最大的排到最小 */
export type PnlMode = "net" | "win" | "loss";
export const PNL_MODES: { key: PnlMode; label: string }[] = [{ key: "net", label: "賺賠相抵" }, { key: "win", label: "只看賺" }, { key: "loss", label: "只看賠" }];
export function sellsBy(ts: PnlTrade[], mode: PnlMode): PnlTrade[] {
  const sells = ts.filter((t) => t.side === "sell");
  if (mode === "net") return sells;
  return sells.filter((t) => t.pnl !== undefined && (mode === "win" ? t.pnl > 0 : t.pnl < 0)).sort((a, b) => Math.abs(b.pnl!) - Math.abs(a.pnl!));
}

/** 讀不到損益檔的原因（白話） */
export function pnlError(code: string): string {
  switch (code) {
    case "none": return "還沒有損益檔，等記帳後才會出現";
    case "unset": return "還沒填同步用的金鑰或庫名";
    case "public": return "同步用的庫是公開的，為了安全不讀取。請到 GitHub 把它改成 Private";
    case "401": return "同步金鑰不對或已過期，請重新產生後貼上";
    case "403": return "同步金鑰沒有權限讀這個庫";
    case "404": return "找不到同步用的庫：請確認庫名，且金鑰有選到這個庫";
    case "301": case "307": case "308": return "同步用的庫改過名字，請填新的庫名";
    case "bad_data": return "損益檔的格式不對，讀不出來";
    case "old_app": return "這一版 App 還不能讀損益檔，請先更新";
    case "net": return "連不上網路";
    case "429": return "GitHub 暫時限制次數，請稍後再試";
    default: return `GitHub 回應 ${code}，請稍後再試`;
  }
}
