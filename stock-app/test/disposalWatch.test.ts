import { describe, expect, it } from "vitest";
import { watchOf, watchText, watchTone, watchWhy, weekdaysAfter, type DisposalWatchData } from "../src/engine/disposalWatch";

const d: DisposalWatchData = { version: 1, asOf: "20261217", caveat: "估計值、未計豁免條件", stocks: {
  "2221": { name: "大甲", status: "注意", days_min: 2, need_more: 1, rule: "10 日內 6 次", label: "最快 2 日後進入處置" },
  "7765": { name: "中華資安", status: "注意", days_min: 3, label: "最快 3 日後進入處置" },
  "8046": { name: "南電", status: "處置中", start: "20261210", end: "20261222", reason: "連續3個營業日", label: "處置中，12/22 出關" },
  "6241": { name: "鑫永洋", status: "即將處置", start: "20261218", end: "20261224", label: "12/18 起處置，12/24 出關" },
} };

describe("處置倒數（12/18）", () => {
  it("平日數：週末不算", () => { expect(weekdaysAfter("20261217", "20261218")).toBe(1); expect(weekdaysAfter("20261218", "20261221")).toBe(1); expect(weekdaysAfter("20261217", "20261223")).toBe(4); });
  it("文字與顏色", () => {
    expect(watchText(watchOf(d, "2221", "20261218")!)).toBe("注意・最快 2 日後進入處置");
    expect(watchTone(watchOf(d, "2221", "20261218")!)).toBe("d2");
    expect(watchTone(watchOf(d, "7765", "20261218")!)).toBe("d34");
    expect(watchText(watchOf(d, "8046", "20261218")!)).toBe("處置中，12/22 出關");
    expect(watchTone(watchOf(d, "6241", "20261218")!)).toBe("bad");
  });
  it("超過 3 個交易日不顯示、已出關不顯示、沒收錄不顯示", () => {
    expect(watchOf(d, "2221", "20261223")).toBeUndefined();
    expect(watchOf({ ...d, asOf: "20261222" }, "8046", "20261223")).toBeUndefined();
    expect(watchOf(d, "2330", "20261218")).toBeUndefined();
  });
  it("說明含規則、資料日與提醒", () => {
    expect(watchWhy(watchOf(d, "2221", "20261218")!, d)).toBe("觸發：10 日內 6 次，再被注意 1 次（12/17 收盤資料，天數從這天起算）。估計值、未計豁免條件");
  });
});

describe("處置標籤歷史參考（12/18）", () => {
  it("處置中有 history 才顯示，注意不顯示；ff_during 轉成百分比小字", async () => {
    const { watchHistory } = await import("../src/engine/disposalWatch");
    expect(watchHistory({ status: "處置中", label: "處置中，12/22 出關", history: "處置期間外資＋投信在賣：歷史上這類出關後反而較不弱。", ff_during: -0.0312 }))
      .toEqual({ text: "處置期間外資＋投信在賣：歷史上這類出關後反而較不弱。", ff: "處置期間外資＋投信買超占成交 -3.1%" });
    expect(watchHistory({ status: "即將處置", label: "x", history: "a" })).toEqual({ text: "a" });
    expect(watchHistory({ status: "處置中", label: "x" })).toBeUndefined();
    expect(watchHistory({ status: "注意", label: "x", history: "a" })).toBeUndefined();
  });
});
