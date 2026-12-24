// ETF 個股小卡的「單位數」一行（12/24 使用者要求）：單位數 306.2億 ▲0.75%｜5日 ▲x.xx%
import { useMemo } from "preact/hooks";
import { useStore } from "../store";
import { moveText, unitsText, unitsView } from "../lib/etfUnits";
import { taipeiToday } from "../lib/dates";

export function EtfUnitsLine({ code }: { code: string }) {
  const file = useStore((s) => s.etfUnits?.data);
  const live = useStore((s) => s.etfUnitsLive?.[code]);
  const v = useMemo(() => unitsView(code, file, live), [code, file, live]);
  const mv = (x: number) => { const m = moveText(x); return <b class={`num ${m.c}`}>{m.t}</b>; };
  return (
    <div class="eunits" data-testid="etf-units"><div>
      <span><span class="muted">單位數</span> {v
        ? <><b class="num">{unitsText(v.units)}</b> {v.day === undefined ? "—" : mv(v.day)}{v.date !== taipeiToday() && <span class="muted num">（{+v.date.slice(4, 6)}/{+v.date.slice(6)}）</span>}</>
        : "—"}</span>
      {v && <span class="u5"><span class="muted">5日</span> {v.d5 === undefined ? <span class="muted">累積中</span> : mv(v.d5)}</span>}
    </div></div>
  );
}
