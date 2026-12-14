// 處置股標示（12/14 使用者：力旺是處置股，選股列表「外資5日 … 張」後面加標示，所有處置股同一規則）。
// 和當沖分頁同一份名單（證交所＋櫃買處置公告，只留今天在處置期間內的）、同一個樣式。
import { useDtFlags } from "../data/dtRank";

export function DisposalTag({ code }: { code: string }) {
  const d = useDtFlags()?.lists.disposal.get(code);
  if (!d) return null;
  return <span class="dt-flag bad" data-testid="disposal-tag" title={d.reason}>處置{d.period ? ` ${d.period}` : ""}</span>;
}
