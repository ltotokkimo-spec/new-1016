// 0050 對照價校正（12/28 使用者）：收盤資料更新前記的成交，會把前一個交易日的 0050 收盤當成「當時 0050 價」，對照組因此失真。
// 收盤後一律改用成交當天的 0050 收盤價，並用同一份收盤價重算每天的對照淨值。純計算，方便單元測試；重跑結果不變。
import { positions, valuate, type AiEtf } from "./aiEtf";

const BENCH = "0050";
export type Closes = Map<string, number>; // YYYYMMDD → 0050 收盤價

/** 只留到這一天（含）為止的成交、存提款與配息：算「那天收盤」的淨值時，不能混進之後才成交的 */
export function asOfDay(etf: AiEtf, date: string): AiEtf {
  return {
    ...etf,
    trades: etf.trades.filter((t) => t.date <= date),
    ...(etf.flows ? { flows: etf.flows.filter((f) => f.date <= date) } : {}),
    ...(etf.dividends ? { dividends: etf.dividends.filter((d) => d.date <= date) } : {}),
    ...(etf.benchDividends ? { benchDividends: etf.benchDividends.filter((d) => d.date <= date) } : {}),
  };
}

const gapDays = (a: string, b: string) => {
  const t = (d: string) => Date.UTC(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6, 8));
  return Math.round((t(b) - t(a)) / 86400_000);
};

/** 成交那天的 0050 收盤；休市日用前一個交易日。當天收盤還沒出來，或那個月的資料沒下載到，就不給（保留原本的數字） */
export function closeFor(closes: Closes, date: string): number | undefined {
  const exact = closes.get(date);
  if (exact) return exact;
  const days = [...closes.keys()].sort();
  if (!days.some((d) => d > date && d.slice(0, 6) === date.slice(0, 6))) return undefined;
  const prev = days.filter((d) => d < date).at(-1);
  return prev && gapDays(prev, date) <= 10 ? closes.get(prev) : undefined;
}

/** 成交、存提款的 id 都含記錄當下的時間（毫秒），用來判斷存提款那一刻有沒有這筆成交 */
const stamp = (id: string) => { const m = /^f?(\d{13})/.exec(id); return m ? Number(m[1]) : undefined; };

export function fixBench(etf: AiEtf, closes: Closes): AiEtf {
  if (!etf.trades.length || !closes.size) return etf;
  let changed = false;
  const trades = etf.trades.map((t) => {
    const c = closeFor(closes, t.date);
    if (!c || t.benchPrice === c) return t;
    changed = true;
    return { ...t, benchPrice: c };
  });
  const next: AiEtf = { ...etf, trades };

  // 存提款前一刻的對照淨值：只補上「換了對照價」造成的差額（那一刻的 0050 即時價不知道，用當天收盤估）
  const flows = etf.flows?.map((f) => {
    const c = closeFor(closes, f.date);
    if (!c || f.benchBefore === undefined || !changed) return f;
    const at = stamp(f.id);
    const cut = (ts: AiEtf["trades"]) => ts.filter((t) => { const s = stamp(t.id); return s !== undefined && at !== undefined ? s <= at : t.date <= f.date; });
    const val = (ts: AiEtf["trades"]) => valuate({ budget: etf.budget, trades: cut(ts), nav: [] }, () => c).bench;
    const d = Math.round(val(trades) - val(etf.trades));
    return d ? { ...f, benchBefore: f.benchBefore + d } : f;
  });
  if (flows) next.flows = flows;

  const nav = etf.nav.map((p) => {
    const c = closes.get(p.date);
    if (!c) return p;
    const day = asOfDay(next, p.date);
    const v = valuate({ ...day, nav: [] }, (code) => (code === BENCH ? c : undefined));
    // 那天收盤沒有任何持股：淨值就是現金，可以一起校正（以前會把隔天才買的股票算進來）
    const flat = !positions(day.trades).some((x) => x.shares > 0);
    const bench = Math.round(v.bench), mine = flat ? Math.round(v.nav) : p.nav;
    if (bench === p.bench && mine === p.nav) return p;
    changed = true;
    return { ...p, nav: mine, bench };
  });
  return changed ? { ...next, nav } : etf;
}
