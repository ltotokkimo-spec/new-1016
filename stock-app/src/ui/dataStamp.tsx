import { useEffect } from "preact/hooks";
import { prettyW, taipeiClock, taipeiHour, taipeiToday } from "../lib/dates";
import { updateInfo } from "../lib/updateWindow";

/** 24 小時制時間加上時段（凌晨／早上／下午／晚上），避免 07:50 看不出是早上還是晚上 */
export function clockWord(t: number) {
  const h = taipeiHour(t);
  return `${h < 6 ? "凌晨" : h < 12 ? "早上" : h < 18 ? "下午" : "晚上"} ${taipeiClock(t)}`;
}

/** 選股頁每項資料的更新時間：資料日、雲端算好的時間、手機下載時間、下次更新；超過正常時間就註明比平常晚與預計時間 */
export function DataStamp({ asOf, generatedAt, fetchedAt, label = "資料", id, refresh }: { asOf?: string; generatedAt?: number; fetchedAt?: number; label?: string; id?: string; refresh?: () => unknown }) {
  const today = taipeiToday();
  const stamp = (t: number) => `${taipeiToday(t) === today ? "今天" : prettyW(taipeiToday(t))} ${clockWord(t)}`;
  const u = updateInfo(asOf);
  // 今天是交易日、傍晚了、手機的資料還停在昨天：雲端可能早就算好了，進來時重新下載一次（10 分鐘內不重複）
  useEffect(() => { if (refresh && u.pending && taipeiHour() >= 17 && (!fetchedAt || Date.now() - fetchedAt > 10 * 60_000)) void Promise.resolve(refresh()).catch(() => {}); }, []);
  const nextName = u.nextDay === today ? "今天" : prettyW(u.nextDay);
  return (
    <div class="date-hint" style={{ lineHeight: 1.6, marginTop: "4px" }} data-testid={id ?? "data-stamp"}>
      🕒 {label}：{asOf ? <>資料日 <b>{prettyW(asOf)}</b> 收盤</> : "還沒有收盤資料"}
      {generatedAt ? <>・雲端算好於 <b class="num">{stamp(generatedAt)}</b></> : null}
      {fetchedAt ? <span class="muted">（手機下載 {stamp(fetchedAt)}）</span> : null}
      <br />
      {u.late ? <span class="warn" data-testid="data-stamp-late">⚠ {u.lateNote}；也可以回首頁按 ↻ 重新下載</span>
        : <>下次更新：約 <b>{nextName} {u.window}</b>（已跳過休市日；臨時休市順延）</>}
    </div>
  );
}

/** 美股資料：台北時間清晨美股收盤後更新（不套用台股傍晚的時間） */
export function UsStamp({ asOf, generatedAt, fetchedAt }: { asOf?: string; generatedAt?: number; fetchedAt?: number }) {
  const today = taipeiToday();
  const stamp = (t: number) => `${taipeiToday(t) === today ? "今天" : prettyW(taipeiToday(t))} ${clockWord(t)}`;
  return (
    <div class="date-hint" style={{ lineHeight: 1.6, marginTop: "4px" }} data-testid="data-stamp-us">
      🕒 美股：{asOf ? <>資料日 <b>{prettyW(asOf)}</b> 收盤</> : "還沒有收盤資料"}
      {generatedAt ? <>・雲端算好於 <b class="num">{stamp(generatedAt)}</b></> : null}
      {fetchedAt ? <span class="muted">（手機下載 {stamp(fetchedAt)}）</span> : null}
      <br />下次更新：美股每個交易日收盤後（台北時間隔天清晨）；週末與美國假日順延
    </div>
  );
}
