import { describe, expect, it } from "vitest";
import { dropPreOpen, liveStamp, type LiveQuote } from "../src/data/twLive";
const at = (hm: string) => Date.parse(`2026-12-23T${hm}:00+08:00`);
const T = "20261223";
const q = (o: Partial<LiveQuote> = {}): Record<string, LiveQuote> => ({ "9999": { code: "9999", name: "測試", price: 100, prevClose: 100, open: NaN, high: NaN, low: NaN, date: T, time: "07:49:00", final: false, volume: 0, ...o } as LiveQuote });

describe("右上角資料日期（12/23：開盤前把昨收寫成今天收盤）", () => {
  it("07:49 只有昨收：不算今天，改顯示收盤資料日", () => {
    expect(liveStamp(q(), T, at("07:49"))).toBeNull();
    expect(liveStamp(q({ time: "14:30:00", final: true }), T, at("07:49"))).toBeNull();
    expect(dropPreOpen(q(), at("07:49"))).toEqual({});
  });
  it("昨天的報價照留（仍是昨天收盤）", () => expect(Object.keys(dropPreOpen(q({ date: "20261222", final: true }), at("07:49")))).toEqual(["9999"]));
  it("08:45 試搓保留並標試搓", () => {
    expect(Object.keys(dropPreOpen(q({ trial: true }), at("08:45")))).toHaveLength(1);
    expect(liveStamp(q({ trial: true }), T, at("08:45"))).toEqual({ date: T, label: "試搓" });
  });
  it("盤中、收盤後照舊", () => {
    expect(liveStamp(q({ time: "10:00:00" }), T, at("10:00"))?.label).toBe("盤中");
    expect(liveStamp(q({ time: "13:30:00", final: true }), T, at("14:00"))?.label).toBe("收盤");
    expect(Object.keys(dropPreOpen(q(), at("09:00")))).toHaveLength(1);
  });
});
