import type { ComponentChildren } from "preact";
import { useEffect, useState } from "preact/hooks";
import { highWinStale, type HighWinStock } from "../engine/highWin";
import { refreshHighWin, useStore } from "../store";
import { cls, fmtPct } from "./common";

const md = (d: string) => `${+d.slice(4, 6)}/${+d.slice(6, 8)}`;
const lots = (x?: number) => (x === undefined ? "—" : `${x > 0 ? "+" : ""}${Math.round(x / 1000).toLocaleString("zh-TW")} 張`);
const pc = (x?: number) => (x === undefined ? "—" : `${(x * 100).toFixed(1)}%`);

/** 每檔下面多一行：這份名單自己的數字（資料日＝名單的日期） */
export function HighWinInfo({ x }: { x: HighWinStock }) {
  return <div class="sub" style={{ whiteSpace: "normal" }} data-testid="highwin-info">離20日線 {x.gap20 === undefined ? "—" : fmtPct(x.gap20)}・5日 外資 <span class={cls(x.foreign5 ?? 0)}>{lots(x.foreign5)}</span>、投信 <span class={cls(x.trust5 ?? 0)}>{lots(x.trust5)}</span>{x.rank !== undefined && <>・模型第 {x.rank} 名</>}</div>;
}

export function HighWinView({ row }: { row: (x: HighWinStock) => ComponentChildren }) {
  const d = useStore((s) => s.highWin?.data);
  const twAsOf = useStore((s) => s.tw.asOf);
  const [err, setErr] = useState(false);
  const [busy, setBusy] = useState(false);
  const pull = async (force = false) => { setBusy(true); const ok = await refreshHighWin(force); setBusy(false); setErr(!ok); };
  useEffect(() => { void pull(); const t = setInterval(() => void pull(), 10 * 60_000); return () => clearInterval(t); }, []);
  if (!d) return err
    ? <div class="error" style={{ marginTop: "10px" }} data-testid="highwin-err">高勝率組合名單下載失敗。<button class="linkbtn" disabled={busy} onClick={() => void pull(true)}>再試一次</button></div>
    : <div class="empty">下載名單中…</div>;
  return (
    <div data-testid="highwin">
      <div class="notice" style={{ marginTop: "10px", fontSize: "13px", lineHeight: 1.7 }} data-testid="highwin-head">
        <div>資料日期 <b>{md(d.asOf)} 收盤</b></div>
        {highWinStale(d, twAsOf) && <div style={{ color: "var(--warn, #b45309)", fontWeight: 600 }} data-testid="highwin-stale">名單還沒更新（行情已到 {md(twAsOf!)}）；交易日約 21:30～22:00 算好</div>}
        <div data-testid="highwin-caveat"><b>{d.caveat}</b></div>
        {d.rule && <details><summary class="muted">條件怎麼訂的</summary><div class="muted" style={{ fontSize: "12px" }}>{d.rule}</div></details>}
      </div>
      {d.groups.map((g) => (
        <section data-testid={`highwin-${g.key}`}>
          <div class="section-title"><span>{g.title}</span><span>{g.stocks.length} 檔</span></div>
          <div class="muted" style={{ fontSize: "12px", lineHeight: 1.6, marginBottom: "8px" }}>
            {g.desc}
            {g.tests.map((t) => <div data-testid="highwin-test">回測 {t.period}（{t.n?.toLocaleString("zh-TW") ?? "—"} 筆）：20 天後贏過一半股票的比例 {pc(t.beatMedian)}・上漲比例 {pc(t.up)}・平均比元大台灣50 {t.vs0050 === undefined ? "—" : `${t.vs0050 < 0 ? "少" : "多"} ${Math.abs(t.vs0050 * 100).toFixed(2)} 個百分點`}</div>)}
          </div>
          {g.stocks.length ? <div class="list">{g.stocks.map((x) => row(x))}</div> : <div class="empty">今天沒有符合的股票</div>}
        </section>
      ))}
    </div>
  );
}
