import { describe, expect, it } from "vitest";
import { modelAnalysisText } from "../src/ui/aiEtf";
import { voteView, voteOf, shapLists, riskLabel } from "../src/ui/modelView";

describe("模型分析按鈕文字（12/8）", () => {
  it("只含日期、股名與代號，不含股數價格", () => {
    const names: Record<string, string> = { "2330": "台積電", "6526": "達發" };
    const t = modelAnalysisText(["2330", "6526"], (c) => names[c] ?? c, "20261208");
    expect(t).toBe("【模型分析】2026-12-08 名單：台積電(2330)、達發(6526)");
    expect(modelAnalysisText(["2330"], (c) => names[c] ?? c, "20261208", "雙引擎實單")).toBe("【模型分析・雙引擎實單】2026-12-08 名單：台積電(2330)");
  });
});

import { sizingHint } from "../src/ui/aiEtf";
describe("建議部位顯示（12/8）", () => {
  const sz = { asOf: "20261207", weights: { "9933": 0.113 } };
  it("依總資金與股價換算股數", () => {
    expect(sizingHint(sz, "9933", 1_000_000, 100, "20261208")).toEqual({ pct: 0.113, shares: 1130 });
  });
  it("不在表中、沒價格、資料太舊都不顯示", () => {
    expect(sizingHint(sz, "2330", 1_000_000, 100, "20261208")).toBeUndefined();
    expect(sizingHint(sz, "9933", 1_000_000, undefined, "20261208")).toBeUndefined();
    expect(sizingHint(sz, "9933", 1_000_000, 100, "20261215")).toBeUndefined();
    expect(sizingHint(undefined, "9933", 1_000_000, 100)).toBeUndefined();
  });
});

import { modelViewOf } from "../src/ui/aiEtf";
describe("模型判讀標籤（12/8）", () => {
  const mv = { asOf: "20261208", views: { "6515": { stance: "buy", votes: 2, of: 2 }, "9933": { stance: "watch", date: "20261201" }, "2618": { stance: "sell" }, "1111": { stance: "weird" } } };
  it("有分析過、5 天內才標", () => {
    expect(modelViewOf(mv, "6515", "20261209")?.stance).toBe("buy");
    expect(modelViewOf(mv, "2618", "20261209")?.stance).toBe("sell");
  });
  it("沒分析、超過 5 天、格式不對都不標", () => {
    expect(modelViewOf(mv, "2330", "20261209")).toBeUndefined();
    expect(modelViewOf(mv, "9933", "20261209")).toBeUndefined();
    expect(modelViewOf(mv, "1111", "20261209")).toBeUndefined();
    expect(modelViewOf(undefined, "6515")).toBeUndefined();
    expect(modelViewOf(mv, "6515", "20261220")).toBeUndefined();
  });
});

describe("高波動扣 1 票（試驗 44，12/9，只改顯示）", () => {
  it("vol_pct ≥ 0.9 且有票才扣，最低 0", () => {
    expect(voteView({ votes: 2, vol_pct: 0.9 })).toEqual({ shown: 1, orig: 2, deducted: true });
    expect(voteView({ votes: 1, vol_pct: 1 })).toEqual({ shown: 0, orig: 1, deducted: true });
    expect(voteView({ votes: 0, vol_pct: 0.95 })).toEqual({ shown: 0, orig: 0, deducted: false });
  });
  it("vol_pct 低於 0.9 或缺值不扣", () => {
    expect(voteView({ votes: 2, vol_pct: 0.89 }).deducted).toBe(false);
    expect(voteView({ votes: 2 })).toEqual({ shown: 2, orig: 2, deducted: false });
    expect(voteView({}).shown).toBeUndefined();
  });
});

describe("voteOf（選股列票數）", () => {
  const mv = { asOf: "20261209", views: { "2330": { stance: "buy", votes: 2, of: 2, vol_pct: 0.5 }, "2454": { stance: "buy", votes: 2, of: 2, vol_pct: 0.95 }, "1101": { stance: "sell", votes: 0, of: 2, vol_pct: 0.99 }, "9999": { stance: "watch", votes: 1, of: 2 } } };
  it("一般 2 票看好；高波動扣 1 票變觀望並保留原票數；0 票不扣", () => {
    expect(voteOf(mv, "2330", "20261210")).toEqual({ shown: 2, orig: 2, deducted: false, stance: "buy" });
    expect(voteOf(mv, "2454", "20261210")).toEqual({ shown: 1, orig: 2, deducted: true, stance: "watch" });
    expect(voteOf(mv, "1101", "20261210")).toEqual({ shown: 0, orig: 0, deducted: false, stance: "sell" });
  });
  it("不在 model-views（美股）或資料過期不顯示", () => {
    expect(voteOf(mv, "AAPL", "20261210")).toBeUndefined();
    expect(voteOf(mv, "2330", "20270101")).toBeUndefined();
  });
});

