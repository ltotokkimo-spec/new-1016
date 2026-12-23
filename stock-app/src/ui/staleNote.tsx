// 報價太舊的提醒（持股頁、我的實單）；每 10 秒重算一次，恢復後自動消失
import { useEffect, useState } from "preact/hooks";
import { staleList } from "../engine/quoteAge";
import { useStore } from "../store";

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
