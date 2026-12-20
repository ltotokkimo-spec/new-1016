// 12/19 題材標籤（選股小卡、個股頁）與題材相關股清單；只做顯示，不進任何選股條件或分數（見 engine/themeTags.ts）
import { useEffect, useState } from "preact/hooks";
import { getState, openTheme, refreshThemeTags, useStore } from "../store";
import { EDGE_NOTE, THEME_CAVEAT, industryHeatList, industryOf, stageKind, stockHeatOf, themeHeat, themeAsOf, themeHeatList, themeMembersByHeat, themeSearch, themeStatsText, themeTagsOf, type ThemeMember } from "../engine/themeTags";
import { pretty } from "../lib/dates";
import { Sheet } from "./common";
import { pushDetail } from "./detailNav";
import { SimpleStockDetail } from "./screens";

const ROLE_WORD = { core: "", related: "相關", edge: "沾邊" } as const;
const ROLE_LABEL = { core: "主要", related: "相關", edge: "沾邊" } as const;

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
        title={`${t.theme} ${t.stage}（題材熱度＝這個題材主要股的個股熱度平均，0～100；不是這檔自己的熱度；點開看相關股）`} onClick={(ev) => { stop(ev); openTheme(t.theme); }}>
        {t.theme} {t.stage.replace(/^・/, "")}{(() => { const h = themeHeat(d, t.theme); return h === null ? "" : ` 題材熱度 ${Math.round(h)}`; })()}{ROLE_WORD[t.role] ? `・${ROLE_WORD[t.role]}` : ""}
      </span>
    ))}
    {r.more > 0 && <span class="ttag tt-more" role="button" tabIndex={0} data-testid="theme-more" onClick={(ev) => { stop(ev); setAll(true); }}>+{r.more}</span>}
    {r.stale && <span class="muted" style={{ fontSize: "10.5px", marginLeft: "3px" }} data-testid="theme-stale">題材 {pretty(r.asOf)}</span>}
  </span>;
}

/** 12/20 灰色「產業：光電」小標（官方產業別，跟題材分開；沒題材的股票至少有這個）；只做顯示 */
export function IndustryTag({ code }: { code: string }) {
  const d = useStore((s) => s.themeTags?.data);
  useEffect(() => { void refreshThemeTags(); }, []);
  const ind = industryOf(d, code);
  if (!ind) return null;
  return <span class="ttag tt-ind" data-testid="industry-tag" title="官方產業別（跟人工題材分開；只做顯示）">產業：{ind}</span>;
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
  const rows = themeMembersByHeat(d, theme);
  const kind = stageKind(t?.stage ?? "").kind;
  const asOf = themeAsOf(d);
  const stale = !!asOf && !!tw.asOf && asOf < tw.asOf;
  const openStock = (m: ThemeMember) => {
    const s = getState().tw.scored.find((x) => x.code === m.code);
    if (s) pushDetail(s, rows.map((r) => getState().tw.scored.find((x) => x.code === r.code)).filter((x): x is NonNullable<typeof x> => !!x));
    else setSimple({ code: m.code, name: m.name });
  };
  return <>
    <Sheet title={`${theme} ${t?.stage ?? ""}`} onClose={() => openTheme(undefined)}>
      <div class="stack" data-testid="theme-sheet">
        <div class="card" style={{ fontSize: "13px", lineHeight: 1.7 }}>
          {t ? <div data-testid="theme-stats"><b>{themeStatsText(t) || "沒有題材數字"}</b></div> : <div>沒有這個題材的資料（可能已更新），請關掉重開</div>}
          <div class="muted" data-testid="theme-asof">題材資料日 {asOf ? pretty(asOf) : "—"}{stale ? `（比最新台股資料 ${pretty(tw.asOf!)} 舊，每個交易日約 21:30 更新）` : ""}・量能＝近 5 日成交值 ÷ 近 60 日；站上月線＝成分股收盤在 20 日線之上的比例；熱度 0～100＝個股 20 日超額報酬與量能比在全市場的百分位平均</div>
        </div>
        {rows.length === 0 && <div class="empty">這個題材還沒有相關股清單</div>}
        {rows.length > 0 && <>
          <div class="section-title"><span>相關股・依熱度高到低</span><span>{rows.length} 檔</span></div>
          <div class="muted" style={{ fontSize: "11.5px", margin: "-2px 0 4px" }} data-testid="theme-member-note">下面每檔的「熱度」＝個股熱度（和題材熱度不同）</div>
          {rows.some((m) => m.role === "edge") && <div class="muted" style={{ fontSize: "12px", lineHeight: 1.6, marginBottom: "4px" }} data-testid="theme-edge-note">{EDGE_NOTE}</div>}
          <div class="list" data-testid="theme-group-heat">
            {rows.map((m) => (
              <button class="item" onClick={() => openStock(m)} data-testid="theme-member" data-role={m.role}>
                <div style={{ minWidth: 0 }}>
                  <div class="name">{m.name} <span class="muted num" style={{ fontWeight: 400, fontSize: "13px" }}>{m.code}</span> <span class={`ttag tt-${kind} tt-${m.role}`} style={{ cursor: "inherit" }}>{ROLE_LABEL[m.role]}</span></div>
                  <div class="sub" style={{ whiteSpace: "normal" }}>熱度 <HeatBar v={m.heat} />{typeof m.corr === "number" ? <span class="muted">・走勢相關 {m.corr.toFixed(2)}</span> : null}</div>
                </div>
                <div class="px">
                  <div class="c num"><span class="lbl">20 日超額</span><span class={typeof m.ex20 === "number" ? (m.ex20 >= 0 ? "up" : "down") : "muted"}>{pc(m.ex20)}</span></div>
                  <div class="c num"><span class="lbl">量能</span>{times(m.vr)}</div>
                </div>
              </button>
            ))}
          </div>
        </>}
        <p class="muted" style={{ fontSize: "12px", lineHeight: 1.6 }} data-testid="theme-caveat">{THEME_CAVEAT}</p>
      </div>
    </Sheet>
    {simple && <SimpleStockDetail code={simple.code} name={simple.name} onClose={() => setSimple(null)} />}
  </>;
}


