// 12/23：手動新增成交的輸入檢查（三本實單共用）。以前代號填中文、股數與成交價填反也照存。
import type { EtfTrade } from "./aiEtf";
import { positions } from "./aiEtf";
import { isWeekday } from "../lib/dates";
import { isHoliday } from "../lib/marketDays";

export interface TradeInput { code: string; side: "buy" | "sell"; shares: string; price: string; date: string }
export type TradeCheck =
  | { ok: true; code: string; name: string; shares: number; price: number; date: string }
  | { ok: false; err: string; suggest?: { code: string; name: string } };

type Prices = Record<string, { name: string; close: number }>;
const TW_CODE = /^\d{4,6}[A-Z]?$/;
const num = (s: string) => Number(s.replace(/[,，\s]/g, ""));

/** 中文股名 → 唯一對得到的台股代號（完全相同優先，其次開頭相同且只有一檔） */
export function codeByName(q: string, prices: Prices): { code: string; name: string } | undefined {
  const t = q.trim();
  if (t.length < 2) return undefined;
  const all = Object.entries(prices).filter(([c, p]) => TW_CODE.test(c) && p.name);
  const pick = (xs: typeof all) => (xs.length === 1 ? { code: xs[0][0], name: xs[0][1].name } : undefined);
  const same = all.filter(([, p]) => p.name === t);
  return same.length ? pick(same) : pick(all.filter(([, p]) => p.name.startsWith(t)));
}

export function checkTrade(x: TradeInput, prices: Prices, trades: EtfTrade[], today: string): TradeCheck {
  const raw = x.code.trim(), code = raw.toUpperCase();
  const shares = num(x.shares), price = num(x.price);
  if (!raw || !(shares > 0) || !(price > 0)) return { ok: false, err: "請填代號、股數與成交價" };
  if (!/^\d{8}$/.test(x.date)) return { ok: false, err: "請選成交日期" };
  if (x.date > today) return { ok: false, err: "成交日期不能是未來" };

  // 賣出：以手上的紀錄為準。以前存進去的錯誤紀錄（代號是中文、股數是小數）也要賣得掉，不套用買進的檢查
  if (x.side === "sell") {
    const now = positions(trades).find((p) => p.code === code || p.code === raw);
    if (!now || !(now.shares > 0)) {
      const s = codeByName(raw, prices), h = s && positions(trades).find((p) => p.code === s.code && p.shares > 0);
      return h ? { ok: false, err: `「${raw}」的代號是 ${s!.code}`, suggest: s } : { ok: false, err: "目前沒有這檔持股可以賣" };
    }
    const onDay = positions(trades.filter((t) => t.date <= x.date)).find((p) => p.code === now.code)?.shares ?? 0;
    const held = Math.min(now.shares, onDay);
    if (!(held > 0)) return { ok: false, err: "成交日期那天還沒有這檔持股，請確認日期" };
    if (shares > held + 1e-6) return { ok: false, err: `你只有 ${held.toLocaleString()} 股，賣出股數不能超過` };
    if (!Number.isInteger(shares) && Number.isInteger(now.shares)) return { ok: false, err: "股數要是整數。股數和成交價是不是填反了？" };
    if (!isWeekday(x.date)) return { ok: false, err: "成交日期是週末，沒有交易" };
    if (isHoliday(x.date)) return { ok: false, err: "成交日期是休市日，沒有交易" };
    return { ok: true, code: now.code, name: prices[now.code]?.name ?? now.name, shares, price, date: x.date };
  }

  if (!TW_CODE.test(code) || !prices[code]) {
    const s = codeByName(raw, prices);
    if (s) return { ok: false, err: `代號要填數字，「${raw}」是不是 ${s.name}（${s.code}）？`, suggest: s };
    return { ok: false, err: TW_CODE.test(code) ? `找不到代號 ${code}（只支援台股股票與 ETF；台股資料還沒下載完時請稍等再試）` : "代號要填台股代號，例如 2330" };
  }
  if (!Number.isInteger(shares)) return { ok: false, err: "股數要是整數。股數和成交價是不是填反了？" };
  // 兩格都是整數也可能填反：成交價離現價很遠，而「股數」剛好接近現價
  const px = prices[code].close, near = (v: number, r: number) => px > 0 && Math.abs(v / px - 1) <= r;
  if (px > 0 && !near(price, 0.5) && near(shares, 0.2)) return { ok: false, err: `${prices[code].name}最近收盤 ${px.toLocaleString()} 元。股數和成交價是不是填反了？` };
  if (!isWeekday(x.date)) return { ok: false, err: "成交日期是週末，沒有交易" };
  if (isHoliday(x.date)) return { ok: false, err: "成交日期是休市日，沒有交易" };
  return { ok: true, code, name: prices[code].name, shares, price, date: x.date };
}

/** 補登過去的成交：依日期插到正確位置（同一天排在後面），其他紀錄順序不變 */
export function insertTrades(old: EtfTrade[], add: EtfTrade[]): EtfTrade[] {
  const out = [...old];
  for (const t of add) {
    let i = out.length;
    while (i > 0 && out[i - 1].date > t.date) i--;
    out.splice(i, 0, t);
  }
  return out;
}