describe("持股／自組ETF 模型標籤沿用扣票後立場", () => {
  it("欣興、穎崴：原 2 票、vol_pct ≥ 0.9 → 顯示 1 票觀望", () => {
    const mv = { asOf: "20261211", views: { "3037": { stance: "buy", votes: 2, of: 2, vol_pct: 0.921 }, "6515": { stance: "buy", votes: 2, of: 2, vol_pct: 0.948 } } };
    for (const c of ["3037", "6515"]) expect(voteOf(mv, c, "20261211")).toEqual({ shown: 1, orig: 2, deducted: true, stance: "watch" });
  });
});

describe("shapLists（白話加扣分）", () => {
  it("有白話方向就用白話；缺漏退回欄位名稱", () => {
    expect(shapLists({ plus: ["成交值規模"], minus: ["RSI"], plus_d: ["成交值大"], minus_d: ["RSI偏低、偏弱"] })).toEqual({ plus: ["成交值大"], minus: ["RSI偏低、偏弱"] });
    expect(shapLists({ plus: ["成交值規模"], minus: ["RSI"] })).toEqual({ plus: ["成交值規模"], minus: ["RSI"] });
    expect(shapLists({ plus: ["a"], minus: ["b"], plus_d: [], minus_d: ["白話"] })).toEqual({ plus: ["a"], minus: ["白話"] });
    expect(shapLists(undefined)).toEqual({ plus: [], minus: [] });
  });
});

describe("模型票數分類（12/14：模型未評）", async () => {
  const { voteClass, unratedWhy } = await import("../src/ui/modelView");
  const mv = { asOf: "20261211", views: { "2330": { stance: "buy", votes: 2, of: 2 }, "2317": { stance: "sell", votes: 0, of: 2 }, "1477": { stance: "watch", votes: 1, of: 2 } } } as any;
  it("有票：2 票看好、1 票觀望", () => {
    expect(voteClass(mv, "2330", "20261214")).toBe("buy");
    expect(voteClass(mv, "1477", "20261214")).toBe("watch");
  });
  it("0 票是不看好，不是未評", () => {
    expect(voteClass(mv, "2317", "20261214")).toBe("sell");
  });
  it("表在、代號不在表裡＝模型未評", () => {
    expect(voteClass(mv, "1232", "20261214")).toBe("none");
  });
  it("未評原因：槓桿、反向、期貨型 ETF 不寫成交量不足（12/24）", () => {
    for (const c of ["00631L", "00632R", "00635U"]) expect(unratedWhy(c)).toMatch(/槓桿、反向與期貨型/);
    for (const c of ["1232", "0050", "00981A"]) expect(unratedWhy(c)).toMatch(/成交量不足/);
  });
  it("表沒載入、過期或美股：不顯示（不當成未評）", () => {
    expect(voteClass(undefined, "1232", "20261214")).toBeUndefined();
    expect(voteClass(mv, "1232", "20261225")).toBeUndefined();
    expect(voteClass(mv, "AAPL", "20261214")).toBeUndefined();
  });
});

describe("風險溫度計標籤（12/15：第 N 級・等級名稱）", () => {
  it("有 level：第 4 級・偏高、黃色", () => expect(riskLabel({ level: "偏高", bucketNo: 4 })).toEqual({ label: "第 4 級・偏高", tone: "yellow" }));
  it("舊資料沒有 level：用 bucketNo 對照", () => {
    expect(riskLabel({ bucketNo: 1 })).toEqual({ label: "第 1 級・低風險", tone: "green" });
    expect(riskLabel({ bucketNo: 2 })).toEqual({ label: "第 2 級・偏低", tone: "green" });
    expect(riskLabel({ bucketNo: 3 })).toEqual({ label: "第 3 級・中等", tone: "yellow" });
    expect(riskLabel({ bucketNo: 5 })).toEqual({ label: "第 5 級・高風險", tone: "red" });
  });
  it("都沒有：不顯示標籤", () => expect(riskLabel({})).toBeNull());
});

import { holdingDetailText } from "../src/ui/modelView";
describe("holdingDetailText", () => {
  it("分帳戶每檔一行：帳戶｜股名(代號)｜股數｜均價", () => {
    expect(holdingDetailText([
      { account: "口袋", name: "聚陽", code: "1477", shares: 100, cost: 272.4912 },
      { account: "元大", name: "欣興", code: "3037", shares: 80, cost: 843.71 },
      { account: "元大", name: "空", code: "0000", shares: 0, cost: 1 },
    ])).toBe("持股明細（帳戶｜股名(代號)｜股數｜均價）：\n口袋｜聚陽(1477)｜100｜272.49\n元大｜欣興(3037)｜80｜843.71");
  });
  it("沒有持股回傳空字串", () => expect(holdingDetailText([])).toBe(""));
});
