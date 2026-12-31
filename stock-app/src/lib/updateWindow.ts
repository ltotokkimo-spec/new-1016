// 選股頁各項資料的「下次更新」說明：雲端每個交易日 16:40／17:10／17:40／18:40（台北）各排一次，
// 收盤資料正常 17:00～18:00 出來；GitHub 排程常延遲，過了 18:00 還沒有就算比平常晚。
import { addWeekdays, taipeiHour, taipeiToday } from "./dates";
import { isTradingDay } from "./marketDays";

export interface UpdateInfo {
  /** 今天是交易日而資料還停在之前（等今天收盤的更新） */
  pending: boolean;
  /** 過了正常時間還沒更新 */
  late: boolean;
  /** 下次更新日（YYYYMMDD） */
  nextDay: string;
  /** 下次更新的說明文字（不含日期的「今天／日期」前綴） */
  window: string;
  /** 比平常晚時的說明 */
  lateNote: string;
}

export function updateInfo(asOf: string | undefined, now = Date.now()): UpdateInfo {
  const today = taipeiToday(now);
  const h = taipeiHour(now);
  const m = new Date(now + 8 * 3600_000).getUTCMinutes();
  const mins = h * 60 + m;
  const pending = !!asOf && asOf < today && isTradingDay(today);
  const nextDay = pending ? today : asOf ? addWeekdays(asOf, 1) : today;
  const late = pending && mins >= 18 * 60;
  const lateNote = late
    ? mins < 18 * 60 + 40
      ? "比平常晚：GitHub 排程常延遲，下一個排程是 18:40，預計 19:00～19:30 更新"
      : mins < 21 * 60
        ? "比平常晚：18:40 的排程還沒跑完或延遲，預計 21:00 前更新"
        : "今天的更新可能不會來了（假日休市或雲端排程失敗），最晚明天 17:00～18:00 補上"
    : "";
  return { pending, late, nextDay, window: "17:00～18:00", lateNote };
}
