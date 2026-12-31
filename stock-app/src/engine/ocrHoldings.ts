// 手機內建文字辨識（Google ML Kit，離線、免費）讀出的庫存截圖文字 → 持股（代號、股數、每股成本）。
// 11/12 使用者要求：不用 Claude App，截圖直接在手機上辨識。依使用者提供的兩家券商畫面設計：
// - 元大：表頭兩層「市價／均價」「股數／可下單數」，每檔兩列，只有名稱沒有代號 → 用名稱對代號
// - 口袋：表頭兩層「成交均價／持有股數」，代號在名稱上面
// 作法：找到表頭的欄位（左右位置＋上下層），再把表頭下面每一檔（左邊的名稱或代號開始一個區塊）裡、對到該欄的數字依上下順序取出。
// 結果一定先進確認畫面讓使用者核對。

export interface OcrLine { text: string; x: number; y: number; w: number; h: number }
/** miss：讀到這檔、但少了均價（券商顯示「--」）或股數；只有 partial 模式才會回傳，缺的那個是 0 */
export interface OcrHolding { code: string; name: string; market: "TW" | "US"; shares: number; cost: number; miss?: "cost" | "shares" }

// 「價」常被認錯（e2e 實測：成本均價 → 成本均債），所以「成本均／成交均／持有均／買進均」後面接任一字也算均價欄
const COST_KEY = /(成交均.|成本均.|平均成本|持有均.|買進均.|均價|成本價|^均[^\d\s]$)/; // 「^均.$」：元大表頭只有「均價」兩字，「價」被認錯（均債、均償）也要認得
// 辨識常把「股」認錯（e2e 實測：庫存股數 → 庫存服數），所以「庫存／持有」後面接任一字＋「數」也算股數欄
const SHARES_KEY = /(持有股數|庫存股數|庫存數量|股數|庫存.數|持有.數|^.數$)/; // 「^.數$」：元大深色畫面「股數」被讀成「殷數」（11/13 e2e）
const LOTS_KEY = /(庫存張數|持有張數|張數)/;
const NOT_SHARES = /(可下單|可賣|可用|委託)/;
const CODE_RE = /(?<![\d.,])(00\d{3,4}[A-Z]?|\d{4,5}[A-Z]?)(?![\d.,%])/;
const NUM_RE = /-?\d{1,3}(?:,\d{3})+(?:\.\d+)?|-?\d+(?:\.\d+)?/g;
const HEAD_WORD = /(名稱|股票|庫存|持有|代號|商品|市價|股價|現價|均價|成本|股數|張數|數量|可下單|損益|報酬|市值|漲跌|淨值|參考|成交|幣別|^.益$)/; // 「^.益$」：「損益」被讀成「捐益」時整欄會消失，損益的數字被當成股數（12/31 e2e）
const LABEL_ONLY = /^([現现見][股殷服]|現|现|股|融資|融券|零股|下單|資|券|[>＞›〉v])$/; // 「現股」也會被讀成簡體「现股」

const num = (s: string) => Number(s.replace(/,/g, ""));
/** 「現／股」小標記常和旁邊的代號或名稱黏成一個字串（實機：現4749、股新應材、現元大台灣）：先拿掉再比對 */
const stripBadge = (s: string) => s.normalize("NFKC").replace(/\s+/g, "").replace(/^[^\u4e00-\u9fffA-Za-z\d]+(?=[\u4e00-\u9fff])/, "") /* 「息」標籤的外框被讀成「|」「-」（12/30 e2e） */.replace(/^([現现見][股殷服]?|股)(?=[\u4e00-\u9fffA-Za-z\d])/, "");
const CODE_ONLY = /^(00\d{3,4}[A-Z]?|\d{4,5}[A-Z]?)$/;
/** 美股代號：全大寫英文 1～5 碼（AAOI、AXTI）。口袋美股庫存的代號在名稱上面，名稱可能是中文（祥茂光電）或英文（AXT） */
const US_TICKER = /^[A-Z]{1,5}$/;
const cx = (l: OcrLine) => l.x + l.w / 2;
const cy = (l: OcrLine) => l.y + l.h / 2;
const norm = (s: string) => s.normalize("NFKC").replace(/\s+/g, "");

interface Col { x: number; x0: number; x1: number; level: 0 | 1; key: "cost" | "shares" | "lots" | "other"; g: number }

