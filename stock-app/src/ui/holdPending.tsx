// 12/24：私人庫帶來的持股變更，逐筆確認。沒按「套用」絕不改持股。
import { useState } from "preact/hooks";
import { BROKERS } from "../engine/score";
import type { PendingItem } from "../engine/holdPending";
import { openPending, pendingView, resolvePending, useStore } from "../store";
import { Sheet } from "./common";

const n = (x: number) => x.toLocaleString("en-US", { maximumFractionDigits: 4 });
const keyOf = (x: PendingItem, i: number) => x.id || `#${i}`;

export function PendingBanner() {
  useStore((s) => [s.holdPending, s.holdings, s.pendingDone, s.prices, s.esb]);
  const v = pendingView();
  if (!v.items.length && !v.err) return null;
  return <button class="btn secondary block" style={{ marginBottom: "12px" }} onClick={() => openPending(true)} data-testid="pending-open">{v.err ? "有持股變更讀不出來，點這裡看原因" : `有 ${v.items.length} 筆持股變更待確認`}</button>;
}

export function PendingSheet() {
  const open = useStore((s) => s.pendingOpen);
  useStore((s) => [s.holdPending, s.holdings, s.pendingDone, s.prices, s.esb]);
  const [sel, setSel] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  if (!open) return null;
  const v = pendingView();
  if (!v.items.length && !v.err) return null;
  const on = (x: PendingItem, i: number) => sel[keyOf(x, i)] ?? (!x.bad && !x.stale);
  const picked = v.items.filter(on), can = picked.filter((x) => !x.bad), skip = picked.filter((x) => x.id);
  const run = async (xs: PendingItem[], r: "applied" | "skipped") => { setBusy(true); try { await resolvePending(xs, r); setSel({}); } finally { setBusy(false); } };
  return (
    <Sheet title="持股變更確認" onClose={() => openPending(false)}>
      {v.err ? <div class="error" data-testid="pending-err">{v.err}</div> : <>
        <div class="notice"><b>有 {v.items.length} 筆持股變更待確認</b><br />來自你的私人庫。按「套用」才會改「我的持股」，三本實單不受影響。</div>
        <div class="list" style={{ marginTop: "12px" }}>
          {v.items.map((x, i) => {
            const rm = x.action === "remove", usd = x.market === "US" ? "$" : "";
            return (
              <label class={`import-row pending-row${rm ? " pending-rm" : ""}`} data-testid="pending-row" data-id={x.id}>
                <span class="check"><input type="checkbox" checked={on(x, i)} onChange={(e) => { const c = (e.target as HTMLInputElement).checked; setSel((s) => ({ ...s, [keyOf(x, i)]: c })); }} />
                  <b>{x.name}</b> <span class="muted num">{x.code}</span><span class="muted" style={{ marginLeft: "auto", fontSize: "13px" }}>{BROKERS.find((b) => b.key === x.broker)?.label ?? "券商不明"}</span></span>
                <span class="num pending-body">
                  {rm ? <b class="pending-del">移除這檔持股{x.cur ? `（原本 ${n(x.cur.shares)} 股）` : ""}</b> : <>
                    <span>股數 {x.cur ? n(x.cur.shares) : "沒有"} → <b>{Number.isFinite(x.shares) ? n(x.shares) : "—"}</b></span>
                    <span>{x.costUnknown ? "起算價" : "均價"} {x.cur ? usd + n(x.cur.cost) : "沒有"} → <b>{Number.isFinite(x.cost) ? usd + n(x.cost) : "—"}</b></span>
                    {x.costUnknown && <span class="muted">成本未知，從起算價計算損益</span>}
                  </>}
                  {x.note && <span class="muted">原因：{x.note}</span>}
                  {x.bad ? <span class="row-bad" data-testid="pending-bad">不能套用：{x.bad}</span> : x.stale && <span class="row-warn" data-testid="pending-stale">手機資料已變動，請確認後再勾選</span>}
                </span>
              </label>
            );
          })}
        </div>
        <button class="btn block" style={{ marginTop: "14px" }} disabled={busy || !can.length} onClick={() => run(can, "applied")} data-testid="pending-apply">套用勾選的 {can.length} 筆</button>
        <button class="btn secondary block" style={{ marginTop: "8px" }} disabled={busy || !skip.length} onClick={() => run(skip, "skipped")} data-testid="pending-skip">略過勾選的 {skip.length} 筆（不再顯示）</button>
      </>}
      <button class="btn secondary block" style={{ marginTop: "8px" }} onClick={() => openPending(false)} data-testid="pending-later">稍後再說</button>
    </Sheet>
  );
}
