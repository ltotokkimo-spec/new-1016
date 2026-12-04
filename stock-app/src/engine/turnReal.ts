// 剛轉強實單試算（使用者 12/1）：自己輸入要投入的金額，按確定後照剛轉強觀察組重新算出要買哪些、每檔多少錢、幾股。
// 規則（12/1 Claude 建議、使用者同意）：
//   1. 每檔 9%、最多 10 檔（和剛轉強觀察組一樣）。
//   2. 優先買「明天的新買進訊號」；剛轉強目前持有、離它的買進價還不到 +5% 的也可以買；已經漲超過 5% 的不追，跌到停損附近的不買。
//   3. 大盤濾網（借用 v2）：0050 收盤在 40 日線之下時，每檔只買一半（4.5%），其餘留現金。
//   4. 停損：自己的買進價 −8%。
import { FEE } from "./aiEtf";

export const TURN_REAL = { weight: 0.09, maxN: 10, chase: 0.05, nearStop: 0.03, stop: 0.08, weakFactor: 0.5 } as const;

export interface TurnRealItem { code: string; name: string; kind: "new" | "held"; price: number; weight: number; shares: number; amount: number; stop: number; note: string }
export interface TurnRealSkip { code: string; name: string; why: string }
export interface TurnRealPlan { items: TurnRealItem[]; skipped: TurnRealSkip[]; used: number; cash: number; weak: boolean; perStock: number }

/**
 * capital：要投入的金額；newBuys：剛轉強明天要新買的；held：剛轉強目前持有的（entry＝觀察組的買進均價）；
 * price：現價（盤中即時價或最近收盤）；weak：0050 在 40 日線之下。
 */
export function turnRealPlan(o: {
  capital: number; newBuys: { code: string; name: string }[]; held: { code: string; name: string; entry: number }[];
  price: (code: string) => number | undefined; weak: boolean;
}): TurnRealPlan {
  const w = TURN_REAL.weight * (o.weak ? TURN_REAL.weakFactor : 1);
  const per = o.capital * w;
  const items: TurnRealItem[] = [], skipped: TurnRealSkip[] = [];
  let used = 0;
  const add = (code: string, name: string, kind: "new" | "held", note: string) => {
    if (items.length >= TURN_REAL.maxN) { skipped.push({ code, name, why: `已滿 ${TURN_REAL.maxN} 檔` }); return; }
    const px = o.price(code);
    if (!(px && px > 0)) { skipped.push({ code, name, why: "沒有價格" }); return; }
    const shares = Math.floor(Math.min(per, (o.capital - used) / (1 + FEE)) / px);
    if (shares <= 0) { skipped.push({ code, name, why: o.capital - used < px ? "剩下的錢不夠買 1 股" : "每檔金額不夠買 1 股" }); return; }
    const amount = Math.round(shares * px * (1 + FEE));
    used += amount;
    items.push({ code, name, kind, price: px, weight: w, shares, amount, stop: Math.round(px * (1 - TURN_REAL.stop) * 100) / 100, note });
  };
  const seen = new Set<string>();
  for (const b of o.newBuys) { if (seen.has(b.code)) continue; seen.add(b.code); add(b.code, b.name, "new", "明天的新買進訊號"); }
  // 持有中的：離觀察組買進價越近越優先（還沒漲遠的先買）
  const held = o.held.filter((h) => !seen.has(h.code)).map((h) => ({ ...h, px: o.price(h.code) }))
    .map((h) => ({ ...h, r: h.px && h.entry > 0 ? h.px / h.entry - 1 : NaN }))
    .sort((a, b) => (Number.isFinite(a.r) ? a.r : 9) - (Number.isFinite(b.r) ? b.r : 9));
  for (const h of held) {
    seen.add(h.code);
    if (!Number.isFinite(h.r)) { skipped.push({ code: h.code, name: h.name, why: "沒有價格" }); continue; }
    if (h.r > TURN_REAL.chase) { skipped.push({ code: h.code, name: h.name, why: `剛轉強已持有，離它的買進價 +${(h.r * 100).toFixed(1)}%，漲超過 ${TURN_REAL.chase * 100}% 不追` }); continue; }
    if (h.r < -(TURN_REAL.stop - TURN_REAL.nearStop)) { skipped.push({ code: h.code, name: h.name, why: `離它的買進價 ${(h.r * 100).toFixed(1)}%，接近 −${TURN_REAL.stop * 100}% 停損，先不買` }); continue; }
    add(h.code, h.name, "held", `剛轉強持有中，離它的買進價 ${h.r >= 0 ? "+" : ""}${(h.r * 100).toFixed(1)}%`);
  }
  return { items, skipped, used, cash: Math.max(0, o.capital - used), weak: o.weak, perStock: Math.round(per) };
}
