// 「一直抱著元大台灣50」（2027/1/1 使用者）：從這本實單第一筆淨值那天的 0050 收盤價起，全部買進後不動，每天的累積報酬。
// 只用來顯示；和存提款無關（其他線都是時間加權報酬，這條直接用 0050 自己的報酬）。純計算，方便單元測試。
import { closeFor, type Closes } from "./benchFix";
import { exFactor, type ExEvent } from "./exdiv";

/** 每個日期的累積報酬（含息、分割已還原）；那天還沒有收盤價就是 undefined（畫面不畫那一點，不可以當成 0） */
export function holdBench(dates: string[], closes: Closes, ev?: ExEvent[]): (number | undefined)[] {
  const base = dates.length ? closeFor(closes, dates[0]) : undefined;
  return dates.map((d) => {
    const c = base ? closeFor(closes, d) : undefined;
    return base && c ? c / base / exFactor(ev, dates[0], d) - 1 : undefined;
  });
}

/** 標籤上下排開：至少隔 gap，超出上下界就整批推回來；回傳順序和輸入相同 */
export function spreadLabels(ys: number[], gap: number, lo: number, hi: number): number[] {
  const idx = ys.map((_, i) => i).sort((a, b) => ys[a] - ys[b]);
  const out = [...ys];
  let prev = -Infinity;
  for (const i of idx) { out[i] = Math.max(lo, ys[i], prev + gap); prev = out[i]; }
  let next = hi + gap;
  for (const i of [...idx].reverse()) { out[i] = Math.min(out[i], next - gap); next = out[i]; }
  return out;
}
