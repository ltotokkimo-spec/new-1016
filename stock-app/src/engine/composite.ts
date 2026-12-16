// 12/17 使用者（模型對話轉達）：「Claude 回覆比對」最下面的「綜合評比」。只改顯示，不改下單清單、評分與既有規則；新規則尚未回測，只供參考。
// 門檻：模型扣後票數 ≥ 1（0 票或模型未評的不選）。排序：① 模型扣後票數 ② Claude 幾份建議買 ③ 價量名次（小的優先）④ 建議部位 − 目前持股比例（大的優先）。

export interface CompositeCand {
  code: string; name: string;
  votes?: number; // 模型扣高波動後的票數；undefined＝模型未評或資料未載入
  unrated?: boolean; // 模型未評（不在模型池）
  agree: number; of: number; // Claude 幾份建議買／共幾份
  rank?: number; // 價量模型名次
  sizePct?: number; // 建議部位（0～1）
  heldPct: number; // 目前持股比例（0～1）
}
export interface CompositeResult {
  pick?: CompositeCand & { why: string };
  others: { code: string; name: string; why: string }[];
}

const pct = (x: number) => `${(x * 100).toFixed(1).replace(/\.0$/, "")}%`;
const gapOf = (c: CompositeCand) => (c.sizePct ?? 0) - c.heldPct;
export const modelLabel = (c: CompositeCand) => (c.votes === undefined ? (c.unrated ? "模型未評" : "沒有模型資料") : `模型 ${c.votes} 票`);

export function passesGate(c: CompositeCand): boolean { return (c.votes ?? 0) >= 1; }

/** 理由一行：模型 2 票、Claude 1/3 同意、價量第 35 名、建議 13% 目前 4.3% */
export function compositeWhy(c: CompositeCand): string {
  return [modelLabel(c), `Claude ${c.agree}/${c.of} 同意`, c.rank !== undefined ? `價量第 ${c.rank} 名` : "", c.sizePct !== undefined ? `建議 ${pct(c.sizePct)} 目前 ${pct(c.heldPct)}` : ""].filter(Boolean).join("、");
}

export function compareComposite(a: CompositeCand, b: CompositeCand): number {
  return (b.votes ?? -1) - (a.votes ?? -1) || b.agree - a.agree || (a.rank ?? 1e9) - (b.rank ?? 1e9) || gapOf(b) - gapOf(a);
}

export function compositePick(cands: CompositeCand[]): CompositeResult {
  const ok = cands.filter(passesGate).sort(compareComposite);
  const pick = ok[0];
  const others = cands.filter((c) => c !== pick).map((c) => {
    if (!passesGate(c)) return { code: c.code, name: c.name, why: `Claude ${c.agree}/${c.of} 同意，但${c.votes === undefined ? (c.unrated ? "模型未評" : "沒有模型資料") : "模型 0 票"}（未過門檻）` };
    const p = pick!;
    const why = (c.votes ?? 0) < (p.votes ?? 0) ? `Claude ${c.agree}/${c.of} 同意，但模型只有 ${c.votes} 票（首選 ${p.votes} 票）`
      : c.agree < p.agree ? `模型同為 ${c.votes} 票，Claude 只有 ${c.agree}/${c.of} 同意（首選 ${p.agree}/${p.of}）`
      : (c.rank ?? 1e9) > (p.rank ?? 1e9) ? `模型與 Claude 同意數相同，價量名次 ${c.rank ?? "—"} 較後（首選第 ${p.rank} 名）`
      : `前三項相同，建議部位差距較小（${pct(gapOf(c))}，首選 ${pct(gapOf(p))}）`;
    return { code: c.code, name: c.name, why };
  });
  return { pick: pick ? { ...pick, why: compositeWhy(pick) } : undefined, others };
}

/** 給「待買進分析」複製文字的第一行：【綜合首選】YYYY-MM-DD 股名(代號)：理由 */
export function compositeLine(r: CompositeResult, today: string): string {
  const d = `${today.slice(0, 4)}-${today.slice(4, 6)}-${today.slice(6, 8)}`;
  return r.pick ? `【綜合首選】${d} ${r.pick.name}(${r.pick.code})：${r.pick.why}` : `【綜合首選】${d} 無（候選皆未獲模型支持）`;
}
