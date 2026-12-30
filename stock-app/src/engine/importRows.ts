// 截圖匯入確認清單的檢查（12/24）：代號對不對、有沒有重複、缺不缺均價；有疑問的預設不勾選、不能直接存。
import { isUsCode, likelySame, resolveCode, type CodeBook, type CodeStatus } from "./codeCheck";

export interface ImportIn { code: string; name: string; market: "TW" | "US"; shares: number; cost: number }
export interface ImportRow {
  code: string; name: string; market: "TW" | "US"; sharesText: string; costText: string;
  fixedFrom?: string; // 自動校正前讀到的內容
  noCost?: boolean; // 券商沒有均價，要補起算價
  costUnknown?: boolean; // 存起來時標「成本未知」
  avgShot?: string; // 股數沒變、均價和 App 不同：先保留 App 的均價，這裡放截圖上的均價（12/30，元大「含息」均價會不同）
  avgMine?: string;
  pick?: boolean; // 使用者自己勾或取消；沒動過就用預設
  force?: boolean; // 清單裡查不到，但使用者確認沒錯（剛上市）
}
export interface RowIssue { kind: "code" | "same" | "dup" | "cost" | "shares" | "wait"; text: string }

type Mine = { code: string; name: string; shares: number; cost: number; costUnknown?: boolean };

export function prepareRows(rows: ImportIn[], mine: Mine[], book: CodeBook): ImportRow[] {
  return rows.map((r) => {
    const c = resolveCode(r.code, r.name, book, r.market === "US");
    const old = mine.find((h) => h.code === c.code), noCost = !(r.cost > 0);
    const avgDiff = !!old && !old.costUnknown && old.cost > 0 && !noCost && old.shares === r.shares && Math.abs(r.cost / old.cost - 1) > 0.001;
    return {
      code: c.code, name: c.name, market: r.market, sharesText: r.shares > 0 ? String(r.shares) : "", costText: noCost ? (old ? String(old.cost) : "") : String(avgDiff ? old!.cost : r.cost),
      ...(avgDiff ? { avgShot: String(r.cost), avgMine: String(old!.cost) } : {}),
      ...(c.status === "fixed" ? { fixedFrom: c.was } : {}), ...(noCost ? { noCost: true, costUnknown: old ? !!old.costUnknown : true } : {}),
    };
  });
}

export function rowIssues(rows: ImportRow[], i: number, mine: Mine[], book: CodeBook): RowIssue[] {
  const r = rows[i], code = r.code.trim().toUpperCase(), out: RowIssue[] = [];
  const st: CodeStatus = code ? resolveCode(code, r.name, book, r.market === "US").status : "unknown";
  if (!code) out.push({ kind: "code", text: "沒有讀到代號，請補上" });
  else if (st === "unready") out.push({ kind: "wait", text: "行情還沒下載完，暫時不能檢查代號，請自己核對" });
  else if (st === "mismatch") out.push({ kind: "code", text: `代號 ${code} 是「${book.names[code]}」，和名稱對不起來` });
  else if (st !== "ok") out.push({ kind: "code", text: "查無此代號" });
  if (code && rows.some((x, j) => j < i && x.code.trim().toUpperCase() === code)) out.push({ kind: "dup", text: "和上面某一檔代號重複" });
  const same = likelySame({ code, shares: Number(r.sharesText), cost: Number(r.costText) }, mine);
  if (same) out.push({ kind: "same", text: `可能是同一檔：股數和均價跟你已有的 ${same.name}（${same.code}）完全相同` });
  if (!(Number(r.sharesText) > 0)) out.push({ kind: "shares", text: "沒有讀到股數，請補上" });
  if (!(Number(r.costText) > 0)) out.push({ kind: "cost", text: r.noCost ? "沒有均價，請補上起算價" : "均價不對，請補上" });
  return out;
}
/** 預設勾不勾：沒有疑問才勾；使用者動過就照使用者的 */
export const rowKeep = (r: ImportRow, issues: RowIssue[]) => r.pick ?? issues.every((x) => x.kind === "wait");
/** 勾選了但不能存的原因（代號查不到要另外確認；「可能是同一檔」使用者自己勾就算確認） */
export const rowBlock = (r: ImportRow, issues: RowIssue[]) => issues.find((x) => x.kind === "dup" || x.kind === "shares" || x.kind === "cost" || (x.kind === "code" && !(r.force && r.code.trim())))?.text;

/** 截圖上沒有的持股：有疑問的列也算「截圖上有」；股數均價相同、可能是同一檔的那一檔也不算賣出 */
export function onShot(rows: ImportRow[], mine: Mine[]): { code: string; name: string }[] {
  return rows.flatMap((r) => {
    const s = likelySame({ code: r.code, shares: Number(r.sharesText), cost: Number(r.costText) }, mine);
    return [{ code: r.code, name: r.name }, ...(s ? [{ code: s.code, name: s.name }] : [])];
  });
}
export const isUs = (r: { code: string; market?: string }) => r.market === "US" || isUsCode(r.code.trim().toUpperCase());
