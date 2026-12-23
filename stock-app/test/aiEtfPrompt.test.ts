import { describe, expect, it } from "vitest";
import { aiEtfPrompt } from "../src/ai/claude";

describe("aiEtfPrompt", () => {
  const input = { today: "2026/10/17", budget: 100000, cash: 5000, nav: 98000, holdings: [{ code: "6515", name: "穎崴", shares: 20, avgCost: 5127.3, price: 5160, stop: 4614.6, rating: "離場" }], candidates: [] };
  it("Claude App 版和付費版的數據、規則完全相同，只多一段說明", () => {
    const api = aiEtfPrompt(input), app = aiEtfPrompt(input, true);
    expect(app.startsWith(api)).toBe(true);
    expect(app).toMatch(/MCP/);
    expect(api).toMatch(/\| 6515 \| 穎崴 \| 20 \| 5127\.3 \| 5160\(.*\) \| 4614\.6 \| 離場 \|/);
    expect(api).toMatch(/\| 代號 \| 名稱 \| 股數 \| 成本 \| 現價\(損益\) \| 停損 \| App評等 \|/);
    expect(api).toMatch(/請檢視這個組合/);
  });
});

describe("aiEtfPrompt 下單日", () => {
  it("有資料日時告訴 Claude 收盤日與下單日", () => {
    const p = aiEtfPrompt({ today: "2026/10/18", budget: 100000, cash: 100000, nav: 100000, holdings: [], candidates: [], dataDate: "10/16（五）", orderDate: "10/19（一）" });
    expect(p).toMatch(/10\/16（五） 收盤後的資料；我會在 10\/19（一） 盤中用限價單下單/);
  });
});

describe("aiEtfPrompt 精簡版", () => {
  const mk = (code: string, sector: string, score: number) => ({ code, name: `股${code}`, sector, close: 100, score, rating: "買入", ret1w: 0.01, ret1m: 0.05, foreign5: 1500000 } as any);
  it("候選股一行一檔、只有必要欄位；要求簡短回答", () => {
    const p = aiEtfPrompt({ today: "2026/10/21", budget: 500000, cash: 400000, nav: 497000, holdings: [], candidates: [mk("2006", "鋼鐵", 83)] });
    expect(p).toContain("| 代號 | 名稱 | 產業 | 評等 | 收盤 | 分數 | 週 | 月 | 外資5日 |");
    expect(p).toContain("| 2006 | 股2006 | 鋼鐵 | 買入 | 100 | 83 | +1.0% | +5.0% | +1,500張 |");
    expect(p).toMatch(/Markdown 表格，每檔一行，只放這 6 欄（手機螢幕窄）：\| 順位 \|/);
    expect(p).toMatch(/依優先順序/);
    expect(p).toMatch(/"rank":1/);
    expect(p).toMatch(/理由：每檔一行條列/);
    expect(p).not.toMatch(/買入｜|近1週|近1月/);
    expect(p).toMatch(/不超過 400 字/);
    expect(p.length).toBeLessThan(1250);
    expect(p).not.toContain("不是買入建議"); // 全部都是買入就不用多寫
    const w = aiEtfPrompt({ today: "2026/12/23", budget: 5e5, cash: 4e5, nav: 5e5, holdings: [], candidates: [mk("2006", "鋼鐵", 83), { ...mk("1795", "生技", 80), rating: "觀望" }] });
    expect(w).toContain("| 1795 | 股1795 | 生技 | 觀望 | 100 |");
    expect(w).toMatch(/因「買入」不足 6 檔才補進來，不是買入建議/);
  });
  it("候選股標題寫明成交金額門檻；沒有門檻就不寫", () => {
    const base = { today: "2026/10/22", budget: 500000, cash: 400000, nav: 497000, holdings: [], candidates: [] };
    expect(aiEtfPrompt({ ...base, minValue: 3.4e8 })).toContain("只留當日成交金額 ≥ 3.4 億的大型股");
    expect(aiEtfPrompt(base)).not.toContain("成交金額 ≥");
  });
});

describe("aiEtfPrompt 賺錢續抱", () => {
  it("有持股時加上賺錢且在 60 日線上就續抱的規則；建倉時不加", () => {
    const h = { code: "2330", name: "台積電", shares: 10, avgCost: 2000, price: 2200, stop: 1900 };
    const review = aiEtfPrompt({ today: "2026/11/30", budget: 5e5, cash: 1e5, nav: 5e5, holdings: [h], candidates: [] });
    expect(review).toContain("賺錢續抱");
    expect(review).toContain("60 日線");
    const fresh = aiEtfPrompt({ today: "2026/11/30", budget: 5e5, cash: 5e5, nav: 5e5, holdings: [], candidates: [] });
    expect(fresh).not.toContain("賺錢續抱");
  });
});
