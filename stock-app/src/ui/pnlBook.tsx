// 持股頁「損益表」分頁（1/1 使用者）：已賣出股票的損益，月／季／半年／年。資料由研究對話記在私人庫，App 只讀。
import { useEffect, useMemo, useState } from "preact/hooks";
import { inRange, inSpan, PNL_MODES, rangeOf, readPnl, sellsBy, shiftSpan, spanKey, spanLabel, SPANS, sumPnl, type PnlMode, type PnlTrade, type Span } from "../engine/pnlBook";
import { BROKERS, type Broker } from "../engine/score";
import { addDays, taipeiToday } from "../lib/dates";
import { loadPnl, useStore } from "../store";
import { cls, fmtPct, fmtPrice, fmtSigned } from "./common";

const md = (d: string) => `${+d.slice(4, 6)}/${+d.slice(6, 8)}`;
const at = (t: number) => { const s = new Date(t + 8 * 3600_000).toISOString(); return `${+s.slice(5, 7)}/${+s.slice(8, 10)} ${s.slice(11, 16)}`; };
const NOW: Record<Span, string> = { month: "這個月", quarter: "這一季", half: "這半年", year: "今年" };
const label = (b: Broker) => BROKERS.find((x) => x.key === b)!.label;

const ymd = (d: string) => `${d.slice(0, 4)}/${md(d)}`, iso = (d: string) => (d ? `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}` : "");
/** 自訂日期記在手機（只有兩個日期），下次打開還在 */
const RKEY = "pnlRange";
const savedRange = (): { on: boolean; from: string; to: string } => { try { const r = JSON.parse(localStorage.getItem(RKEY) ?? ""); const ok = (x: unknown) => (/^\d{8}$/.test(String(x)) ? String(x) : ""); return { on: r.on === true, from: ok(r.from), to: ok(r.to) }; } catch { return { on: false, from: "", to: "" }; } };

function Row({ t, year }: { t: PnlTrade; year?: boolean }) {
  const sell = t.side === "sell";
  return <div class="pnl-row" data-testid={sell ? "pnl-sell" : "pnl-buy"}>
    <div class="pnl-l">
      <div><b>{t.name}</b> <span class="muted num">{t.code}</span></div>
      <div class="muted">{year ? ymd(t.date) : md(t.date)}・{label(t.broker)}・{t.shares.toLocaleString("en-US")} 股</div>
      <div class="muted">{sell ? "賣價" : "買價"} {t.price === undefined ? "—" : fmtPrice(t.price)}{t.est && <span class="pnl-est" title="價格是估計的">估</span>}{sell && <>・均價 {t.cost === undefined ? "未知" : fmtPrice(t.cost)}</>}</div>
    </div>
    {sell ? <div class="pnl-r"><b class={cls(t.pnl)}>{t.pnl === undefined ? "—" : fmtSigned(t.pnl)}</b><div class={cls(t.pnl)}>{t.ret !== undefined ? fmtPct(t.ret) : t.pnl === undefined ? <span class="muted">算不出損益</span> : ""}</div></div>
      : <div class="pnl-r"><b>{t.amount === undefined ? "—" : Math.round(t.amount).toLocaleString("en-US")}</b><div class="muted">成交金額</div></div>}
  </div>;
}

