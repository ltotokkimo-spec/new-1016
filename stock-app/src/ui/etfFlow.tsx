// 12/29 使用者：選股 → ETF 加「買賣超」：主動式 ETF 買超、賣超第一的股票＋全部明細（可篩選、排序）。
// 資料、算法與「ETF排行」相同（activeRank／pickDays），點一列開同一張明細。只做顯示。
import { useEffect, useMemo, useState } from "preact/hooks";
import { activeCoverage, activeMoves, sortMoves, type ActiveMove, type MoveKind, type MoveSort } from "../lib/activeEtf";
import type { Scored } from "../engine/score";
import { prettyW, taipeiToday } from "../lib/dates";
import { isLiveNow, livePolling, type LiveQuote } from "../data/twLive";
import { LIVE_MS, refreshActiveLive, refreshLive, unscoredStock, useStore } from "../store";
import { amt, useActiveFresh, WhoSheet } from "./etfRank";
import { cls, fmtPct, fmtPrice } from "./common";

const KINDS: MoveKind[] = ["新增", "清倉", "加碼", "減碼"];
const TONE: Record<MoveKind, string> = { 新增: "up", 加碼: "up", 減碼: "down", 清倉: "down" };
const MAX = 150;
type Row = ActiveMove<Scored> & { price: number; chg?: number; time?: string };

const pctText = (r: Row) => (r.kind === "新增" ? "新增" : r.pct === undefined ? "—" : fmtPct(r.pct, 1));

function Focus({ r, side, onClick }: { r?: Row; side: "buy" | "sell"; onClick: () => void }) {
  const t = side === "buy" ? "買超第一" : "賣超第一";
  if (!r) return <div class="card" data-testid={`flow-top-${side}`}><div class="muted" style={{ fontSize: "12px" }}>{t}</div><div class="muted" style={{ marginTop: "6px" }}>這段期間沒有</div></div>;
  return (
    <button class="card flow-top" onClick={onClick} data-testid={`flow-top-${side}`} data-code={r.item.code}>
      <div class="muted" style={{ fontSize: "12px" }}>{t}</div>
      <div style={{ fontWeight: 700, fontSize: "16px", marginTop: "2px" }}>{r.item.name} <span class="muted num" style={{ fontWeight: 400, fontSize: "12.5px" }}>{r.item.code}</span></div>
      <div class="num" style={{ fontSize: "13px" }}><span class="muted" style={{ fontSize: "11.5px" }}>{r.time ? `現價 ${r.time}` : "收盤"} </span>{fmtPrice(r.price)} {r.chg !== undefined && Number.isFinite(r.chg) && <span class={cls(r.chg)}>{fmtPct(r.chg)}</span>}</div>
      <div class={`num ${cls(r.amount)}`} style={{ fontSize: "20px", fontWeight: 700, marginTop: "4px" }}>{amt(r.amount)}</div>
      <div class="muted" style={{ fontSize: "12px" }}>{r.nBuy} 檔 ETF 買：{r.nSell} 檔賣</div>
    </button>
  );
}

