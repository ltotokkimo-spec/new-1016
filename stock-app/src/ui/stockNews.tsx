// 12/20 個股頁「新聞」分頁：針對「目前這檔股票」查最新資訊（App 內直接列最近 10 則＋外部查詢按鈕）
import { useEffect, useState } from "preact/hooks";
import { agoText, rankSearch, type NewsView } from "../engine/news";
import { searchNews } from "../data/news";
import { getState } from "../store";
import { StockHeat, ThemeTags } from "./themeTags";

/** 外部查詢頁（網址帶入這檔的代號與中文名）；上市櫃都適用 */
export function stockNewsLinks(code: string, name: string, market: string): { id: string; label: string; url: string }[] {
  const q = encodeURIComponent(`${name} ${code}`);
  const y = `${code}.${market === "TPEX" ? "TWO" : "TW"}`;
  return [
    { id: "google", label: "Google 新聞", url: `https://news.google.com/search?q=${q}&hl=zh-TW&gl=TW&ceid=TW:zh-Hant` },
    { id: "yahoo", label: "Yahoo 奇摩股市新聞", url: `https://tw.stock.yahoo.com/quote/${y}/news` },
    { id: "cnyes", label: "鉅亨網", url: `https://www.cnyes.com/twstock/${code}` },
    { id: "mops", label: "公開資訊觀測站（重大訊息）", url: `https://mops.twse.com.tw/mops/#/web/t05st01` },
    { id: "goodinfo", label: "Goodinfo 個股公告", url: `https://goodinfo.tw/tw/StockAnnounceList.asp?STOCK_ID=${code}` },
  ];
}

const cache = new Map<string, { at: number; views: NewsView[]; failed: boolean }>();

export function StockNewsPanel({ code, name, market }: { code: string; name: string; market: string }) {
  const [st, setSt] = useState<{ views: NewsView[]; failed: boolean } | null>(() => { const c = cache.get(code); return c && Date.now() - c.at < 5 * 60_000 ? c : null; });
  useEffect(() => {
    const c = cache.get(code);
    if (c && Date.now() - c.at < 5 * 60_000) { setSt(c); return; }
    let dead = false;
    setSt(null);
    void searchNews(name, code).then((r) => {
      const views = rankSearch(r.items, [name, code], { stock: { code, name }, stocks: Object.entries(getState().prices).map(([c, p]) => ({ code: c, name: p.name })) }).slice(0, 10);
      const failed = r.status.every((x) => !!x.error);
      if (!failed) cache.set(code, { at: Date.now(), views, failed });
      if (!dead) setSt({ views, failed });
    }).catch(() => { if (!dead) setSt({ views: [], failed: true }); });
    return () => { dead = true; };
  }, [code, name]);
  const now = Date.now();
  return <div data-testid="stock-news">
    <div style={{ marginBottom: "8px" }} data-testid="stock-news-themes"><b>{name}</b> <span class="muted num">{code}</span> <ThemeTags code={code} /><StockHeat code={code} /></div>
    {st === null ? <div class="empty" data-testid="stock-news-loading">查詢「{name}」的最新消息中…</div>
      : st.views.length === 0 ? <div class="empty" data-testid="stock-news-empty">{st.failed ? "新聞來源暫時連不上，可以用下面的按鈕直接去網站查" : "最近 7 天沒查到這檔的新聞，可以用下面的按鈕去網站查"}</div>
      : <div class="news-list" data-testid="stock-news-list">
        {st.views.map((n) => (
          <a class="news-item" href={n.url} target="_blank" rel="noreferrer" data-testid="stock-news-item" data-at={n.at}>
            <div class="news-title">{n.title}</div>
            <div class="muted news-meta"><span>{agoText(n.at, now)}</span>・{n.source}</div>
          </a>
        ))}
      </div>}
    <div class="muted" style={{ fontSize: "12px", margin: "10px 0 4px" }}>在網站上查「{name} {code}」：</div>
    <div class="stack" style={{ gap: "6px" }} data-testid="stock-news-links">
      {stockNewsLinks(code, name, market).map((l) => <a class="btn secondary block" href={l.url} target="_blank" rel="noreferrer" data-testid={`news-link-${l.id}`}>{l.label}</a>)}
    </div>
    <div class="muted" style={{ fontSize: "11.5px", lineHeight: 1.6, marginTop: "6px" }}>已濾掉論壇與社群貼文（股市爆料同學會、PTT、Dcard、Facebook 等），以及同名但無關的新聞。新聞與題材只供參考，不影響分數與評等。</div>
  </div>;
}
