// 1/1 使用者：持股卡片太長 → 提示縮成一行；和停損、狀態色塊、損益% 重複的意思不再寫一次。只改顯示文字，評等與判斷照舊（reviewHolding）。
/** reviewHolding 的提示 → 卡片上的短句 */
export function shortAdvice(advice: string[], stopBroken = false): string {
  const rebound = advice.map((a) => /^反彈中：近1週 (\S+?)，但近1月仍 ([^，、]+)(、還在 50 日均線下)?/.exec(a)).find(Boolean);
  return advice.flatMap((a) => {
    if (/^虧損 .*已達 10% 停損線/.test(a)) return stopBroken ? [] : ["虧損已達 10% 停損線"]; // 停損那行已寫「已跌破參考停損」就不重複； 幾 % 上面的累計損益已經寫了
    if (/^反彈中：/.test(a) && rebound) return [`反彈中（近1週 ${rebound[1]}、近1月 ${rebound[2]}${rebound[3] ?? ""}），離場訊號未解除`];
    if (rebound && a === "訊號轉弱，考慮減碼或出場") return [];
    return [a];
  }).join("・");
}
/** 持有天數的小字：去掉「持有」；一年內的日期不寫年份（剛跨年時「2026/11/19」會把格子擠成三行） */
export const cardDays = (t: string): string => { const s = t.replace(/^持有 ?/, "").replace(/^至少(?=\d)/, "至少 "), n = Number(/(\d+) 天/.exec(s)?.[1]); return n < 365 ? s.replace(/（\d{4}\//, "（") : s; };
/** 數字格放不下時縮小字：依字數分三級 */
export const cellSize = (t: string): "" | "s" | "xs" => (t.length > 12 ? "xs" : t.length > 9 ? "s" : "");
