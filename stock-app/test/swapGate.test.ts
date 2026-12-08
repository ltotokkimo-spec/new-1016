import { describe, expect, it } from "vitest";
import { applySwapGate } from "../src/engine/aiEtf";
import type { PlanItem } from "../src/engine/aiEtf";

const it_ = (side: "buy" | "sell", code: string): PlanItem => ({ code, side, shares: 10, reason: "" });
const score: Record<string, number> = { A: 60, B: 70, C: 62, N1: 65, N2: 90 };
const sc = (c: string) => score[c];

describe("換股門檻 10 分（12/8，只限我的實單）", () => {
  it("新股只高 5 分 → 這筆換股不執行，原持股續留、新股不買", () => {
    const r = applySwapGate([it_("sell", "A"), it_("buy", "N1")], new Set(["A", "B"]), sc, () => false);
    expect(r.go).toEqual([]);
    expect(r.blocked).toEqual([{ sell: "A", buy: "N1", diff: 5 }]);
  });
  it("新股高 10 分以上 → 照換", () => {
    const r = applySwapGate([it_("sell", "A"), it_("buy", "N2")], new Set(["A"]), sc, () => false);
    expect(r.go.map((x) => x.code)).toEqual(["A", "N2"]);
    expect(r.blocked).toEqual([]);
  });
  it("原持股收盤跌破停損 → 照賣，不受門檻限制", () => {
    const r = applySwapGate([it_("sell", "A"), it_("buy", "N1")], new Set(["A"]), sc, (c) => c === "A");
    expect(r.go.length).toBe(2);
  });
  it("只賣不買、只買不賣、查不到分數都不擋", () => {
    expect(applySwapGate([it_("sell", "A")], new Set(["A"]), sc, () => false).go.length).toBe(1);
    expect(applySwapGate([it_("buy", "N1")], new Set(), sc, () => false).go.length).toBe(1);
    expect(applySwapGate([it_("sell", "A"), it_("buy", "ZZ")], new Set(["A"]), sc, () => false).go.length).toBe(2);
  });
  it("兩檔賣出配兩檔新股：分數最低的新股先和分數最高的被賣股比", () => {
    // 賣 B(70)、C(62)；新股 N1(65)、N2(90)。B vs N1 → 差 -5 擋；C vs N2 → 差 28 過
    const r = applySwapGate([it_("sell", "B"), it_("sell", "C"), it_("buy", "N1"), it_("buy", "N2")], new Set(["B", "C"]), sc, () => false);
    expect(r.blocked.map((b) => `${b.sell}->${b.buy}`)).toEqual(["B->N1"]);
    expect(r.go.map((x) => `${x.side}${x.code}`)).toEqual(["sellC", "buyN2"]);
  });
});
