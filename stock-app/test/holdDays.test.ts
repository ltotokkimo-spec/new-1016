import { describe, expect, it } from "vitest";
import { dashDate, holdDaysText, readBuyDate } from "../src/engine/holdDays";
import { stampHoldings } from "../src/engine/holdStop";
import { applyPending } from "../src/engine/holdPending";
import { mergeHoldings, type Holding } from "../src/engine/score";
import { syncKey, syncPayload } from "../src/engine/syncPayload";

const T = "20261228";
const H = (x: Partial<Holding> = {}): Holding => ({ id: "a", code: "9999", name: "測試", market: "TWSE", shares: 1, cost: 10, broker: "pocket", since: "20261215", ...x });

describe("持有天數（12/28）", () => {
  it("填過買進日寫確切天數；沒填寫「至少」；當天與跨年", () => {
    expect(holdDaysText({ since: "20261215", buyDate: "20261221" }, T)!.text).toBe("持有 7 天（12/21 買）");
    expect(holdDaysText({ since: "20261215" }, T)!.text).toBe("持有至少 13 天（12/15 加入）");
    expect(holdDaysText({ since: T, buyDate: T }, T)!.text).toBe("今天買");
    expect(holdDaysText({ since: T }, T)!.text).toBe("今天加入");
    expect(holdDaysText({ buyDate: "20251228" }, T)!.text).toBe("持有 365 天（2025/12/28 買）");
    expect(holdDaysText({}, T)).toBeUndefined();
  });
  it("日期欄位：空白可以、未來與不存在的日期不行", () => {
    expect(readBuyDate("2026-12-21", T)).toBe("20261221");
    expect(readBuyDate("", T)).toBe("");
    expect(readBuyDate("2026-12-29", T)).toBeUndefined();
    expect(readBuyDate("2026-02-30", T)).toBeUndefined();
    expect(dashDate("20261221")).toBe("2026-12-21");
  });
  it("加碼、重新匯入、待確認變更都保留買進日；清空就拿掉；加入日與最高價不受影響", () => {
    const old = H({ buyDate: "20261101", peak: 12 });
    const { since: _s, buyDate: _b, peak: _p, ...fresh } = old;
    expect(stampHoldings([{ ...fresh, id: "b", shares: 5 }], [old], T)[0]).toMatchObject({ since: "20261215", buyDate: "20261101", peak: 12 });
    const cleared = stampHoldings([{ ...fresh, buyDate: "" }], [old], T)[0];
    expect("buyDate" in cleared).toBe(false);
    expect(cleared.since).toBe("20261215");
    expect(stampHoldings([{ ...fresh, buyDate: "20261001" }], [old], T)[0]).toMatchObject({ since: "20261215", peak: 12, buyDate: "20261001" });
    expect(stampHoldings([old], [], T)[0]).toBe(old); // 沒變就是同一個物件
    const p = applyPending([old], [{ id: "1", action: "set", broker: "pocket", code: "9999", name: "測試", market: "TWSE", shares: 3, cost: 9, costUnknown: false, note: "", stale: false }]);
    expect(p[0].buyDate).toBe("20261101");
  });
  it("兩家券商合併：取較早的；有一家沒填就寫「至少」", () => {
    const a = H({ buyDate: "20261201" }), b = H({ id: "b", broker: "yuanta", since: "20261210" });
    expect(holdDaysText(mergeHoldings([a, b])[0], T)!.text).toBe("持有至少 27 天（12/1 加入）");
    expect(holdDaysText(mergeHoldings([a, { ...b, buyDate: "20261110" }])[0], T)!.text).toBe("持有 48 天（11/10 買）");
    expect(mergeHoldings([a, b])[0].since).toBe("20261210"); // 停損用的加入日照舊
  });
  it("同步：有填才多一個 buyDate；沒填的上傳判斷和以前一樣", () => {
    expect("buyDate" in syncPayload([H()], {}).holdings[0]).toBe(false);
    expect(syncPayload([H({ buyDate: "20261221" })], {}).holdings[0]).toMatchObject({ since: "20261215", buyDate: "20261221" });
    expect(syncKey([H({ buyDate: "20261221" })], {})).not.toBe(syncKey([H()], {}));
  });
});
