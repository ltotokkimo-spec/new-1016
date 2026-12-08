import { describe, expect, it } from "vitest";
import { parseModelNotes } from "../src/engine/aiEtf";

const reply = `【模型分析】結果\n穎崴：2/2 看多，名次 3。\n\n\`\`\`json\n{"type":"model-notes","date":"20261208","notes":{"6515":{"stance":"buy","text":"外資連買、法說利多，注意短線漲多。"},"9933":{"stance":"sell","text":"  營收轉弱  "},"BAD":{"stance":"hold","text":"x"},"2330":{"stance":"watch","text":""}}}\n\`\`\``;

describe("貼回逐檔評語解析（12/8）", () => {
  it("從回覆最後的 json 區塊解析，只收格式正確的", () => {
    const r = parseModelNotes(reply)!;
    expect(r.date).toBe("20261208");
    expect(Object.keys(r.notes).sort()).toEqual(["6515", "9933"]);
    expect(r.notes["9933"]).toEqual({ stance: "sell", text: "營收轉弱", date: "20261208" });
  });
  it("沒有 fenced 也能抓到內嵌 JSON", () => {
    const r = parseModelNotes('前言 {"date":"20261208","notes":{"2330":{"stance":"buy","text":"好"}}} 結尾');
    expect(r?.notes["2330"].stance).toBe("buy");
  });
  it("沒有評語、日期錯誤、不是 JSON 都回 null", () => {
    expect(parseModelNotes("今天沒有評語")).toBeNull();
    expect(parseModelNotes('{"date":"1208","notes":{"2330":{"stance":"buy","text":"好"}}}')).toBeNull();
    expect(parseModelNotes('{"date":"20261208","notes":{}}')).toBeNull();
  });
});
