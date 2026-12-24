import { describe, expect, it } from "vitest";
import { addDone, applyPending, readPending } from "../src/engine/holdPending";
import { stampHoldings } from "../src/engine/holdStop";
import { syncKey, syncPayload } from "../src/engine/syncPayload";
import type { Holding } from "../src/engine/score";
import type { CodeBook } from "../src/engine/codeCheck";

// 全部是假資料
const book: CodeBook = { ready: true, names: { "2330": "台積電", "2317": "鴻海", "1101": "台泥" } };
const H = (code: string, broker: "pocket" | "yuanta", shares: number, o: Partial<Holding> = {}): Holding => ({ id: `${broker}-${code}`, code, name: code, market: "TWSE", shares, cost: 50, broker, since: "20261201", peak: 60, ...o });
const mine = [H("2330", "pocket", 10), H("2330", "yuanta", 7), H("1101", "pocket", 3)];
const C = (o: any) => ({ id: "a1", action: "set", broker: "pocket", code: "2330", name: "台積電", market: "TWSE", shares: 12, cost: 55, costUnknown: false, expectShares: 10, note: "測試", ...o });
const read = (changes: any[], done: any[] = [], hs = mine, b = book) => readPending({ version: 1, updatedAt: "", changes }, done, hs, b);

describe("私人庫帶入持股變更", () => {
  it("改股數：只動指定券商那一檔，保留加入日與最高價；另一家同代號不變", () => {
    const { items } = read([C({})]);
    expect(items[0].bad).toBeUndefined();
    expect(items[0]).toMatchObject({ stale: false, name: "台積電" });
    const out = stampHoldings(applyPending(mine, items), mine, "20261224");
    expect(out[0]).toMatchObject({ id: "pocket-2330", shares: 12, cost: 55, since: "20261201", peak: 60 });
    expect(out.slice(1)).toEqual(mine.slice(1));
  });
  it("新增：當天起算；成本未知要記下來，之後改成真正均價就拿掉", () => {
    const { items } = read([C({ id: "n", code: "2317", shares: 5, expectShares: 0, costUnknown: true })]);
    const out = stampHoldings(applyPending(mine, items), mine, "20261224");
    expect(out).toHaveLength(4);
    expect(out[3]).toMatchObject({ code: "2317", name: "鴻海", broker: "pocket", shares: 5, since: "20261224", costUnknown: true });
    const again = applyPending(out, readPending({ version: 1, changes: [C({ id: "n2", code: "2317", shares: 5, expectShares: 5 })] }, [], out, book).items);
    expect(again[3].costUnknown).toBeUndefined();
    expect(syncPayload(out, {}).holdings[3]).toMatchObject({ costUnknown: true });
  });
  it("移除：只移除指定券商", () => {
    const out = applyPending(mine, read([C({ action: "remove", broker: "yuanta", expectShares: 7, shares: undefined, cost: undefined })]).items);
    expect(out.map((h) => h.id)).toEqual(["pocket-2330", "pocket-1101"]);
  });
  it("股數和寫入當時不同（或沒寫）→ 標出來", () => {
    expect(read([C({ expectShares: 9 })]).items[0].stale).toBe(true);
    expect(read([C({ expectShares: undefined })]).items[0].stale).toBe(true);
    expect(read([C({ id: "x", code: "2317", expectShares: 0 })]).items[0].stale).toBe(false);
  });
  it("不合規的不能套用並說明原因", () => {
    const bad = (o: any) => read([C(o)]).items[0].bad;
    expect([bad({ shares: 0 }), bad({ shares: -1 }), bad({ shares: "12" }), bad({ shares: 1.5 }), bad({ shares: Infinity })]).toEqual(Array(5).fill("股數不對"));
    expect([bad({ cost: 0 }), bad({ cost: null })]).toEqual(["均價不對", "均價不對"]);
    expect([bad({ broker: "other" }), bad({ action: "buy" }), bad({ market: "HK" }), bad({ code: "台積電" }), bad({ code: "9988" }), bad({ id: "" }), bad({ action: "remove", code: "2317" })])
      .toEqual(["券商不對", "不認得的動作", "市場不對", "代號格式不對", "查無此代號", "沒有編號", "手機上沒有這一檔，不用移除"]);
    expect(read([C({ code: "2317" })], [], mine, { ready: false, names: {} }).items[0].bad).toMatch(/還沒下載完/);
    expect(applyPending(mine, read([C({ shares: 0 })]).items)).toEqual(mine);
  });
  it("美股可以是零星股數；代號不查台股清單", () => expect({ bad: "", ...read([C({ code: "AAPL", market: "US", shares: 1.5, expectShares: 0 })]).items[0] }).toMatchObject({ shares: 1.5, market: "US" }));
  it("版本不認得、格式不對：不列任何變更", () => {
    expect(readPending({ version: 2, changes: [C({})] }, [], mine, book)).toMatchObject({ items: [], err: expect.stringMatching(/版本/) });
    expect(readPending(null, [], mine, book).items).toEqual([]);
    expect(readPending({ version: 1 }, [], mine, book).err).toMatch(/格式/);
  });
  it("同一個編號只處理一次；同一檔兩筆要先處理前一筆", () => {
    expect(read([C({}), C({ shares: 99 })]).items).toHaveLength(1);
    expect(read([C({})], [{ id: "a1", result: "applied", at: "" }]).items).toHaveLength(0);
    expect(read([C({}), C({ id: "a2", shares: 99 })]).items[1].bad).toMatch(/同一檔有兩筆/);
  });
  it("處理結果寫進 holdings.json（留 100 筆），略過也會觸發上傳；沒有紀錄時不影響原本的比對", () => {
    let d = addDone([], ["a1"], "skipped", "2026-12-24T00:00:00Z");
    expect(JSON.parse(JSON.stringify(syncPayload(mine, {}, 0, d))).pendingDone).toEqual([{ id: "a1", result: "skipped", at: "2026-12-24T00:00:00Z" }]);
    expect(syncKey(mine, {}, d)).not.toBe(syncKey(mine, {}));
    expect(syncKey(mine, {}, [])).toBe(syncKey(mine, {}));
    for (let i = 0; i < 120; i++) d = addDone(d, [`b${i}`], "applied");
    const up = syncPayload(mine, {}, 0, d).pendingDone;
    expect([d.length, up.length, up[99].id]).toEqual([121, 100, "b119"]);
  });
});
