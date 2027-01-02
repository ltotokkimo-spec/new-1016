// 12/23 使用者：候選股清單放進每天早上的 LINE 晨報。雲端每日回測順便輸出 candidates.json（只有公開行情，不含、也不標示持股）。
// 晨報那邊依 pickCandidates 同一套規則自己挑（最多 12 檔、每產業 3 檔、買入不足 6 檔用觀望補）；改欄位要把 version 加 1 並先通知模型對話。
import { liquidityCut } from "./aiEtf";
import { withDefFill } from "./defensive";
import type { Scored } from "./score";

export const CAND_WATCH = 60; // 「觀望」只放前 60 檔，夠補位用
export interface CandRow { code: string; name: string; sector: string; close: number; score: number; rating: string; ret1m: number | null; ret1w: number | null; foreign5: number | null; value: number | null }
export interface CandFile { version: 1; asOf: string; generatedAt: number; cut: number; list: CandRow[] }

const n = (x: number | undefined, d = 4) => (x !== undefined && Number.isFinite(x) ? Math.round(x * 10 ** d) / 10 ** d : null);

/** scored＝選股頁同一份個股評分（不含 ETF）；維持原順序，放全部「買入」＋前 60 檔「觀望」，都要達成交金額門檻；1/2 起金融、電信等防禦股只在「買入」加「觀望」還不到 6 檔時補最多 3 檔，放在最後面（defensive.ts） */
export function buildCandFile(scored: Scored[], asOf: string, now = Date.now()): CandFile {
  const cut = liquidityCut(scored);
  let w = 0;
  const list = withDefFill(scored, cut).filter((x) => !(Number.isFinite(x.value) && (x.value as number) < cut) && (x.rating === "買入" || (x.rating === "觀望" && w++ < CAND_WATCH)));
  return { version: 1, asOf, generatedAt: now, cut, list: list.map((x) => ({ code: x.code, name: x.name, sector: x.sector, close: x.close, score: n(x.score, 1) as number, rating: x.rating, ret1m: n(x.ret1m), ret1w: n(x.ret1w), foreign5: n(x.foreign5, 0), value: n(x.value, 0) })) };
}