export function EtfFlowView({ open }: { open: (s: Scored, list?: Scored[]) => void }) {
  useActiveFresh();
  const active = useStore((s) => s.activeEtf);
  const scored = useStore((s) => s.tw.scored);
  const prices = useStore((s) => s.prices);
  const live = useStore((s) => s.live) as Record<string, LiveQuote>;
  const [days, setDays] = useState<1 | 5>(1);
  const [kind, setKind] = useState<MoveKind | "全部">("全部");
  const [by, setBy] = useState<MoveSort>("amount");
  const [desc, setDesc] = useState(true);
  const [who, setWho] = useState<Row | null>(null);
  const byCode = useMemo(() => new Map(scored.map((s) => [s.code, s])), [scored]);
  // 沒有評分的股票（成交太少、剛上市）用收盤價表補上，明細才不會少列
  const res = useMemo(() => activeMoves<Scored>(active?.data, days, (c) => byCode.get(c) ?? (prices[c] ? unscoredStock(c, prices[c].name, prices[c].close) : undefined)), [active?.data, days, byCode, prices]);
  const rows = useMemo(() => res.rows.map((r): Row => {
    const q = live[r.item.code], now = !!q && isLiveNow(q, taipeiToday());
    const lc = q && Number.isFinite(q.prevClose) && q.prevClose > 0 ? q.price / q.prevClose - 1 : undefined;
    return { ...r, price: now ? q!.price : r.item.close, chg: now ? lc : r.item.chg1d ?? (q?.price === r.item.close ? lc : undefined), time: now ? q!.time.slice(0, 5) : undefined };
  }), [res, live]);
  const top = { buy: rows.filter((r) => r.amount > 0).sort((a, b) => b.amount - a.amount)[0], sell: rows.filter((r) => r.amount < 0).sort((a, b) => a.amount - b.amount)[0] };
  const list = useMemo(() => sortMoves(kind === "全部" ? rows : rows.filter((r) => r.kind === kind), by, desc, kind === "減碼" || kind === "清倉"), [rows, kind, by, desc]);
  const codes = [top.buy, top.sell, ...list.slice(0, 60)].filter((r): r is Row => !!r).map((r) => r.item.code);
  const codeKey = [...new Set(codes)].sort().join(",");
  useEffect(() => {
    if (!codeKey) return;
    const cs = codeKey.split(",");
    refreshLive(cs);
    const t = setInterval(() => { if (livePolling()) refreshLive(cs); }, LIVE_MS);
    return () => clearInterval(t);
  }, [codeKey]);
  const cover = activeCoverage(active?.data), used = res.used;
  const total = active?.data.etfs.length ?? 0;
  const pubN = used[0] ? Object.keys(used[0].prev).length : 0; // 這一天有前後兩份持股可以比對的檔數
  const sortBtn = (k: MoveSort, l: string) => (
    <button aria-pressed={by === k} onClick={() => { if (by === k) setDesc(!desc); else { setBy(k); setDesc(true); } }} data-testid={`flow-sort-${k}`}>{l}{by === k ? (desc ? " ▼" : " ▲") : ""}</button>
  );
  const items = list.map((r) => r.item);
  return (
    <div data-testid="etf-flow">
      <div class="seg" role="group" aria-label="期間" style={{ marginBottom: "8px" }}>
        <button aria-pressed={days === 1} onClick={() => setDays(1)} data-testid="flow-d1">最新一天</button>
        <button aria-pressed={days === 5} onClick={() => setDays(5)} data-testid="flow-d5">近 5 日</button>
      </div>
      {who && <WhoSheet row={who} days={days} live={live} onClose={() => setWho(null)} openDetail={() => open(who.item, items)} />}
      {!active ? <div class="empty">主動式 ETF 持股下載中…</div> : !used.length ? <div class="empty">{active.error ?? "還沒有可以比對的持股"}</div> : <>
        <div class="muted" style={{ fontSize: "12.5px", lineHeight: 1.6, marginBottom: "8px" }} data-testid="flow-asof">
          持股資料日 <b>{days === 5 && used.length > 1 ? `${prettyW(used[used.length - 1].date)} ～ ` : ""}{prettyW(used[0].date)}</b>・已公布 {pubN}／共 {total} 檔
          {days === 1 && res.partial && <div style={{ color: "var(--warn, #b45309)" }} data-testid="flow-partial">{prettyW(res.partial.date)} 只有 {res.partial.n}／{res.partial.of} 檔公布，還沒過半，所以先顯示 {prettyW(used[0].date)}</div>}
          {days === 5 && pubN * 2 < total && <div style={{ color: "var(--warn, #b45309)" }}>最新一天還沒公布齊，合計會再變動</div>}
          <div>{active.liveProgress ? `正在檢查最新持股… ${active.liveProgress.done}/${active.liveProgress.total}` : <>{cover && cover.date > used[0].date ? `最新公布到 ${prettyW(cover.date)}（${cover.n}／${cover.of} 檔）` : ""} <button class="linkbtn" onClick={() => refreshActiveLive()} data-testid="flow-recheck">重新檢查</button></>}</div>
        </div>
        <div class="grid2 flow-tops">
          <Focus r={top.buy} side="buy" onClick={() => top.buy && setWho(top.buy)} />
          <Focus r={top.sell} side="sell" onClick={() => top.sell && setWho(top.sell)} />
        </div>
        <div class="section-title"><span>主動式 ETF 買賣明細</span><span data-testid="flow-count">共 {list.length} 檔</span></div>
        <div class="chips rate-chips" style={{ marginBottom: "8px" }} role="group" aria-label="買賣篩選">
          {(["全部", ...KINDS] as const).map((k) => <button class="chip" aria-pressed={kind === k} onClick={() => setKind(k)} data-testid={`flow-kind-${k}`}>{k} {k === "全部" ? rows.length : rows.filter((r) => r.kind === k).length}</button>)}
        </div>
        <div class="flow-row flow-head"><span>股票</span>{sortBtn("chg", "漲跌幅")}{sortBtn("amount", "變動金額")}{sortBtn("pct", "變動幅度")}</div>
        {!list.length ? <div class="empty">沒有{kind === "全部" ? "買賣" : kind}的股票</div> : <div class="list" data-testid="flow-list">
          {list.slice(0, MAX).map((r) => (
            <button class="flow-row" onClick={() => setWho(r)} data-testid="flow-item" data-code={r.item.code} data-kind={r.kind} key={r.item.code}>
              <span class="flow-nm"><b>{r.item.name}</b><span class="muted num">{r.item.code} <i class={TONE[r.kind]}>{r.kind}</i></span></span>
              <span class="num">{fmtPrice(r.price)}<small class={cls(r.chg)}>{r.chg !== undefined && Number.isFinite(r.chg) ? fmtPct(r.chg) : "—"}</small></span>
              <span class={`num ${cls(r.amount)}`}>{amt(r.amount)}<small class="muted">{r.nBuy} 買 {r.nSell} 賣</small></span>
              <span class={`num ${cls(r.amount)}`}>{pctText(r)}</span>
            </button>
          ))}
        </div>}
        {list.length > MAX && <div class="muted" style={{ fontSize: "12px", marginTop: "6px" }}>只列前 {MAX} 檔</div>}
        <div class="muted" style={{ fontSize: "12px", lineHeight: 1.7, marginTop: "10px" }} data-testid="flow-note">
          這是投信公布的持股變動，<b>只供參考，不是買賣建議</b>。投資人申購、贖回 ETF 也會讓股數變動，不一定是經理人主動加減碼。
          <br />新增＝之前沒有任何一檔主動式 ETF 持有；清倉＝全部賣光；加碼／減碼＝合計股數增加／減少。
          <br />變動金額＝增減股數 × 最近收盤價（估算）；變動幅度＝增減股數 ÷ 期間開始前的合計持股。只算台股個股，和「ETF排行」同一份資料。{res.missing > 0 ? `另有 ${res.missing} 檔查不到股價，沒有列出。` : ""}
        </div>
      </>}
    </div>
  );
}