/** 表頭：含「均價」的那一行附近（上下兩層）的文字都是表頭；每個表頭字的左右位置就是一欄，上下分成第 0、1 層 */
function findHeader(lines: OcrLine[]): { cols: Col[]; bottom: number } | undefined {
  // 12/30：表頭上方可能另有含「均價」的字（例如「含息均價」說明），只看第一個會整張失敗 → 逐一試，附近同時有股數欄的才是表頭
  for (const l of lines) { const hd = COST_KEY.test(l.text) ? headerAt(lines, l) : undefined; if (hd) return hd; }
  return undefined;
}
function headerAt(lines: OcrLine[], costLine: OcrLine): { cols: Col[]; bottom: number } | undefined {
  const h = costLine.h || 20;
  // 表頭只收欄位名稱這類短字（避免把緊接在表頭下面的第一檔股票名稱當成表頭）
  const head = lines.filter((l) => Math.abs(cy(l) - cy(costLine)) <= h * 2.2 && (HEAD_WORD.test(norm(l.text)) || COST_KEY.test(norm(l.text)) || SHARES_KEY.test(norm(l.text))) && norm(l.text).length <= 8);
  const cols: Col[] = head.map((l) => {
    const sameX = head.filter((o) => o !== l && Math.abs(cx(o) - cx(l)) < Math.max(l.w, o.w) * 0.8);
    const level: 0 | 1 = sameX.some((o) => cy(o) < cy(l) - h * 0.5) ? 1 : 0;
    const t = l.text;
    const key = COST_KEY.test(t) ? "cost" : LOTS_KEY.test(t) ? "lots" : SHARES_KEY.test(t) && !NOT_SHARES.test(t) ? "shares" : "other";
    return { x: cx(l), x0: l.x, x1: l.x + l.w, level, key, g: -1 };
  });
  // 同一欄（上下兩層表頭）的併成一組，數字對到最近的那一組，再依上下順序取第幾層
  let g = 0;
  cols.forEach((c, i) => { if (c.g >= 0) return; c.g = g; cols.forEach((o, j) => { if (j !== i && o.g < 0 && Math.abs(o.x - c.x) < Math.max(head[i].w, head[j].w) * 0.8) o.g = g; }); g++; });
  if (!cols.some((c) => c.key === "shares" || c.key === "lots")) return undefined;
  return { cols, bottom: Math.max(...head.map((l) => l.y + l.h)) };
}

/** 一行文字裡的數字（含估計的左右位置），百分比與時間不算 */
function numbersIn(l: OcrLine): { v: number; x: number; x0: number; x1: number; y: number }[] {
  if (/\d+:\d+/.test(l.text)) return [];
  const parts = [...l.text.matchAll(NUM_RE)].filter((m) => l.text[(m.index ?? 0) + m[0].length] !== "%");
  const len = Math.max(1, l.text.length);
  return parts.map((m) => ({
    v: num(m[0]),
    x: parts.length > 1 ? l.x + (l.w * ((m.index ?? 0) + m[0].length / 2)) / len : cx(l),
    // 左右範圍（12/2：數字靠右對齊、表頭置中，光比中心點在均價很寬、股數很短的那一檔會被分到隔壁欄）
    x0: parts.length > 1 ? l.x + (l.w * (m.index ?? 0)) / len : l.x,
    x1: parts.length > 1 ? l.x + (l.w * ((m.index ?? 0) + m[0].length)) / len : l.x + l.w,
    y: cy(l),
  }));
}

/** ML Kit 常把同一列相隔較遠的字讀成一行（例如「股票 庫存股數 成本均價 現價」）：依空白拆開，按字寬（中文 1、英數約 0.55）估計每段的左右位置 */
export function splitLines(lines: OcrLine[]): OcrLine[] {
  const wOf = (t: string) => [...t].reduce((a, ch) => a + (/[\u2E80-\uFFFF]/.test(ch) ? 1 : 0.55), 0);
  return lines.flatMap((l) => {
    const parts = l.text.trim().split(/\s+/);
    if (parts.length < 2) return [l];
    const total = wOf(l.text.trim()) || 1;
    let pos = 0;
    const out: OcrLine[] = [];
    for (const m of l.text.trim().matchAll(/\S+|\s+/g)) {
      const w = wOf(m[0]);
      if (m[0].trim()) out.push({ text: m[0], x: l.x + (l.w * pos) / total, y: l.y, w: (l.w * w) / total, h: l.h });
      pos += w;
    }
    return out;
  });
}

type Row = OcrHolding & { y: number };

/** 券商沒有數字的格子（均價「--」）：照位置佔一格，不然下一層的股數會被當成均價 */
const DASH = /^[-–—―ー一]{1,4}$/;
const cellsIn = (l: OcrLine) => (DASH.test(norm(l.text)) ? [{ v: NaN, x: cx(l), x0: l.x, x1: l.x + l.w, y: cy(l) }] : numbersIn(l));

