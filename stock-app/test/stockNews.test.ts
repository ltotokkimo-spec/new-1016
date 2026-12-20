import { describe, expect, it } from "vitest";
import { stockNewsLinks } from "../src/ui/stockNews";

describe("個股新聞查詢連結", () => {
  it("網址帶入這檔的代號與中文名，上櫃用 .TWO", () => {
    const l = stockNewsLinks("3704", "合勤控", "TWSE");
    expect(l).toHaveLength(5);
    expect(decodeURIComponent(l[0].url)).toContain("q=合勤控 3704");
    expect(l[1].url).toBe("https://tw.stock.yahoo.com/quote/3704.TW/news");
    expect(l[2].url).toBe("https://www.cnyes.com/twstock/3704");
    expect(stockNewsLinks("3293", "鈊象", "TPEX")[1].url).toContain("3293.TWO");
    expect(l.every((x) => x.url.startsWith("https://"))).toBe(true);
  });
});
