// 12/18 大盤位置一行與「外資賣、投信買」標籤（只是參考，見 engine/refTags.ts）
import { useEffect, useState } from "preact/hooks";
import { refreshRefTags, useStore } from "../store";
import { taipeiToday } from "../lib/dates";
import { flowTagOf, indexPosOf } from "../engine/refTags";

export function IndexPosLine() {
  const d = useStore((s) => s.indexPos?.data);
  useEffect(() => { void refreshRefTags(); }, []);
  const [open, setOpen] = useState(false);
  const p = indexPosOf(d, taipeiToday());
  if (!p) return null;
  const near = (p.near ?? []).length > 0;
  return (
    <div class={`idxpos${near ? " near" : ""}`} role="button" tabIndex={0} onClick={() => setOpen(!open)} data-testid="index-pos" data-near={near ? "1" : "0"}>
      <span>{p.text}</span>{p.note && <span class="muted"> {open ? "▴" : "▾ 說明"}</span>}
      {open && p.note && <div class="idxpos-note" data-testid="index-pos-note">{p.note}</div>}
    </div>
  );
}

/** compact：清單用，不能點（點整列是打開個股）；否則點標籤展開 label＋note */
export function FlowTag({ code, compact = false }: { code: string; compact?: boolean }) {
  const d = useStore((s) => s.flowTags?.data);
  useEffect(() => { void refreshRefTags(); }, []);
  const [open, setOpen] = useState(false);
  const e = flowTagOf(d, code, taipeiToday());
  if (!e) return null;
  const note = e.note || d?.note;
  const toggle = (ev: Event) => { ev.stopPropagation(); ev.preventDefault(); setOpen(!open); };
  return <>
    <span class="ftag" role={compact ? undefined : "button"} tabIndex={compact ? undefined : 0} onClick={compact ? undefined : toggle} data-testid="flow-tag" title={e.label}>外資賣、投信買</span>
    {open && !compact && <div class="ftag-why" data-testid="flow-tag-why">{e.label && <div>{e.label}</div>}{note && <div class="muted">{note}</div>}</div>}
  </>;
}