/** 欄位法：找表頭的欄位，數字依左右位置歸欄 */
function parseByColumns(ls: OcrLine[], codeOfName: (name: string) => string | undefined): Row[] {
  const hd = findHeader(ls);
  if (!hd) return [];
  const firstNumX = Math.min(...hd.cols.filter((c) => c.key !== "other").map((c) => c.x));
  const body = ls.filter((l) => l.y >= hd.bottom - 2);
  const hs = body.map((l) => l.h).sort((a, b) => a - b), mh = hs[hs.length >> 1] || 20;
  // 區塊的開頭：左邊（數字欄左側）的名稱或代號；相鄰（名稱換行、代號在名稱上面）的併成同一檔
  const leftSide = (l: OcrLine) => cx(l) < firstNumX - mh && l.x < firstNumX * 0.75 && !LABEL_ONLY.test(norm(l.text));
  const isAnchor = (l: OcrLine) => /[\u4e00-\u9fffA-Za-z]|^\d{4,5}[A-Z]?$|^00\d{3,4}[A-Z]?$/.test(norm(l.text));
  const isTail = (l: OcrLine) => /^\d{1,2}$/.test(norm(l.text)); // 名稱換行剩下的數字（元大台灣50正「2」、元大台灣「５０」）
  const anchors = body.filter((l) => leftSide(l) && (isAnchor(l) || isTail(l))).sort((a, b) => a.y - b.y);
  let blocks: OcrLine[][] = [];
  // 口袋：每檔最上面一行是代號。12/2 實機：第一行名稱沒讀到時，剩下的第二行名稱被當成新的一檔，把上一檔的數字範圍截斷 → 有 2 個以上的代號行時，一律用代號行切區塊，名稱歸到它上面最近的代號
  let codeAnchors = anchors.filter((a) => CODE_ONLY.test(stripBadge(a.text)));
  // 12/2 使用者：口袋「美股（台幣戶）庫存」讀不到。美股代號是全大寫英文（AAOI），名稱可能也是英文（AXT）：沒有任何台股代號行時，
  // 把全大寫英文行當代號，但距離上一個已認定的代號太近（同一檔的第二、三行）就當名稱
  let usMode = false;
  // 12/30：元大畫面有英文股名（〇〇-KY），中間多讀到空格時「〇〇」會被當成美股代號、整張變成美股而失敗 → 有「現股」列的是台股庫存，不走美股
  if (!codeAnchors.length && !body.some((l) => LABEL2.test(norm(l.text)))) {
    const acc: OcrLine[] = [];
    for (const a of anchors) if (US_TICKER.test(stripBadge(a.text)) && !(acc.length && a.y - acc[acc.length - 1].y < mh * 5)) acc.push(a);
    if (acc.length) { codeAnchors = acc; usMode = true; }
  }
  if (codeAnchors.length >= (usMode ? 1 : 2)) {
    blocks = codeAnchors.map((c, i) => [c, ...anchors.filter((a) => a !== c && !codeAnchors.includes(a) && a.y >= c.y && (i + 1 < codeAnchors.length ? a.y < codeAnchors[i + 1].y : true) && a.y - c.y < mh * 8)]);
  } else {
    for (const a of anchors) {
      const last = blocks[blocks.length - 1];
      if (last && a.y - (last[last.length - 1].y + last[last.length - 1].h) < mh * 0.9) last.push(a);
      else if (isAnchor(a)) blocks.push([a]);
    }
  }
  const allNums = body.flatMap(cellsIn).filter((n) => n.x > firstNumX - mh * 3);
  const groups = [...new Set(hd.cols.map((c) => c.g))].map((gi) => { const cs = hd.cols.filter((c) => c.g === gi); return { g: gi, x: cs.reduce((a, c) => a + c.x, 0) / cs.length, x0: Math.min(...cs.map((c) => c.x0)), x1: Math.max(...cs.map((c) => c.x1)) }; });
  // 數字歸到「左右範圍和表頭範圍重疊或最近」的那一欄；範圍距離一樣（例如都重疊）再比中心點
  const nearestGroup = (n: { x: number; x0: number; x1: number }) => {
    const gap = (g: { x0: number; x1: number }) => (n.x1 < g.x0 ? g.x0 - n.x1 : n.x0 > g.x1 ? n.x0 - g.x1 : 0);
    return groups.reduce((b, c) => { const dc = gap(c), db = gap(b); return dc < db - 1 || (Math.abs(dc - db) <= 1 && Math.abs(c.x - n.x) < Math.abs(b.x - n.x)) ? c : b; }).g;
  };
  const out: Row[] = [];
  blocks.forEach((blk, i) => {
    const top = blk[0].y - mh * 0.6;
    const bottom = i + 1 < blocks.length ? blocks[i + 1][0].y - mh * 0.6 : Infinity;
    const nums = allNums.filter((n) => n.y >= top && n.y < bottom);
    const colNums = (g: number) => nums.filter((n) => nearestGroup(n) === g).sort((a, b) => a.y - b.y);
    // 「--」常常整格沒讀到，兩層的欄位只剩一個數字：用旁邊讀到兩層的欄位比高度，判斷它是上層還是下層
    const pair = groups.map((g) => colNums(g.g)).find((x) => x.length === 2 && x[1].y - x[0].y > mh * 0.6);
    const pick = (key: Col["key"]) => {
      const col = hd.cols.find((c) => c.key === key);
      if (!col) return undefined;
      const mine = colNums(col.g);
      if (mine.length === 1 && pair && hd.cols.filter((c) => c.g === col.g).length > 1) {
        const lv = Math.abs(mine[0].y - pair[1].y) < Math.abs(mine[0].y - pair[0].y) ? 1 : 0;
        return lv === col.level ? mine[0].v : undefined;
      }
      return mine[col.level]?.v ?? (col.level === 1 ? undefined : mine[0]?.v);
    };
    const lots = pick("lots");
    const shares = lots !== undefined ? lots * 1000 : pick("shares");
    const cost = pick("cost");
    if (usMode) {
      const ticker = stripBadge(blk[0].text);
      const uname = blk.slice(1).map((l) => stripBadge(l.text)).join("");
      if (!(shares! > 0) || !(cost! > 0)) return;
      out.push({ code: ticker, name: uname || ticker, market: "US", shares: Math.round(shares!), cost: cost!, y: blk[0].y });
      return;
    }
    // 12/24：代號一行一行找，不能把整塊接起來找——「0050」下一行名稱前面多讀到「89」會接成 005089，「00406A」接「6」會變成 00406
    const texts = blk.map((l) => stripBadge(l.text));
    const codeM = [...texts.filter((t) => CODE_ONLY.test(t)), ...texts].map((t) => t.match(CODE_RE)).find(Boolean);
    const name = stripBadge(blk.filter((l) => !CODE_RE.test(stripBadge(l.text)) || /[一-鿿]/.test(l.text)).map((l) => stripBadge(l.text)).join("")).replace(CODE_RE, "");
    const code = codeM?.[1] ?? codeOfName(name) ?? "";
    if (!(shares! > 0) || !(cost! > 0)) {
      // 少均價或股數：確定是一檔股票才列出來讓使用者補，不要默默漏掉：有代號行、名稱對得到代號，
      // 或名稱也讀錯（實測：元大台灣50 → LAA50）但股數讀得到、旁邊還有兩個以上的數字（市價、損益…；頁尾的合計列不會這樣）
      const sh = shares! > 0 && Number.isInteger(shares) ? shares! : 0;
      if (!(code && (codeAnchors.length || codeOfName(name))) && !(name && !HEAD_WORD.test(name) && sh && nums.filter((n) => Number.isFinite(n.v)).length >= 3)) return;
      out.push({ code, name: name || code, market: "TW", shares: sh, cost: sh && cost! > 0 ? cost! : 0, miss: sh ? "cost" : "shares", y: blk[0].y });
      return;
    }
    out.push({ code, name: name || code, market: "TW", shares: Math.round(shares!), cost: cost!, y: blk[0].y });
  });
  return out;
}

