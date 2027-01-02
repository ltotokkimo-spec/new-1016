// 1/2 使用者：候選股挑到金融股或防禦股時，過去一個月的漲跌如何？每天收盤後照候選股規則重算名單（最多 12 檔，防禦股不排除），
// 隔天收盤買進，看 1／5／10 個交易日後和到最近一天的還原報酬。防禦股、其他股、0050 同日比較。
import type { Company } from "../data/tw";
import { liquidityCut, pickCandidates } from "./aiEtf";
import type { BtDay } from "./backtest";
import { isDefensive } from "./defensive";
import { buildCtx, scoredAt } from "./steady";

export function defensiveReport(days: BtDay[], companies: Company[], back = 22): string[] {
  const c = buildCtx(days, companies), last = c.N - 1, out: string[] = [];
  const px = (code: string, j: number) => { const s = c.series.get(code); return s && j >= s.start && s.adj[j - s.start] > 0 ? s.adj[j - s.start] : NaN; };
  const ret = (code: string, a: number, b: number) => px(code, b) / px(code, a) - 1;
  type R = { code: string; name: string; sector: string; def: boolean; j: number };
  const rows: R[] = [], all: R[] = [];
  const bDef: R[] = [], bHold: R[] = []; let short = 0, daysN = 0; const shortJ = new Set<number>(); // 備用比較（使用者 1/2）：最強 3 檔買入防禦股 vs 最強 3 檔觀望
  for (let j = Math.max(0, last - back); j < last; j++) {
    const sc = scoredAt(days, companies, c, j);
    if (!sc) continue;
    const cut = liquidityCut(sc), mk = (x: (typeof sc)[number]) => ({ code: x.code, name: x.name, sector: x.sector, def: isDefensive(x), j });
    const ok = sc.filter((x) => (x.value ?? 0) >= cut).sort((a, b) => b.score - a.score);
    bDef.push(...ok.filter((x) => isDefensive(x) && x.rating === "買入").slice(0, 3).map(mk));
    bHold.push(...ok.filter((x) => !isDefensive(x) && x.rating === "觀望").slice(0, 3).map(mk));
    daysN++; if (pickCandidates(ok.filter((x) => !isDefensive(x) && x.rating === "買入"), new Set(), 12, 3, 6, cut).length < 6) { short++; shortJ.add(j); }
    rows.push(...pickCandidates(sc, new Set(), 12, 3, 6, cut).map(mk));
    all.push(...sc.filter((x) => (x.value ?? 0) >= cut).map(mk)); // 同一天達成交金額門檻的全部股票：樣本比較多
  }
  if (!rows.length) return ["資料不足"];
  const p = (x: number) => `${x >= 0 ? "+" : ""}${(x * 100).toFixed(2)}%`;
  const line = (label: string, rs: R[]) => {
    const part = ([1, 5, 10, 0] as const).map((h) => {
      const xs = rs.flatMap((r) => { const a = r.j + 1, b = h ? a + h : last; if (b > last || b <= a) return []; const q = ret(r.code, a, b), m = ret("0050", a, b); return Number.isFinite(q) && Number.isFinite(m) ? [[q, q - m]] : []; });
      if (!xs.length) return `${h || "至今"}日 無`;
      const avg = (k: number) => xs.reduce((s, x) => s + x[k], 0) / xs.length, sorted = xs.map((x) => x[0]).sort((a, b) => a - b);
      return `${h ? `${h}日` : "至今"} ${xs.length}筆 平均${p(avg(0))} 中位${p(sorted[xs.length >> 1])} 上漲${Math.round((xs.filter((x) => x[0] > 0).length / xs.length) * 100)}% 比0050${p(avg(1))}`;
    });
    out.push(`${label}｜${part.join("｜")}`);
  };
  out.push(`名單 ${c.dates[rows[0].j]}～${c.dates[rows.at(-1)!.j]}，隔天收盤買，算到 ${c.dates[last]}；0050 同期 ${p(ret("0050", rows[0].j + 1, last))}`);
  line("候選股・防禦股", rows.filter((r) => r.def));
  line("候選股・其他", rows.filter((r) => !r.def));
  out.push(`一般「買入」不到 6 檔的日子：${short}／${daysN} 天`);
  line("備用・最強 3 檔防禦股（買入）", bDef);
  line("備用・最強 3 檔觀望", bHold);
  line("備用・防禦股，只看不到 6 檔的日子", bDef.filter((r) => shortJ.has(r.j)));
  line("備用・觀望，只看不到 6 檔的日子", bHold.filter((r) => shortJ.has(r.j)));
  line("全部大型股・防禦股", all.filter((r) => r.def));
  line("全部大型股・其他", all.filter((r) => !r.def));
  for (const s of [...new Set(all.filter((r) => r.def).map((r) => r.sector))]) line(`全部大型股・${s}（防禦）`, all.filter((r) => r.def && r.sector === s));
  const by = new Map<string, R[]>();
  for (const r of rows.filter((x) => x.def)) by.set(r.code, [...(by.get(r.code) ?? []), r]);
  for (const [code, rs] of by) out.push(`個股 ${rs[0].name}${code}（${rs[0].sector}）上榜 ${rs.length} 天，第一次 ${c.dates[rs[0].j]}，隔天收盤買到最近 ${p(ret(code, rs[0].j + 1, last))}，同期 0050 ${p(ret("0050", rs[0].j + 1, last))}`);
  return out;
}