export function PnlBookView() {
  const st = useStore((s) => s.pnlBook), on = useStore((s) => s.holdSync?.on);
  const [span, setSpan] = useState<Span>("month"), [busy, setBusy] = useState(false);
  const cur = spanKey(taipeiToday(), span);
  const [key, setKey] = useState(cur), [br, setBr] = useState<Broker | undefined>(), [mode, setMode] = useState<PnlMode>("net");
  const [rg, setRg0] = useState(savedRange), setRg = (x: Partial<typeof rg>) => { const n = { ...rg, ...x }; setRg0(n); try { localStorage.setItem(RKEY, JSON.stringify(n)); } catch { /* 存不了就只記到關掉 App */ } };
  const load = async (force: boolean) => { setBusy(true); try { await loadPnl(force); } finally { setBusy(false); } };
  useEffect(() => { void load(false); }, [on]);
  const r = useMemo(() => (st?.json !== undefined ? readPnl(st.json) : {}), [st?.json]);
  const b = r.book, why = r.err ?? st?.err;
  const pick = (s: Span) => { setRg({ on: false }); setSpan(s); setKey(spanKey(taipeiToday(), s)); };
  const status = <div class="muted" style={{ fontSize: "12px", lineHeight: 1.6 }} data-testid="pnl-status">
    {b ? `記帳更新 ${Number.isFinite(Date.parse(b.updatedAt)) ? at(Date.parse(b.updatedAt)) : "—"}${st?.okAt ? `・下載 ${at(st.okAt)}` : ""}` : busy ? "下載中…" : ""}
    {why && b && <div style={{ color: "var(--warn, #b45309)" }}>沒有抓到新的（{why}），先顯示上次下載的資料</div>}
  </div>;
  if (!b) return <div class="card stack" data-testid="pnl-empty">
    <b>{busy && !why ? "損益表下載中…" : "損益表還讀不到"}</b>
    {!busy && <div class="muted" style={{ fontSize: "13px", lineHeight: 1.6 }}>{!on ? "要先到「設定」打開「持股自動同步」，才讀得到記帳資料。" : `原因：${why ?? "還沒下載"}。`}</div>}
    {on && <button class="btn secondary" disabled={busy} onClick={() => void load(true)}>重新整理</button>}
  </div>;
  const today = taipeiToday(), range = rangeOf(rg.from, rg.to, b.since, today), long = rg.on && range.from.slice(0, 4) !== range.to.slice(0, 4);
  const quick = [{ label: "近 30 天", from: addDays(today, -29) }, { label: "近 90 天", from: addDays(today, -89) }, { label: "全部紀錄", from: b.since || today }];
  const all = rg.on ? inRange(b, range) : inSpan(b, key, span), rows = br ? all.filter((t) => t.broker === br) : all, s = sumPnl(rows);
  const sells = sellsBy(rows, mode), g = mode === "net" ? s : sumPnl(sells), win = sumPnl(sellsBy(rows, "win")).pnl, loss = sumPnl(sellsBy(rows, "loss")).pnl, word = mode === "win" ? "賺錢" : "賠錢", when = rg.on ? "這段期間" : key === cur ? NOW[span] : "這一期";
  const buys = rows.filter((t) => t.side === "buy");
  const first = b.since ? spanKey(b.since, span) : cur, prev = shiftSpan(key, span, -1), canPrev = !rg.on && prev >= first, canNext = key < cur;
  return <div data-testid="pnl-view">
    <div class="seg tight pnl-seg" data-testid="pnl-span">{SPANS.map((x) => <button aria-pressed={!rg.on && span === x.key} onClick={() => pick(x.key)}>{x.label}</button>)}<button aria-pressed={rg.on} onClick={() => setRg({ on: true, from: rg.from || b.since || today, to: rg.to || today })} data-testid="pnl-custom">自訂</button></div>
    {rg.on ? <div style={{ margin: "10px 0" }} data-testid="pnl-range">
      <div class="pnl-dates">
        <label class="field">從<input type="date" value={iso(rg.from)} max={iso(today)} onChange={(e) => setRg({ from: (e.target as HTMLInputElement).value.replace(/-/g, "") })} data-testid="pnl-from" /></label>
        <label class="field">到<input type="date" value={iso(rg.to)} max={iso(today)} onChange={(e) => setRg({ to: (e.target as HTMLInputElement).value.replace(/-/g, "") })} data-testid="pnl-to" /></label>
      </div>
      <div class="chips" style={{ marginTop: "8px" }} data-testid="pnl-quick">{quick.map((x) => <button class="chip" aria-pressed={range.from === x.from && range.to === today} onClick={() => setRg({ from: x.from, to: today })}>{x.label}</button>)}</div>
      <div style={{ marginTop: "8px", fontSize: "13px", lineHeight: 1.6 }}><b data-testid="pnl-label">{ymd(range.from)} ～ {ymd(range.to)}</b>{b.since && range.from < b.since && <div class="warn" style={{ fontSize: "12px" }} data-testid="pnl-before">{range.to < b.since ? `${ymd(b.since)} 才開始記帳，這段期間沒有紀錄。` : `${ymd(b.since)} 以前沒有記帳，實際只算到 ${ymd(b.since)} 起的買賣。`}</div>}</div>
    </div> : <div class="pnl-nav">
      <button class="btn secondary" aria-label="上一期" disabled={!canPrev} onClick={() => setKey(prev)} data-testid="pnl-prev">‹</button>
      <b data-testid="pnl-label">{spanLabel(key, span)}</b>
      <button class="btn secondary" aria-label="下一期" disabled={!canNext} onClick={() => setKey(shiftSpan(key, span, 1))} data-testid="pnl-next">›</button>
    </div>}
    <div class="chips" style={{ marginBottom: "10px" }} data-testid="pnl-broker">{[undefined, ...BROKERS.map((x) => x.key)].map((k) => <button class="chip" aria-pressed={br === k} onClick={() => setBr(k)}>{k ? label(k) : "全部"}</button>)}</div>
    <div class="seg tight pnl-seg" style={{ marginBottom: "10px" }} data-testid="pnl-mode">{PNL_MODES.map((x) => <button aria-pressed={mode === x.key} onClick={() => setMode(x.key)}>{x.label}</button>)}</div>
    <div class="card" data-testid="pnl-sum">
      <div class="muted" style={{ fontSize: "12px" }}>{mode === "net" ? "已實現損益・賺賠相抵" : mode === "win" ? "賺錢的賣出加總" : "賠錢的賣出加總"}{br ? `（${label(br)}）` : ""}</div>
      {s.sells === 0 ? <div style={{ margin: "6px 0", lineHeight: 1.6 }} data-testid="pnl-none">{rg.on ? "這段期間沒有賣出" : `${when}還沒有賣出`}{canPrev && <> <button class="btn secondary" style={{ marginLeft: "6px" }} onClick={() => setKey(prev)} data-testid="pnl-goprev">看 {spanLabel(prev, span)}</button></>}</div>
        : mode !== "net" && g.sells === 0 ? <div style={{ margin: "6px 0", lineHeight: 1.6 }} data-testid="pnl-none">{when}沒有{word}的賣出</div>
        : <div class={`big num ${cls(g.pnl)}`} style={{ fontSize: "26px" }} data-testid="pnl-total">{g.pnl === undefined ? "—" : fmtSigned(g.pnl)}<span style={{ fontSize: "13px" }}> 元</span></div>}
      {mode === "net" && (win !== undefined || loss !== undefined) && <div class="num" style={{ fontSize: "13px", margin: "2px 0 6px" }} data-testid="pnl-both">{win === undefined ? <span class="muted">沒有賺錢的</span> : <>賺 <b class="up">{fmtSigned(win)}</b> 元</>}・{loss === undefined ? <span class="muted">沒有賠錢的</span> : <>賠 <b class="down">{fmtSigned(loss)}</b> 元</>}</div>}
      <div class="pnl-facts">{mode === "net" ? <><span>賣出 <b>{s.sells}</b> 筆</span><span>賺錢 <b>{s.wins}</b> 筆</span></> : <span>{word} <b>{g.sells}</b> 筆（共賣出 {s.sells} 筆）</span>}<span>{mode === "net" ? "" : "整期"}手續費與稅 <b>{Math.round(s.fees).toLocaleString("en-US")}</b> 元</span></div>
      {(g.est > 0 || s.unknown > 0) && <div class="muted" style={{ fontSize: "12px", lineHeight: 1.6 }}>{[g.est > 0 && `${g.est} 筆賣價是估計的`, s.unknown > 0 && `${s.unknown} 筆不知道均價，算不出損益、沒有加進來`].filter(Boolean).join("；")}</div>}
      {!br && <div class="pnl-two">{BROKERS.map((x) => { const y = sumPnl(sellsBy(all.filter((t) => t.broker === x.key), mode)); return <div data-testid={`pnl-${x.key}`}><div class="muted" style={{ fontSize: "12px" }}>{x.label}・{mode === "net" ? "賣出" : word} {y.sells} 筆</div><b class={cls(y.pnl)}>{y.pnl === undefined ? (y.sells ? "—" : mode === "net" ? "沒有賣出" : `沒有${word}的`) : fmtSigned(y.pnl)}</b></div>; })}</div>}
    </div>
    {sells.length > 0 && <><div class="section-title"><span>{mode === "net" ? "賣出明細" : `${word}的賣出（金額大到小）`}</span><span>{sells.length} 筆</span></div><div class="card pnl-list">{sells.map((t) => <Row key={t.id} t={t} year={long} />)}</div></>}
    {buys.length > 0 && <details class="card pnl-list" style={{ marginTop: "12px" }} data-testid="pnl-buys"><summary>買進明細（{buys.length} 筆）</summary>{buys.map((t) => <Row key={t.id} t={t} year={long} />)}</details>}
    <div class="muted" style={{ fontSize: "12px", lineHeight: 1.7, margin: "12px 0" }} data-testid="pnl-note">
      從 {b.since ? `${b.since.slice(0, 4)}/${md(b.since)}` : "開始記帳"} 起的買賣才有紀錄。損益已扣手續費與證交稅；不含股息，也不含還沒賣出的帳面損益。只算口袋與元大的真實買賣，三本實單不算進來。剛賣掉、這裡還沒看到的是「等待記帳」，記好後會自動出現。{b.bad > 0 ? `另有 ${b.bad} 筆資料讀不懂，沒有算進來。` : ""}
    </div>
    {status}
    <button class="btn secondary" style={{ marginTop: "8px" }} disabled={busy} onClick={() => void load(true)} data-testid="pnl-reload">{busy ? "下載中…" : "重新整理"}</button>
  </div>;
}