const LABEL2 = /^([現现見][股殷服]|融資|融券)$/;
/** 損益 ÷ 報酬率 ＝ 總成本，應該 ≈ 均價 × 股數：回傳差幾成；沒讀到或報酬率太小時無法判斷（undefined） */
const costGap = (cost: number, shares: number, pnl?: number, pct?: number): number | undefined => {
  if (!pnl || !pct || Math.abs(pct) < 0.1) return undefined;
  const total = Math.abs(pnl / pct) * 100;
  return Math.abs(cost * shares - total) / total;
};

/**
 * 元大兩列法（12/30 使用者：庫存截圖整張認不出來）：不靠表頭。每檔固定兩列——第一列「名稱、市價、股數、損益」，第二列「現股、均價、可下單數、報酬%」。
 * 有「現股」或「%」的是第二列，它上面那一列是第一列；股數一律取第一列（今天剛買的可下單數是 0）。讀不到的那格留 0、標 miss。
 */
type Row2 = Row & { pnl?: number; pct?: number; price?: number };
function parseByTwoRows(ls: OcrLine[], codeOfName: (name: string) => string | undefined): Row2[] {
  if (!ls.length) return [];
  const W = Math.max(...ls.map((l) => l.x + l.w));
  const labels = ls.filter((l) => l.x < W * 0.25 && LABEL2.test(norm(l.text)));
  if (!labels.length || ls.some((l) => l.x < W * 0.25 && CODE_ONLY.test(stripBadge(l.text)))) return []; // 有代號行的是口袋版面
  const lh = labels.map((l) => l.h).sort((a, b) => a - b)[labels.length >> 1] || 30;
  type Cell = { v: number; x0: number; x1: number; y: number; pct: boolean };
  const cells: Cell[] = ls.filter((l) => l.x > W * 0.22).flatMap((l): Cell[] => {
    const p = norm(l.text).match(/^([+-]?[\d,]+(?:\.\d+)?)%$/);
    return p ? [{ v: num(p[1].replace("+", "")), x0: l.x, x1: l.x + l.w, y: cy(l), pct: true }] : cellsIn(l).map((c) => ({ ...c, pct: false }));
  });
  // 同一高度的格子排成一列
  const rows: { y: number; cells: Cell[]; label: boolean }[] = labels.map((l) => ({ y: cy(l), cells: [], label: true }));
  for (const c of [...cells].sort((a, b) => a.y - b.y)) {
    const hit = rows.filter((x) => Math.abs(x.y - c.y) < lh * 0.7).sort((a, b) => Math.abs(a.y - c.y) - Math.abs(b.y - c.y))[0];
    if (hit) hit.cells.push(c); else rows.push({ y: c.y, cells: [c], label: false });
  }
  rows.sort((a, b) => a.y - b.y);
  for (const x of rows) x.cells.sort((a, b) => a.x0 - b.x0);
  const isSecond = (x: (typeof rows)[number]) => x.label || x.cells.some((c) => c.pct) || (x.cells.length > 1 && Number.isNaN(x.cells[0].v));
  const pairs = rows.flatMap((x, i) => (isSecond(x) ? [{ a: i > 0 && !isSecond(rows[i - 1]) && x.y - rows[i - 1].y < lh * 4 ? rows[i - 1] : undefined, b: x }] : [])).filter((p) => p.b.label || p.a);
  const gaps = pairs.flatMap((p) => (p.a && p.b.label ? [p.b.y - p.a.y] : [])).sort((a, b) => a - b);
  if (!gaps.length) return [];
  const gap = gaps[gaps.length >> 1];
  // 每一欄靠右對齊的位置：用讀得最完整的第一列（市價、股數、損益都在）取中位數
  const fullRows = pairs.filter((p) => p.b.label && p.a?.cells.length === 3).map((p) => p.a!.cells);
  if (!fullRows.length) return [];
  const edge = [0, 1, 2].map((k) => fullRows.map((c) => c[k].x1).sort((a, b) => a - b)[fullRows.length >> 1]);
  const colOf = (c: Cell) => edge.reduce((b, e, k) => (Math.abs(e - c.x1) < Math.abs(edge[b] - c.x1) ? k : b), 0);
  const at = (row: { cells: Cell[] } | undefined, k: number, pct = false) => { const v = row?.cells.find((c) => colOf(c) === k && c.pct === pct)?.v; return Number.isFinite(v) ? v : undefined; };
  const out: Row2[] = [];
  for (const { a, b } of pairs) {
    const y1 = a?.y ?? b.y - gap;
    const blk = ls.filter((l) => l.x < W * 0.25 && cx(l) < W * 0.35 && cy(l) > y1 - gap * 0.7 && cy(l) < b.y - lh * 0.55 && !LABEL_ONLY.test(norm(l.text)) && !(HEAD_WORD.test(norm(l.text)) && norm(l.text).length <= 4)).sort((p, q) => p.y - q.y);
    const name = stripBadge(blk.map((l) => stripBadge(l.text)).join(""));
    if (!/[\u4e00-\u9fffA-Za-z]/.test(name)) continue;
    const s0 = at(a, 1), shares = s0 && s0 > 0 && Number.isInteger(s0) ? s0 : 0, c0 = at(b, 0), cost = c0 && c0 > 0 ? c0 : 0;
    if (!shares && !cost) continue;
    out.push({ code: codeOfName(name) ?? "", name, market: "TW", shares, cost: shares ? cost : 0, ...(!shares ? { miss: "shares" as const } : !cost ? { miss: "cost" as const } : {}), y: blk[0].y, price: at(a, 0), pnl: at(a, 2), pct: at(b, 2, true) });
  }
  return out;
}

