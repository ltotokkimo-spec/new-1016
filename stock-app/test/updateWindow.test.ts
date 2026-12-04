import { describe, expect, it } from "vitest";
import { updateInfo } from "../src/lib/updateWindow";

const tp = (ymd: string, hm: string) => Date.parse(`${ymd.slice(0, 4)}-${ymd.slice(4, 6)}-${ymd.slice(6)}T${hm}:00+08:00`);

describe("updateInfo 下次更新", () => {
  it("資料已是今天：下次是下一個交易日（週五→週一）", () => {
    const u = updateInfo("20261204", tp("20261204", "19:00")); // 12/4 是週五
    expect(u.pending).toBe(false); expect(u.late).toBe(false); expect(u.nextDay).toBe("20261207");
  });
  it("傍晚前資料還停在昨天：今天 17:00～18:00，不算延遲", () => {
    const u = updateInfo("20261203", tp("20261204", "15:40"));
    expect(u.pending).toBe(true); expect(u.late).toBe(false); expect(u.nextDay).toBe("20261204");
  });
  it("18:00 後還沒更新：延遲，預計 18:40 排程後", () => {
    const u = updateInfo("20261203", tp("20261204", "18:20"));
    expect(u.late).toBe(true); expect(u.lateNote).toContain("19:00～19:30");
  });
  it("18:40 後：預計 21:00 前；21:00 後：可能不會更新", () => {
    expect(updateInfo("20261203", tp("20261204", "19:30")).lateNote).toContain("21:00 前");
    expect(updateInfo("20261203", tp("20261204", "22:00")).lateNote).toContain("明天");
  });
  it("週末不算延遲", () => {
    const u = updateInfo("20261204", tp("20261205", "19:00")); // 週六
    expect(u.pending).toBe(false); expect(u.late).toBe(false); expect(u.nextDay).toBe("20261207");
  });
});
