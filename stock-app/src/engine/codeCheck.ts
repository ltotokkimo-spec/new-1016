// 12/24 使用者：截圖匯入把旁邊的數字黏進代號與名稱，多出不存在的股票。匯入、手動新增、私人庫帶入都用這裡檢查代號。
// 只有「唯一而且有把握」才自動校正，並保留原本讀到的內容給使用者核對；不確定就標出來，不猜。
export interface CodeBook { ready: boolean; names: Record<string, string> } // ready＝上市櫃清單已下載；names＝代號 → 名稱（上市、上櫃、興櫃）

const norm = (s: string) => s.normalize("NFKC").replace(/\s+/g, "").toUpperCase();
/** 名稱前面黏到的英數字拿掉（89元大台灣50 → 元大台灣50）；拿掉後至少要剩 2 個中文字開頭 */
export const cleanName = (s: string) => { const n = norm(s), m = /^[\dA-Z.,%+\-]+(?=[一-鿿]{2})/.exec(n); return m ? n.slice(m[0].length) : n; };
export const isUsCode = (c: string) => /^[A-Z][A-Z.\-]{0,6}$/.test(c);
const TW = /^\d{4,6}[A-Z]?$/;

export type CodeStatus = "ok" | "fixed" | "unknown" | "mismatch" | "unready";
export interface CodeResult { status: CodeStatus; code: string; name: string; was?: string }

export function resolveCode(codeIn: string, nameIn: string, book: CodeBook, us = false): CodeResult {
  const code = codeIn.trim().toUpperCase(), name = nameIn.trim();
  if (us || isUsCode(code)) return { status: code ? "ok" : "unknown", code, name }; // 美股清單只有一部分，另由 Nasdaq 下載時檢查
  if (!book.ready) return { status: "unready", code, name };
  const all = Object.entries(book.names).filter(([c, n]) => TW.test(c) && n).map(([c, n]) => ({ c, n, k: norm(n) }));
  const own = book.names[code], clean = cleanName(name);
  const same = clean.length >= 2 ? all.filter((x) => x.k === norm(name) || x.k === clean) : [];
  if (own !== undefined) {
    // 代號有這檔，但名稱完全等於「另一檔」→ 代號可能讀錯一碼
    return same.length && !same.some((x) => x.c === code) && norm(own) !== clean ? { status: "mismatch", code, name } : { status: "ok", code, name: own };
  }
  const was = [name, code].filter((x, i, a) => x && a.indexOf(x) === i).join(" ");
  const fix = (x: { c: string; n: string }): CodeResult => ({ status: "fixed", code: x.c, name: x.n, was });
  if (same.length === 1) return fix(same[0]);
  // 名稱只讀到一部分（主動中信台灣收益 → 台灣收益）：代號也要對得起來（互為開頭），而且只有一檔符合
  if (clean.length >= 3 && code.length >= 4) {
    const part = all.filter((x) => x.k.includes(clean) && (x.c.startsWith(code) || code.startsWith(x.c)));
    if (part.length === 1) return fix(part[0]);
  }
  return { status: "unknown", code, name };
}

/** 同一券商裡，股數與均價都和既有某檔相同、但代號不同 → 可能是同一檔（自己本來就有的不算） */
export function likelySame<T extends { code: string; shares: number; cost: number }>(row: { code: string; shares: number; cost: number }, mine: T[]): T | undefined {
  if (!(row.shares > 0) || !(row.cost > 0) || mine.some((h) => h.code === row.code)) return undefined;
  return mine.find((h) => h.shares === row.shares && Math.abs(h.cost - row.cost) < 1e-9);
}