/** 名稱左邊的「息」小標籤（元大「含息」畫面）：單獨一格就整格拿掉，和名稱黏在一起就去掉第一個字。名稱換行、剩下的那一行以「息」開頭（測試高股／息台灣）不是小標籤 */
const dropDividendTag = (ls: OcrLine[]): OcrLine[] => ls.flatMap((l) => {
  const t = norm(l.text);
  if (!t.startsWith("息")) return [l];
  const others = ls.filter((o) => o !== l && /[\u4e00-\u9fffA-Za-z]{2}/.test(norm(o.text)));
  if (t === "息") return others.some((o) => Math.abs(cy(o) - cy(l)) < Math.max(o.h, l.h) * 1.2 && o.x > l.x + l.w * 0.6 && o.x - (l.x + l.w) < o.h * 2) ? [] : [l];
  const wrapped = others.some((o) => o.y < l.y && l.y - (o.y + o.h) < l.h * 0.8 && Math.abs(o.x - l.x) < l.h && !LABEL_ONLY.test(norm(o.text)));
  return t.length < 3 || wrapped ? [l] : [{ ...l, text: t.slice(1) }];
});

/** 一檔都認不出來時，說明卡在哪一步 */
export function ocrFailReason(lines: OcrLine[]): string {
  const ls = splitLines(lines.filter((l) => l.text.trim()));
  if (ls.length < 5) return "圖上幾乎沒有讀到文字，可能太模糊或不是庫存畫面";
  const c = ls.some((l) => COST_KEY.test(l.text)), s = ls.some((l) => (SHARES_KEY.test(l.text) && !NOT_SHARES.test(l.text)) || LOTS_KEY.test(l.text));
  if (!c && !s) return "沒有讀到「均價」和「股數」這兩個欄位名稱";
  if (!c) return "沒有讀到「均價」這個欄位名稱";
  if (!s) return "沒有讀到「股數」這個欄位名稱";
  return "有讀到欄位名稱，但下面沒有找到股票名稱和對應的數字（可能只截到表頭，或數字被遮住）";
}

