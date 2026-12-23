// 處置股標示（12/14 使用者：力旺是處置股，選股列表「外資5日 … 張」後面加標示，所有處置股同一規則）。
// 和當沖分頁同一份名單（證交所＋櫃買處置公告，只留今天在處置期間內的）、同一個樣式。
// 12/17 注意股（證交所＋櫃買公布注意股票，最新一天）也標「注意」，橘底。
// 12/18 使用者同意：研究對話的「處置倒數」（disposal-watch.json）併入同一個標籤：
//   處置中／即將處置＝紅（「處置中，12/22 出關」）、注意且最快 2 日＝橘、3～4 日＝黃（「注意・最快 3 日後進入處置」）；
//   點標籤展開觸發規則與提醒（不會打開個股）。倒數資料太舊（超過 3 個交易日）或沒收錄的，照舊用交易所名單。
import { useEffect, useState } from "preact/hooks";
import { useDtFlags } from "../data/dtRank";
import { refreshDisposalWatch, useStore } from "../store";
import { taipeiToday } from "../lib/dates";
import { watchHistory, watchOf, watchText, watchTone, watchWhy } from "../engine/disposalWatch";

export function DisposalTag({ code, compact = false, est = false }: { code: string; compact?: boolean; est?: boolean }) {
  const lists = useDtFlags()?.lists;
  const dw = useStore((s) => s.disposalWatch?.data);
  useEffect(() => { void refreshDisposalWatch(); }, []);
  const [open, setOpen] = useState(false);
  const d = lists?.disposal.get(code);
  const w = watchOf(dw, code, taipeiToday());
  // 交易所今天已公告處置、倒數資料還寫「注意」（資料日較舊）：以交易所為準
  if (w && dw && !(d && w.status === "注意")) {
    const bad = w.status !== "注意";
    const tone = watchTone(w);
    // 12/18 研究對話（使用者同意）：處置中／即將處置點開後加「歷史參考」，只是提醒、不是買賣規則
    const hist = watchHistory(w);
    const toggle = (e: Event) => { e.stopPropagation(); e.preventDefault(); setOpen(!open); };
    return <>
      <span class={`dt-flag ${tone === "bad" ? "bad" : tone === "d2" ? "attn" : "attn34"}`} role={compact ? undefined : "button"} tabIndex={compact ? undefined : 0} onClick={compact ? undefined : toggle}
        data-testid={bad ? "disposal-tag" : "notice-tag"} data-watch={w.status} data-tone={tone} title={watchWhy(w, dw)}>{compact ? (bad ? "處置" : `注意${w.days_min ? ` ${w.days_min}日` : ""}`) : watchText(w)}{est && !compact && !bad ? "（估計）" : ""}</span>
      {open && !compact && <span class="dt-why" data-testid="disposal-why">{watchWhy(w, dw)}{hist && <span class="dt-hist" data-testid="disposal-history">{!/^歷史參考/.test(hist.text) && <b>歷史參考</b>}{hist.text}{hist.ff && <small>{hist.ff}</small>}</span>}</span>}
    </>;
  }
  if (!d) {
    // 12/17 使用者：注意股也像處置股一樣標示（已經是處置股的只標處置）
    const n = lists?.notice?.get(code);
    return n ? <span class="dt-flag attn" data-testid="notice-tag" title={n.reason ? `注意股：${n.reason}` : "注意股"}>注意</span> : null;
  }
  return <span class="dt-flag bad" data-testid="disposal-tag" title={d.reason}>處置{d.period ? ` ${d.period}` : ""}</span>;
}
