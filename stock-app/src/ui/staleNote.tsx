// 報價太舊的提醒（持股頁、我的實單）；每 10 秒重算一次，恢復後自動消失
import { useEffect, useState } from "preact/hooks";
import { liveWhy, quoteSpan, staleList } from "../engine/quoteAge";
import { livePolling } from "../data/twLive";
import { taipeiToday } from "../lib/dates";
import { forceLive, refreshUsLive, rescueQuotes, useStore } from "../store";

/** 定時重畫：報價沒有變時畫面不會自己更新，「N 分鐘沒更新」要靠它往上跳 */
export function useAgeTick(ms: number) {
  const [, set] = useState(0);
  useEffect(() => { const t = setInterval(() => set((n) => n + 1), ms); return () => clearInterval(t); }, [ms]);
}

/** manual：這一頁不會自動更新報價（要按「重新整理清單」） */
export function StaleNote({ codes, tid, manual }: { codes: { code: string; name: string }[]; tid: string; manual?: boolean }) {
  useAgeTick(10_000);
  const live = useStore((s) => s.live), esb = useStore((s) => s.esb), asOf = useStore((s) => s.tw.asOf ?? "");
  const t = staleList(codes.map((c) => ({ ...c, q: live[c.code] && live[c.code].date > asOf ? live[c.code] : undefined, close: esb[c.code] ? "15:00" : undefined })));
  return t ? <div class="px-old" style={{ margin: "4px 2px 8px" }} data-testid={tid}>{manual ? t.replace("自動重試中", "請按「重新整理清單」") : t}</div> : null;
}

/** 12/29 使用者：持股頁寫清楚報價是幾點的、為什麼沒更新，並可以自己按「更新報價」 */
export function QuoteBar({ tw, us }: { tw: string[]; us: string[] }) {
  useAgeTick(10_000);
  const live = useStore((s) => s.live), err = useStore((s) => s.liveError);
  const [busy, setBusy] = useState(false);
  const open = livePolling();
  const sp = quoteSpan(tw.map((c) => live[c]), taipeiToday(), Date.now());
  const run = async () => {
    setBusy(true);
    try { if (tw.length) { await forceLive(tw); await rescueQuotes(tw); } if (us.length) await refreshUsLive(us); } finally { setBusy(false); }
  };
  return (
    <div class="row" style={{ justifyContent: "space-between", flexWrap: "nowrap", gap: "8px", margin: "6px 2px 8px" }} data-testid="quote-bar">
      <span class="muted" style={{ fontSize: "12px", lineHeight: 1.5 }} data-testid="quote-time">
        {!tw.length ? "美股報價" : sp ? `台股報價時間 ${sp.text}${sp.missing ? `（${sp.missing} 檔還沒有今天的報價）` : ""}` : "台股還沒有今天的報價，目前是上個交易日收盤"}
        {tw.length > 0 && open && <>・每 30 秒自動更新{err ? <b style={{ color: "var(--warn, #b45309)" }}>・{liveWhy(err)}，改用走勢圖的分鐘價並自動重試</b> : sp?.chart ? `・${sp.chart} 檔用走勢圖的分鐘價` : ""}</>}
      </span>
      <button class="chip" style={{ flexShrink: 0 }} disabled={busy} onClick={() => void run()} data-testid="quote-refresh">{busy ? "更新中…" : "更新報價"}</button>
    </div>
  );
}
