import { DisposalTag } from "./disposalTag";
// 族群分頁裡的「盤中資金」「族群輪動」（12/16）：讀 intraday.json，只做顯示，不改評分與規則、不放持股資料
import { useEffect, useState } from "preact/hooks";
import type { Scored } from "../engine/score";
import { fmtE8, type FlowGroup, type FlowKind, type FlowMove, type FlowStock } from "../data/intradayFlow";
import { findScored, refreshIntradayFlow, useStore } from "../store";
import { prettyW, taipeiToday } from "../lib/dates";
import { cls } from "./common";
import { SimpleStockDetail } from "./screens";

const sgn = (x?: number, d = 1) => (x === undefined ? "—" : `${x > 0 ? "+" : ""}${x.toFixed(d)}`);

function KindSeg({ kind, setKind }: { kind: FlowKind; setKind: (k: FlowKind) => void }) {
  return (
    <div class="seg" role="group" aria-label="族群分類" data-testid="flow-kind">
      <button aria-pressed={kind === "theme"} onClick={() => setKind("theme")}>題材族群</button>
      <button aria-pressed={kind === "industry"} onClick={() => setKind("industry")}>官方產業別</button>
    </div>
  );
}

/** 股票列：中文股名＋漲跌（＋成交億）；每一檔都能點：App 有評分就開原本的個股頁，沒有就開簡易個股頁 */
function StockChips({ stocks, open, value, label, dim, testid }: { stocks: FlowStock[]; open: (s: Scored) => void; value?: boolean; label?: string; dim?: boolean; testid?: string }) {
  const [simple, setSimple] = useState<FlowStock | null>(null);
  if (!stocks.length) return null;
  return (
    <>
      {label && <div class="muted" style={{ fontSize: "11.5px", marginTop: "6px" }} data-testid="flow-stock-label">{label}</div>}
      <div style={{ display: "flex", flexWrap: "wrap", gap: "6px", marginTop: label ? "3px" : "6px", opacity: dim ? 0.6 : undefined }} data-testid={testid}>
        {stocks.map((x) => (
          <button class="chip" onClick={() => { const s = findScored(x.code, "TW"); if (s) open(s); else setSimple(x); }} data-testid="flow-stock" data-code={x.code}>
            {x.name}<span class="muted num" style={{ fontSize: "11px" }}> {x.code}</span><DisposalTag code={x.code} compact /> <span class={`num ${cls(x.chg)}`}>{x.chg === undefined ? "" : `${sgn(x.chg)}%`}</span>
            {value && x.value_e8 !== undefined && <span class="muted num" style={{ fontSize: "11px" }}>・{fmtE8(x.value_e8)}</span>}
          </button>
        ))}
      </div>
      {simple && <SimpleStockDetail code={simple.code} name={simple.name} onClose={() => setSimple(null)} />}
    </>
  );
}

function useFlow() {
  const flow = useStore((s) => s.intraFlow?.data);
  const err = useStore((s) => s.intraFlowError);
  useEffect(() => {
    void refreshIntradayFlow();
    const t = setInterval(() => void refreshIntradayFlow(), 2 * 60_000); // 資料約 10～20 分鐘更新一次，2 分鐘看一次就夠
    return () => clearInterval(t);
  }, []);
  return { flow, err };
}

function useKind(): [FlowKind, (k: FlowKind) => void] {
  const [k, setK] = useState<FlowKind>(() => { try { return localStorage.getItem("flowKind") === "industry" ? "industry" : "theme"; } catch { return "theme"; } });
  return [k, (x) => { setK(x); try { localStorage.setItem("flowKind", x); } catch { /* 不重要 */ } }];
}

function Head({ updated, date, session }: { updated: string; date: string; session: string }) {
  const old = date !== taipeiToday();
  return (
    <div class="muted" style={{ fontSize: "12px", margin: "8px 2px" }} data-testid="flow-updated">
      🕒 更新於 {updated}・{session}{old && <b style={{ color: "var(--warn, #b7791f)" }}>（{prettyW(date)} 上一交易日收盤資料）</b>}
    </div>
  );
}

function Note({ note }: { note?: string }) {
  return <div class="muted" style={{ fontSize: "12px", margin: "14px 2px 4px", lineHeight: 1.6 }} data-testid="flow-note">{note || "盤中沒有公開的買賣方明細，這裡用即時成交量 × 價格推估成交金額、用漲跌判斷方向，是推估不是精確資金流；只做顯示與記錄，不是買賣訊號。"}</div>;
}

function Loading({ err }: { err?: string }) {
  return <div class="empty" data-testid="flow-empty">{err ? `盤中資金資料下載失敗（${err}），稍後自動重試` : "下載盤中資金資料中…"}</div>;
}

