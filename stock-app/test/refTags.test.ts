import { describe, expect, it } from "vitest";
import { flowTagOf, indexPosOf } from "../src/engine/refTags";

describe("大盤位置與外資賣投信買標籤", () => {
  const ip = { asOf: "20261218", text: "大盤收盤 38,437：距 月線 -1.4%", near: ["月線"], note: "只是位置" };
  const ft = { asOf: "20261218", stocks: { "2597": { name: "潤弘", label: "外資賣、投信買（5日）", note: "參考" } } };
  it("資料新鮮才顯示", () => {
    expect(indexPosOf(ip, "20261221")?.near).toEqual(["月線"]);
    expect(indexPosOf(ip, "20261224")).toBeUndefined(); // 超過 3 個交易日
    expect(indexPosOf(undefined, "20261218")).toBeUndefined();
  });
  it("只標名單裡的股票", () => {
    expect(flowTagOf(ft, "2597", "20261218")?.name).toBe("潤弘");
    expect(flowTagOf(ft, "2330", "20261218")).toBeUndefined();
    expect(flowTagOf(ft, "2597", "20261225")).toBeUndefined();
  });
});
