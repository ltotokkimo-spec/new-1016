// 1/2 使用者：三本實單改成自動買賣。雲端每天把「每個交易日收盤後的判斷」＋最近 30 個交易日的全市場收盤價存成一份 autosig.json，
// 手機依自己的持股逐日補算（engine/autoBook.ts）。這份檔只有公開行情與規則名單，不含、也不知道使用者的持股。
import { isCommonStock, isEtf, type Company } from "../data/tw";
import type { AutoSig } from "./autoBook";
import type { BtDay } from "./backtest";
import { isDefensive } from "./defensive";
import type { RevTable } from "./revHist";
import { buildCtx, REAL, realTargets } from "./steady";
import type { DualVeto } from "./virtualEtf";
import { runWatch } from "./watch";

export const AUTO_KEEP = 30; // 留幾個交易日（App 幾週沒開也補得回來）
export const REAL_ANCHOR = "20261231"; // 我的實單第一次判斷日，之後每 5 個交易日一次
const r4 = (x: number) => Math.round(x * 1e4) / 1e4;
const obj = (m: Map<string, number>) => Object.fromEntries([...m].map(([k, w]) => [k, r4(w)]));

export function buildAutoSig(days: BtDay[], companies: Company[], o: { rev?: RevTable; vetoes?: DualVeto[]; now?: number; keep?: number; anchor?: string } = {}): AutoSig {
  const c = buildCtx(days, companies, o.rev);
  const from = Math.max(0, c.N - (o.keep ?? AUTO_KEEP)), dates = c.dates.slice(from);
  const codes = [...new Set(c.rows.slice(from).flatMap((m) => [...m.keys()]))].filter((k) => k === "0050" || isCommonStock(k) || isEtf(k)).sort();
  const lastName = new Map<string, string>();
  for (const m of c.rows.slice(from)) for (const k of codes) { const n = m.get(k)?.[1]; if (n) lastName.set(k, n); }
  const px = c.rows.slice(from).map((m) => codes.map((k) => { const x = m.get(k)?.[2]; return x && x > 0 ? Math.round(x * 100) / 100 : 0; }));
  const inWin = (d: string) => d >= dates[0];
  const dual: AutoSig["dual"] = {};
  runWatch(days, companies, { mode: "dual", rev: o.rev, tap: (x) => { if (x.targets && x.targetsDate && x.date >= dates[0]) dual[x.targetsDate] = { t: obj(x.targets), ...(x.groups ? { g: x.groups } : {}) }; } });
  const turn: AutoSig["turn"] = {};
  const wt = runWatch(days, companies, { mode: "turnplusrev", rev: o.rev, vetoes: o.vetoes, tap: (x) => { if (inWin(x.date)) turn[x.date] = { buy: x.adds, fill: x.fill.map((f) => [f.code, f.sector]) }; } });
  const real: AutoSig["real"] = {};
  const ja = c.dates.indexOf(o.anchor ?? REAL_ANCHOR);
  if (ja >= 0) for (let j = ja; j < c.N; j += REAL.every) if (j >= from) real[c.dates[j]] = obj(realTargets(days, companies, c, j, isDefensive));
  return { version: 1, asOf: dates.at(-1) ?? "", generatedAt: o.now ?? Date.now(), dates, codes, names: codes.map((k) => lastName.get(k) ?? k), px, sectors: Object.fromEntries(codes.flatMap((k) => { const s = c.sector.get(k); return s ? [[k, s]] : []; })), dual, turn, real, realEvery: REAL.every, ...(wt.revMissing ? { revMissing: true } : {}) };
}
