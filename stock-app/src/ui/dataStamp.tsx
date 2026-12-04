import { prettyW, taipeiClock, taipeiToday } from "../lib/dates";
import { updateInfo } from "../lib/updateWindow";

/** 選股頁每項資料的更新時間：資料日、雲端算好的時間、手機下載時間、下次更新；超過正常時間就註明比平常晚與預計時間 */
export function DataStamp({ asOf, generatedAt, fetchedAt, label = "資料", id }: { asOf?: string; generatedAt?: number; fetchedAt?: number; label?: string; id?: string }) {
  const today = taipeiToday();
  const stamp = (t: number) => `${taipeiToday(t) === today ? "今天" : prettyW(taipeiToday(t))} ${taipeiClock(t)}`;
  const u = updateInfo(asOf);
  const nextName = u.nextDay === today ? "今天" : prettyW(u.nextDay);
  return (
    <div class="date-hint" style={{ lineHeight: 1.6, marginTop: "4px" }} data-testid={id ?? "data-stamp"}>
      🕒 {label}：{asOf ? <>資料日 <b>{prettyW(asOf)}</b> 收盤</> : "還沒有收盤資料"}
      {generatedAt ? <>・雲端更新於 <b class="num">{stamp(generatedAt)}</b></> : null}
      {fetchedAt ? <span class="muted">（手機下載 {stamp(fetchedAt)}）</span> : null}
      <br />
      {u.late ? <span class="warn" data-testid="data-stamp-late">⚠ {u.lateNote}；也可以回首頁按 ↻ 重新下載</span>
        : <>下次更新：約 <b>{nextName} {u.window}</b>（遇國定假日順延）</>}
    </div>
  );
}

/** 美股資料：台北時間清晨美股收盤後更新（不套用台股傍晚的時間） */
export function UsStamp({ asOf, generatedAt, fetchedAt }: { asOf?: string; generatedAt?: number; fetchedAt?: number }) {
  const today = taipeiToday();
  const stamp = (t: number) => `${taipeiToday(t) === today ? "今天" : prettyW(taipeiToday(t))} ${taipeiClock(t)}`;
  return (
    <div class="date-hint" style={{ lineHeight: 1.6, marginTop: "4px" }} data-testid="data-stamp-us">
      🕒 美股：{asOf ? <>資料日 <b>{prettyW(asOf)}</b> 收盤</> : "還沒有收盤資料"}
      {generatedAt ? <>・雲端更新於 <b class="num">{stamp(generatedAt)}</b></> : null}
      {fetchedAt ? <span class="muted">（手機下載 {stamp(fetchedAt)}）</span> : null}
      <br />下次更新：美股每個交易日收盤後（台北時間隔天清晨）；週末與美國假日順延
    </div>
  );
}
