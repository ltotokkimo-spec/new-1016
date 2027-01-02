// 三本實單最上面的「自動買賣」卡（1/2 使用者）：現在補算到哪一天、下一個交易日預計買賣什麼；可以改回手動。
import { useEffect, useMemo } from "preact/hooks";
import type { AiEtf } from "../engine/aiEtf";
import { autoPreview, isAuto, realNext, type AutoKind } from "../engine/autoBook";
import { nextWeekday, prettyW } from "../lib/dates";
import { autoWeight, refreshAuto, setAuto, useStore } from "../store";
import { fmtPrice } from "./common";

const RULE: Record<AutoKind, string> = {
  real: "每 5 個交易日換成候選股分數前 8 檔、平均買（金融、電信等防禦股只在候選不夠時補）；收盤跌破停損價，隔天賣出。",
  dual: "照「雙引擎」名單調整比重（每 5 個交易日判斷）；收盤跌破停損價，隔天賣出，下次判斷前不買回。",
  turn: "照剛轉強 TURN+ 名單買進，每檔分 3 天補到目標比例；收盤跌破停損價，隔天賣出。0050 在 40 日線下不買新股票。",
};
export function AutoCard({ kind, etf }: { kind: AutoKind; etf: AiEtf }) {
  const on = isAuto(etf), sig = useStore((s) => s.autoSig)?.data, err = useStore((s) => s.autoErr), sizing = useStore((s) => s.sizing);
  useEffect(() => { if (on) void refreshAuto(); }, [on]);
  const a = etf.auto;
  const next = sig ? [nextWeekday(sig.asOf), a?.since ?? ""].sort().at(-1)! : "";
  const plan = useMemo(() => (on && sig && a!.done >= sig.asOf ? autoPreview(kind, etf, sig, next, autoWeight) : undefined), [on, sig, etf, sizing]);
  if (!on) return (
    <div class="card stack" data-testid={`auto-${kind}`}>
      <div class="row" style={{ justifyContent: "space-between", flexWrap: "nowrap" }}>
        <span class="muted" style={{ fontSize: "13px" }}>目前由你手動記成交</span>
        <button class="btn secondary" style={{ flex: "none" }} data-testid={`auto-on-${kind}`} onClick={() => { if (window.confirm(`改成自動買賣？\n\n${RULE[kind]}\n\n從下一個交易日開始，用收盤價記帳，不會向券商下單。`)) void setAuto(kind, true); }}>改成自動買賣</button>
      </div>
    </div>
  );
  const sells = plan?.filter((o) => o.side === "sell") ?? [], buys = plan?.filter((o) => o.side === "buy") ?? [];
  const left = kind === "real" && sig ? realNext(sig) : undefined;
  return (
    <div class="card stack" data-testid={`auto-${kind}`}>
      <div class="row" style={{ justifyContent: "space-between", flexWrap: "nowrap" }}>
        <b>自動買賣中・參考帳</b>
        <button class="linkbtn" style={{ flex: "none" }} data-testid={`auto-off-${kind}`} onClick={() => { if (window.confirm("改回手動記成交？\n\n現有持股和紀錄都保留，之後不會再自動買賣。")) void setAuto(kind, false); }}>改回手動</button>
      </div>
      <div style={{ fontSize: "13px", lineHeight: 1.6 }}>{RULE[kind]}</div>
      <div class="muted" style={{ fontSize: "12px", lineHeight: 1.6 }} data-testid={`auto-state-${kind}`}>
        {prettyW(a!.since)} 起自動，已算到 {prettyW(a!.done)}。買賣用當天收盤價記帳，<b>不會向券商下單</b>，也不會跳停損通知；你真正買的股票請記在「持股」頁。
      </div>
      {err && <div class="notice" style={{ fontSize: "12.5px" }}>{err}</div>}
      {!sig && !err && <div class="muted" style={{ fontSize: "13px" }}>正在下載自動買賣的名單…</div>}
      {plan && <div data-testid={`auto-plan-${kind}`}>
        <b style={{ fontSize: "13.5px" }}>{prettyW(next)} 收盤預計：{plan.length ? `賣 ${sells.length} 檔、買 ${buys.length} 檔` : "不用買賣"}</b>
        {plan.map((o) => (
          <div class="row" style={{ justifyContent: "space-between", flexWrap: "nowrap", gap: "8px", padding: "5px 0", borderTop: "1px solid var(--line)", fontSize: "13px" }}>
            <span style={{ minWidth: 0 }}><span class={o.side === "buy" ? "up" : "down"}>{o.side === "buy" ? "買" : "賣"}</span> {o.name} <span class="muted num">{o.code}</span><br /><span class="muted" style={{ fontSize: "11.5px" }}>{o.why}</span></span>
            <span class="num" style={{ textAlign: "right", flex: "none" }}>{o.shares.toLocaleString()} 股<br /><span class="muted" style={{ fontSize: "11.5px" }}>收盤 {fmtPrice(o.price)}</span></span>
          </div>
        ))}
        {plan.length > 0 && <div class="muted" style={{ fontSize: "11.5px", marginTop: "4px" }}>股數用最近收盤價估算，實際以當天收盤價為準。</div>}
      </div>}
      {left !== undefined && left > 0 && <div class="muted" style={{ fontSize: "12px" }}>下次換股判斷：再 {left} 個交易日</div>}
    </div>
  );
}
