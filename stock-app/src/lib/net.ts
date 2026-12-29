// 網路請求：手機上走原生 HTTP（證交所等網站沒有開放跨網域），並依網站限制請求速度。
import { Capacitor, CapacitorHttp } from "@capacitor/core";

export type Fetcher = (url: string) => Promise<any>;

export class HttpError extends Error {
  constructor(public status: number, public url: string, message: string) { super(message); }
}

// 證交所規定 5 秒內超過 3 次會暫時封鎖 IP（被封鎖時請求會一直沒回應）。間隔 3 秒，5 秒內最多 2 次；
// 重試也要照間隔（以前重試不等間隔，連假後往回找交易日時連打好幾次，會被封鎖卡在「三大法人」0%）
const GAP_MS: Record<string, number> = {
  "www.twse.com.tw": 3000,
  "openapi.twse.com.tw": 800,
  "mis.twse.com.tw": 1000,
  "mis.taifex.com.tw": 1000,
  "www.tpex.org.tw": 1000,
  "www.moneydj.com": 400,
  "api.nasdaq.com": 250,
  "quote.cnbc.com": 0,
  "www.okx.com": 150,
};
const lastAt = new Map<string, Promise<void>>();
// 12/18：Nasdaq 被擋時連線會一直等到逾時；有備用來源（Yahoo）的網站不要等太久、少重試，快點換備用
const FAST_FAIL: Record<string, { connect: number; read: number; attempts: number; budget?: number }> = {
  "api.nasdaq.com": { connect: 8000, read: 15000, attempts: 2 },
  // 12/29：即時價只等 15 秒；超過 7 秒就不再重試，免得畫面早就放棄了、背後的請求還一直疊上去
  "mis.twse.com.tw": { connect: 6000, read: 10000, attempts: 3, budget: 7000 },
};

function throttle(host: string): Promise<void> {
  const gap = GAP_MS[host] ?? 300;
  const prev = lastAt.get(host) ?? Promise.resolve();
  const next = prev.then(() => new Promise<void>((r) => setTimeout(r, gap)));
  lastAt.set(host, next);
  return prev;
}

const UA = "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0 Mobile Safari/537.36";

/** 開發時（瀏覽器）走 Vite 的代理，網址改成 /proxy/<host>/... */
function devUrl(url: string) {
  const u = new URL(url);
  return `/proxy/${u.host}${u.pathname}${u.search}`;
}

/** 每次請求最多等這麼久；網站沒回應時不要一直卡住，交給下面的重試或顯示錯誤 */
const ATTEMPT_MS = 90_000; // 公司產業別等大檔案在慢的網路要 40 秒以上，不能設太短
function withTimeout<T>(p: Promise<T>, url: string): Promise<T> {
  let t: ReturnType<typeof setTimeout>;
  return Promise.race([p, new Promise<T>((_, rej) => { t = setTimeout(() => rej(new Error(`連線逾時（${new URL(url).host} 沒有回應）`)), ATTEMPT_MS); })])
    .finally(() => clearTimeout(t));
}

export const fetchJson: Fetcher = async (url) => {
  const host = new URL(url).host;
  const headers: Record<string, string> = { Accept: "application/json, text/plain, */*", "User-Agent": UA };
  if (host === "production.dataviz.cnn.io") { headers.Referer = "https://edition.cnn.com/"; headers.Origin = "https://edition.cnn.com"; } // CNN 不像瀏覽器的請求會回 418
  const t0 = Date.now(), budget = FAST_FAIL[host]?.budget ?? Infinity;
  for (let attempt = 0; ; attempt++) {
    await throttle(host);
    try {
      if (Capacitor.isNativePlatform()) {
        const ff = FAST_FAIL[host];
        const r = await withTimeout(CapacitorHttp.get({ url, headers, responseType: "json", connectTimeout: ff?.connect ?? 20000, readTimeout: ff?.read ?? 60000 }), url);
        if (r.status >= 400) throw new HttpError(r.status, url, `HTTP ${r.status}`);
        return typeof r.data === "string" ? JSON.parse(r.data) : r.data;
      }
      const r = await withTimeout(fetch(devUrl(url), { headers: { Accept: headers.Accept } }), url);
      if (!r.ok) throw new HttpError(r.status, url, `HTTP ${r.status}`);
      return await r.json();
    } catch (e) {
      const retryable = !(e instanceof HttpError) || e.status === 429 || e.status >= 500;
      if (attempt >= (FAST_FAIL[host]?.attempts ?? 3) - 1 || !retryable || Date.now() - t0 > budget) throw e;
      await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
    }
  }
};

/** 期交所 MIS 這類要用 POST（JSON）才拿得到的即時報價 */
export async function postJson(url: string, body: unknown): Promise<any> {
  const host = new URL(url).host;
  await throttle(host);
  const headers = { Accept: "application/json, text/plain, */*", "Content-Type": "application/json;charset=UTF-8", "User-Agent": UA, Origin: `https://${host}`, Referer: `https://${host}/futures/` };
  for (let attempt = 0; ; attempt++) {
    try {
      if (Capacitor.isNativePlatform()) {
        const r = await withTimeout(CapacitorHttp.post({ url, headers, data: body, responseType: "json", connectTimeout: 20000, readTimeout: 60000 }), url);
        if (r.status >= 400) throw new HttpError(r.status, url, `HTTP ${r.status}`);
        return typeof r.data === "string" ? JSON.parse(r.data) : r.data;
      }
      const r = await withTimeout(fetch(devUrl(url), { method: "POST", headers: { Accept: headers.Accept, "Content-Type": headers["Content-Type"] }, body: JSON.stringify(body) }), url);
      if (!r.ok) throw new HttpError(r.status, url, `HTTP ${r.status}`);
      return await r.json();
    } catch (e) {
      const retryable = !(e instanceof HttpError) || e.status === 429 || e.status >= 500;
      if (attempt >= 1 || !retryable) throw e;
      await new Promise((r) => setTimeout(r, 1500));
    }
  }
}

/** 抓網頁原文（例如 MoneyDJ 主動式 ETF 持股頁）；ua 可指定電腦版瀏覽器，有些網站手機版內容較少 */
export type TextFetcher = (url: string, ua?: string) => Promise<string>;
export const fetchText: TextFetcher = async (url, ua = UA) => {
  const host = new URL(url).host;
  for (let attempt = 0; ; attempt++) {
    await throttle(host);
    try {
      if (Capacitor.isNativePlatform()) {
        const r = await withTimeout(CapacitorHttp.get({ url, headers: { "User-Agent": ua, "Accept-Language": "zh-TW,zh;q=0.9" }, responseType: "text", connectTimeout: 20000, readTimeout: 60000 }), url);
        if (r.status >= 400) throw new HttpError(r.status, url, `HTTP ${r.status}`);
        return typeof r.data === "string" ? r.data : String(r.data ?? "");
      }
      const r = await withTimeout(fetch(devUrl(url)), url);
      if (!r.ok) throw new HttpError(r.status, url, `HTTP ${r.status}`);
      return await r.text();
    } catch (e) {
      const retryable = !(e instanceof HttpError) || e.status === 429 || e.status >= 500;
      if (attempt >= 1 || !retryable) throw e;
      await new Promise((r) => setTimeout(r, 1500));
    }
  }
};