function GroupCard({ g, open }: { g: FlowGroup; open: (s: Scored) => void }) {
  const [opened, setOpened] = useState(false);
  return (
    <div class="card" style={{ marginBottom: "8px", padding: "10px 12px" }} data-testid="flow-group">
      <div onClick={() => setOpened(!opened)} style={{ cursor: "pointer" }} role="button" aria-expanded={opened}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: "8px" }}>
          <b>{g.name}<span class="muted num" style={{ fontSize: "11px", fontWeight: 400 }}> {g.n ?? g.stocks.length} 檔</span></b>
          <span class="num" style={{ fontSize: "13px" }}>資金熱度 <b class={cls(g.heat)} data-testid="flow-heat">{sgn(g.heat, 2)}</b> <span class="muted" aria-hidden="true">{opened ? "▲" : "▼"}</span></span>
        </div>
        <div class="muted num" style={{ fontSize: "12.5px", marginTop: "4px", lineHeight: 1.6 }}>
          量能 平常的 <b>{g.vol_ratio === undefined ? "—" : g.vol_ratio.toFixed(1)}</b> 倍・成交 {fmtE8(g.value_e8)}（占 {g.share?.toFixed(1) ?? "—"}%，平常 {g.normal_share?.toFixed(1) ?? "—"}%）
          <br />上漲股成交占 <span class="up">{g.up_ratio?.toFixed(0) ?? "—"}%</span>・下跌股 <span class="down">{g.down_ratio?.toFixed(0) ?? "—"}%</span>・漲跌中位數 <span class={cls(g.chg_med)}>{sgn(g.chg_med)}%</span>
        </div>
        {g.vol_ratio !== undefined && g.up_ratio !== undefined && g.down_ratio !== undefined && (
          <div class="muted num" style={{ fontSize: "11.5px", marginTop: "3px" }} data-testid="flow-heat-calc">
            熱度＝量能 {g.vol_ratio.toFixed(2)} ×（上漲 {g.up_ratio.toFixed(0)}% − 下跌 {g.down_ratio.toFixed(0)}%）＝ <b class={cls(g.heat)}>{sgn(g.heat, 2)}</b>（只看錢流向漲或跌，不看漲幅大小）
          </div>
        )}
        {g.chg_med !== undefined && (
          <div class="muted num" style={{ fontSize: "11.5px", marginTop: "2px" }} data-testid="flow-med-note">
            漲跌中位數＝族群{g.related?.length ? "核心股" : ""} {g.n ?? g.stocks.length} 檔今天漲跌幅由小排到大、正中間那一檔的 <span class={cls(g.chg_med)}>{sgn(g.chg_med)}%</span>（每檔一票，不看成交金額；不是平均）
          </div>
        )}
      </div>
      {opened && <StockChips stocks={g.stocks} open={open} value label={g.related?.length ? "核心股・今日成交最大" : "今日成交最大"} />}
      {opened && !!g.related?.length && <StockChips stocks={g.related} open={open} value dim testid="flow-related" label="相關股（只列出參考，不計入族群數字）" />}
    </div>
  );
}

/** 族群分頁「盤中資金」 */
export function IntradayMoney({ open }: { open: (s: Scored) => void }) {
  const { flow, err } = useFlow();
  const [kind, setKind] = useKind();
  if (!flow) return <Loading err={err} />;
  const m = flow.market;
  const groups = flow.views[kind];
  return (
    <div data-testid="flow-money">
      <KindSeg kind={kind} setKind={setKind} />
      <Head updated={flow.updated} date={flow.date} session={flow.session} />
      <div class="card num" style={{ lineHeight: 1.7 }} data-testid="flow-market">
        今日成交 <b>{fmtE8(m.value_e8)}</b><span class="muted">（平常全天 {fmtE8(m.avg20_e8)}）</span>
        <br />上漲 <b class="up">{m.up ?? "—"}</b> 家・下跌 <b class="down">{m.down ?? "—"}</b> 家
      </div>
      <div class="section-title"><span>族群資金熱度（高到低）</span><span>點族群看個股</span></div>
      {groups.length ? groups.map((g) => <GroupCard key={g.name} g={g} open={open} />) : <div class="empty">沒有族群資料</div>}
      <details class="card" style={{ fontSize: "12.5px", lineHeight: 1.7 }}>
        <summary>說明</summary>
        {[flow.explain.core, flow.explain.heat, flow.explain.vol_ratio, flow.explain.int_delta, flow.explain.d5_delta].filter(Boolean).map((t) => <div>・{t}</div>)}
      </details>
      <Note note={flow.explain.note} />
    </div>
  );
}

/** 區塊標題旁的「？」：點一下展開白話說明 */
function Help({ text, id }: { text: string; id: string }) {
  const [on, setOn] = useState(false);
  return (
    <>
      <button class="linkbtn" style={{ fontSize: "13px", marginLeft: "6px" }} onClick={() => setOn(!on)} aria-expanded={on} aria-label="說明" data-testid={`${id}-help`}>？</button>
      {on && <div class="muted" style={{ fontSize: "12px", margin: "0 2px 6px", lineHeight: 1.6, width: "100%" }} data-testid={`${id}-help-text`}>{text}</div>}
    </>
  );
}