/**
 * 算術備援（12/2 使用者手機一檔都辨識不到、不知道哪一步斷掉）：口袋的每一檔，數字之間有固定關係——
 * 股價 × 股數 ＝ 市值、成交均價 × 股數 ≈ 總成本（市值 − 總成本 ＝ 損益 當加分，配息 ETF 不成立）。表頭被讀錯、位置亂掉都沒關係：
 * 用每個代號行底下那一帶的數字，找出同時滿足這幾個關係的股數與均價。只要代號行讀得到就能用。
 */
function solveShares(pts: { v: number; x: number; y: number }[]): { shares: number; cost: number } | undefined {
  const nums = pts.map((p) => p.v);
  const near = (a: number, b: number, rel: number, abs = 1) => Math.abs(a - b) <= Math.max(abs, Math.abs(b) * rel);
  let best: { shares: number; cost: number; score: number } | undefined;
  for (let is = 0; is < nums.length; is++) {
    const s = nums[is];
    if (!(Number.isInteger(s) && s >= 1 && s <= 1e7)) continue;
    for (let ip = 0; ip < nums.length; ip++) for (let im = 0; im < nums.length; im++) {
      if (ip === is || im === is || ip === im || !(nums[ip] > 0) || !(nums[im] > 0) || !near(nums[ip] * s, nums[im], 0.002)) continue;
      for (let ia = 0; ia < nums.length; ia++) for (let it = 0; it < nums.length; it++) {
        if ([is, ip, im].includes(ia) || [is, ip, im, ia].includes(it) || !(nums[ia] > 0) || !(nums[it] > 0) || !near(nums[ia] * s, nums[it], 0.006, 2)) continue;
        const pnl = nums[im] - nums[it];
        const hasPnl = nums.some((x, i) => ![is, ip, im, ia, it].includes(i) && near(x, pnl, 0.03, 2));
        // 股價×股數＝市值、均價×股數＝總成本 兩組在股價和均價差不多時（差 1% 內）可以互換 → 用口袋的版面決勝：股價在均價左邊、市值在總成本上面
        const score = 1 + (hasPnl ? 1 : 0) + (pts[ip].x < pts[ia].x ? 1 : 0) + (pts[im].y < pts[it].y ? 1 : 0);
        if (!best || score > best.score) best = { shares: s, cost: nums[ia], score };
      }
    }
  }
  // 損益只當加分：配息的 ETF（0050、00406A）累積損益含已領股息，「市值 − 總成本 ＝ 損益」不成立；股價×股數＝市值、均價×股數≈總成本兩個關係同時成立就夠區分了
  return best ? { shares: best.shares, cost: best.cost } : undefined;
}

function parseBySemantics(ls: OcrLine[], codeOfName: (name: string) => string | undefined): Row[] {
  if (!ls.length) return [];
  const W = Math.max(...ls.map((l) => l.x + l.w));
  const hs = ls.map((l) => l.h).sort((a, b) => a - b), mh = hs[hs.length >> 1] || 20;
  const left = ls.filter((l) => cx(l) < W * 0.4 && l.x < W * 0.3 && !LABEL_ONLY.test(norm(l.text)));
  const codes = left.filter((l) => CODE_ONLY.test(stripBadge(l.text))).sort((a, b) => a.y - b.y);
  if (!codes.length) return [];
  const gaps = codes.slice(1).map((c, i) => c.y - codes[i].y).sort((a, b) => a - b);
  const span = gaps.length ? gaps[gaps.length >> 1] * 1.3 : mh * 7;
  const out: Row[] = [];
  codes.forEach((c, i) => {
    const top = c.y - mh * 0.5, bottom = Math.min(i + 1 < codes.length ? codes[i + 1].y - mh * 0.5 : Infinity, c.y + span);
    const band = ls.filter((l) => cy(l) >= top && l.y < bottom);
    const nums = band.filter((l) => cx(l) > W * 0.2 && l.x > c.x + c.w * 0.5).flatMap(numbersIn);
    const sol = solveShares(nums);
    if (!sol) return;
    const nameText = stripBadge(band.filter((l) => l !== c && left.includes(l) && !CODE_ONLY.test(stripBadge(l.text)) && /[\u4e00-\u9fff]/.test(l.text)).map((l) => stripBadge(l.text)).join(""));
    const code = stripBadge(c.text);
    out.push({ code, name: nameText || code, market: "TW", shares: sol.shares, cost: sol.cost, y: c.y });
  });
  return out;
}

/**
 * 美股算術備援（12/2 使用者手機 1.0.577 仍讀不到口袋「美股（台幣戶）庫存」，看不到手機實際的座標 → 不靠表頭與欄位位置）：
 * 每一檔的數字有固定關係——市值（台幣）＝股價（美元）×股數×匯率、總成本（台幣）＝成交均價（美元）×股數×匯率，兩個匯率要一樣（約 30，若切到美元顯示就是 1），
 * 市值 − 總成本 ＝ 累積損益 當加分。只要代號行（全大寫英文）讀得到、旁邊的數字讀得到就能用。
 */
