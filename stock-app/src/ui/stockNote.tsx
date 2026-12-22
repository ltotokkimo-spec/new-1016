// 12/23 選股清單的逐檔評語：每檔一行自動評語（engine/stockNote.ts）；有貼回「看過新聞的評語」（5 天內）就一起顯示
import { useStore } from "../store";
import { useDtFlags } from "../data/dtRank";
import { watchOf } from "../engine/disposalWatch";
import { flowTagOf } from "../engine/refTags";
import { themeTagsOf } from "../engine/themeTags";
import { stockNote, stockNoteText } from "../engine/stockNote";
import { taipeiToday } from "../lib/dates";
import type { Scored } from "../engine/score";
import { freshNote, voteOf } from "./modelView";

const CLS = { 偏正面: "buy", 有利有弊: "watch", 偏負面: "sell" } as const;
const STANCE = { buy: "買進", watch: "觀望", sell: "不看好" } as const;

/** full：個股頁用，貼回的評語顯示全文；清單只排三行 */
export function StockNoteLine({ s, full = false }: { s: Scored; full?: boolean }) {
  const mv = useStore((x) => x.modelViews?.data);
  const dw = useStore((x) => x.disposalWatch?.data);
  const ft = useStore((x) => x.flowTags?.data);
  const th = useStore((x) => x.themeTags?.data);
  const latest = useStore((x) => x.tw.asOf ?? "");
  const saved = useStore((x) => x.modelNotes?.[s.code]);
  const lists = useDtFlags()?.lists;
  const today = taipeiToday();
  // 題材只看主要／相關（沾邊是程式依股價算的，不拿來寫評語）
  const t = themeTagsOf(th, s.code, latest, 99)?.tags.find((x) => x.role !== "edge");
  const n = stockNote(s, {
    votes: voteOf(mv, s.code)?.shown,
    disposal: lists?.disposal.has(s.code) ? "處置中" : watchOf(dw, s.code, today)?.status ?? (lists?.notice?.has(s.code) ? "注意" : undefined),
    flowSellBuy: !!flowTagOf(ft, s.code, today),
    theme: t && { name: t.theme, kind: t.kind },
  });
  if (!n) return null;
  const note = freshNote(saved, today);
  return <>
    <div class="snote" data-testid="stock-note" data-view={n.view}><span class={`mvtag ${CLS[n.view]}`} style={{ marginLeft: 0 }}>評語：{n.view}</span> {stockNoteText(n)}</div>
    {note && <div class={`snote${full ? "" : " clamp"}`} data-testid="stock-note-news"><span class={`mvtag ${note.stance}`} style={{ marginLeft: 0 }}>看過新聞：{STANCE[note.stance]}</span> <span class="num">{Number(note.date.slice(4, 6))}/{Number(note.date.slice(6, 8))}</span> {note.text}</div>}
  </>;
}
