import { describe, expect, it } from "vitest";
import { packBook, syncBackoff, syncError, syncKey, syncPayload } from "../src/engine/syncPayload";
import type { AiEtf } from "../src/engine/aiEtf";
import type { Holding } from "../src/engine/score";

const H: Holding = { id: "h1", code: "9999", name: "測試股", market: "TWSE", shares: 100, cost: 50, since: "20261201", peak: 60 };
const B = (o: Partial<AiEtf> = {}): AiEtf => ({ budget: 100000, trades: [{ id: "t1", date: "20261201", code: "9999", name: "測試股", side: "buy", shares: 100, price: 50, benchPrice: NaN }], stops: {}, nav: [], ...o } as AiEtf);

describe("持股同步內容", () => {
  it("格式：持股與三本實單，成交有固定 id；沒有的實單是 null", () => {
    const p = JSON.parse(JSON.stringify(syncPayload([H], { real: B() }, Date.parse("2026-12-23T00:00:00Z"))));
    expect(p).toMatchObject({ version: 1, updatedAt: "2026-12-23T00:00:00.000Z", books: { dual: null, turn: null } });
    expect(p.holdings).toEqual([{ id: "h1", broker: "pocket", code: "9999", name: "測試股", market: "TWSE", shares: 100, cost: 50, since: "20261201", peak: 60 }]);
    expect(p.books.real.trades[0]).toEqual({ id: "t1", date: "20261201", code: "9999", name: "測試股", side: "buy", shares: 100, price: 50, benchPrice: null });
    expect(p.books.real.effStops["9999"]).toBeGreaterThan(0);
  });
  it("複製給週檢視的格式不變（trades 仍是陣列）", () => expect(packBook(B(), false).trades[0].slice(0, 6)).toEqual(["20261201", "9999", "測試股", "buy", 100, 50]));
  it("最高價、停損、淨值自動變動不算修改；股數、均價、刪除成交才算", () => {
    const k = syncKey([H], { real: B() });
    expect(syncKey([{ ...H, peak: 99 }], { real: B({ stops: { "9999": 55 }, nav: [{ date: "20261222", nav: 1, bench: 1 }] }) })).toBe(k);
    expect(syncKey([{ ...H, shares: 101 }], { real: B() })).not.toBe(k);
    expect(syncKey([{ ...H, cost: 51 }], { real: B() })).not.toBe(k);
    expect(syncKey([H], { real: B({ trades: [] }) })).not.toBe(k);
    expect(syncKey([], { real: B() })).not.toBe(k);
  });
  it("公開庫、金鑰錯不自動重試；斷線才重試，間隔拉長", () => {
    expect(["public", "401", "404", "no_write"].map((c) => syncError(c).retry)).toEqual([false, false, false, false]);
    expect(["net", "429", "500"].map((c) => syncError(c).retry)).toEqual([true, true, true]);
    expect([1, 2, 3, 9].map((n) => syncBackoff(n) / 60000)).toEqual([1, 5, 15, 60]);
  });
});
