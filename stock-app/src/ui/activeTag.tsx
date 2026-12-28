// 主動式 ETF 主動加減碼標記（11/27 使用者：主動式 ETF 買超當參考）：只是標示，不影響評等與買賣規則
import { latestTilt, type ActiveEtfData, type TiltCount } from "../lib/activeEtf";
import { getState } from "../store";

export const ACTIVE_TAG_MIN = 2; // 幾檔以上主動式 ETF 同時主動加碼／減碼才標
const cache = new WeakMap<ActiveEtfData, TiltCount | undefined>();
export function tiltNow(data?: ActiveEtfData): TiltCount | undefined {
  if (!data) return undefined;
  if (!cache.has(data)) cache.set(data, latestTilt(data));
  return cache.get(data);
}

/** 這檔算「加碼」還是「減碼」、幾家（標籤與選股頁篩選共用，兩邊一定一致） */
export function tiltSide(t: TiltCount | undefined, code: string): { side: "buy" | "sell"; n: number } | undefined {
  const b = t?.buy[code]?.length ?? 0, s = t?.sell[code]?.length ?? 0;
  return b >= ACTIVE_TAG_MIN && b > s ? { side: "buy", n: b } : s >= ACTIVE_TAG_MIN && s > b ? { side: "sell", n: s } : undefined;
}

// 不在每一列訂閱狀態（11/27：選股清單 150 列各自訂閱太耗資源），跟著上層畫面重畫時讀目前資料
export function ActiveTag({ code }: { code: string }) {
  const data = getState().activeEtf?.data;
  const t = tiltNow(data);
  if (!t) return null;
  const x = tiltSide(t, code);
  if (!x) return null;
  const d = `${Number(t.date.slice(4, 6))}/${Number(t.date.slice(6))}`;
  if (x.side === "buy") return <span class="pill buy" style={{ fontSize: "11px", marginLeft: "4px" }} title={`${d} 有 ${x.n} 檔主動式 ETF 主動加碼（已扣掉申購造成的同比例買進）`} data-testid="active-tag">主動ETF {x.n} 家加碼</span>;
  return <span class="pill exit" style={{ fontSize: "11px", marginLeft: "4px" }} title={`${d} 有 ${x.n} 檔主動式 ETF 主動減碼`} data-testid="active-tag">主動ETF {x.n} 家減碼</span>;
}
