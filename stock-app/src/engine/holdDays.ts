// 12/28 使用者：持股卡片顯示持有天數（日曆天，只做顯示）。
// buyDate＝使用者填的買進日；沒填就用加入 App 的日期（since），實際可能買得更早，所以寫「至少」。
// 不改 since：移動停損的最高價與停損通知都從 since 起算。
const t = (d: string) => Date.UTC(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6, 8));

export function holdDaysText(h: { since?: string; buyDate?: string; buyUnsure?: boolean }, today: string): { text: string; sure: boolean } | undefined {
  const d = h.buyDate || h.since;
  if (!d || !/^\d{8}$/.test(d) || !/^\d{8}$/.test(today) || d > today) return undefined;
  const sure = !!h.buyDate && !h.buyUnsure;
  const n = Math.round((t(today) - t(d)) / 86_400_000);
  const md = `${d.slice(0, 4) !== today.slice(0, 4) ? `${d.slice(0, 4)}/` : ""}${+d.slice(4, 6)}/${+d.slice(6, 8)}`;
  if (n === 0) return { text: sure ? "今天買" : "今天加入", sure };
  return { text: sure ? `持有 ${n} 天（${md} 買）` : `持有至少 ${n} 天（${md} 加入）`, sure };
}

/** 日期欄位（YYYY-MM-DD）→ YYYYMMDD；空白回空字串，格式不對或晚於今天回 undefined */
export function readBuyDate(v: string, today: string): string | undefined {
  if (!v) return "";
  const d = v.replace(/-/g, "");
  if (!/^\d{8}$/.test(d) || d > today || d < "19900101" || new Date(t(d)).toISOString().slice(0, 10).replace(/-/g, "") !== d) return undefined;
  return d;
}
export const dashDate = (d?: string) => (d && d.length === 8 ? `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}` : "");
