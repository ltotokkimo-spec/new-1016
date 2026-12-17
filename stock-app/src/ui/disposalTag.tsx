// 處置股標示（12/14 使用者：力旺是處置股，選股列表「外資5日 … 張」後面加標示，所有處置股同一規則）。
// 12/17 注意股（證交所＋櫃買公布注意股票，最新一天）也標「注意」，橘底；和當沖分頁同一份名單（證交所＋櫃買處置公告，只留今天在處置期間內的）、同一個樣式。
import { useDtFlags } from "../data/dtRank";

export function DisposalTag({ code }: { code: string }) {
  const lists = useDtFlags()?.lists;
  const d = lists?.disposal.get(code);
  if (!d) {
    // 12/17 使用者：注意股也像處置股一樣標示（已經是處置股的只標處置）
    const n = lists?.notice?.get(code);
    return n ? <span class="dt-flag attn" data-testid="notice-tag" title={n.reason ? `注意股：${n.reason}` : "注意股"}>注意</span> : null;
  }
  return <span class="dt-flag bad" data-testid="disposal-tag" title={d.reason}>處置{d.period ? ` ${d.period}` : ""}</span>;
}
