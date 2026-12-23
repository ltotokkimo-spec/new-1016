// 12/23 離月線太遠的追高提醒：選股清單併進評語；個股頁、待買進清單用這個（點開看說明）
import { useState } from "preact/hooks";
import { useStore } from "../store";
import { positions } from "../engine/aiEtf";
import { MA_GAP_WHY, maGapOf, maGapText } from "../engine/maGap";
import { pretty, taipeiToday } from "../lib/dates";

export function useMaGap(code: string) { return maGapOf(useStore((s) => s.maGap?.data), code, taipeiToday()); }

/** 持股頁或三本實單有這檔 */
export function useHeld(code: string): boolean {
  return useStore((s) => s.holdings.some((h) => h.code === code && h.market !== "US" && h.shares > 0) || [s.aiEtf, s.dualReal, s.turnAcct].some((e) => !!e?.trades.some((t) => t.code === code) && positions(e.trades).some((p) => p.code === code && p.shares > 0)));
}

/** brief：評語裡已經寫了提醒（個股頁），這裡只放說明，不重複。已持有的不顯示（免得看成賣出訊號）；待買進清單的「買」照樣顯示（always），因為這是要再花錢買 */
export function MaGapWarn({ code, always = false, brief = false }: { code: string; always?: boolean; brief?: boolean }) {
  const g = useMaGap(code), held = useHeld(code);
  const [open, setOpen] = useState(false);
  if (!g || (held && !always)) return null;
  return <div style={{ fontSize: "12px", lineHeight: 1.6 }} data-testid="magap">
    <button class="linkbtn" style={{ color: "#b25e00", fontWeight: 700, fontSize: "12px", padding: 0, textAlign: "left" }} aria-expanded={open} onClick={(e) => { e.stopPropagation(); setOpen(!open); }} data-testid="magap-btn">{brief ? "離月線太遠是什麼意思？" : `⚠ ${maGapText(g.gap)}`} {open ? "▴" : "▾"}</button>
    {open && <div class="muted" data-testid="magap-why">{pretty(g.asOf)} 收盤比近 20 個交易日平均高 {(g.gap * 100).toFixed(1)}%。{MA_GAP_WHY}只是提醒，不影響分數與買賣規則。</div>}
  </div>;
}