/** 12/19 族群頁「題材熱度」分頁：全部題材依熱度高到低；點題材打開相關股清單（依熱度排），再點股票開個股頁 */
export function ThemeHeatTab() {
  const d = useStore((s) => s.themeTags?.data);
  const twAsOf = useStore((s) => s.tw.asOf ?? "");
  const [err, setErr] = useState(false);
  const [q, setQ] = useState("");
  const [simple, setSimple] = useState<{ code: string; name: string } | null>(null);
  const [view, setView] = useState<"theme" | "industry">("theme");
  const [openInd, setOpenInd] = useState<string | null>(null);
  const prices = useStore((s) => s.prices);
  useEffect(() => { void refreshThemeTags().then(() => { if (!getState().themeTags) setErr(true); }); }, []);
  if (!d) return <div class="empty" data-testid="theme-heat-empty">{err ? "題材資料下載失敗，稍後再開一次" : "下載題材資料中…"}</div>;
  const list = themeHeatList(d);
  const asOf = themeAsOf(d);
  const stale = !!asOf && !!twAsOf && asOf < twAsOf;
  return <div data-testid="theme-heat">
    <div class="notice" style={{ fontSize: "12.5px", lineHeight: 1.6 }} data-testid="theme-heat-asof">
      題材資料日 <b>{asOf ? pretty(asOf) : "—"}</b>{stale ? `（比最新台股資料 ${pretty(twAsOf)} 舊，每個交易日約 21:30 更新）` : ""}。題材熱度＝主要股熱度平均（0～100，個股 20 日超額報酬與量能比在全市場的百分位平均）；點題材看相關股（依熱度高到低），再點股票看個股資訊。
    </div>
    {/* 12/20 使用者：個股搜尋，查它屬於什麼題材、題材熱度與個股熱度 */}
    <input class="search" type="search" placeholder="搜尋個股（代號或名稱）看題材與熱度" value={q} onInput={(e) => setQ((e.target as HTMLInputElement).value)} aria-label="搜尋個股題材" data-testid="theme-search" style={{ width: "100%", boxSizing: "border-box", margin: "10px 0 4px" }} />
    {q.trim() && (() => {
      const names: Record<string, string> = {};
      for (const [c, p] of Object.entries(prices)) if (p?.name) names[c] = p.name;
      const hits = themeSearch(d, q, names);
      const openStock = (code: string, name: string) => { const sc = getState().tw.scored.find((x) => x.code === code); if (sc) pushDetail(sc, [sc]); else setSimple({ code, name }); };
      return <>
        <div class="section-title"><span>搜尋「{q.trim()}」</span><span>{hits.length} 檔</span></div>
        {hits.length === 0 ? <div class="empty" data-testid="theme-search-empty">找不到這檔股票的題材或熱度資料</div> :
          <div class="list" data-testid="theme-search-results">
            {hits.map((h) => (
              <button class="item" onClick={() => openStock(h.code, h.name)} data-testid="theme-search-hit">
                <div style={{ minWidth: 0 }}>
                  <div class="name">{h.name} <span class="muted num" style={{ fontWeight: 400, fontSize: "13px" }}>{h.code}</span></div>
                  <div class="sub" style={{ whiteSpace: "normal" }}>個股熱度 <HeatBar v={h.heat} />{h.industry ? <span class="muted" data-testid="theme-search-industry">・產業：{h.industry}</span> : null}</div>
                  <div class="ttline" style={{ whiteSpace: "normal", lineHeight: 1.9 }}>
                    {h.themes.length === 0 ? <span class="muted" style={{ fontSize: "12px" }} data-testid="theme-search-none">不屬於任何題材</span> :
                      h.themes.map((t) => <span class={`ttag tt-${t.kind} tt-${t.role}`} role="button" tabIndex={0} data-testid="theme-search-tag" onClick={(ev) => { ev.stopPropagation(); ev.preventDefault(); openTheme(t.theme); }}>{t.theme} {t.stage.replace(/^・/, "")}{t.heat === null ? "" : ` 題材熱度 ${Math.round(t.heat)}`}・{ROLE_LABEL[t.role]}</span>)}
                  </div>
                </div>
              </button>
            ))}
          </div>}
      </>;
    })()}
    {simple && <SimpleStockDetail code={simple.code} name={simple.name} onClose={() => setSimple(null)} />}
    {/* 12/20 使用者：產業熱度（官方產業別）另開小分頁，跟人工題材分開 */}
    <div class="seg" style={{ margin: "10px 0 2px" }} data-testid="heat-view">
      <button aria-pressed={view === "theme"} onClick={() => setView("theme")} data-testid="heat-view-theme">題材熱度</button>
      <button aria-pressed={view === "industry"} onClick={() => setView("industry")} data-testid="heat-view-industry">產業熱度</button>
    </div>
    {view === "industry" ? (() => {
      const inds = industryHeatList(d);
      const openStock = (code: string, name: string, rows: { code: string }[]) => {
        const sc = getState().tw.scored.find((x) => x.code === code);
        if (sc) pushDetail(sc, rows.map((r) => getState().tw.scored.find((x) => x.code === r.code)).filter((x): x is NonNullable<typeof x> => !!x));
        else setSimple({ code, name });
      };
      return <div data-testid="industry-heat">
        <div class="muted" style={{ fontSize: "12px", lineHeight: 1.6, margin: "6px 0" }} data-testid="industry-note">產業＝官方產業別，跟人工題材分開；熱度＝產業內流動股熱度平均（0～100）。點產業展開熱度前 15 檔，再點股票看個股資訊。</div>
        <div class="section-title"><span>產業・依熱度高到低</span><span>{inds.length} 個</span></div>
        {inds.length === 0 ? <div class="empty" data-testid="industry-empty">還沒有產業熱度資料（每個交易日約 21:30 更新）</div> :
          <div class="list">
            {inds.map((x) => <>
              <button class="item" onClick={() => setOpenInd(openInd === x.name ? null : x.name)} data-testid="industry-row" data-open={openInd === x.name ? "1" : "0"}>
                <div style={{ minWidth: 0 }}>
                  <div class="name">{openInd === x.name ? "▾" : "▸"} {x.name} {x.info.stage ? <span class={`ttag tt-${x.kind} tt-core`} style={{ cursor: "inherit" }}>{String(x.info.stage).replace(/^・/, "")}</span> : null}</div>
                  <div class="sub" style={{ whiteSpace: "normal" }}>熱度 <HeatBar v={x.heat} /><span class="muted">・{x.info.n ?? x.top.length} 檔</span></div>
                </div>
                <div class="px">
                  <div class="c num"><span class="lbl">20 日超額</span><span class={typeof x.info.ex20 === "number" ? (x.info.ex20 >= 0 ? "up" : "down") : "muted"}>{pc(x.info.ex20)}</span></div>
                  <div class="c num"><span class="lbl">檔數</span>{x.info.n ?? "—"}</div>
                </div>
              </button>
              {openInd === x.name && <div class="list ind-top" data-testid="industry-top">
                {x.top.length === 0 ? <div class="empty">沒有成分股清單</div> : x.top.map((m) => (
                  <button class="item" onClick={() => openStock(m.code, m.name, x.top)} data-testid="industry-member">
                    <div style={{ minWidth: 0 }}>
                      <div class="name">{m.name} <span class="muted num" style={{ fontWeight: 400, fontSize: "13px" }}>{m.code}</span></div>
                      <div class="sub" style={{ whiteSpace: "normal" }}>熱度 <HeatBar v={m.heat} /></div>
                    </div>
                    <div class="px">
                      <div class="c num"><span class="lbl">20 日超額</span><span class={typeof m.ex20 === "number" ? (m.ex20 >= 0 ? "up" : "down") : "muted"}>{pc(m.ex20)}</span></div>
                      <div class="c num"><span class="lbl">量能</span>{times(m.vr)}</div>
                    </div>
                  </button>
                ))}
              </div>}
            </>)}
          </div>}
      </div>;
    })() : <>
    <div class="section-title"><span>題材・依熱度高到低</span><span>{list.length} 個</span></div>
    <div class="list">
      {list.map((x) => (
        <button class="item" onClick={() => openTheme(x.theme)} data-testid="theme-heat-row">
          <div style={{ minWidth: 0 }}>
            <div class="name">{x.theme} <span class={`ttag tt-${x.kind} tt-core`} style={{ cursor: "inherit" }}>{String(x.info.stage ?? "").replace(/^・/, "")}</span></div>
            <div class="sub" style={{ whiteSpace: "normal" }}>題材熱度 <HeatBar v={x.heat} /><span class="muted">・{x.members} 檔</span></div>
            <div class="sub" style={{ whiteSpace: "normal" }}>{themeStatsText(x.info)}</div>
          </div>
          <div class="px">
            <div class="c num"><span class="lbl">20 日超額</span><span class={typeof x.info.ex20 === "number" ? (x.info.ex20 >= 0 ? "up" : "down") : "muted"}>{pc(x.info.ex20)}</span></div>
            <div class="c num"><span class="lbl">5 日超額</span><span class={typeof x.info.ex5 === "number" ? (x.info.ex5 >= 0 ? "up" : "down") : "muted"}>{pc(x.info.ex5)}</span></div>
          </div>
        </button>
      ))}
    </div>
    </>}
    <p class="muted" style={{ fontSize: "12px", lineHeight: 1.6 }}>{THEME_CAVEAT}</p>
  </div>;
}

/** 12/20 個股熱度小字（stockHeat，0～100，灰→紅）；只做顯示 */
export function StockHeat({ code }: { code: string }) {
  const d = useStore((s) => s.themeTags?.data);
  const latest = useStore((s) => s.tw.asOf ?? "");
  useEffect(() => { void refreshThemeTags(); }, []);
  const h = stockHeatOf(d, code, latest);
  if (!h) return null;
  const k = h.heat / 100;
  const color = `rgb(${Math.round(120 + 91 * k)}, ${Math.round(128 - 81 * k)}, ${Math.round(140 - 93 * k)})`;
  return <span class="sheat num" style={{ color, borderColor: color }} data-testid="stock-heat" title={`個股熱度 ${Math.round(h.heat)}（0～100，20 日超額報酬與量能比在全市場的百分位；只做顯示）`}>個股熱度 {Math.round(h.heat)}</span>;
}
