import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { applyHolidays, BUILTIN_CLOSED, isTradingDay, noQuotesToday } from "../src/lib/marketDays";
import { addWeekdays, nextWeekday, openedOn, orderDay, tradingDaysBack } from "../src/lib/dates";
import { marketOpen, preOpen } from "../src/data/twLive";
import { updateInfo } from "../src/lib/updateWindow";
import { weekdaysAfter } from "../src/engine/disposalWatch";
import { checkTrade } from "../src/engine/tradeCheck";

const cloud = JSON.parse(readFileSync("virtual/market-holidays.json", "utf8"));
const tp = (d: string, hm: string) => Date.parse(`${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}T${hm}:00+08:00`);
afterEach(() => { applyHolidays({ version: 1, closed: BUILTIN_CLOSED }); });

describe("台股休市日（12/31 使用者：1/1 不開盤）", () => {
  it("12/31 收盤後的下一個交易日是 1/4（一）", () => {
    expect(nextWeekday("20261231")).toBe("20270104");
    expect(orderDay("20261231", tp("20261231", "22:00"))).toBe("20270104");
    expect(orderDay("20261230", tp("20261231", "14:00"))).toBe("20270104");
    expect(orderDay("20261231", tp("20270101", "10:00"))).toBe("20270104");
  });
  it("2/1 封關後是 2/11；其他連假也順延", () => {
    expect(nextWeekday("20270201")).toBe("20270211");
    expect(nextWeekday("20270226")).toBe("20270302");
    expect(nextWeekday("20270402")).toBe("20270407");
    expect(nextWeekday("20271223")).toBe("20271227");
    expect(nextWeekday("20271230")).toBe("20280103");
  });
  it("往後數與往前數交易日都不算休市日", () => {
    expect(addWeekdays("20261224", 5)).toBe("20270104"); // 28、29、30、31、1/4
    expect(tradingDaysBack("20270101", 2)).toEqual(["20261231", "20261230"]);
    expect(weekdaysAfter("20270201", "20270211")).toBe(1); // 春節後第一天，標籤不會因為連假被當成過期
  });
  it("休市日 09:00 後不解鎖、不算盤中", () => {
    expect(openedOn("20270104", tp("20270101", "10:00"))).toBe(false);
    expect(openedOn("20270104", tp("20270104", "09:00"))).toBe(true);
    expect(marketOpen(tp("20270101", "10:00"))).toBe(false);
    expect(preOpen(tp("20270101", "08:45"))).toBe(false);
    expect(marketOpen(tp("20270104", "10:00"))).toBe(true);
  });
  it("休市日不會說今天還沒更新", () => {
    expect(updateInfo("20261231", tp("20270101", "19:00"))).toMatchObject({ pending: false, late: false, nextDay: "20270104" });
  });
  it("休市日不能記成交", () => {
    const r = checkTrade({ side: "buy", code: "2330", shares: "1", price: "2150", date: "20270101" } as any, { 2330: { name: "台積電", close: 2150 } } as any, [], "20270104");
    expect(r).toMatchObject({ ok: false, err: "成交日期是休市日，沒有交易" });
  });
  it("雲端檔和內建表一致；雲端可補臨時休市，格式不對就不用", () => {
    expect([...cloud.closed].sort()).toEqual([...BUILTIN_CLOSED].sort());
    expect(applyHolidays({ version: 1, closed: [...BUILTIN_CLOSED, "20270720"] })).toBe(true);
    expect(isTradingDay("20270720")).toBe(false);
    for (const bad of [null, {}, { version: 1, closed: [] }, { version: 1, closed: ["2027/1/1"] }]) expect(applyHolidays(bad)).toBe(false);
    expect(isTradingDay("20270720")).toBe(false); // 壞檔不會蓋掉原本的
  });
  it("臨時休市：開盤後抓到的報價都不是今天的才算；沒抓到、開盤前、只有美股都不擋", () => {
    const d = "20270720", at = tp(d, "09:05"), old = { date: "20270719", at };
    expect(noQuotesToday({ 2330: old }, d, at)).toBe(true);
    expect(noQuotesToday({ 2330: old, 2317: { date: d, at } }, d, at)).toBe(false);
    expect(noQuotesToday({}, d, at)).toBe(false);
    expect(noQuotesToday({ AAPL: old }, d, at)).toBe(false);
    expect(noQuotesToday({ 2330: { date: "20270719", at: tp(d, "08:00") } }, d, at)).toBe(false);
    expect(noQuotesToday({ 2330: old }, d, tp(d, "08:59"))).toBe(false);
  });
});
