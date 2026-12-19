// 12/19 題材標籤（選股小卡、個股頁）與題材相關股清單；只做顯示，不進任何選股條件或分數（見 engine/themeTags.ts）
import { useEffect, useState } from "preact/hooks";
import { getState, openTheme, refreshThemeTags, useStore } from "../store";
import { EDGE_NOTE, THEME_CAVEAT, themeAsOf, themeGroups, themeStatsText, themeTagsOf, type ThemeMember } from "../engine/themeTags";
import { pretty } from "../lib/dates";
import { Sheet } from "./common";
import { pushDetail } from "./detailNav";
import { SimpleStockDetail } from "./screens";

const ROLE_WORD = { core: "", related: "相關", edge: "沾邊" } as const;

/** 小卡上的題材標籤（最多 2 個＋「+N」）；點標籤打開該題材的相關股清單（不會打開整列的個股頁） */
export function ThemeTags({ code }: { code: string }) {
  const d = useStore((s) => s.themeTags?.data);
  const latest = useStore((s) => s.tw.asOf ?? "");
  const [all, setAll] = useState(false);
  useEffect(() => { void refreshThemeTags(); }, []);
  const r = themeTagsOf(d, code, latest, all ? 99 : 2);
  if (!r) return null;
  const stop = (ev: Event) => { ev.stopPropagation(); ev.preventDefault(); };
  return <span data-testid="theme-tags" data-stale={r.stale ? "1" : "0"}>
    {r.tags.map((t) => (
      <span class={`ttag tt-${t.kind} tt-${t.role}${r.stale ? " tt-stale" : ""}`} role="button" tabIndex={0} data-testid="theme-tag" data-role={t.role}
        title={`${t.theme} ${t.stage}（點開看相關股）`} onClick={(ev) => { stop(ev); openTheme(t.theme); }}>
        {t.theme} {t.stage.replace(/^・/, "")}{ROLE_WORD[t.role] ? `・${ROLE_WORD[t.role]}` : ""}
      </span>
    ))}
    {r.more > 0 && <span class="ttag tt-more" role="button" tabIndex={0} data-testid="theme-more" onClick={(ev) => { stop(ev); setAll(true); }}>+{r.more}</span>}
    {r.stale && <span class="muted" style={{ fontSize: "10.5px", marginLeft: "3px" }} data-testid="theme-stale">題材 {pretty(r.asOf)}</span>}
  </span>;
}

function HeatBar({ v }: { v?: number | null }) {
  if (typeof v !== "number" || !Number.isFinite(v)) return <span class="muted num">—</span>;
  const h = Math.max(0, Math.min(100, v));
  return <span class="heat" title={`熱度 ${Math.round(h)}`}><span class="heat-track"><i style={{ width: `${h}%`, background: `hsl(${Math.round(210 - 210 * h / 100)}, ${Math.round(15 + 70 * h / 100)}%, ${Math.round(60 - 12 * h / 100)}%)` }} /></span><b class="num">{Math.round(h)}</b></span>;
}
const pc = (x?: number | null) => (typeof x === "number" && Number.isFinite(x) ? `${x >= 0 ? "+" : ""}${(x * 100).toFixed(0)}%` : "—");
const times = (x?: number | null) => (typeof x === "number" && Number.isFinite(x) ? `${x.toFixed(1)} 倍` : "—");

/** 題材相關股清單（App 最上層只放一個，點任何題材標籤都打開這裡） */
export function ThemeSheetHost() {
  const theme = useStore((s) => s.themeOpen);
  const d = useStore((s) => s.themeTags?.data);
  const tw = useStore((s) => s.tw);
  const [simple, setSimple] = useState<{ code: string; name: string } | null>(null);
  if (!theme) return null;
  const t = d?.themes[theme];
  const groups = themeGroups(d, theme);
  const asOf = themeAsOf(d);
  const stale = !!asOf && !!tw.asOf && asOf < tw.asOf;
  const openStock = (m: ThemeMember) => {
    const s = getState().tw.scored.find((x) => x.code === m.code);
    if (s) pushDetail(s, groups.flatMap((g) => g.rows).map((r) => getState().tw.scored.find((x) => x.code === r.code)).filter((x): x is NonNullable<typeof x> => !!x));
    else setSimple({ code: m.code, name: m.name });
  };
  return <>
    <Sheet title={`${theme} ${t?.stage ?? ""}`} onClose={() => openTheme(undefined)}>
      <div class="stack" data-testid="theme-sheet">
        <div class="card" style={{ fontSize: "13px", lineHeight: 1.7 }}>
          {t ? <div data-testid="theme-stats"><b>{themeStatsText(t) || "沒有題材數字"}</b></div> : <div>沒有這個題材的資料（可能已更新），請關掉重開</div>}
          <div class="muted" data-testid="theme-asof">題材資料日 {asOf ? pretty(asOf) : "—"}{stale ? `（比最新台股資料 ${pretty(tw.asOf!)} 舊，每個交易日約 21:30 更新）` : ""}・量能＝近 5 日成交值 ÷ 近 60 日；站上月線＝成分股收盤在 20 日線之上的比例；熱度 0～100＝個股 20 日超額報酬與量能比在全市場的百分位平均</div>
        </div>
        {groups.length === 0 && <div class="empty">這個題材還沒有相關股清單</div>}
        {groups.map((g) => (
          <>
            <div class="section-title"><span>{g.label}</span><span>{g.rows.length} 檔</span></div>
            {g.role === "edge" && <div class="muted" style={{ fontSize: "12px", lineHeight: 1.6, marginBottom: "4px" }} data-testid="theme-edge-note">{EDGE_NOTE}</div>}
            <div class="list" data-testid={`theme-group-${g.role}`}>
              {g.rows.map((m) => (
                <button class="item" onClick={() => openStock(m)} data-testid="theme-member">
                  <div style={{ minWidth: 0 }}>
                    <div class="name">{m.name} <span class="muted num" style={{ fontWeight: 400, fontSize: "13px" }}>{m.code}</span></div>
                    <div class="sub" style={{ whiteSpace: "normal" }}>熱度 <HeatBar v={m.heat} />{typeof m.corr === "number" ? <span class="muted">・走勢相關 {m.corr.toFixed(2)}</span> : null}</div>
                  </div>
                  <div class="px">
                    <div class="c num"><span class="lbl">20 日超額</span><span class={typeof m.ex20 === "number" ? (m.ex20 >= 0 ? "up" : "down") : "muted"}>{pc(m.ex20)}</span></div>
                    <div class="c num"><span class="lbl">量能</span>{times(m.vr)}</div>
                  </div>
                </button>
              ))}
            </div>
          </>
        ))}
        <p class="muted" style={{ fontSize: "12px", lineHeight: 1.6 }} data-testid="theme-caveat">{THEME_CAVEAT}</p>
      </div>
    </Sheet>
    {simple && <SimpleStockDetail code={simple.code} name={simple.name} onClose={() => setSimple(null)} />}
  </>;
}