function MoveList({ title, moves, open, empty, testid, recent, help }: { title: string; moves: FlowMove[]; open: (s: Scored) => void; empty: string; testid: string; recent: boolean; help: string }) {
  return (
    <>
      <div class="section-title" style={{ flexWrap: "wrap", justifyContent: "flex-start" }}><span>{title}</span><Help text={help} id={testid} /></div>
      <div class="card" data-testid={testid}>
        {moves.length ? moves.map((x, i) => (
          <div style={{ padding: "6px 0", borderTop: i ? "1px solid var(--line)" : undefined }}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: "8px", flexWrap: "wrap" }}>
              <b>{x.name}</b>
              <span class="muted" style={{ fontSize: "12px" }}>族群漲跌中位數 <span class={`num ${cls(x.chg_med)}`}>{sgn(x.chg_med)}%</span></span>
            </div>
            <div style={{ fontSize: "13px", marginTop: "2px" }} data-testid="flow-delta">
              {recent ? "這段時間資金占比比今天稍早" : "今天資金占比比近 5 日平均"} <b class={`num ${cls(x.delta)}`}>{sgn(x.delta)}</b> 個百分點
            </div>
            <StockChips stocks={x.stocks} open={open} label={recent ? "這段時間成交最多的 3 檔" : "今日成交最大"} />
          </div>
        )) : <div class="muted" style={{ fontSize: "13px" }}>{empty}</div>}
      </div>
    </>
  );
}

const HELP_IN = "正在流入＝最近一段時間（約 10～20 分鐘），這個族群吃掉全市場成交的比例比今天稍早高，而且多數成交在上漲股。下面的股票是這段時間成交最多的 3 檔，不是全天領頭股。";
const HELP_OUT = "正在流出＝最近一段時間，這個族群占全市場成交的比例比今天稍早低（或多數成交在下跌股）。下面的股票是這段時間成交最多的 3 檔。";
const HELP_D5_IN = "和近 5 日比：資金增加＝今天這個族群占全市場成交的比例，比近 5 個交易日的平均高。下面的股票是這個族群今天成交金額最大的幾檔。";
const HELP_D5_OUT = "和近 5 日比：資金減少＝今天這個族群占全市場成交的比例，比近 5 個交易日的平均低。下面的股票是這個族群今天成交金額最大的幾檔。";

/** 族群分頁「族群輪動」 */
export function SectorRotation({ open }: { open: (s: Scored) => void }) {
  const { flow, err } = useFlow();
  const [kind, setKind] = useKind();
  if (!flow) return <Loading err={err} />;
  const r = flow.rotation[kind];
  const mins = flow.interval_min ? `最近 ${flow.interval_min} 分鐘` : "最近一段";
  const noRecent = !r.now_in.length && !r.now_out.length;
  return (
    <div data-testid="flow-rotation">
      <KindSeg kind={kind} setKind={setKind} />
      <Head updated={flow.updated} date={flow.date} session={flow.session} />
      <div class="card" style={{ fontSize: "20px", fontWeight: 800, lineHeight: 1.5 }} data-testid="flow-headline">{r.headline || "目前沒有明顯的資金轉向"}</div>
      {noRecent
        ? <div class="card muted" style={{ fontSize: "13px", marginTop: "10px", lineHeight: 1.6 }} data-testid="flow-no-recent">目前沒有最近一段的資料（開盤後約 10～20 分鐘開始更新），請看下方和近 5 日比。</div>
        : <>
          <MoveList title={`正在流入（${mins}）`} moves={r.now_in} open={open} empty="這一段沒有明顯流入的族群" testid="flow-now-in" recent help={HELP_IN} />
          <MoveList title="正在流出" moves={r.now_out} open={open} empty="這一段沒有明顯流出的族群" testid="flow-now-out" recent help={HELP_OUT} />
        </>}
      <MoveList title="和近 5 日比：資金增加" moves={r.d5_in} open={open} empty="沒有明顯增加的族群" testid="flow-d5-in" recent={false} help={HELP_D5_IN} />
      <MoveList title="和近 5 日比：資金減少" moves={r.d5_out} open={open} empty="沒有明顯減少的族群" testid="flow-d5-out" recent={false} help={HELP_D5_OUT} />
      <details class="card" style={{ fontSize: "12.5px", lineHeight: 1.7, marginTop: "10px" }}>
        <summary>說明</summary>
        {[flow.explain.int_delta, flow.explain.d5_delta].filter(Boolean).map((t) => <div>・{t}</div>)}
      </details>
      <Note note={flow.explain.note} />
    </div>
  );
}