function solveUs(pts: { v: number; x: number; y: number }[]): { shares: number; cost: number } | undefined {
  const nums = pts.map((p) => p.v);
  let best: { shares: number; cost: number; score: number } | undefined;
  const fxOk = (f: number) => (f >= 20 && f <= 45) || Math.abs(f - 1) < 0.01;
  for (let is = 0; is < nums.length; is++) {
    const s = nums[is];
    if (!(Number.isInteger(s) && s >= 1 && s <= 1e7)) continue;
    for (let ip = 0; ip < nums.length; ip++) for (let im = 0; im < nums.length; im++) {
      if (ip === is || im === is || ip === im || !(nums[ip] > 0) || !(nums[im] > 0)) continue;
      const f1 = nums[im] / (nums[ip] * s);
      if (!fxOk(f1)) continue;
      for (let ia = 0; ia < nums.length; ia++) for (let it = 0; it < nums.length; it++) {
        if ([is, ip, im].includes(ia) || [is, ip, im, ia].includes(it) || !(nums[ia] > 0) || !(nums[it] > 0)) continue;
        const f2 = nums[it] / (nums[ia] * s);
        if (Math.abs(f1 / f2 - 1) > 0.004) continue;
        const pnl = nums[im] - nums[it];
        const hasPnl = nums.some((x, i) => ![is, ip, im, ia, it].includes(i) && Math.abs(x - pnl) <= Math.max(2, Math.abs(pnl) * 0.01));
        const score = 1 + (hasPnl ? 3 : 0) + (pts[ip].x < pts[ia].x ? 1 : 0) + (pts[im].y < pts[it].y ? 1 : 0);
        if (!best || score > best.score) best = { shares: s, cost: nums[ia], score };
      }
    }
  }
  return best ? { shares: best.shares, cost: best.cost } : undefined;
}

function parseBySemanticsUs(ls: OcrLine[]): Row[] {
  if (!ls.length) return [];
  const W = Math.max(...ls.map((l) => l.x + l.w));
  const hs = ls.map((l) => l.h).sort((a, b) => a - b), mh = hs[hs.length >> 1] || 20;
  const left = ls.filter((l) => cx(l) < W * 0.4 && l.x < W * 0.3 && !LABEL_ONLY.test(norm(l.text)));
  const tickers: OcrLine[] = [];
  for (const l of [...left].sort((a, b) => a.y - b.y)) {
    if (!US_TICKER.test(stripBadge(l.text))) continue;
    if (tickers.length && l.y - tickers[tickers.length - 1].y < mh * 5) continue; // 同一檔的第二、三行（英文名稱）
    tickers.push(l);
  }
  if (!tickers.length) return [];
  const gaps = tickers.slice(1).map((c, i) => c.y - tickers[i].y).sort((a, b) => a - b);
  const span = gaps.length ? gaps[gaps.length >> 1] * 1.3 : mh * 9;
  const out: Row[] = [];
  tickers.forEach((c, i) => {
    const top = c.y - mh * 0.5, bottom = Math.min(i + 1 < tickers.length ? tickers[i + 1].y - mh * 0.5 : Infinity, c.y + span);
    const band = ls.filter((l) => cy(l) >= top && l.y < bottom);
    const nums = band.filter((l) => cx(l) > W * 0.2 && l.x > c.x + c.w * 0.5).flatMap(numbersIn);
    const sol = solveUs(nums);
    if (!sol) return;
    const name = band.filter((l) => l !== c && left.includes(l)).map((l) => stripBadge(l.text)).filter((t) => t && !LABEL_ONLY.test(t) && !/^\d/.test(t)).join("");
    const code = stripBadge(c.text);
    out.push({ code, name: name || code, market: "US", shares: sol.shares, cost: sol.cost, y: c.y });
  });
  return out;
}

export function parseOcrHoldings(lines: OcrLine[], codeOfName: (name: string) => string | undefined = () => undefined, partial = false): OcrHolding[] {
  const ls = dropDividendTag(splitLines(lines.filter((l) => l.text.trim())));
  const two = parseByTwoRows(ls, codeOfName), used = new Set<Row2>();
  const near = (a: Row, b: Row) => (a.code && a.code === b.code) || Math.abs(a.y - b.y) < 30;
  // 欄位法和兩列法讀到同一檔：欄位法缺數字就用兩列法；兩邊不同時用「損益 ÷ 報酬率 ＝ 總成本」判斷誰對（12/30：市價、均價被讀成一行時，欄位法會把市價當均價）
  const byColumns = parseByColumns(ls, codeOfName).map((h) => {
    const t = two.find((x) => near(x, h));
    if (!t) return h;
    used.add(t);
    if (h.miss) {
      if (!t.miss) return t;
      // 兩種都少均價、股數卻不同：兩列法的股數固定取第一列、靠右對齊的位置，比較可靠（12/31：欄位法把損益 915 當股數，實際 15）
      return t.miss === "cost" && t.shares !== h.shares ? { ...t, code: t.code || h.code } : { ...h, code: h.code || t.code };
    }
    if (h.cost === t.cost && h.shares === t.shares) return h.code ? h : { ...h, code: t.code, name: t.code ? t.name : h.name };
    const eh = costGap(h.cost, h.shares, t.pnl, t.pct), et = costGap(t.cost, t.shares, t.pnl, t.pct);
    if (!t.miss && eh !== undefined && et !== undefined && et < eh) return t;
    if (!t.miss && eh === undefined && h.cost === t.price) return t;
    if (t.miss === "cost" && h.cost === t.price) return t; // 沒有均價，欄位法拿到的是市價
    return h;
  });
  const all: Row[] = [...byColumns, ...two.filter((t) => !used.has(t))], byCol = all.filter((h) => !h.miss);
  const bySem = [...parseBySemantics(ls, codeOfName), ...(two.length ? [] : parseBySemanticsUs(ls))];
  // 欄位法優先；欄位法讀不到的代號，用算術備援補上（同一個位置的就是同一檔，代號讀得不一樣也不能變成兩檔）
  const same = (x: Row, h: Row) => (x.code && x.code === h.code) || (!x.code && x.name === h.name) || Math.abs(x.y - h.y) < 2;
  const full = [...byCol, ...bySem.filter((h) => !byCol.some((x) => same(x, h)))];
  const rows: Row[] = [...full, ...(partial ? all.filter((h) => h.miss && !full.some((x) => same(x, h))) : [])].sort((a, b) => a.y - b.y);
  const seen = new Set<string>();
  return rows.filter((h) => { const k = h.code || h.name; if (seen.has(k)) return false; seen.add(k); return true; }).map(({ code, name, market, shares, cost, miss }) => ({ code, name, market, shares, cost, ...(miss ? { miss } : {}) }));
}

