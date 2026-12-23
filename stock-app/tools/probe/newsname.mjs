// 12/23 個股新聞：股名是常用詞時混進無關新聞（合一→九合一選舉）。抓真實標題設計過濾規則，用完就刪
const S = "4743合一 6579研揚 6561是方 4961天鈺 5388中磊 6782視陽 6146耕興 3029零壹 2464盟立 4526東台 2453凌群 6245立端 2597潤弘 2548華固 1229聯華 1210大成 1216統一 9933中鼎 2501國建 2504國產 2603長榮 8050廣積 2323中環 2406國碩 9939宏全 2707晶華 9904寶成 9921巨大 2607榮運 2850新產 9910豐泰 6108競國 4904遠傳 2033佳大 4770上品 4716大立 2204中華 1712興農 9938百和 2330台積電 2454聯發科 2317鴻海 2409友達 3008大立光 2412中華電 2609陽明 2618長榮航 1301台塑 2881富邦金 2353宏碁 2723美食-KY 5269祥碩 8069元太 6187萬潤 3231緯創 2382廣達 2006東和鋼鐵 2915潤泰全 1514亞力 2105正新".split(" ").map((x) => [x.slice(0, 4), x.slice(4)]);
const strip = (s) => s.replace(/<!\[CDATA\[|\]\]>/g, "").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/<[^>]+>/g, "").trim();
const G = async (q) => { const x = await (await fetch(`https://news.google.com/rss/search?q=${encodeURIComponent(q)}&hl=zh-TW&gl=TW&ceid=TW:zh-Hant`, { signal: AbortSignal.timeout(20000) })).text(); return [...x.matchAll(/<item>([\s\S]*?)<\/item>/g)].map((m) => ({ t: strip(m[1].match(/<title>([\s\S]*?)<\/title>/)?.[1] ?? ""), u: m[1].match(/<source url="([^"]+)"/)?.[1] ?? "", at: Date.parse(m[1].match(/<pubDate>([^<]+)/)?.[1] ?? "") })); };
const C = async (n) => { const j = await (await fetch(`https://ess.api.cnyes.com/ess/api/v1/news/keyword?q=${encodeURIComponent(n)}&limit=30&page=1`, { signal: AbortSignal.timeout(20000) })).json(); return (j?.data?.items ?? j?.items?.data ?? []).map((x) => ({ t: strip(String(x.title)), u: "https://news.cnyes.com", s: strip(String(x.summary ?? "")).slice(0, 160), at: x.publishAt * 1000 })); };
for (const [c, n] of S) {
  for (const [k, f] of [["g1", () => G(`"${n}" OR "${c}" when:7d`)], ["g2", () => G(`"${n}" 股 when:7d`)], ["cn", () => C(n)]]) {
    try { for (const x of (await f()).sort((a, b) => b.at - a.at).slice(0, 60)) if (!/cmoney\.tw|facebook|vocus|ptt\.cc|dcard/.test(x.u)) console.log("newsname\t" + JSON.stringify({ c, n, k, ...x })); } catch (e) { console.log("newsname-err", c, n, k, String(e).slice(0, 80)); }
  }
}
