// 12/24 探測：ETF 單位數（MIS all_etf 的 c／d）與可回補的歷史（證交所外資持股日報的發行股數、櫃買收盤行情的發行股數）、分割公告
const H = { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0", Accept: "application/json, text/plain, */*" };
const get = async (u, h = {}) => { for (let i = 0; i < 3; i++) { try { const r = await fetch(u, { headers: { ...H, ...h }, signal: AbortSignal.timeout(30000) }); return { s: r.status, t: await r.text() }; } catch (e) { if (i === 2) return { s: 0, t: String(e) }; await new Promise((r) => setTimeout(r, 3000)); } } };
const js = (x) => { try { return JSON.parse(x.t); } catch { return null; } };
const n = (x) => { const v = Number(String(x ?? "").replace(/,/g, "")); return Number.isFinite(v) ? v : NaN; };
const mis = js(await get("https://mis.twse.com.tw/stock/data/all_etf.txt", { Referer: "https://mis.twse.com.tw/stock/etf_nav.jsp" }));
const M = {}; for (const g of mis?.a1 ?? []) for (const m of g.msgArray ?? []) M[m.a] = { c: n(m.c), d: n(m.d), i: m.i, k: m.k, n: m.b, h: m.h };
const codes = Object.keys(M); console.log("UNITS MIS", codes.length, "日期", JSON.stringify(codes.reduce((a, c) => { a[M[c].i] = (a[M[c].i] || 0) + 1; return a; }, {})), "k", JSON.stringify(codes.reduce((a, c) => { a[M[c].k] = (a[M[c].k] || 0) + 1; return a; }, {})), "d 非數字", codes.filter((c) => !Number.isFinite(M[c].d)).length, "c≤0", codes.filter((c) => !(M[c].c > 0)));
const days = ["20261211","20261214","20261215","20261216","20261217","20261218","20261221","20261222","20261223"];
const T = {}, O = {};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const again = async (u, ok) => { for (let i = 0; i < 4; i++) { const r = await get(u); const j = js(r); if (ok(j)) return j; console.log("重試", u.slice(12, 90), r.s, r.t.slice(0, 80).replace(/\s+/g, " ")); await wait(4000); } return null; };
await Promise.all([
  (async () => { for (const d of days) {
    const q = await again(`https://www.twse.com.tw/rwd/zh/fund/MI_QFIIS?date=${d}&selectType=ALLBUT0999&response=json`, (j) => j?.data?.length);
    T[d] = {}; const ix = (q?.fields ?? []).findIndex((f) => /發行股數/.test(f)); for (const r of q?.data ?? []) T[d][String(r[0]).trim()] = n(r[ix]);
    await wait(2500); } })(),
  (async () => { for (const d of days) {
    const s = `${d.slice(0, 4)}/${d.slice(4, 6)}/${d.slice(6)}`;
    const o = await again(`https://www.tpex.org.tw/www/zh-tw/afterTrading/dailyQuotes?date=${encodeURIComponent(s)}&response=json`, (j) => j?.tables?.some((t) => t.data?.length));
    if (d === days.at(-1)) console.log("櫃買欄位", JSON.stringify(o?.date), JSON.stringify(o?.tables?.map((t) => [t.title, t.fields, t.data?.length]) ?? null).slice(0, 700));
    O[d] = {}; for (const t of o?.tables ?? []) { const j = (t.fields ?? []).findIndex((f) => /發行股數/.test(f)); if (j >= 0) for (const r of t.data ?? []) O[d][String(r[0]).trim()] = n(r[j]); }
    await wait(2500); } })(),
]);
for (const d of days) console.log(d, "證交所", Object.keys(T[d]).filter((c) => /^00/.test(c)).length, "櫃買", Object.keys(O[d]).filter((c) => /^00/.test(c)).length);
const st = {}; const ex = {};
for (const c of codes) {
  const src = days.some((d) => T[d][c] > 0) ? T : days.some((d) => O[d][c] > 0) ? O : null;
  const m = M[c]; let k;
  if (!src) k = "沒有歷史"; else {
    const s = days.map((d) => src[d][c]); const hit = [];
    for (let i = 1; i < s.length; i++) if (s[i] === m.c && s[i - 1] === m.c - m.d) hit.push(s.length - 1 - i);
    const bases = [...new Set(hit.map((h) => s[s.length - 1 - h - 5]))];
    k = (src === T ? "市" : "櫃") + (hit.length ? (bases.length === 1 ? `對齊${hit.length === 1 ? "差" + hit[0] : "多解同值"}` : "多解不同值") : "對不上");
    if (/對不上|不同值/.test(k)) (ex[k] ??= []).push([c, m.n, m.c, m.d, m.i, s.slice(-5).join("/")]);
  }
  st[k] = (st[k] || 0) + 1; if (k === "沒有歷史") (ex[k] ??= []).push([c, m.n, m.c]);
}
console.log("對齊統計", JSON.stringify(st)); for (const k in ex) { console.log(k, ex[k].length); for (const e of ex[k].slice(0, 14)) console.log("  ", JSON.stringify(e)); }
for (const c of ["00406A", "0050", "00631L", "00679B", "006201"]) console.log(c, JSON.stringify(M[c]), "市", days.map((d) => T[d][c]).join(","), "櫃", days.map((d) => O[d][c]).join(","));
for (const u of ["https://www.twse.com.tw/rwd/zh/split/TWTCAU?startDate=20250101&endDate=20261231&response=json", "https://www.twse.com.tw/rwd/zh/reducation/TWTCAU?startDate=20250101&endDate=20261231&response=json", "https://www.tpex.org.tw/www/zh-tw/bulletin/etfSplitRslt?startDate=2025%2F01%2F01&endDate=2026%2F12%2F31&response=json", "https://www.tpex.org.tw/www/zh-tw/bulletin/etfRvsRslt?startDate=2025%2F01%2F01&endDate=2026%2F12%2F31&response=json", "https://www.twse.com.tw/rwd/zh/split/TWTC9U?startDate=20250101&endDate=20261231&response=json"]) { const r = await get(u); console.log("分割", u.slice(20, 70), r.s, r.t.slice(0, 900).replace(/\s+/g, " ")); }