/** 多張截圖（例如台股一張、美股一張）：每張各自辨識再合併；同一檔出現在多張（捲動截圖重疊）只留第一張的。empty＝沒辨識到持股的是第幾張（從 1 起） */
export function parseOcrShots(shots: OcrLine[][], codeOfName: (name: string) => string | undefined = () => undefined, partial = false): { rows: OcrHolding[]; empty: number[] } {
  const rows: OcrHolding[] = [], seen = new Set<string>(), empty: number[] = [];
  shots.forEach((lines, i) => {
    const got = parseOcrHoldings(lines, codeOfName, partial);
    if (!got.length) empty.push(i + 1);
    for (const h of got) { const k = `${h.market}:${h.code || h.name}`; if (seen.has(k)) continue; seen.add(k); rows.push(h); }
  });
  return { rows, empty };
}

/** 名稱對代號：去空白、全形轉半形後完全相同優先，其次前綴相同（截圖名稱被截斷） */
export function nameLookup(list: { code: string; name: string }[]): (name: string) => string | undefined {
  const m = new Map<string, string>();
  for (const x of list) if (x.name && !m.has(norm(x.name))) m.set(norm(x.name), x.code);
  return (name: string) => {
    const n = norm(name);
    if (!n) return undefined;
    if (m.has(n)) return m.get(n);
    const hits = [...m.entries()].filter(([k]) => n.length >= 3 && (k.startsWith(n) || n.startsWith(k)));
    if (hits.length === 1) return hits[0][1];
    // 名稱前面多讀到一個字（左邊的小標籤被讀錯，例如「息」讀成「思」）：去掉第一個字後完全相同才算
    const tail = n.slice(1);
    if (n.length >= 4 && m.has(tail)) return m.get(tail);
    // 認錯一個字（11/13 e2e：主動統一台股增長 → 主勳統一台股増長）：4 字以上、只差 1～2 個字且唯一
    if (n.length >= 4) {
      const diff = (a: string, b: string) => { let d = Math.abs(a.length - b.length); for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) d++; return d; };
      const near = [...m.entries()].filter(([k]) => Math.abs(k.length - n.length) <= 1 && diff(k, n) <= (n.length >= 6 ? 2 : 1));
      if (near.length === 1) return near[0][1];
      // 多一個字、又認錯一個字（12/30 e2e：1主動統一台股増長）：長名稱才放寬，而且要唯一
      const t2 = tail.length >= 6 ? [...m.entries()].filter(([k]) => k.length === tail.length && diff(k, tail) <= 1) : [];
      if (!near.length && t2.length === 1) return t2[0][1];
    }
    return undefined;
  };
}

/** 原本有、截圖上沒有的持股（同一家券商）→ 視為已賣出；price 用最新價估算已實現損益 */
export function soldByOmission<T extends { code: string; shares: number; cost: number; name?: string }>(existing: T[], imported: { code: string; name?: string }[], price: (code: string) => number | undefined): (T & { price?: number; pnl?: number })[] {
  // 代號相同、或名稱相同（截圖只辨識到名稱、還沒補代號）都算還在
  const have = new Set(imported.map((r) => r.code.trim().toUpperCase()).filter(Boolean));
  const names = new Set(imported.map((r) => norm(r.name ?? "")).filter(Boolean));
  return existing.filter((h) => !have.has(h.code.toUpperCase()) && !names.has(norm(h.name ?? ""))).map((h) => {
    const p = price(h.code);
    return { ...h, price: p, pnl: p !== undefined && Number.isFinite(p) ? (p - h.cost) * h.shares : undefined };
  });
}
