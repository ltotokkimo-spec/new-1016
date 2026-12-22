// 12/23 個股新聞的來源盤點：看哪些「來源」其實是論壇／社群／部落格（給 engine/news.ts 的 isForum 用）
const stocks = [["2330", "台積電"], ["2454", "聯發科"], ["2317", "鴻海"], ["2308", "台達電"], ["3529", "力旺"], ["2409", "友達"], ["3481", "群創"], ["3704", "合勤控"], ["3293", "鈊象"], ["2603", "長榮"], ["2303", "聯電"], ["6515", "穎崴"], ["3231", "緯創"], ["2609", "陽明"], ["8069", "元太"], ["3008", "大立光"], ["2344", "華邦電"], ["1519", "華城"]];
const tag = (s, t) => (s.match(new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`))?.[1] ?? "").replace(/<!\[CDATA\[|\]\]>/g, "").trim();
const by = new Map();
for (const [code, name] of stocks) for (const q of [`"${name}" OR "${code}" when:7d`, `"${name}" 股 when:7d`]) {
  try {
    const x = await (await fetch(`https://news.google.com/rss/search?q=${encodeURIComponent(q)}&hl=zh-TW&gl=TW&ceid=TW:zh-Hant`, { signal: AbortSignal.timeout(20000) })).text();
    for (const m of x.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
      const src = tag(m[1], "source"), url = m[1].match(/<source url="([^"]+)"/)?.[1] ?? "";
      const k = `${src}｜${url}`, e = by.get(k) ?? { n: 0, t: new Set() };
      e.n++; if (e.t.size < 3) e.t.add(`${code} ${tag(m[1], "title").slice(0, 70)}`); by.set(k, e);
    }
  } catch (e) { console.log("newssrc err", code, String(e).slice(0, 80)); }
}
console.log(`=== newssrc 來源 ${by.size} 個`);
for (const [k, e] of [...by].sort((a, b) => b[1].n - a[1].n)) console.log(`newssrc ${e.n}\t${k}\t${[...e.t].join(" ‖ ")}`);
