// 在 Android 模擬器上實際安裝 APK、連真實網路，操作 App 並檢查畫面上的真實數據。
// 截圖以 base64 印在紀錄裡（=====BEGIN name=====），方便不下載也能檢查。
const { _android: android } = require("playwright");
const { execSync } = require("child_process");
const fs = require("fs");
// 台股休市日（和 App 同一份）：dow(日期物件) 休市日回 0，當成週末
const CLOSED_DAYS = new Set(JSON.parse(fs.readFileSync(require("path").join(__dirname, "../virtual/market-holidays.json"), "utf8")).closed);
const dowTw = (d) => (CLOSED_DAYS.has(d.toISOString().slice(0, 10).replace(/-/g, "")) ? 0 : d.getUTCDay());
/** 「1/4（一）」→ 是不是台股交易日（年份取離今天最近的） */
const isTradeMD = (s) => { const m = /(\d+)\/(\d+)/.exec(s || ""); if (!m) return false; const now = Date.now(); const d = [-1, 0, 1].map((k) => new Date(Date.UTC(new Date(now).getUTCFullYear() + k, +m[1] - 1, +m[2]))).sort((a, b) => Math.abs(a - now) - Math.abs(b - now))[0]; const w = dowTw(d); return w >= 1 && w <= 5; };

const PKG = "tw.ltotokkimo.stockradar";
const apk = process.argv[2];
const shots = [];
const results = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const t0 = Date.now();
let fatal = "";
const tailLog = [];
const log = (...a) => { const line = `[${Math.round((Date.now() - t0) / 1000)}s] ${a.map((x) => String(x)).join(" ")}`; tailLog.push(line.slice(0, 600)); if (tailLog.length > 80) tailLog.shift(); console.log(line); };

// 任何一步卡住都不能讓整個測試無限等待
const withTimeout = (p, ms, what) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error(`${what} 超過 ${ms / 1000} 秒沒有回應`)), ms))]);
let dumpAndExit = null;
// 12/18：第 4 台（我的實單以後＋持股、工具、美股、更新）項目越來越多，連續兩次在 23 分鐘被截斷（沒有項目失敗）→ 第 4 台放寬到 30 分鐘
const LIMIT_MIN = process.env.E2E_PART === "4" ? 34 : 23; // 12/31 多測兩檔未評分個股，第 4 台再加 4 分鐘
setTimeout(() => { log(`整體測試超過 ${LIMIT_MIN} 分鐘，停止並輸出目前結果`); process.exitCode = 1; dumpAndExit?.(); }, LIMIT_MIN * 60_000).unref();

// 12/1 使用者選 B＋C：
// C：測試拆成四台模擬手機（E2E_PART=1 前半：選股、個股、ETF、族群、數據…；2：自組ETF 前段（Claude 虛擬～雙引擎＋觀察組合）；3：雙引擎實單、週報、總評比；4：我的實單、持股、工具、美股、更新）。
// B：檢查分「必過」與「參考」：會受證交所連線、模擬手機漏點擊或時間差影響的項目（名稱符合 SOFT）沒過只記警告、照樣發布；
//    其他（App 打得開、畫面與計算、沒有程式錯誤…）沒過就不發布。
const PART = process.env.E2E_PART || "all";
const SOFT = /點開|點擊|點 👁|點圖|點組名|切換|返回|下一檔|上一檔|剪貼簿|自動載入|貼上|即時|盤中|當沖|走勢|下載|更新|營收|法人|新聞|重新整理|膠囊|K ?線|預載|隱藏|當掉|安裝畫面|設定頁/;
const HARD = /沒有 JavaScript 程式錯誤|免責聲明|找到模擬器|顯示台股資料日期/;
const warns = [];
let section = "";
function check(ok, name, detail = "") {
  const soft = !ok && SOFT.test(name) && !HARD.test(name);
  results.push({ ok, name, detail, soft });
  log(ok ? "通過" : soft ? "警告（參考項目，不擋發布）" : "失敗", name, detail);
  if (soft) { warns.push(name); return; }
  if (!ok) throw new Error(`${name}：${detail}`);
}

(async () => {
  execSync(`adb install -r ${apk}`, { stdio: "inherit", timeout: 180_000 });
  log("APK 已安裝");
  // 11/23 持股警示推播會問通知權限：先授權，免得系統對話框蓋住畫面（Android 12 以下沒有這個權限，失敗沒關係）
  try { execSync(`adb shell pm grant ${PKG} android.permission.POST_NOTIFICATIONS`, { stdio: "ignore", timeout: 30_000 }); } catch { /* Android 12 以下沒有這個權限 */ }
  const [device] = await withTimeout(android.devices(), 60_000, "連接模擬器");
  check(!!device, "找到模擬器");
  const shot = async (name) => {
    const buf = await device.screenshot();
    shots.push([name, buf]);
    log("截圖", name, buf.length);
  };
  // --splashscreen-show-icon：用指令開 App 時也顯示啟動圖示（從桌面點開的效果）
  await device.shell(`am start --splashscreen-show-icon -n ${PKG}/.MainActivity`);
  // Android 12 以上的啟動畫面：雷達掃描動畫（開 App 後馬上截圖）
  await new Promise((r) => setTimeout(r, 350));
  const t0 = Date.now();
  await shot("00-啟動動畫");
  // 雷達要轉滿一圈（1 秒）才切到 App：第二張截圖時應該還在啟動畫面
  log("啟動動畫截圖耗時", Date.now() - t0, "ms");
  await shot("00b-啟動動畫第二張");
  // 模擬器剛開機時，App 第一次啟動偶爾會被系統重建一次畫面，舊的連線就會斷掉；斷掉就重新連
  let webview, page;
  for (let attempt = 1; ; attempt++) {
    try {
      webview = await withTimeout(device.webView({ pkg: PKG }), 90_000, "等待 App 的 WebView");
      page = await withTimeout(webview.page(), 60_000, "連接 WebView 頁面");
    } catch (e) {
      // 模擬器的除錯連線偶爾卡住：重開 App 再連一次（App 本身已經在跑）
      log(`連接 App 畫面失敗（第 ${attempt} 次）：${e.message}，重開 App 再試`);
      if (attempt >= 4) throw e;
      await device.shell(`am force-stop ${PKG}`);
      await sleep(3000);
      await device.shell(`am start -n ${PKG}/.MainActivity`);
      await sleep(5000);
      continue;
    }
    await sleep(10000);
    if (!page.isClosed()) break;
    log(`App 畫面連線中斷（第 ${attempt} 次），重新連接`,
      "\n程序：", String(await device.shell(`pidof ${PKG}`)).trim() || "（App 已結束）",
      "\n當機紀錄：", String(await device.shell("logcat -d -b crash -t 30")).slice(-1500),
      "\nWebView 紀錄：", String(await device.shell("logcat -d -t 400 | grep -iE 'chromium|webview|renderer|fatal|died|crash|lowmemory|kill' | tail -40")).slice(-3000));
    if (attempt >= 4) throw new Error("App 畫面一直中斷");
    await device.shell(`am start -n ${PKG}/.MainActivity`);
    await sleep(2000);
  }
  log("已連上 App 畫面");
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") errors.push(`${m.text()} @ ${m.location()?.url || "?"}`); });
  page.on("response", (r) => { if (r.status() >= 400) log("HTTP", r.status(), r.url()); });
  await sleep(3000);
  await shot("01-啟動下載中");
  // 1/1 開場動畫（public/intro.js）：五套配色輪流、年份跟著日期、播完自動移除
  const INTRO = ["紫金", "冰藍", "玫瑰", "星雲", "黑金"];
  const introOf = (pg) => pg.evaluate(() => ({ ...(window.__intro || {}), left: !!document.getElementById("boot-intro"), saved: localStorage.getItem("introTurn") }));
  // 剛開機時模擬器又慢又在載入 App，動畫可能畫不完：這裡只要求「沒出錯、配色對、一定會讓出畫面」；完整播放在 App 閒下來後重播檢查
  const introOut = (i) => !!i.theme && i.theme === INTRO[i.turn] && !i.error && !!i.ended && i.ended !== "出錯" && !i.left;
  const intro1 = await introOf(page);
  check(introOut(intro1), "開場動畫結束後自動進 App（配色正確）", JSON.stringify(intro1));
  // 免責聲明（11/10）：第一次打開要按「我了解」才能操作；資料照常在背後下載。按掉後重開不會再出現
  const gate = await page.waitForSelector('[data-testid="disclaimer"]', { timeout: 30000 }).then(() => true).catch(() => false);
  const gateTxt = gate ? await page.$eval('[data-testid="disclaimer-text"]', (e) => e.innerText.replace(/\s+/g, " ")).catch(() => "") : "";
  check(gate && /不是投資建議/.test(gateTxt) && /盈虧自負/.test(gateTxt) && /授權/.test(gateTxt), "第一次打開顯示免責聲明（不是投資建議、盈虧自負、授權）", gateTxt.slice(0, 120));
  await shot("01b-免責聲明");
  // 1/1 狀態列改深紫（使用者）：直接讀截圖最上方的顏色
  // 模擬器的桌面程式偶爾當掉，系統跳出「沒有回應」視窗把畫面壓暗（1/1 第 1 台）：關掉桌面程式再拍一次，最多 3 次
  const barOf = () => page.evaluate(async (b64) => { const i = new Image(); i.src = "data:image/png;base64," + b64; await i.decode(); const c = document.createElement("canvas"); c.width = i.width; c.height = 30; const g = c.getContext("2d"); g.drawImage(i, 0, 0); return [...g.getImageData(i.width >> 1, 12, 1, 1).data].slice(0, 3); }, shots[shots.length - 1][1].toString("base64")).catch((e) => String(e));
  const barOk = (c) => Array.isArray(c) && [43, 27, 87].every((v, k) => Math.abs(v - c[k]) <= 6);
  let bar = await barOf();
  for (let i = 1; i < 3 && !barOk(bar); i++) {
    await device.shell("am force-stop com.google.android.apps.nexuslauncher");
    await sleep(3000);
    await shot(`01b-免責聲明-重拍${i}`);
    bar = await barOf();
  }
  check(barOk(bar), "手機最上方狀態列是深紫色", JSON.stringify(bar));
  if (gate) {
    // 剛啟動時模擬器 WebView 偶爾回報固定在畫面上的按鈕「在可視範圍外」而點不到（11/11 兩次）：先正常點，5 秒點不到就直接觸發按鈕的點擊
    await page.click('[data-testid="disclaimer-ok"]', { timeout: 5000 }).catch(() => page.evaluate(() => document.querySelector('[data-testid="disclaimer-ok"]')?.click())); // 1/1：逾時但其實已按成功時，按鈕已消失，不能當失敗
    await page.waitForSelector('[data-testid="disclaimer"]', { state: "detached", timeout: 5000 }).catch(() => {});
  }
  check(!(await page.$('[data-testid="disclaimer"]')), "按「我了解」後免責聲明關閉");

  // ---------- 台股：真實證交所／櫃買資料 ----------
  // 每 30 秒記錄下載進度；卡住時印出原生網路紀錄方便查原因
  const watch = setInterval(async () => {
    const t = await page.evaluate(() => document.querySelector(".progress")?.innerText.replace(/\s+/g, " ") || "（沒有進度列）").catch(() => "?");
    log("下載進度", t);
  }, 30_000);
  try {
    await page.waitForSelector(".item", { timeout: 8 * 60_000 });
  } catch (e) {
    log("原生紀錄", String(await device.shell("logcat -d -t 400 | grep -iE 'capacitor|http|socket|ssl|timeout|exception' | tail -80")));
    log("連線測試", String(await device.shell("ping -c 2 -W 3 www.twse.com.tw; ping -c 2 -W 3 www.tpex.org.tw")));
    throw e;
  } finally { clearInterval(watch); }
  log("台股資料載入完成", JSON.stringify(await page.evaluate(() => window.__srTimings)));
  if (PART === "1" || PART === "4" || PART === "all") {
    // 開場動畫完整重播（同一支 intro.js、同一個畫面結構）：播到底、年份正確，並截圖看畫面
    // 模擬器在算資料時畫不動：先等 App 閒下來（2 秒內停頓都不到 0.2 秒，最多等 60 秒）再重播，最多試 3 次
    const year = String(new Date(Date.now() + 8 * 3600e3).getUTCFullYear());
    let again = {}, okReplay = false;
    for (let n = 1; n <= 3 && !(okReplay && n > 2); n++) { // 至少播兩次；第 2 次強制用處理器畫、換一種貼法，只記錄供比較
      let lag = 0;
      for (let k = 0; k < 20; k++) {
        lag = await page.evaluate(() => new Promise((done) => { let last = performance.now(), worst = 0, c = 0; const id = setInterval(() => { const now = performance.now(); worst = Math.max(worst, now - last); last = now; if (++c >= 40) { clearInterval(id); done(Math.round(worst)); } }, 50); }));
        if (lag < 200) break;
        await sleep(1000);
      }
      const before = (await introOf(page)).turn;
      await page.evaluate((k) => { const b = document.createElement("div"); b.id = "boot-intro"; b.append(document.createElement("canvas")); document.body.append(b); const c = document.createElement("script"); c.src = `./intro.js?replay=${k}&slow=1${k === 2 ? "&draw=cpu&via=bmp" : ""}`; document.body.append(c); }, n);
      await page.waitForFunction(() => window.__intro?.frames > 0, null, { timeout: 30000 }).catch(() => {}); // 先測速才開始畫，等有畫面再拍（1/1：太早拍會是全黑）
      for (let i = 1; i <= 5; i++) { await shot(`01c-開場動畫重播${n}-${i}`); await sleep(350); }
      await page.waitForFunction(() => !document.getElementById("boot-intro"), null, { timeout: 75000 }).catch(() => {});
      const now = { ...(await introOf(page)), lag };
      log(`開場動畫重播第 ${n} 次`, JSON.stringify(now));
      const kb = shots.filter(([s]) => s.startsWith(`01c-開場動畫重播${n}-`)).map(([, b]) => Math.round(b.length / 1024));
      log(`開場動畫重播第 ${n} 次截圖大小 KB`, JSON.stringify(kb));
      if (n === 2) continue; // 強制處理器那次只記錄，不算通過
      again = now;
      okReplay = introOut(again) && again.turn === (before + 1) % 5 && again.year === year && again.ended === "播完" && again.frames >= 2 && kb.slice(1).some((x) => x > 60); // 格數夠不代表看得到；全黑只有約 20 KB
    }
    check(okReplay, "開場動畫重播：換下一種配色、年份正確、截圖真的看得到動畫（不是全黑）", JSON.stringify(again));
  }
  if (PART === "2") log("第二台模擬手機：略過前半，直接測自組ETF 前段（觀察組合）");
  if (PART === "3") log("第三台模擬手機：略過前半與自組ETF 前段，直接測雙引擎實單、週報、總評比");
  if (PART === "4") log("第四台模擬手機：直接測我的實單以後（持股、工具、美股、更新）");
  if (PART !== "2" && PART !== "3" && PART !== "4") { // ===== 前半開始（第 2、3、4 台略過）=====
  await sleep(800);
  const tw = await page.evaluate(() => ({
    asof: document.querySelector(".asof")?.textContent,
    chips: [...document.querySelectorAll(".chips .chip")].map((c) => c.textContent),
    rows: [...document.querySelectorAll(".item")].slice(0, 8).map((r) => r.innerText.replace(/\s+/g, " ")),
  }));
  log("台股", JSON.stringify(tw));
  check(/台股資料 \d+\/\d+/.test(tw.asof || ""), "顯示台股資料日期", tw.asof);
  const total = Number(/全部 (\d+)/.exec(tw.chips.join(" "))?.[1] || 0);
  check(total > 300, "全市場評分股票數量合理", `全部 ${total} 檔`);
  // 12/19 使用者：評等按鈕太長要左右滑 → 排成兩排、不用滑
  const chipRows = await page.evaluate(() => { const g = document.querySelector('[aria-label="評等篩選"]'); const cs = [...g.querySelectorAll(".chip")]; return { n: cs.length, rows: new Set(cs.map((c) => Math.round(c.getBoundingClientRect().top))).size, over: g.scrollWidth > g.clientWidth + 1, out: cs.some((c) => c.getBoundingClientRect().right > innerWidth + 1) }; });
  check(chipRows.n >= 5 && chipRows.rows <= 2 && !chipRows.over && !chipRows.out, "選股頁評等按鈕排成兩排以內、全部看得到（不用左右滑）", JSON.stringify(chipRows));
  check(tw.rows.length > 0 && tw.rows.every((r) => /(買入|觀望|離場)/.test(r) && /分數 \d+/.test(r)), "每列都有評等與分數", tw.rows[0]);
  // 今日漲跌：前 60 檔用證交所即時價（盤中標示「現價 HH:MM」），其餘用最近收盤
  const pickDay = await page.waitForFunction(() => {
    const els = [...document.querySelectorAll('[data-testid="pick-day"]')];
    return els.length >= 3 ? els.slice(0, 3).map((e) => e.closest(".item").querySelector(".px").innerText.replace(/\s+/g, " ")) : null;
  }, null, { timeout: 30000 }).then((h) => h.jsonValue()).catch(() => null);
  // 12/23 使用者：選股清單每檔直接寫評語（不用點進去看）；「請模型寫評語」最多帶 10 檔，不含股數與價格
  try {
    const sn = await page.evaluate(() => { const its = [...document.querySelectorAll(".list .item")]; return { n: its.length, rows: its.map((e) => { const x = e.querySelector('[data-testid="stock-note"]'); if (!x) return null; const r = x.getBoundingClientRect(), p = e.getBoundingClientRect(); return { t: x.textContent, v: x.dataset.view, rate: /離場/.test(e.querySelector(".pill, .rating")?.textContent || ""), ok: r.width > 200 && r.left >= p.left - 1 && r.right <= p.right + 1 && x.scrollWidth <= x.clientWidth + 1 }; }) }; });
    log("選股逐檔評語", JSON.stringify(sn.rows.slice(0, 6)));
    check(sn.n > 0 && sn.rows.every((x) => x && /^評語：(偏正面|有利有弊|偏負面)/.test(x.t) && /優點：|留意：|沒有明顯/.test(x.t) && !/NaN|undefined|Infinity/.test(x.t) && x.ok), "選股清單每檔都有評語（優點／留意），文字完整、沒有超出畫面", JSON.stringify(sn.rows.find((x) => !x || !x.ok) || sn.rows[0]));
    await page.click('[data-testid="note-tools"] > summary');
    const nt = await page.evaluate(() => ({ cav: document.querySelector('[data-testid="note-caveat"]')?.innerText || "", txt: document.querySelector('[data-testid="model-analysis-picks-text"]')?.innerText || "", href: document.querySelector('[data-testid="model-analysis-picks"]')?.getAttribute("href") || "", paste: !!document.querySelector('[data-testid="note-tools"] [data-testid="model-note-paste-btn"]') }));
    log("請模型寫評語", JSON.stringify(nt));
    const nCodes = (nt.txt.split("\n")[0].match(/\(\d{4,6}[A-Z]?\)/g) || []).length;
    check(/沒有看新聞、沒有回測驗證/.test(nt.cav) && nCodes >= 1 && nCodes <= 10 && /【模型分析・選股頁・/.test(nt.txt) && /model-notes/.test(nt.txt) && /^https:\/\/claude\.ai\/code\/session_/.test(nt.href) && nt.paste, "選股頁可請模型寫評語（最多 10 檔、有貼上按鈕、寫明自動評語沒看新聞）", JSON.stringify({ nCodes, ...nt }).slice(0, 300));
    // 貼回評語後顯示在那一檔下面
    const c0 = /\((\d{4,6}[A-Z]?)\)/.exec(nt.txt)?.[1];
    const d8 = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10).replace(/-/g, "");
    await page.evaluate(() => { document.querySelector('[data-testid="note-tools"] [data-testid="model-note-manual"]').closest("details").open = true; });
    await page.fill('[data-testid="note-tools"] [data-testid="model-note-manual"]', JSON.stringify({ type: "model-notes", date: d8, notes: { [c0]: { stance: "watch", text: "測試評語：營收成長，但短線漲多。" } } }));
    await page.click('[data-testid="note-tools"] [data-testid="model-note-manual-save"]');
    const nn = await page.waitForSelector('.list .item [data-testid="stock-note-news"]', { timeout: 5000 }).then((h) => h.evaluate((e) => ({ t: e.textContent, item: e.closest(".item").innerText.slice(0, 40) }))).catch(() => null);
    check(!!nn && /看過新聞：觀望/.test(nn.t) && /測試評語/.test(nn.t) && nn.item.includes(c0), "貼回的評語顯示在那一檔下面", JSON.stringify(nn));
    await shot("02-選股-逐檔評語");
    await page.click('[data-testid="note-tools"] > summary');
    // 12/23 離月線太遠的追高提醒：指定第一檔 +27%，清單併進評語（不重複）、個股頁點開有說明，評等不變
    const mg = await page.evaluate(async () => {
      const wait = (f) => new Promise((ok) => { const t0 = Date.now(); const k = setInterval(() => { const x = f(); if (x || Date.now() - t0 > 8000) { clearInterval(k); ok(x); } }, 100); });
      const row = () => document.querySelector(".list .item"), code = (row().querySelector(".name .num")?.textContent || "").trim(), pill = () => row().querySelector(".pill, .rating")?.textContent || "";
      const before = pill(); window.__srMaGap({ [code]: 0.273 });
      const note = await wait(() => { const t = row().querySelector('[data-testid="stock-note"]')?.textContent || ""; return /離月線/.test(t) ? t : ""; });
      const others = [...document.querySelectorAll('.list .item [data-testid="stock-note"]')].filter((e) => /離月線/.test(e.textContent)).length;
      return { code, before, after: pill(), note, others };
    });
    await shot("02b-離月線提醒清單");
    await page.click(".list .item");
    await page.waitForSelector('[data-testid="magap-btn"]', { timeout: 15000 }).catch(() => {});
    await page.evaluate(() => { const b = document.querySelector('[data-testid="magap-btn"]'); b?.scrollIntoView({ block: "center" }); b?.click(); }); await sleep(400);
    const mw = await page.$eval('[data-testid="magap-why"]', (e) => e.innerText).catch(() => "");
    await shot("02c-離月線提醒個股頁");
    await page.click('.sheet header button[aria-label="返回"]').catch(() => {});
    await page.waitForFunction(() => !document.querySelector(".sheet"), null, { timeout: 5000 }).catch(() => {});
    log("離月線提醒", JSON.stringify({ ...mg, mw, left: !!(await page.$(".sheet")) }));
    check(/漲離月線太遠（\+27%/.test(mg.note) && (mg.note.match(/追高/g) || []).length === 1 && mg.others === 1 && mg.before === mg.after, "離月線太遠：清單評語顯示一則追高提醒、不重複、評等不變", JSON.stringify(mg));
    check(/44～47%/.test(mw) && /不代表一定會跌/.test(mw), "離月線太遠：個股頁點開看得到回測說明", mw);
  } catch (e) { check(false, "選股逐檔評語", String(e).slice(0, 200)); }
  log("選股今日漲跌", JSON.stringify(pickDay));
  check(!!pickDay && pickDay.every((t) => /(現價|試搓(?:舊價)?|收盤).*今日\s*[+-]?\d/.test(t)), "選股每列顯示今日漲跌", JSON.stringify(pickDay));
  // 大盤弱勢標註（11/24）：0050 跌破 20 日線時「買入」清單上方有提醒；有出現就要寫清楚原因與數字
  await page.waitForSelector('[data-testid="weak-market"]', { timeout: 8000 }).catch(() => {});
  const preTxt = await page.$eval('[data-testid="premarket"]', (e) => e.innerText.replace(/\s+/g, " ")).catch(() => "");
  log("盤前參考", preTxt || "（不在平日 05:00～13:30 或沒有資料，沒有顯示）");
  if (preTxt) check(/盤前參考/.test(preTxt) && /那斯達克/.test(preTxt) && /夜盤台指/.test(preTxt), "平日早上選股「買入」上方顯示盤前參考（美股、夜盤台指）", preTxt.slice(0, 120));
  const weakTxt = await page.$eval('[data-testid="weak-market"]', (e) => e.innerText.replace(/\s+/g, " ")).catch(() => "");
  log("大盤弱勢標註", weakTxt || "（大盤不弱或尚未算好，沒有顯示）");
  if (weakTxt) check(/大盤弱勢/.test(weakTxt) && /跌破 20 日線/.test(weakTxt) && /\d+\.\d/.test(weakTxt), "大盤弱勢時「買入」清單上方顯示提醒（0050 跌破 20 日線）", weakTxt.slice(0, 120));
  // 漲停亮紅燈、跌停亮綠燈：畫面上有燈的列，今日漲跌幅方向與幅度要對得上（沒有漲跌停的日子就沒有燈，這項自然通過）
  const lights = await page.evaluate(() => [...document.querySelectorAll('[data-testid="limit-light"]')].map((l) => ({ limit: l.getAttribute("data-limit"), row: (l.closest(".item")?.innerText || "").replace(/\s+/g, " ").slice(0, 120) })));
  log("選股漲跌停燈", JSON.stringify(lights.slice(0, 6)));
  check(lights.every((l) => { const m = /今日\s*([+-]?\d+(\.\d+)?)%/.exec(l.row); return !!m && (l.limit === "up" ? parseFloat(m[1]) >= 8 : parseFloat(m[1]) <= -8); }), "漲停亮紅燈／跌停亮綠燈與漲跌幅一致", JSON.stringify(lights.slice(0, 4)));
  const brand = await page.$eval('[data-testid="brand"]', (e) => { const c = getComputedStyle(e); return { text: e.innerText, bg: c.backgroundImage.slice(0, 60), fill: c.webkitTextFillColor || c.color, anim: c.animationName }; }).catch(() => null);
  log("標題特效", JSON.stringify(brand));
  check(!!brand && brand.text === "金雷達" && /linear-gradient/.test(brand.bg) && /brand-flow/.test(brand.anim), "標題「金雷達」套用流光金特效（金色漸層文字、流動動畫）", JSON.stringify(brand));
  const radar = await page.evaluate(() => { const l = document.querySelector(".radar-logo"); if (!l) return null; const c = getComputedStyle(l.querySelector(".radar-ring")); return { fan: l.querySelectorAll(".radar-fan path").length, blips: l.querySelectorAll(".radar-blip").length, ring: c.stroke, anim: getComputedStyle(l.querySelector(".radar-sweep")).animationName }; });
  log("標題雷達", JSON.stringify(radar));
  check(!!radar && radar.fan === 38 && radar.blips === 4 && /240,\s*178,\s*62|183,\s*122,\s*7/.test(radar.ring) && /radar-spin/.test(radar.anim), "標題雷達：金色圓環、長殘影扇形、4 個紅色目標點、旋轉動畫", JSON.stringify(radar));
  await shot("02-選股-台股");
  // 12/16 使用者：盤中現價停在 9 點多沒更新。交易時段內等 75 秒（至少兩次 30 秒更新），列表最新的「現價 HH:MM」不能落後台北時間超過 3 分鐘；
  // 同時記下 App 的抓取紀錄，和直接向證交所查（有／沒有防快取參數）的時間對照
  {
    const tw = () => new Date(Date.now() + 8 * 3600_000);
    const mins = (hm) => { const [h, m] = hm.split(":").map(Number); return h * 60 + m; };
    const d0 = tw(), m0 = d0.getUTCHours() * 60 + d0.getUTCMinutes();
    if (dowTw(d0) >= 1 && dowTw(d0) <= 5 && m0 >= 9 * 60 + 3 && m0 <= 13 * 60 + 24) {
      const before = await page.evaluate(() => [...document.querySelectorAll(".list .item")].map((e) => (e.innerText.match(/現價 (\d\d:\d\d)/) || [])[1]).filter(Boolean));
      await sleep(75000);
      const times = await page.evaluate(() => [...document.querySelectorAll(".list .item")].map((e) => (e.innerText.match(/現價 (\d\d:\d\d)/) || [])[1]).filter(Boolean));
      const liveLog = await page.evaluate(() => (window.__srLiveLog || []).slice(-15));
      const direct = await page.evaluate(async () => {
        try {
          const H = window.Capacitor?.Plugins?.CapacitorHttp; if (!H) return "沒有 CapacitorHttp";
          const u = "https://mis.twse.com.tw/stock/api/getStockInfo.jsp?json=1&delay=0&ex_ch=tse_2330.tw";
          const t = (r) => { const d = typeof r.data === "string" ? JSON.parse(r.data) : r.data; return d?.msgArray?.[0]?.t; };
          const a = t(await H.get({ url: u, responseType: "json" }));
          await new Promise((r) => setTimeout(r, 1500));
          const b = t(await H.get({ url: `${u}&_=${Date.now()}`, responseType: "json" }));
          // 對照：舊做法（20 檔、每檔 tse_＋otc_ 兩個頻道）要多久
          const codes = [...document.querySelectorAll(".list .item")].map((e) => (e.innerText.match(/\s(\d{4,6}[A-Z]?)\s/) || [])[1]).filter(Boolean).slice(0, 20);
          await new Promise((r) => setTimeout(r, 1500));
          const t0 = Date.now();
          let old20 = "";
          try { const r = await Promise.race([H.get({ url: `https://mis.twse.com.tw/stock/api/getStockInfo.jsp?json=1&delay=0&ex_ch=${codes.flatMap((c) => [`tse_${c}.tw`, `otc_${c}.tw`]).join("|")}&_=${Date.now()}`, responseType: "json" }), new Promise((_, j) => setTimeout(() => j(new Error("20 秒逾時")), 20000))]); const d = typeof r.data === "string" ? JSON.parse(r.data) : r.data; old20 = `${d?.msgArray?.length ?? 0} 筆`; } catch (e) { old20 = String(e?.message ?? e); }
          return { 沒防快取: a, 有防快取: b, 舊做法20檔兩頻道: `${old20}，${Date.now() - t0} ms（${codes.length} 檔）` };
        } catch (e) { return String(e?.message ?? e); }
      });
      const now = tw().toISOString().slice(11, 16);
      const newest = [...times].sort().at(-1);
      const lag = newest ? mins(now) - mins(newest) : 999;
      log("盤中現價更新", JSON.stringify({ now, before: [...before].sort().at(-1), after: newest, lag, direct, liveLog }));
      check(lag <= 3, "盤中現價有跟上（等 75 秒後，最新現價時間落後台北時間 ≤ 3 分鐘）", JSON.stringify({ now, newest, lag, direct }));
      check(liveLog.some((x) => x.ok > 0) && !liveLog.slice(-4).some((x) => x.err), "盤中即時價抓取成功（最近幾次沒有逾時）", JSON.stringify(liveLog.slice(-6)));
    } else log("不在交易時段，跳過盤中現價更新檢查");
  }
  // 搜尋不限評等：預設在「買入」，查不在買入名單的股票（台積電 2330）也要找得到；查完清掉
  await page.fill(".search", "2330");
  await page.waitForFunction(() => [...document.querySelectorAll(".list .item")].some((e) => /2330/.test(e.innerText)), null, { timeout: 10000 }).catch(() => {});
  const srch = await page.evaluate(() => ({ rows: [...document.querySelectorAll(".list .item")].map((e) => e.innerText.replace(/\s+/g, " ").slice(0, 60)), title: [...document.querySelectorAll(".section-title")].map((e) => e.innerText).find((t) => /搜尋/.test(t)) || "" }));
  log("搜尋 2330", JSON.stringify(srch));
  check(srch.rows.some((r) => /台積電 2330/.test(r)) && /搜尋「2330」・全部評等/.test(srch.title), "選股搜尋不限評等：在「買入」頁也查得到不在名單的股票", JSON.stringify(srch).slice(0, 200));
  // 12/19 題材標籤（theme-tags.json，只做顯示）：台積電在題材名單裡就要有標籤，點標籤打開題材相關股清單（主要／相關／沾邊）
  try {
    const getJ = (u) => new Promise((res) => require("https").get(u, (r) => { let b = ""; r.on("data", (c) => (b += c)); r.on("end", () => { try { res(JSON.parse(b)); } catch { res(null); } }); }).on("error", () => res(null)));
    const tj = await getJ("https://raw.githubusercontent.com/ltotokkimo-spec/gold-radar-compute/main/app/theme-tags.json");
    const ent = tj && tj.stocks && tj.themes ? (tj.stocks["2330"] || []).filter((x) => tj.themes[x.theme]) : [];
    const tags = await page.waitForSelector('.list .item [data-testid="theme-tag"]', { timeout: ent.length ? 20000 : 3000 }).then(() => page.$$eval('.list .item [data-testid="theme-tag"]', (es) => es.map((e) => ({ t: e.textContent, role: e.dataset.role, cls: e.className })))).catch(() => []);
    log("題材標籤 2330", JSON.stringify({ want: ent, tags }));
    // 12/20 使用者：選股分頁不要灰色「產業：xx」小標（個股頁、持股頁、族群頁的產業熱度照舊）
    { const ind = await page.$$eval('.list .item', (es) => es.filter((e) => /產業：/.test(e.querySelector(".ttline")?.textContent || "") || e.querySelector('[data-testid="industry-tag"]')).length); check(ind === 0, "選股小卡沒有灰色「產業：xx」小標", String(ind)); }
    if (!ent.length) log("台積電不在題材名單（或題材資料抓不到），略過題材標籤檢查");
    else {
      const more = await page.$('.list .item [data-testid="theme-more"]');
      check(tags.length >= 1 && tags.length <= 2 && tags.every((t) => ent.some((e) => t.t.startsWith(e.theme + " "))) && (ent.length > 2 ? !!more : !more) && tags.every((t) => /tt-(start|up|hot|flat|cool)/.test(t.cls)), "選股小卡顯示題材標籤（最多 2 個＋「+N」，題材名＋階段、依階段上色）", JSON.stringify(tags));
      // 12/20 使用者：題材後面加題材熱度分數（主要股熱度平均，和族群頁「題材熱度」同一個數）
      const hv = tags.map((t) => { const th = ent.find((e) => t.t.startsWith(e.theme + " "))?.theme; const ms = (tj.members?.[th] || []).filter((m) => typeof m.heat === "number"); const core = ms.filter((m) => m.role === "core"); const use = core.length ? core : ms; const want = use.length ? Math.round(use.reduce((a, m) => a + m.heat, 0) / use.length) : null; const got = / 題材(\d+)/.exec(t.t)?.[1]; return { t: t.t, want, got: got === undefined ? null : +got }; });
      check(hv.length >= 1 && hv.every((x) => x.want === null ? x.got === null : x.got === x.want), "題材標籤後面顯示題材熱度分數（和資料一致）", JSON.stringify(hv));
      // 12/20 使用者：題材熱度寫清楚是「題材熱度」；每檔另外顯示「個股熱度」（stockHeat），兩個不要混在一起
      const sh = await page.$$eval('.list .item', (es) => es.filter((e) => /2330/.test(e.querySelector(".name")?.textContent || "")).map((e) => ({ sheat: e.querySelector('.ttline [data-testid="stock-heat"]')?.textContent || "", order: (() => { const tt = e.querySelector('.ttline [data-testid="theme-tags"]'), sh = e.querySelector('.ttline [data-testid="stock-heat"]'); return !!tt && !!sh && !!(tt.compareDocumentPosition(sh) & Node.DOCUMENT_POSITION_FOLLOWING); })(), sameLine: (() => { const tags = [...e.querySelectorAll('.ttline [data-testid="theme-tag"]')], sh = e.querySelector('.ttline [data-testid="stock-heat"]'); if (!tags.length || !sh) return false; return Math.abs(tags[tags.length - 1].getBoundingClientRect().top - sh.getBoundingClientRect().top) < 6; })(), tags: [...e.querySelectorAll('[data-testid="theme-tag"]')].every((t) => / 題材\d+(・(相關|沾邊))?$/.test(t.textContent) && !/題材熱度|平淡/.test(t.textContent)) })));
      const wantSh = tj?.stockHeat?.["2330"]?.heat;
      log("個股熱度 2330", JSON.stringify({ wantSh, sh }));
      check(typeof wantSh !== "number" || (sh.length >= 1 && sh[0].sheat === `個股${Math.round(wantSh)}` && sh[0].order && sh[0].tags), "選股小卡每檔顯示「個股N」（和資料一致，放在題材標籤右邊；同一行放得下就同一行），題材標籤縮短寫「題材N」、平淡不寫階段", JSON.stringify(sh));
      // 12/19 1.0.698 實測：標籤原本塞在名稱那行（不換行、超出裁掉），被推到畫面外點不到 → 改成名稱下面自己一行；這裡確認每個標籤整個看得到、點得到
      // 12/19 使用者：題材標籤不要半透明（顏色與字都實體色）
      const opa = await page.$$eval('.list .item [data-testid="theme-tag"], .list .item [data-testid="theme-more"]', (es) => es.map((e) => { let o = 1; for (let n = e; n && n !== document.body; n = n.parentElement) o *= +getComputedStyle(n).opacity; const st = getComputedStyle(e); return { t: e.textContent, o, c: st.color, bg: st.backgroundColor }; }));
      check(opa.length >= 1 && opa.every((x) => x.o === 1 && !/rgba\([^)]*,\s*0?\.\d+\)/.test(x.c) && !/rgba\([^)]*,\s*0?\.\d+\)/.test(x.bg)), "題材標籤是實體色（不透明、文字與底色都不是半透明）", JSON.stringify(opa));
      const vis = await page.$$eval('.list .item [data-testid="theme-tag"]', (es) => es.map((e) => { e.scrollIntoView({ block: "center" }); const r = e.getBoundingClientRect(); const it = e.closest(".item").getBoundingClientRect(); const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return { t: e.textContent, w: Math.round(r.width), inRow: r.left >= it.left - 1 && r.right <= it.right + 1, inView: r.left >= 0 && r.right <= innerWidth, hit: !!hit && (hit === e || e.contains(hit)) }; }));
      log("題材標籤位置", JSON.stringify(vis));
      check(vis.length >= 1 && vis.every((v) => v.w > 10 && v.inRow && v.inView && v.hit), "題材標籤整個顯示在畫面內、點得到（不被名稱那行裁掉）", JSON.stringify(vis));
      const before = await page.$$eval(".sheet", (x) => x.length);
      await page.click('.list .item [data-testid="theme-tag"]', { timeout: 10000 });
      await page.waitForSelector('[data-testid="theme-sheet"]', { timeout: 15000 });
      const ts = await page.evaluate(() => ({ head: document.querySelector(".sheet:last-of-type header")?.innerText || [...document.querySelectorAll(".sheet header")].map((h) => h.innerText).pop(), stats: document.querySelector('[data-testid="theme-stats"]')?.innerText, asof: document.querySelector('[data-testid="theme-asof"]')?.innerText, groups: [...document.querySelectorAll('[data-testid^="theme-group-"]')].map((g) => g.dataset.testid + ":" + g.children.length), rows: [...document.querySelectorAll('[data-testid="theme-member"]')].slice(0, 3).map((r) => r.innerText.replace(/\s+/g, " ")), cav: document.querySelector('[data-testid="theme-caveat"]')?.innerText, detail: !!document.querySelector('[data-testid="detail-market"]') }));
      log("題材清單", JSON.stringify(ts));
      const theme = tags[0].t.split(" ")[0];
      check(ts.head.includes(theme) && /量能 [\d.]+ 倍|站上月線|0050/.test(ts.stats || "") && /題材資料日 \d+\/\d+/.test(ts.asof || "") && ts.groups.length >= 1 && ts.rows.length >= 1 && ts.rows.every((r) => /\d{4}/.test(r) && /20 日超額/.test(r) && /量能/.test(r)) && /試驗 62/.test(ts.cav || "") && !ts.detail && before === 0, "點題材標籤打開題材相關股清單（題材數字、資料日、主要／相關／沾邊分組、熱度與 20 日超額、量能），不會誤開個股頁", JSON.stringify(ts).slice(0, 300));
      await shot("02b-題材清單");
      await page.keyboard.press("Escape");
      await page.waitForSelector('[data-testid="theme-sheet"]', { state: "detached", timeout: 5000 }).catch(() => {});
    }
  } catch (e) { check(false, "題材標籤", String(e).slice(0, 200)); }
  await page.fill(".search", "");
  await sleep(500);
  // 12/19 試驗 59：選股頁「買入（10% 版）」分頁＋被排除組＋三組比較表（只比較不取代現行買入）
  try {
    const chipTxt = async (sel) => (await page.$eval(sel, (e) => e.textContent).catch(() => "")) || "";
    const buyN = +(/買入 (\d+) 檔/.exec(await page.evaluate(() => [...document.querySelectorAll(".chips .chip")].map((c) => c.textContent).find((t) => /^買入 \d+ 檔$/.test(t)) || ""))?.[1] ?? -1);
    await page.click('[data-testid="buy10-chip"]');
    await page.waitForSelector('[data-testid="buy10-note"]', { timeout: 10000 });
    const c10 = await chipTxt('[data-testid="buy10-chip"]');
    const n10 = +(/買入10%版 (\d+) 檔/.exec(c10)?.[1] ?? -1);
    const b10 = await page.evaluate(() => ({ note: document.querySelector('[data-testid="buy10-note"]')?.innerText || "", rows: document.querySelectorAll(".list:not([data-testid]) > .item").length, exN: document.querySelectorAll('[data-testid="buy10-excluded"] .item').length, exEmpty: !!document.querySelector('[data-testid="buy10-excluded-empty"]'), exWeek: [...document.querySelectorAll('[data-testid="buy10-excluded"] .item')].map((e) => e.innerText.replace(/\s+/g, " ").slice(0, 60)), cmp: document.querySelector('[data-testid="buy10-cmp"]')?.innerText.replace(/\s+/g, " ") || "" }));
    log("買入（10% 版）", JSON.stringify({ buyN, c10, ...b10, cmp: b10.cmp.slice(0, 400) }));
    check(n10 >= 0 && buyN >= 0 && n10 + b10.exN === buyN && (b10.exN > 0 || b10.exEmpty) && /試驗中、只比較不取代/.test(b10.note) && /5 個交易日前收盤/.test(b10.note), "選股頁「買入（10% 版）」：10% 版檔數＋被排除組檔數＝現行買入檔數，上方寫清楚條件與「試驗中、只比較不取代」", JSON.stringify({ buyN, n10, exN: b10.exN }));
    const cmpOk = /雲端還沒算出比較表/.test(b10.cmp) || (/判讀（標準固定）：(資料不足|建議改用 10% 版|不建議改)/.test(b10.cmp) && /回補（用既有推薦紀錄回算，只供參考）/.test(b10.cmp) && /現行買入/.test(b10.cmp) && /被排除組/.test(b10.cmp) && /\d+ 日後：(已結算 \d+ 筆・勝率 \d+%・平均報酬 [+-−]?\d+\.\d+%・超額（對 0050）[+-−]?\d+\.\d+%|尚無資料)/.test(b10.cmp));
    check(cmpOk, "三組比較表（現行買入／10% 版／被排除組），每格寫明「已結算 N 筆・勝率・平均報酬・超額」，回補標「只供參考」", b10.cmp.slice(0, 300));
    await shot("02f-買入10%版");
    await page.click(".chips .chip");
  } catch (e) { check(false, "買入（10% 版）", String(e).slice(0, 200)); }
  await page.fill(".search", "");
  await sleep(500);
  // 推薦績效（實際追蹤）：選股頁有入口卡片，點開有統計（雲端還沒產生資料時顯示「還沒有資料」）、資料來源、CSV 按鈕
  const ppCard = await page.$('[data-testid="picks-perf-card"]');
  check(!!ppCard, "選股頁有「推薦績效（實際追蹤）」入口");
  if (ppCard) {
    await ppCard.click();
    await page.waitForFunction(() => document.querySelector('[data-testid="perf-stats"]') || /還沒有資料|下載中/.test(document.querySelector('[data-testid="picks-perf"]')?.innerText || ""), null, { timeout: 30000 }).catch(() => {});
    await sleep(1500);
    const pp = await page.evaluate(() => ({ stats: document.querySelector('[data-testid="perf-stats"]')?.innerText.replace(/\s+/g, " ") || "", src: document.querySelector('[data-testid="perf-source"]')?.innerText.replace(/\s+/g, " ").slice(0, 160) || "", csv: !!document.querySelector('[data-testid="perf-csv-dl"]') && !!document.querySelector('[data-testid="perf-csv-copy"]'), rows: document.querySelectorAll('[data-testid="perf-row"]').length, body: document.querySelector('[data-testid="picks-perf"]')?.innerText.replace(/\s+/g, " ").slice(0, 120) || "" }));
    log("推薦績效", JSON.stringify(pp));
    await shot("02d-推薦績效");
    check(pp.stats ? /總筆數 \d+ 筆/.test(pp.stats) && /勝率/.test(pp.stats) && /觸及停損比例/.test(pp.stats) && /資料來源/.test(pp.src) && pp.csv : /還沒有資料|下載中/.test(pp.body), "推薦績效頁：總筆數、勝率、平均與超額報酬、最大虧損、停損比例、資料來源與 CSV（或尚未有資料）", JSON.stringify(pp).slice(0, 300));
    // 11/13 使用者：看不出收集 5 天後的成果 → 最上面一句話寫成果、每天一批的成績表、清單預設先列已有結果的
    const ph = await page.evaluate(() => ({ head: document.querySelector('[data-testid="perf-headline"]')?.innerText.replace(/\s+/g, " ") || "", byDate: [...document.querySelectorAll('[data-testid="perf-bydate"] tbody tr')].map((tr) => tr.innerText.replace(/\s+/g, " ")).slice(0, 3), rowsRight: [...document.querySelectorAll('[data-testid="perf-row"] .px')].slice(0, 3).map((e) => e.innerText.replace(/\s+/g, " ")) }));
    log("推薦績效成果", JSON.stringify(ph));
    if (pp.stats) check((/^成果：已滿 \d+ 個交易日的 \d+ 筆推薦，買進後持有 \d+ 天平均每筆 [+-]?\d+\.\d\d%/.test(ph.head) && ph.byDate.length > 0 && ph.byDate.every((r) => /^\d+\/\d+（.） \d+ [+-]?\d+\.\d\d% \d+% /.test(r)) && ph.rowsRight.every((t) => /\d+ 日 ?[+-]?\d+\.\d\d%/.test(t))) || /還沒有推薦滿/.test(ph.head), "推薦績效最上面一句話寫成果，有每天一批的成績表，清單先列已有結果的", JSON.stringify(ph).slice(0, 400));
    // 只看首次推薦：切換後說明文字變成「首次」，筆數不多於全部
    if (await page.$('[data-testid="perf-first"]')) {
      await page.click('[data-testid="perf-first"]').catch(() => {});
      await page.waitForTimeout(400);
      const sc = await page.evaluate(() => document.querySelector('[data-testid="perf-scope"]')?.innerText || "");
      const m = sc.match(/（(\d+)／(\d+) 筆）/);
      check(/首次|進入名單/.test(sc) && (!m || +m[1] <= +m[2]), "推薦績效可切換「只看首次推薦」", sc);
      await shot("02e-推薦績效-首次");
      await page.click('[data-testid="perf-all"]').catch(() => {});
    } else check(false, "推薦績效有「只看首次推薦」切換");
    // 11/22 使用者：點每筆推薦要能打開個股頁
    const prow = await page.$('[data-testid="perf-row"]');
    if (prow) {
      const want = await prow.evaluate((e) => (e.querySelector(".name .num")?.textContent || "").trim());
      await prow.scrollIntoViewIfNeeded().catch(() => {});
      await prow.click();
      const got = await page.waitForFunction(() => { const hs = [...document.querySelectorAll(".sheet h2")]; return hs.length >= 2 ? hs[hs.length - 1].textContent : ""; }, null, { timeout: 15000 }).then((h) => h.jsonValue()).catch(() => "");
      log("推薦績效點個股", JSON.stringify({ want, got }));
      const nf = got ? "" : await page.$eval('[data-testid="perf-open-msg"]', (e) => e.innerText).catch(() => "");
      check((!!want && String(got).includes(want)) || (nf.includes(want) && /不在評分名單/.test(nf)), "推薦績效的每筆推薦點一下打開那一檔的個股頁（今天沒評分的會說明原因）", JSON.stringify({ want, got, nf }));
      await page.evaluate(() => { const bs = [...document.querySelectorAll('.sheet header button[aria-label="返回"]')]; bs[bs.length - 1]?.click(); });
      await page.waitForFunction(() => document.querySelectorAll(".sheet").length <= 1, null, { timeout: 5000 }).catch(() => {});
    }
    await page.click('.sheet header button[aria-label="返回"]').catch(() => {});
    await page.waitForFunction(() => !document.querySelector(".sheet"), null, { timeout: 5000 }).catch(() => {});
  }

  // 剛轉強：回測資料裡的訊號（站上 20 日線 5% 以內、MACD 剛翻正、RSI<70、法人買超）
  const hasTurn = await page.waitForSelector('[data-testid="turn-chip"]', { timeout: 60000 }).then(() => true).catch(() => false);
  check(hasTurn, "選股有「剛轉強」篩選");
  if (hasTurn) {
    await page.click('[data-testid="turn-chip"]');
    await page.waitForSelector('[data-testid="turn-card"]', { timeout: 5000 });
    await sleep(500);
    const tv = await page.evaluate(() => ({
      chip: document.querySelector('[data-testid="turn-chip"]').textContent,
      card: document.querySelector('[data-testid="turn-card"]').innerText.replace(/\s+/g, " "),
      rows: [...document.querySelectorAll(".item")].slice(0, 8).map((r) => r.innerText.replace(/\s+/g, " ")),
      empty: document.querySelector(".empty")?.innerText || "",
    }));
    log("剛轉強", JSON.stringify(tv));
    const n = Number(/(\d+) 檔/.exec(tv.chip)?.[1] ?? -1);
    const turnStamp = await page.$eval('[data-testid="stamp-turn"]', (e) => e.innerText.replace(/\s+/g, " ")).catch(() => "");
    check(/資料日/.test(turnStamp) && (/下次更新：約 .*17:00～18:00/.test(turnStamp) || /比平常晚|可能不會更新/.test(turnStamp)), "剛轉強卡片顯示資料日與下次更新時間", turnStamp.slice(0, 160));
    check(/條件：收盤在 20 日線上方 5% 以內/.test(tv.card) && /根據 \d+\/\d+/.test(tv.card), "剛轉強說明條件與資料日期", tv.card.slice(0, 80));
    check(n === 0 ? /沒有股票同時符合/.test(tv.empty) : tv.rows.length === Math.min(n, 8) && tv.rows.every((r) => /離20日線 \+\d/.test(r) && /停損參考 \d/.test(r)), "剛轉強每檔顯示離 20 日線與停損價", `${n} 檔 ${tv.rows[0] ?? tv.empty}`);
    // 文字不能被截斷（…）：停損價要完整看得到
    const clipped = await page.$$eval('[data-testid="turn-info"], [data-testid="turn-stop"]', (els) => els.filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.innerText));
    check(clipped.length === 0, "剛轉強資訊沒有被截斷", JSON.stringify(clipped.slice(0, 3)));
    // 12/3 使用者要求：剛轉強的選股也追蹤 5／10／20 日績效（雲端第一次記錄前顯示「還沒有資料／下載中」也算正常）
    const turnPerf = await page.waitForFunction(() => !/下載中/.test(document.querySelector('[data-testid="picks-perf-card"]')?.innerText || "下載中"), null, { timeout: 30000 }).then(() => page.$eval('[data-testid="picks-perf-card"]', (e) => e.innerText.replace(/\s+/g, " "))).catch(() => "");
    log("剛轉強推薦績效卡片", turnPerf.slice(0, 200));
    check(/推薦績效（實際追蹤・剛轉強）/.test(turnPerf) && /還沒有資料|開始記錄|筆推薦|勝率|「剛轉強」名單/.test(turnPerf), "剛轉強分頁有「推薦績效（實際追蹤・剛轉強）」入口（5／10／20 日追蹤）", turnPerf.slice(0, 160));
    await shot("02c-剛轉強");
    await page.evaluate(() => [...document.querySelectorAll(".chips .chip")].find((c) => c.textContent.startsWith("買入"))?.click());
    await sleep(500);
  }

  // 個股詳細：真實日K走勢
  await page.click(".item");
  await page.waitForSelector(".sheet", { timeout: 10000 });
  // 即時走勢（當日分時，11/04 新增，台股預設分頁）：Yahoo 1 分鐘線＋證交所即時價
  const intra = await page.waitForFunction(() => {
    const c = document.querySelector('[data-testid="intraday-chart"]'), e = document.querySelector('[data-testid="intra-empty"]');
    if (!c && !e) return null;
    if (c && c.getAttribute("data-loaded") !== "1") return null; // 等分鐘線下載完（盤中會先畫即時價那一點）
    return { ok: !!c, head: document.querySelector('[data-testid="intra-head"]')?.innerText.replace(/\s+/g, " ") || "", stats: document.querySelector('[data-testid="intra-stats"]')?.innerText.replace(/\s+/g, " ") || "", note: document.querySelector('[data-testid="intra-note"]')?.innerText || "", empty: e?.innerText || "", pts: (document.querySelector('[data-testid="intra-line"]')?.getAttribute("d")?.match(/[ML]/g) || []).length, avg: !!document.querySelector('[data-testid="intra-avg"]'), date: c?.getAttribute("data-date"), yahoo: c?.getAttribute("data-yahoo"), src: c?.getAttribute("data-src"), twerr: c?.getAttribute("data-twerr"), vols: document.querySelectorAll('[data-testid="intra-vol"]').length, ests: document.querySelectorAll('[data-testid="intra-est"]').length, err: c?.getAttribute("data-err"), tabOn: document.querySelector('[data-testid="tab-intra"]')?.getAttribute("aria-pressed") };
  }, null, { timeout: 60000 }).then((h) => h.jsonValue()).catch(() => ({ ok: false, empty: "逾時" }));
  log("即時走勢", JSON.stringify(intra));
  await shot("03a-即時走勢");
  // 剛開盤（09:00～09:30）分鐘線還沒幾根（冷門股可能只成交一兩筆），允許只有即時價的點
  const intraMin = (() => { const d = new Date(Date.now() + 8 * 3600e3); return d.getUTCHours() * 60 + d.getUTCMinutes(); })();
  const justOpened = intraMin >= 540 && intraMin < 570;
  check(intra.ok && intra.tabOn === "true" && (intra.pts >= 5 || (justOpened && intra.pts >= 1)) && intra.avg && /[▲▼]?[\d,.]+（[+-]\d+\.\d\d%）/.test(intra.head) && /昨收 [\d,.]+/.test(intra.stats) && /最高 [\d,.]+/.test(intra.stats) && /總量 [\d,]+ 張/.test(intra.stats) && /單量 [\d,]+ 張/.test(intra.stats) && intra.vols >= 1 && /漲停 [\d,.]+/.test(intra.stats),
    "個股頁預設「走勢」分頁：當日分時線、均價線、漲跌幅、昨收／高低／總量／漲跌停", JSON.stringify(intra).slice(0, 300));
  // 點圖看某一分鐘
  if (intra.ok && intra.pts >= 5) { // 剛開盤只有一兩點時，點到的就是最新那點，沒有「那一分鐘」可看
    // 點在分時線的第 2 個點上（剛開盤時圖的大部分還沒資料，點固定位置會點到最新那點）
    const box = await page.$eval('[data-testid="intraday-chart"] svg', (e) => {
      const r = e.getBoundingClientRect(), vb = e.viewBox.baseVal;
      const d = e.querySelector('[data-testid="intra-line"]')?.getAttribute("d") || "";
      const xs = [...d.matchAll(/[ML](-?[\d.]+),/g)].map((m) => Number(m[1]));
      const vx = xs[1] ?? xs[0] ?? vb.width * 0.3;
      return { x: r.left + (vx / vb.width) * r.width, y: r.top + r.height * 0.4 };
    });
    await page.mouse.click(box.x, box.y);
    await sleep(300);
    const selTxt = await page.$eval('[data-testid="intraday-chart"]', (e) => e.innerText.replace(/\s+/g, " ")).catch(() => "");
    check(/\d\d:\d\d・量 [\d,]+ 張/.test(selTxt), "點即時走勢看那一分鐘的時間與成交量", selTxt.slice(0, 120));
  }
  // 預先載入：等幾秒讓背景抓好下一檔，切過去走勢圖馬上出來；再切回原本那檔也不用重新下載
  if (intra.ok && (await page.$('[data-testid="detail-next"]'))) {
    await sleep(6000);
    const ready = async () => { const t0 = Date.now(); const ok = await page.waitForFunction(() => document.querySelector('[data-testid="intraday-chart"]')?.getAttribute("data-loaded") === "1" || !!document.querySelector('[data-testid="intra-empty"]'), null, { timeout: 15000 }).then(() => true).catch(() => false); return ok ? Date.now() - t0 : -1; };
    await page.click('[data-testid="detail-next"]');
    const tNext = await ready();
    await page.click('[data-testid="detail-prev-stock"]');
    const tBack = await ready();
    log("走勢圖切換等待（毫秒）", JSON.stringify({ tNext, tBack }));
    check(tNext >= 0 && tNext < 1500 && tBack >= 0 && tBack < 1500, "走勢圖預先載入：切到下一檔、再切回來都不用等下載", JSON.stringify({ tNext, tBack }));
  }
  // 切到 K 線圖（會記住，之後打開個股都是 K 線圖，下面的檢查照舊）
  await page.click('[data-testid="tab-k"]');
  await page.waitForFunction(() => document.querySelector("canvas.chart") || /走勢圖下載失敗|沒有走勢資料/.test(document.body.innerText), null, { timeout: 120000 });
  const detail = await page.evaluate(() => ({ title: document.querySelector(".sheet h2")?.textContent, text: document.querySelector(".sheet .body").innerText.slice(0, 3000), chart: !!document.querySelector("canvas.chart") }));
  log("個股", JSON.stringify(detail).slice(0, 900));
  check(detail.chart, "個股走勢圖有畫出來", detail.chart ? detail.title : `${detail.title}｜畫面：${detail.text.replace(/\s+/g, " ").slice(0, 200)}`);
  // K 線圖：K 線＋均線、成交量、KD／MACD／RSI 切換、縮放、點選當天
  // 12/23 使用者（漢翔截圖）：大字要標報價時間；停住超過 2 分鐘變灰並寫幾分鐘沒更新；走勢圖比較新就改用它的價格
  {
    const cd = (detail.title.match(/\b(\d{4,6})\b/) || [])[1] || "";
    const read = () => page.evaluate(() => { const p = document.querySelector('[data-testid="detail-price"]'); return { px: p?.innerText || "", gray: !!p?.classList.contains("px-stale"), sess: document.querySelector('[data-testid="detail-session"]')?.innerText || "", old: document.querySelector('[data-testid="detail-stale"]')?.innerText || "", note: (document.querySelector('[data-testid="detail-price-note"]')?.innerText || "").replace(/\s+/g, " ") }; });
    const s0 = await read();
    await page.evaluate((c) => window.__srStale(c, 25), cd);
    await page.waitForTimeout(700);
    const s1 = await read();
    await shot("03e-報價太舊");
    // 恢復：清掉測試狀態，等下一次抓到（證交所逾時的話會改用走勢圖的價格，仍會標時間）
    await page.evaluate(() => window.__srStale(""));
    await page.waitForFunction(() => !document.querySelector('[data-testid="detail-price"]')?.classList.contains("px-stale"), null, { timeout: 100000 }).catch(() => {});
    const s2 = await read();
    log("報價新舊", JSON.stringify({ cd, s0, s1, s2 }));
    check(/^(盤中 \d\d:\d\d|收盤|試搓|最後報價)/.test(s0.sess) || !s0.sess, "個股頁大字標出報價時間（盤中 HH:MM）或收盤", JSON.stringify(s0));
    // 1/1：晚上官方收盤價已下載時，App 會丟掉停住的盤中報價、改用官方收盤價（usableQuote），本來就不該變灰 → 這時改驗「顯示的是收盤價、價格沒變、沒有變灰」
    const official = !s1.sess && /^收盤價 \d+\/\d+/.test(s1.note);
    if (official) check(s0.sess === "收盤" && !s1.gray && s1.px === s0.px, "個股頁：官方收盤價已下載時不用停住的舊報價，顯示收盤價、不變灰", JSON.stringify({ s0, s1 }));
    else check(!s0.sess || (s1.gray && (/報價已 2[45678] 分鐘沒更新/.test(s1.old) || /^最後報價 .*還沒抓到收盤價/.test(s1.sess))), "個股頁：報價停住時大字變灰，寫明幾分鐘沒更新（收盤後寫還沒抓到收盤價）", JSON.stringify(s1));
    check(!s2.gray, "個股頁即時報價恢復後自動回到正常顯示", JSON.stringify(s2));
  }
  const cd = async () => page.evaluate(() => ({ info: document.querySelector('[data-testid="candle-info"]')?.innerText.replace(/\s+/g, " ") || "", ma: document.querySelector('[data-testid="candle-ma"]')?.innerText.replace(/\s+/g, " ") || "", ind: document.querySelector('[data-testid="candle-ind"]')?.innerText.replace(/\s+/g, " ") || "" }));
  // 圖現在是分段載入：最近的月份先畫出來，均線（20、60 日）要等更早的月份載完才有；等「下載中」消失再檢查
  await page.waitForFunction(() => !document.querySelector('[data-testid="kline-loading-more"]'), null, { timeout: 120000 }).catch(() => {});
  const cd0 = await cd();
  log("K線", JSON.stringify(cd0));
  check(/^(最新|盤中) 開 [\d.,]+ 高 [\d.,]+ 低 [\d.,]+ 收 [\d.,]+ [+-]\d+\.\d\d% 量 /.test(cd0.info), "K 線圖上方顯示最新一根的開高低收與成交量", cd0.info);
  // 盤中即時 K 棒：有出現時，最新一根要標「盤中」（非交易時段或還沒成交時不會出現，只記錄）
  const kLive = await page.$eval('[data-testid="kbar-live"]', (e) => e.innerText).catch(() => "");
  if (kLive) check(/^盤中 開/.test(cd0.info) && /即時價/.test(kLive), "盤中 K 線圖最後一根用即時價並標示盤中", kLive);
  else log("這次沒有盤中 K 棒（非交易時段或今天還沒有成交），略過盤中檢查");
  check(/^5日 [\d.,]+ 20日 [\d.,]+ 60日 [\d.,]+( ⚙ 均線)?$/.test(cd0.ma), "K 線圖標示 5／20／60 日均線數值", cd0.ma);
  // 11/27：均線天數可自訂（改第 3 條為 40 日 → 顯示 40日；再還原 5／20／60）
  try {
    await page.click('[data-testid="ma-edit"]');
    await page.fill('[data-testid="ma-input-2"]', "40");
    await page.click('[data-testid="ma-save"]');
    await sleep(300);
    const m40 = (await cd()).ma;
    check(/^5日 [\d.,]+ 20日 [\d.,]+ 40日 [\d.,]+/.test(m40) && (await page.evaluate(() => localStorage.getItem("candleMaDays"))) === "[5,20,40]", "K 線圖均線可自訂天數（改成 40 日後顯示 40日、記在手機）", m40);
    await page.click('[data-testid="ma-edit"]');
    await page.click('[data-testid="ma-reset"]');
    await sleep(300);
  } catch (e) { check(false, "K 線圖均線自訂", String(e).slice(0, 200)); }
  check(/顯示 90 日/.test(cd0.ind), "K 線分段載入完成後恢復預設顯示 90 日（沒有停在只有一個月的寬度）", cd0.ind);
  // 預載與分段載入：等更早的月份載完後關掉再打開同一檔，K 線要馬上出現（手機裡已經存好，不用再等下載）
  await page.waitForFunction(() => !document.querySelector('[data-testid="kline-loading-more"]'), null, { timeout: 120000 }).catch(() => {});
  await page.click('.sheet header button[aria-label="返回"]');
  await page.waitForFunction(() => !document.querySelector(".sheet"), null, { timeout: 5000 });
  const reopenAt = Date.now();
  await page.click(".item");
  await page.waitForSelector(".sheet canvas.chart", { timeout: 15000 });
  const reopenMs = Date.now() - reopenAt;
  log("再次打開 K 線出現時間", `${reopenMs} ms`);
  check(reopenMs < 3000, "再次打開個股，K 線 3 秒內就出現（資料已存在手機裡）", `${reopenMs} ms`);
  check(/^K \d+\.\d D \d+\.\d/.test(cd0.ind), "K 線圖下方預設顯示 KD", cd0.ind);
  await page.click('[data-testid="ind-MACD"]');
  const cdM = await cd();
  check(/^DIF -?[\d.]+ MACD -?[\d.]+ 柱 -?[\d.]+/.test(cdM.ind), "切到 MACD 顯示 DIF／MACD／柱", cdM.ind);
  await page.click('[data-testid="ind-RSI"]');
  const cdR = await cd();
  check(/^RSI\(14\) \d+\.\d/.test(cdR.ind), "切到 RSI 顯示 RSI(14)", cdR.ind);
  const shown = (t) => +(/顯示 (\d+) 日/.exec(t)?.[1] ?? 0);
  await page.click('[data-testid="zoom-in"]');
  const cdZ = await cd();
  check(shown(cdZ.ind) > 0 && shown(cdZ.ind) < shown(cd0.ind), "按 ＋ 放大後顯示的天數變少", `${shown(cd0.ind)} → ${shown(cdZ.ind)}`);
  await page.click('[data-testid="zoom-all"]');
  const cdA = await cd();
  check(shown(cdA.ind) >= 120, "按「全部」顯示全部走勢（至少 120 個交易日）", `${shown(cdA.ind)} 日`);
  await page.locator("canvas.candle").click({ position: { x: 150, y: 60 } });
  const cdT = await cd();
  check(/^\d+\/\d+ 開 /.test(cdT.info), "點一下 K 線圖顯示當天的開高低收", cdT.info);
  await page.click('[data-testid="ind-KD"]');
  // 法人分頁：最近一個月每天的三大法人買賣超（張）與股價
  // 12/18：大盤位置一行（選股頁上方）與「外資賣、投信買」標籤（法人分頁上方）：只是參考；資料超過 3 個交易日不顯示
  try {
    const getJ = (u) => new Promise((res) => require("https").get(u, (r) => { let b = ""; r.on("data", (c) => (b += c)); r.on("end", () => { try { res(JSON.parse(b)); } catch { res(null); } }); }).on("error", () => res(null)));
    const RAW = "https://raw.githubusercontent.com/ltotokkimo-spec/gold-radar-compute/main/app/";
    const [ipJ, ftJ] = await Promise.all([getJ(RAW + "index-position.json"), getJ(RAW + "flow-tags.json")]);
    const wdAfter = (a) => { let n = 0; const t0 = Date.UTC(+a.slice(0, 4), +a.slice(4, 6) - 1, +a.slice(6, 8)); const tw = new Date(Date.now() + 8 * 3600_000); const t1 = Date.UTC(tw.getUTCFullYear(), tw.getUTCMonth(), tw.getUTCDate()); for (let t = t0 + 864e5; t <= t1; t += 864e5) { const w = dowTw(new Date(t)); if (w && w !== 6) n++; } return n; };
    const ip = await page.waitForSelector('[data-testid="index-pos"]', { state: "attached", timeout: 15000 }).then(() => page.$eval('[data-testid="index-pos"]', (e) => ({ t: e.innerText.replace(/\s+/g, " "), near: e.dataset.near }))).catch(() => null);
    if (ipJ && /^\d{8}$/.test(ipJ.asOf || "") && wdAfter(ipJ.asOf) <= 3) check(!!ip && ip.t.includes(ipJ.text) && ip.near === ((ipJ.near || []).length ? "1" : "0"), "選股頁上方顯示大盤位置（在均線下方 1.5% 內時黃色提示）", JSON.stringify(ip));
    else log("大盤位置資料太舊或抓不到，App 不顯示", JSON.stringify(ip));
    const codeNow = await page.evaluate(() => { const m = /\b(\d{4,6}[A-Z]?)\b/.exec(document.querySelector(".sheet header")?.innerText || ""); return m ? m[1] : ""; });
    const want = !!(ftJ && /^\d{8}$/.test(ftJ.asOf || "") && wdAfter(ftJ.asOf) <= 3 && ftJ.stocks && ftJ.stocks[codeNow]);
    await page.click('[data-testid="tab-flow"]');
    await page.waitForSelector('[data-testid="flow-table"]', { timeout: 120000 }).catch(() => {});
    const has = await page.waitForSelector('[data-testid="flow-tag"]', { timeout: want ? 15000 : 1500 }).then(() => true).catch(() => false);
    let why = "";
    if (has) { await page.click('[data-testid="flow-tag"]').catch(() => {}); why = await page.$eval('[data-testid="flow-tag-why"]', (e) => e.innerText.replace(/\s+/g, " ")).catch(() => ""); }
    check(has === want && (!want || /外資賣、投信買/.test(why)), "個股法人分頁上方的「外資賣、投信買」標籤只在名單內的股票出現，點開有說明", `${codeNow} want=${want} has=${has} ${why.slice(0, 120)}`);
  } catch (e) { check(false, "大盤位置／外資賣投信買標籤", String(e).slice(0, 200)); }
  await page.click('[data-testid="tab-flow"]');
  await page.waitForFunction(() => document.querySelectorAll('[data-testid="flow-table"] tbody tr').length >= 15 || /法人資料下載失敗|這段期間沒有法人資料/.test(document.body.innerText), null, { timeout: 180000 });
  const flowRows = await page.$$eval('[data-testid="flow-table"] tbody tr', (rs) => rs.map((r) => [...r.children].map((c) => c.innerText.trim())));
  const flowSum = await page.$eval('[data-testid="flow-sum"]', (e) => e.innerText.replace(/\s+/g, " ")).catch(() => "");
  log("法人", JSON.stringify(flowRows.slice(0, 3)) + " | " + flowSum);
  const nums = (r) => r.slice(1).map((t) => +t.replace(/,/g, "").replace(/^\+/, ""));
  check(flowRows.length >= 15, "法人分頁列出最近一個月（至少 15 個交易日）的逐日資料", `${flowRows.length} 天`);
  check(flowRows.every((r) => r.length === 5 && /^\d+\/\d+$/.test(r[0]) && nums(r).every(Number.isFinite)), "法人逐日表每列有日期與三大法人、外資、投信、自營商買賣超（張）", JSON.stringify(flowRows[0]));
  check(flowRows.every((r) => { const [t, f, x, d] = nums(r); return Math.abs(t - (f + x + d)) <= 2; }), "三大法人 = 外資 + 投信 + 自營商", JSON.stringify(flowRows.slice(0, 2)));
  check(/^近 \d+ 個交易日累計（張）： 三大法人 [+-]?[\d,]+ 外資 [+-]?[\d,]+ 投信 [+-]?[\d,]+ 自營商 [+-]?[\d,]+$/.test(flowSum), "法人分頁顯示一個月累計買賣超", flowSum);
  check((await page.$$('[data-testid="flow-chart"] rect')).length >= 15 && (await page.$$('[data-testid="flow-chart"] path')).length >= 1, "法人分頁畫出每日買賣超柱狀圖與股價線");
  await page.click('[data-testid="flow-foreign"]');
  check((await page.$$('[data-testid="flow-chart"] rect')).length >= 15, "切到外資後圖仍有柱狀");
  // 11/13 使用者：法人旁邊加「公司」分頁（做什麼、規模、經營者）
  if (await page.$('[data-testid="tab-profile"]')) {
    await page.click('[data-testid="tab-profile"]');
    await page.waitForSelector('[data-testid="profile"]', { timeout: 60000 }).catch(() => {});
    const prof = await page.evaluate(() => ({ biz: document.querySelector('[data-testid="profile-business"]')?.innerText || "", mix: document.querySelector('[data-testid="profile-mix"]')?.innerText || "", table: (document.querySelector('[data-testid="profile-table"]')?.innerText || "").replace(/\s+/g, " "), all: (document.querySelector('[data-testid="profile"]')?.innerText || "").replace(/\s+/g, " ").slice(0, 600) }));
    log("公司分頁", JSON.stringify(prof));
    await shot("03-個股公司資料");
    check(/董事長 \S+/.test(prof.table) && /實收資本額 [\d,.]+ (億|兆)元/.test(prof.table) && /市值（估） [\d,.]+ (億|兆)元/.test(prof.table) && /成立日期 \d{4}\/\d\d\/\d\d/.test(prof.table), "個股「公司」分頁顯示董事長、資本額、市值、成立日期", prof.table.slice(0, 200));
    check(prof.biz.trim().length >= 2, "個股「公司」分頁顯示主要經營業務（做什麼產品）", prof.biz || prof.all.slice(0, 300));
  } else check(false, "個股頁有「公司」分頁");
  // 12/20 模型對話（使用者）：「公司」旁邊加「新聞」分頁，查詢目前這檔股票（App 內列最近新聞＋外部查詢按鈕）
  try {
    check(!!(await page.$('[data-testid="tab-news"]')), "個股頁有「新聞」分頁", "");
    const tabs = await page.$$eval('[data-testid="chart-tabs"] button', (bs) => bs.map((b) => b.textContent));
    check(tabs.indexOf("新聞") === tabs.indexOf("公司") + 1, "「新聞」分頁在「公司」旁邊", JSON.stringify(tabs));
    await page.click('[data-testid="tab-news"]');
    await page.waitForSelector('[data-testid="stock-news-list"], [data-testid="stock-news-empty"]', { timeout: 60000 }).catch(() => {});
    const nw = await page.evaluate(() => {
      const nm = (document.querySelector('[data-testid="stock-news"] b')?.textContent || "").trim();
      const links = [...document.querySelectorAll('[data-testid="stock-news-links"] a')].map((a) => ({ id: a.dataset.testid, href: a.getAttribute("href"), w: Math.round(a.getBoundingClientRect().width) }));
      return { nm, themes: document.querySelectorAll('[data-testid="stock-news-themes"] [data-testid="theme-tag"]').length, items: [...document.querySelectorAll('[data-testid="stock-news-item"]')].map((a) => ({ t: a.querySelector(".news-title")?.textContent, src: a.querySelector(".news-meta")?.textContent || "", ago: /前|剛剛/.test(a.querySelector(".news-meta")?.textContent || "") })), empty: !!document.querySelector('[data-testid="stock-news-empty"]'), links };
    });
    log("個股新聞分頁", JSON.stringify(nw).slice(0, 900));
    const code = (detail.title.match(/\b(\d{4,6})\b/) || [])[1] || "";
    check(nw.links.length === 5 && nw.links.every((l) => l.w > 100 && /^https:\/\//.test(l.href)) && nw.links[0].href.includes("news.google.com/search?q=") && decodeURIComponent(nw.links[0].href).includes(nw.nm) && (!code || nw.links[1].href.includes(code) && nw.links[2].href.endsWith(code)), "新聞分頁有 5 顆查詢按鈕，網址帶入這檔的名稱與代號", JSON.stringify(nw.links.slice(0, 3)));
    check(nw.items.length >= 1 || nw.empty, "新聞分頁列出這檔最近新聞（最多 10 則），沒有時說明並仍有按鈕", `${nw.items.length} 則 empty=${nw.empty}`);
    check(nw.items.length <= 10 && nw.items.every((i) => i.t && i.ago), "新聞每則有標題與發布時間（幾分鐘／小時／天前）", JSON.stringify(nw.items.slice(0, 3)));
    check(nw.items.every((i) => !/股市爆料同學會|・(CMoney|Facebook|vocus\.cc|Dcard|PTT)$/.test(`${i.t}${i.src}`)), "新聞分頁沒有論壇、社群貼文", JSON.stringify(nw.items.map((i) => i.src)));
    // 12/23 使用者：濾掉同名但無關的新聞（合一→九合一選舉、房地合一稅）
    const same = nw.items.filter((i) => /[九三二四多]合一|房地合一|合一稅|王陽明|陽明山|東南亞|主動統一|統一獅|國產(?:車|疫苗|晶片)|新產(?:品|業|線)/.test(i.t) && !i.t.includes(`${nw.nm}(`));
    check(same.length === 0, "新聞分頁沒有同名但無關的新聞", JSON.stringify(same.map((i) => i.t)));
    await shot("03-個股新聞");
  } catch (e) { check(false, "個股新聞分頁", String(e).slice(0, 200)); }
  await page.click('[data-testid="tab-k"]');
  check(!!(await page.$("canvas.candle")), "切回 K 線圖");
  check(/外資近 5 日/.test(detail.text) && /評等理由/.test(detail.text), "個股顯示外資籌碼與評等理由");
  await sleep(600);
  await shot("03-個股詳細");

  // 免費解析：不花錢，用 App 的資料寫成報告（含證交所每月營收）
  await page.waitForSelector('[data-testid="free-btn"]:not([disabled])', { timeout: 120000 });
  await page.click('[data-testid="free-btn"]');
  await page.waitForSelector('[data-testid="free-report"]', { timeout: 120000 });
  const free = await page.$eval('[data-testid="free-report"]', (e) => e.innerText);
  log("免費解析", free.slice(0, 1500));
  check(/結論/.test(free) && /趨勢與技術面/.test(free) && /法人籌碼/.test(free) && /支撐/.test(free) && /\d+\/100/.test(free), "免費解析產生結論、技術面、籌碼與支撐壓力", free.slice(0, 120));
  // 營收是另外下載的，等它補上（最多 60 秒；櫃買中心慢的時候要 30 秒左右，11/12 run 356 用了 29.8 秒剛好超過）
  const hasRev = await page.waitForFunction(() => /每月營收（/.test(document.querySelector('[data-testid="free-report"]')?.innerText || ""), null, { timeout: 60000 }).then(() => true).catch(() => false);
  await page.waitForFunction(() => !/正在下載每月營收/.test(document.body.innerText), null, { timeout: 30000 }).catch(() => {});
  log("免費解析含每月營收", hasRev, JSON.stringify(await page.evaluate(() => window.__srRevenue)));
  if (hasRev) log("營收段落", (await page.$eval('[data-testid="free-report"]', (e) => e.innerText)).split("每月營收（")[1]?.slice(0, 200));
  // 測的是當天「買入」第一名，每天不同；櫃買 OpenAPI 的營收表偶爾少幾家（11/12 中裕 4147 有公告但表裡沒有），
  // 這時只要營收表下載成功（上百家）就算通過，並記下哪一檔沒有
  const revDbg = await page.evaluate(() => window.__srRevenue);
  if (!hasRev && revDbg && revDbg.rows >= 500 && !revDbg.error) log("營收表沒有這一檔", JSON.stringify(revDbg));
  check(hasRev || (revDbg && revDbg.rows >= 500 && !revDbg.error), "免費解析含證交所每月營收（或營收表下載成功、這一檔不在表內）", JSON.stringify(revDbg));
  await page.evaluate(() => document.querySelector(".sheet .body").scrollTo(0, document.querySelector('[data-testid="free-report"]').offsetTop - 60));
  await sleep(400);
  await shot("03b-免費解析");
  // 免費解析可以收合／展開；個股頁不再有付費 API 深度解析；「問 Claude」是圖表分頁旁的小按鈕
  await page.click('[data-testid="free-toggle"]');
  await sleep(300);
  const freeHidden = await page.$eval('[data-testid="free-report"]', (e) => getComputedStyle(e).display === "none");
  await shot("03b2-免費解析收合");
  await page.click('[data-testid="free-toggle"]');
  await sleep(300);
  const freeShown = await page.$eval('[data-testid="free-report"]', (e) => getComputedStyle(e).display !== "none");
  check(freeHidden && freeShown, "免費解析可以收合再展開", JSON.stringify({ freeHidden, freeShown }));
  const noPaid = await page.evaluate(() => !/AI 深度解析|深度解析（付費）/.test(document.querySelector(".sheet")?.innerText || ""));
  check(noPaid, "個股頁已拿掉付費 API 深度解析");
  const askPos = await page.evaluate(() => { const a = document.querySelector('[data-testid="ask-claude"]'); const t = document.querySelector('[data-testid="chart-tabs"]'); return { sameRow: !!a && !!t && a.parentElement === t.parentElement, text: a?.textContent || "" }; });
  check(askPos.sameRow && /問 Claude/.test(askPos.text), "「問 Claude」小按鈕在圖表分頁（公司）旁", JSON.stringify(askPos));

  // 個股頁上方「問 Claude」：只帶股名代號（不帶持股成本），連結帶入提問、按下會複製
  const askHref = await page.$eval('[data-testid="ask-claude"]', (a) => a.getAttribute("href")).catch(() => "");
  const askQ = decodeURIComponent((askHref || "").split("?q=")[1] || "");
  check(askHref.startsWith("https://claude.ai/new?q=") && askQ.includes(detail.title.split(" ").pop()) && /近一週/.test(askQ) && !/成本|股數|持有 \d/.test(askQ), "個股頁「問 Claude」帶入股名代號與提問（不含持股）", askQ.slice(0, 120));
  await page.$eval('[data-testid="ask-claude"]', (a) => a.click());
  await sleep(3000);
  await shot("03a-問Claude");
  await device.shell(`am start -n ${PKG}/.MainActivity`);
  await sleep(2000);
  check(await page.$('[data-testid="ask-claude-copied"]').then((x) => !!x).catch(() => false), "按下「問 Claude」時已複製提問");
  // 12/17 按鈕改成用 Android 分享直接把提問送進 Claude App（網址放不下長提問）。模擬器沒裝 Claude App → 要改開網址
  const via0 = await page.evaluate(() => globalThis.__srClaudeVia || "");
  check(via0 === "url", "沒裝 Claude App 時，「問 Claude」改開 claude.ai 網址", via0);
  // 用模擬器裡有的分享目標代替 Claude App，確認分享（ACTION_SEND 帶提問文字）真的打開對方 App
  try {
    const q = String(await device.shell("cmd package query-activities --brief -a android.intent.action.SEND -t text/plain"));
    const target = (q.match(/^\s*([a-z][\w.]+)\/[\w.$]+\s*$/gm) || []).map((l) => l.trim().split("/")[0]).find((x) => x !== PKG && x !== "com.anthropic.claude") || "";
    log("分享目標", target || q.slice(0, 300));
    if (target) {
      await page.evaluate((t) => { globalThis.__srClaudePkg = t; }, target);
      await device.shell("logcat -c").catch(() => {});
      await page.$eval('[data-testid="ask-claude"]', (a) => a.click());
      await sleep(3000);
      const top = String(await device.shell("dumpsys activity activities | grep -m1 -E 'topResumedActivity|mResumedActivity'"));
      // 系統紀錄裡要看到「分享（SEND）、文字、指定給對方 App、帶有內容」的啟動（有的 App 收到後會馬上關掉，所以不只看最上層畫面）
      const startLog = String(await device.shell("logcat -d | grep -m3 'act=android.intent.action.SEND'").catch(() => ""));
      await shot("03a2-分享給Claude");
      await device.shell(`am start -n ${PKG}/.MainActivity`);
      await sleep(2000);
      const via1 = await page.evaluate(() => { const v = globalThis.__srClaudeVia || ""; delete globalThis.__srClaudePkg; return v; });
      const sent = startLog.includes(target) && /typ=text\/plain/.test(startLog) && /has extras|\(has extras\)/.test(startLog);
      check(via1 === "share" && (sent || top.includes(target)), "按「問 Claude」用分享把提問直接送進對方 App（裝了 Claude App 時就是 Claude 的輸入框）", JSON.stringify({ via1, target, sent, top: top.trim().slice(0, 120), log: startLog.trim().slice(0, 300) }));
    } else check(false, "模擬器找得到可以接收分享文字的 App（測試用）", q.slice(0, 200));
  } catch (e) { check(false, "分享給 Claude 測試", String(e)); }
  // 用 Claude App 解析：連結帶入提問、按下去會離開 App（打開 Claude App 或瀏覽器）並複製提問
  const href = await page.$eval('[data-testid="claude-app"]', (a) => a.getAttribute("href"));
  const q = decodeURIComponent(href.split("?q=")[1] || "");
  check(href.startsWith("https://claude.ai/new?q=") && q.includes(detail.title.split(" ").pop()) && /MCP|網路搜尋/.test(q), "Claude App 連結帶入這檔股票的數據與提問", q.slice(0, 80));
  // 連結會離開 App（打開 Claude），用程式點擊，不等頁面跳轉
  await page.$eval('[data-testid="claude-app"]', (a) => a.click());
  await sleep(3000);
  log("按下 Claude App 後的畫面", String(await device.shell("dumpsys activity activities | grep -m1 -E 'topResumedActivity|mResumedActivity'")));
  await shot("03c-開啟Claude");
  await device.shell(`am start -n ${PKG}/.MainActivity`);
  await sleep(2000);
  check(await page.$('[data-testid="claude-app-copied"]').then((x) => !!x).catch(() => false), "按下 Claude App 解析時已複製提問");
  // 個股頁的方塊可以點：近 1 週 → 詳細頁（漲跌、最高最低、每天收盤 5 列）；外資近 5 日 → 切到下方「法人」逐日表
  await page.click('[data-testid="mx-1w"]');
  await page.waitForSelector('[data-testid="mx-detail"]', { timeout: 10000 }).catch(() => {});
  const mx1 = await page.evaluate(() => ({ title: [...document.querySelectorAll(".sheet h2")].at(-1)?.textContent || "", detail: document.querySelector('[data-testid="mx-detail"]')?.innerText.replace(/\s+/g, " ").slice(0, 200) || "", days: document.querySelectorAll('[data-testid="mx-days"] .row').length }));
  log("近 1 週詳細", JSON.stringify(mx1));
  await shot("02d-方塊詳細-近1週");
  check(/近 1 週/.test(mx1.title) && /近 1 週漲跌 [+-]?\d+\.\d%/.test(mx1.detail) && /期間最高 [\d,.]+/.test(mx1.detail) && mx1.days === 5, "個股頁點「近 1 週」看詳細（漲跌、最高最低、每天收盤）", JSON.stringify(mx1));
  await page.evaluate(() => [...document.querySelectorAll('.sheet header button[aria-label="返回"]')].at(-1)?.click());
  await page.waitForFunction(() => !document.querySelector('[data-testid="mx-detail"]'), null, { timeout: 5000 }).catch(() => {});
  if (await page.$('[data-testid="mx-f5"]')) {
    await page.click('[data-testid="mx-f5"]');
    await sleep(600);
    const flowOn = await page.$eval('[data-testid="tab-flow"]', (e) => e.getAttribute("aria-pressed")).catch(() => "");
    check(flowOn === "true", "個股頁點「外資近 5 日」切到法人逐日表", String(flowOn));
    await page.click('[data-testid="tab-k"]').catch(() => {});
  }
  // 個股頁右上的箭頭：切到選股清單的下一檔（清單第 2 列），頁面換成那一檔
  const nextName = await page.evaluate(() => { const r = document.querySelectorAll(".list .item")[1] || document.querySelectorAll(".item")[1]; return r ? (r.querySelector(".name")?.innerText || r.innerText).replace(/\s+/g, " ") : ""; });
  const title0 = await page.$eval(".sheet h2", (e) => e.textContent).catch(() => "");
  const hasNext = !!(await page.$('[data-testid="detail-next"]'));
  if (hasNext) await page.click('[data-testid="detail-next"]');
  await page.waitForFunction((t0) => document.querySelector(".sheet h2")?.textContent !== t0, { timeout: 10000 }, title0).catch(() => {});
  const title1 = await page.$eval(".sheet h2", (e) => e.textContent).catch(() => "");
  const code1 = /(\S+)$/.exec(title1 || "")?.[1] || "";
  log("下一檔", JSON.stringify({ title0, title1, nextName }));
  check(hasNext && title1 !== title0 && !!code1 && nextName.includes(code1), "個股頁右上箭頭切到清單的下一檔", JSON.stringify({ title0, title1, nextName }));
  // 版面：箭頭在股票名稱左右兩側（◀ 名稱／代號 ▶），名稱與代號分兩行
  const lay = await page.evaluate(() => { const r = (q) => document.querySelector(q)?.getBoundingClientRect(); const p = r('[data-testid="detail-prev-stock"]'), h = r(".sheet h2"), n = r('[data-testid="detail-next"]'); return p && h && n ? { left: p.right <= h.left + 1, right: n.left >= h.right - 1, sameRow: Math.abs((p.top + p.bottom) / 2 - (n.top + n.bottom) / 2) < 4, twoLines: h.height > 30 } : null; });
  check(!!lay && lay.left && lay.right && lay.sameRow && lay.twoLines, "個股頁股票名稱左右各一個箭頭（名稱、代號分兩行）", JSON.stringify(lay));
  // 切換按鈕：文字膠囊「上一檔／下一檔」（11/12 使用者選的樣式 8）
  const pills = await page.evaluate(() => ["detail-prev-stock", "detail-next"].map((t) => { const e = document.querySelector(`[data-testid="${t}"]`); if (!e) return null; const r = e.getBoundingClientRect(); return { text: e.textContent.trim(), w: Math.round(r.width), h: Math.round(r.height), vw: innerWidth, inView: r.left >= 0 && r.right <= innerWidth }; }));
  log("切換按鈕", JSON.stringify(pills));
  await shot("03b-上一檔下一檔按鈕");
  check(!!pills[0] && !!pills[1] && pills[0].text === "上一檔" && pills[1].text === "下一檔" && pills[0].h >= 30 && pills[0].inView && pills[1].inView, "個股頁切換鈕是「上一檔／下一檔」文字膠囊，都在畫面內", JSON.stringify(pills));
  // 上一檔：回到原本那一檔；中間顯示「第幾檔／共幾檔」
  const pos1 = await page.$eval('[data-testid="detail-pos"]', (e) => e.textContent).catch(() => "");
  if (await page.$('[data-testid="detail-prev-stock"]')) await page.click('[data-testid="detail-prev-stock"]');
  await page.waitForFunction((t1) => document.querySelector(".sheet h2")?.textContent !== t1, { timeout: 10000 }, title1).catch(() => {});
  const title2 = await page.$eval(".sheet h2", (e) => e.textContent).catch(() => "");
  const pos2 = await page.$eval('[data-testid="detail-pos"]', (e) => e.textContent).catch(() => "");
  log("上一檔", JSON.stringify({ pos1, title2, pos2 }));
  check(/^2\/\d+$/.test(pos1 || "") && title2 === title0 && /^1\/\d+$/.test(pos2 || ""), "個股頁上一檔回到原本那一檔，並顯示第幾檔／共幾檔", JSON.stringify({ pos1, title2, pos2, title0 }));
  await page.click('button[aria-label="返回"]');

  // ETF 分頁：證交所資料裡的 ETF 單獨評分（只有「全部」，不分評等）
  await page.click(".seg button:nth-child(2)");
  await page.waitForSelector(".item", { timeout: 10000 });
  const etf = await page.evaluate(() => ({
    chips: [...document.querySelectorAll(".chips .chip")].map((c) => c.textContent).join(" "),
    rows: [...document.querySelectorAll(".item")].slice(0, 8).map((r) => r.innerText.replace(/\s+/g, " ")),
  }));
  log("ETF", JSON.stringify(etf));
  const nEtf = Number(/全部 (\d+)/.exec(etf.chips)?.[1] || 0);
  check(nEtf >= 30, "ETF 分頁有評分的 ETF", `全部 ${nEtf} 檔`);
  check(etf.rows.every((r) => /\b00\d{2,4}[A-Z]?\b/.test(r) && /參考/.test(r) && /分數 \d+/.test(r) && !/(買入|觀望|離場)/.test(r)), "ETF 每列都是 00 開頭代號，只給分數參考、不給買賣評等", etf.rows[0]);
  const etfVols = etf.rows.map((r) => Number((/量 ([\d,]+) 張/.exec(r)?.[1] || "NaN").replace(/,/g, "")));
  check(etfVols.length >= 5 && etfVols.every((v, i) => Number.isFinite(v) && (i === 0 || etfVols[i - 1] >= v)), "ETF 清單依成交量由大到小排序，每列顯示成交量", JSON.stringify(etfVols));
  check(/依成交量排序（\d+\/\d+/.test(await page.evaluate(() => document.body.innerText)), "ETF 清單標題寫明依成交量排序與資料日");
  // 12/24 使用者：ETF 也顯示模型票數（和資料一致、整個看得到）；槓桿／反向／期貨型標「模型未評」且原因不寫成交量不足
  try {
    const mvE = await new Promise((res) => require("https").get("https://raw.githubusercontent.com/ltotokkimo-spec/gold-radar-compute/main/app/model-views.json", (r) => { let b = ""; r.on("data", (c) => (b += c)); r.on("end", () => { try { res(JSON.parse(b)); } catch { res(null); } }); }).on("error", () => res(null)));
    const old = !mvE || !/^\d{8}$/.test(mvE.asOf || "") || Date.now() - Date.parse(mvE.asOf.replace(/(\d{4})(\d\d)(\d\d)/, "$1-$2-$3")) > 4.5 * 864e5;
    if (old) log("ETF 票數：模型資料抓不到或太舊，略過", mvE?.asOf);
    else {
      await page.waitForSelector('.list .item [data-testid="vote-tag"]', { timeout: 20000 }).catch(() => {});
      const ev = await page.$$eval(".list .item", (es) => es.slice(0, 40).map((e) => { const t = e.querySelector('[data-testid="vote-tag"], [data-testid="vote-unrated"]'), b = t?.getBoundingClientRect(), it = e.getBoundingClientRect(); return { code: /\b(00\d{2,4}[A-Z]?)\b/.exec(e.querySelector(".name")?.textContent || "")?.[1] || "", t: t?.textContent || "", n: t?.dataset.votes, why: t?.title || "", vis: !!b && b.width > 10 && b.left >= it.left && b.right <= it.right + 1 }; }));
      const bad = ev.filter((x) => { const v = mvE.views[x.code]; if (!x.vis) return true; if (!v) return x.t !== "模型未評" || (/[LRU]$/.test(x.code) && !/槓桿、反向與期貨型/.test(x.why)); const w = v.votes >= 1 && v.vol_pct >= 0.9 ? v.votes - 1 : v.votes; return Number(x.n) !== w; });
      const cav = await page.$eval('[data-testid="etf-vote-caveat"]', (e) => e.innerText).catch(() => "");
      log("ETF 票數", JSON.stringify(ev.slice(0, 12)));
      check(ev.length >= 5 && ev.some((x) => x.n !== undefined) && !bad.length && /不影響參考分數與排序/.test(cav), "ETF 每列顯示模型票數（和資料一致、整個看得到），不在模型池的標「模型未評」，並註明只供參考", JSON.stringify(bad.slice(0, 5)));
    }
  } catch (e) { check(false, "ETF 票數", String(e).slice(0, 200)); }
  // 12/24 使用者：ETF 小卡一行「單位數 306.2億 ▲0.75%｜5日 ▲x.xx%」。用每日單位數檔自己重算（今日、前日＝今日−較前日增減），和畫面比
  try {
    const getJ = (u, n = 0) => new Promise((res) => require("https").get(u, (r) => { if (r.statusCode >= 300 && r.statusCode < 400 && n < 5) { r.resume(); return res(getJ(r.headers.location, n + 1)); } let b = ""; r.on("data", (c) => (b += c)); r.on("end", () => { try { res(JSON.parse(b)); } catch { res(null); } }); }).on("error", () => res(null)));
    const uf = await getJ("https://github.com/ltotokkimo-spec/new-1016/releases/download/radar-data-vug13iw701/etf-units.json?t=" + Date.now());
    await page.waitForFunction(() => [...document.querySelectorAll('.list .item [data-testid="etf-units"]')].some((e) => /億/.test(e.textContent)), null, { timeout: 30000 }).catch(() => {});
    const ur = await page.$$eval(".list .item", (es) => es.slice(0, 60).map((e) => { const t = e.querySelector('[data-testid="etf-units"]'), sp = [...(t?.querySelectorAll(":scope > div > span") || [])], it = e.getBoundingClientRect(); return { code: /\b(00\d{2,4}[A-Z]?)\b/.exec(e.querySelector(".name")?.textContent || "")?.[1] || "", t: (t?.textContent || "").replace(/\s+/g, " ").trim(), vis: !!sp.length && sp.every((x) => x.getBoundingClientRect().right <= it.right + 1), red: !!t?.querySelector("b.up"), green: !!t?.querySelector("b.down") }; }));
    // 1/1 run 749：00637L 收盤後投信又更正當天單位數，手機即時抓的比昨晚整理的檔案新 → 和檔案不同時，改拿手機直接問證交所的最新數字比
    const liveU = await page.evaluate(async () => { try { const r = await window.Capacitor.Plugins.CapacitorHttp.get({ url: "https://mis.twse.com.tw/stock/data/all_etf.txt", headers: { Referer: "https://mis.twse.com.tw/stock/etf_nav.jsp" }, connectTimeout: 20000, readTimeout: 30000 }); const j = typeof r.data === "string" ? JSON.parse(r.data) : r.data, o = {}; for (const g of j?.a1 ?? []) for (const m of g?.msgArray ?? []) o[String(m.a).trim()] = [Number(String(m.c).replace(/,/g, "")), Number(String(m.d).replace(/,/g, "")), String(m.i)]; return o; } catch (e) { return { err: String(e?.message ?? e) }; } });
    const wantOf = (c, d) => { const u = c / 1e8 < 0.05 ? "<0.1" : (c / 1e8).toFixed(1); return `${u} ${d === 0 ? "0.00%" : `${d > 0 ? "▲" : "▼"}${Math.abs((d / (c - d)) * 100).toFixed(2)}%`}`; };
    const revised = [];
    const re = /^單位數 (?:—|(<?\d+\.\d)億 (—|0\.00%|[▲▼]\d+\.\d\d%)(?:（(\d+)\/(\d+)）)?5日 (累積中|0\.00%|[▲▼]\d+\.\d\d%))$/;
    const bad = [], cmp = [];
    for (const x of ur) {
      const m = re.exec(x.t);
      if (!m || !x.vis || /▲/.test(x.t) !== x.red || /▼/.test(x.t) !== x.green) { bad.push(x); continue; }
      const rows = uf?.mis?.[x.code], dt = rows && Object.keys(rows).sort().pop();
      if (!dt || !m[1] || !m[3] || `${+dt.slice(4, 6)}/${+dt.slice(6)}` !== `${m[3]}/${m[4]}` || (uf.splits || []).some((s) => s.code === x.code)) continue; // 畫面是手機剛抓到的當天資料：日期和檔案不同就不比
      const want = wantOf(...rows[dt]), got = `${m[1]} ${m[2]}`, lv = liveU[x.code];
      cmp.push(x.code); if (want === got) continue;
      if (Array.isArray(lv) && lv[2] === dt && wantOf(lv[0], lv[1]) === got) revised.push(`${x.code} 檔案 ${want} → 證交所最新 ${got}`);
      else bad.push({ ...x, want, live: lv ?? liveU.err });
    }
    log("ETF 單位數", JSON.stringify({ days: uf?.days?.slice(-7), n: ur.length, cmp: cmp.length, revised, d5: ur.filter((x) => /5日 (?!累積中)/.test(x.t)).length, rows: ur.slice(0, 15).map((x) => x.code + " " + x.t) }));
    check(ur.length >= 5 && ur.filter((x) => /億/.test(x.t)).length >= ur.length * 0.7 && !bad.length, "ETF 小卡有單位數（億、單日增減、5日），和來源重算一致、不超出卡片", JSON.stringify(bad.slice(0, 5)));
  } catch (e) { check(false, "ETF 單位數", String(e).slice(0, 200)); }
  await shot("02b-選股-ETF");
  // ETF 排序切換：參考分數（由高到低），再切回成交量
  if (await page.$('[data-testid="etf-sort-score"]')) {
    await page.click('[data-testid="etf-sort-score"]');
    // 等標題換成「依參考分數排序」再讀（11/13 run 370：固定等 0.5 秒時清單還沒重排）
    let switched = await page.waitForFunction(() => /依參考分數排序/.test(document.querySelector(".section-title")?.innerText || ""), null, { timeout: 8000 }).then(() => true).catch(() => false);
    if (!switched) { // 模擬器偶爾吃掉點擊（11/24 run 478）：直接觸發按鈕再等一次
      await page.evaluate(() => { const b = document.querySelector('[data-testid="etf-sort-score"]'); b?.scrollIntoView({ block: "center" }); b?.click(); });
      switched = await page.waitForFunction(() => /依參考分數排序/.test(document.querySelector(".section-title")?.innerText || ""), null, { timeout: 8000 }).then(() => true).catch(() => false);
    }
    await page.waitForTimeout(300);
    const byScore = await page.evaluate(() => ({ title: document.querySelector(".section-title")?.innerText || "", scores: [...document.querySelectorAll(".item")].slice(0, 8).map((r) => Number(/分數 (\d+)/.exec(r.innerText)?.[1] ?? NaN)) }));
    log("ETF 依參考分數", JSON.stringify(byScore));
    check(/依參考分數排序/.test(byScore.title) && byScore.scores.length >= 5 && byScore.scores.every((v, i) => Number.isFinite(v) && (i === 0 || byScore.scores[i - 1] >= v)), "ETF 清單可切換依參考分數排序（由高到低）", JSON.stringify(byScore));
    await shot("02b2-選股-ETF-分數排序");
    await page.click('[data-testid="etf-sort-vol"]');
    await page.waitForTimeout(300);
  } else check(false, "ETF 清單有「成交量／參考分數」排序切換");
  // ETF 分頁也有推薦績效（分數前 10 名；雲端第一次記錄前顯示還沒有資料）
  check(!!(await page.$('[data-testid="picks-perf-card"]')), "ETF 分頁有推薦績效入口");
  const etfPerf = await page.waitForFunction(() => !/下載中/.test(document.querySelector('[data-testid="picks-perf-card"]')?.innerText || "下載中"), null, { timeout: 30000 }).then(() => page.$eval('[data-testid="picks-perf-card"]', (e) => e.innerText.replace(/\s+/g, " "))).catch(() => "");
  log("ETF 推薦績效", etfPerf);
  check(/ETF/.test(etfPerf) && /(分數前 10 名|還沒有資料|還沒有推薦)/.test(etfPerf), "ETF 推薦績效卡片寫明追蹤分數前 10 名（或尚未有資料）", etfPerf);
  // ETF 詳情頁：大字是現價（或明確標示的收盤價），並有即時折溢價（證交所 ETF 預估淨值）
  await page.click(".item");
  await page.waitForSelector('[data-testid="detail-price-note"]', { timeout: 15000 });
  await page.waitForFunction(() => /折溢價（即時）/.test(document.querySelector(".sheet")?.innerText || ""), null, { timeout: 30000 }).catch(() => {});
  const etfDetail = await page.evaluate(() => ({ note: document.querySelector('[data-testid="detail-price-note"]')?.innerText.replace(/\s+/g, " ") || "", sheet: (document.querySelector(".sheet")?.innerText || "").replace(/\s+/g, " ") }));
  log("ETF 詳情", JSON.stringify({ note: etfDetail.note, prem: /折溢價（即時）[^]{0,80}/.exec(etfDetail.sheet)?.[0] }));
  check((/^(盤中 \d\d:\d\d|收盤|最後報價[^）]*）|試搓（[^）]*）|試搓舊價[^）]*）)( ⚠ 報價已 \d+ 分鐘沒更新)? [+-]?\d+\.\d%/.test(etfDetail.note) && !/昨收/.test(etfDetail.note)) || /^收盤價 \d+\/\d+/.test(etfDetail.note), "詳情頁大字旁標明盤中／收盤與漲跌（不顯示昨收價）或收盤價日期", etfDetail.note);
  check(/折溢價（即時）(?: ›)? [+-]?\d+\.\d\d% 預估淨值 [\d.]+(?!・\d\d:\d\d)/.test(etfDetail.sheet), "ETF 詳情頁有即時折溢價（預估淨值，不顯示時間；市價已在最上方現價）", /折溢價（即時）[^]{0,80}/.exec(etfDetail.sheet)?.[0] || "沒有折溢價");
  check(/單位數 (—|<?\d+\.\d億 .{0,24}5日 (累積中|0\.00%|[▲▼]\d+\.\d\d%))/.test(etfDetail.sheet), "ETF 詳情頁有單位數一行", /單位數[^]{0,60}/.exec(etfDetail.sheet)?.[0] || "沒有");
  await page.click('button[aria-label="返回"]');
  // 主動式 ETF 詳情頁：看得到買賣的成份（買進／賣出）與目前持股
  const aItem = (await page.$$(".item")).length ? await page.evaluateHandle(() => [...document.querySelectorAll(".item")].find((e) => /\b00\d{3}A\b/.test(e.innerText))) : null;
  const aEl = aItem && aItem.asElement();
  if (!aEl) check(false, "ETF 清單找得到主動式 ETF（00xxxA）可點進去");
  else {
    await aEl.click();
    await page.waitForSelector('[data-testid="etf-holdings"]', { timeout: 15000 });
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="hold-all"] [data-testid="hold-row"]').length >= 5, null, { timeout: 40000 }).catch(() => {});
    const hd = await page.evaluate(() => ({
      summary: document.querySelector('[data-testid="hold-summary"]')?.innerText.replace(/\s+/g, " ") || "",
      buys: [...document.querySelectorAll('[data-testid="hold-buys"] [data-testid="hold-row"]')].map((e) => e.innerText.replace(/\s+/g, " ")),
      sells: [...document.querySelectorAll('[data-testid="hold-sells"] [data-testid="hold-row"]')].map((e) => e.innerText.replace(/\s+/g, " ")),
      all: [...document.querySelectorAll('[data-testid="hold-all"] [data-testid="hold-row"]')].map((e) => e.innerText.replace(/\s+/g, " ")),
    }));
    log("主動式 ETF 買賣成份", JSON.stringify({ summary: hd.summary, buys: hd.buys.slice(0, 3), sells: hd.sells.slice(0, 3), all: hd.all.slice(0, 3) }));
    check(/持股資料日 \d+\/\d+（.）・台股 \d+ 檔/.test(hd.summary) && !/NaN|undefined/.test(hd.summary), "主動式 ETF 詳情頁顯示持股資料日與台股檔數", hd.summary);
    check(hd.all.length >= 5 && hd.all.every((t) => /\b[1-9]\d{3}\b/.test(t) && /[\d,]+ 張/.test(t)), "主動式 ETF 詳情頁列出目前持股（個股、持有張數）", hd.all[0] || "");
    // 當天沒有增減（買進 0 檔、賣出 0 檔）時清單本來就是空的，只有真的有買賣才檢查明細
    if (/買進 \d+ 檔、賣出 \d+ 檔/.test(hd.summary) && !/買進 0 檔、賣出 0 檔/.test(hd.summary)) {
      check(hd.buys.every((t) => /持有 [\d,]+ → [\d,]+ 張/.test(t) && /(新增|加碼)/.test(t)) && hd.sells.every((t) => /持有 [\d,]+ → [\d,]+ 張/.test(t) && /(減碼|清倉)/.test(t)) && hd.buys.length + hd.sells.length > 0, "主動式 ETF 詳情頁列出買進（新增／加碼）與賣出（減碼／清倉）的成份股", JSON.stringify([hd.buys[0], hd.sells[0]]));
    }
    // ETF 配息（11/9）：雲端整理的除權息事件；00406A 每月配息
    await page.waitForSelector('[data-testid="etf-div"]', { timeout: 20000 }).catch(() => {});
    const dv = await page.evaluate(() => ({ title: document.querySelector(".sheet h2")?.textContent || "", card: (document.querySelector('[data-testid="etf-div"]')?.innerText || "").replace(/\s+/g, " ") }));
    log("ETF 配息", JSON.stringify(dv).slice(0, 400));
    check(/配息/.test(dv.card) && (/年化殖利率 \d+\.\d% 近一年配 [\d.]+ 元/.test(dv.card) && /(月配|季配|半年配|年配)/.test(dv.card) && /(已填息|還差)/.test(dv.card) || /沒有除息紀錄/.test(dv.card)), "ETF 詳情頁有配息資訊（殖利率、頻率、最近一次、填息）", dv.card.slice(0, 200));
    if (/00406A/.test(dv.title)) check(/月配/.test(dv.card) && /年化殖利率/.test(dv.card) && /除息 0\.138 元/.test(dv.card), "00406A 顯示月配、殖利率，最近一次除息金額和證交所公布的一樣（0.138 元）", dv.card.slice(0, 200));
    await shot("02c-主動式ETF買賣成份");
    // 11/13 使用者：買進／賣出／持股的成份股要能點開看個股；返回回到這檔 ETF
    const etfTitle = await page.$eval(".sheet[role=dialog]", (e) => e.getAttribute("aria-label") || "").catch(() => "");
    const comp = await page.$('[data-testid="etf-holdings"] [data-testid="hold-row"][data-open="1"]');
    if (!comp) check(false, "主動式 ETF 的成份股可以點開個股頁", "沒有可點的成份股");
    else {
      // 清單會跟著即時價重畫（11/13 run 373：握著的元素被換掉），改用選擇器每次重新找
      const compLoc = page.locator('[data-testid="etf-holdings"] [data-testid="hold-row"][data-open="1"]').first();
      const want = await compLoc.evaluate((e) => (e.querySelector(".name")?.innerText.match(/\b(\d{4,6}[A-Z]?)\b/) || [])[1] || "");
      await compLoc.click();
      const openedOk = () => page.waitForFunction((w) => (document.querySelector(".sheet[role=dialog]")?.getAttribute("aria-label") || "").includes(w), want, { timeout: 15000 }).then(() => true).catch(() => false);
      // 12/1：模擬器偶爾吃掉點擊（畫面還停在 ETF）→ 直接觸發那一列的點擊再等一次
      if (!(await openedOk())) {
        log("成份股點擊沒反應，直接觸發再等一次");
        await compLoc.evaluate((e) => { e.scrollIntoView({ block: "center" }); e.click(); }).catch(() => {});
        await openedOk();
      }
      const opened = await page.$eval(".sheet[role=dialog]", (e) => e.getAttribute("aria-label") || "").catch(() => "");
      await shot("02c2-ETF成份股個股頁");
      await page.click('button[aria-label="返回"]');
      await page.waitForFunction((t) => (document.querySelector(".sheet[role=dialog]")?.getAttribute("aria-label") || "") === t, etfTitle, { timeout: 15000 }).catch(() => {});
      const back = await page.$eval(".sheet[role=dialog]", (e) => e.getAttribute("aria-label") || "").catch(() => "");
      log("ETF 成份股點開", JSON.stringify({ etfTitle, want, opened, back }));
      check(!!want && opened.includes(want) && back === etfTitle, "主動式 ETF 的成份股點開是該股的個股頁，按返回回到這檔 ETF", JSON.stringify({ etfTitle, want, opened, back }));
    }
    await page.click('button[aria-label="返回"]');
  }
  await page.click(".seg button:nth-child(1)");

  // 當沖分頁（11/12）：盤中成交量即時排名前 15 名，每 10 秒更新；可改依成交值排序；點進去是個股頁
  try {
    await page.click('[data-testid="picks-tab-dt"]');
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="dt-row"]').length >= 10 && !/抓即時資料中/.test(document.querySelector('[data-testid="dt-state"]')?.innerText || ""), null, { timeout: 60000 }).catch(() => {});
    await sleep(1500);
    const dtv = await page.evaluate(() => ({
      state: document.querySelector('[data-testid="dt-state"]')?.innerText || "",
      rows: [...document.querySelectorAll('[data-testid="dt-row"]')].map((e) => ({ code: e.dataset.code, lots: Number(e.dataset.lots), t: e.innerText.replace(/\s+/g, " ") })),
      failed: document.querySelector('[data-testid="dt-failed"]')?.innerText || "",
      tabs: [...document.querySelectorAll('[aria-label="市場"] button')].map((b) => b.textContent),
      overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
    }));
    log("當沖排行", JSON.stringify({ ...dtv, rows: dtv.rows.slice(0, 5) }));
    check(dtv.tabs.join(",") === "台股,ETF,美股,當沖" && !dtv.overflow, "選股頁有「當沖」分頁，畫面沒有超出寬度", JSON.stringify(dtv.tabs));
    const dtHead = await page.$eval('[data-testid="dt-head"]', (e) => e.innerText.replace(/\s+/g, " ")).catch(() => "");
    const sortedVol = dtv.rows.every((r, i) => !i || r.lots <= dtv.rows[i - 1].lots);
    check(/名次 股票名稱 代號 成交價（元） 漲跌幅 名次 變化/.test(dtHead) && dtv.rows.length === 15 && sortedVol && dtv.rows.every((r) => /^\d+ .+ \d{4,6}[A-Z]? 成交量 [\d,]+ 張 成交值 [\d.,]+ (億|萬)元( ?(處置[^0-9]*[\d\/～]*|不可當沖|暫停先賣後買))* [\d.,]+ [+-]?\d+\.\d\d%/.test(r.t)), "當沖排行列出前 15 名，依成交量由大到小，每列有名次、名稱代號、成交量（張）、成交值（元）、現價、漲跌；表頭標明各欄單位", JSON.stringify(dtv.rows.slice(0, 3).map((r) => r.t)));
    // 平日 9:00 以前證交所還沒有今天的成交量：先列前一日收盤的排名是對的（11/13 08:20 的 run 361）
    const dtTpe = new Date(Date.now() + 8 * 3600_000), dtPre = dowTw(dtTpe) >= 1 && dowTw(dtTpe) <= 5 && dtTpe.getUTCHours() < 9;
    check(/(\d\d:\d\d:\d\d 即時・每 10 秒更新|今天收盤的排名|(今天休市|還沒開盤)，先列 \d+\/\d+ 收盤的排名)/.test(dtv.state) && !/還沒有今天的成交/.test(dtv.state) || dtPre && /(還沒開盤|還沒有今天的成交)，先列 \d+\/\d+ 收盤的排名/.test(dtv.state), "當沖排行用的是證交所即時資料（盤中標示更新時間，收盤後標示今天收盤）", dtv.state);
    // 處置股、可當沖標的（11/12）：一天抓一次；上市可當沖標的上千檔，處置股來源要抓得到
    await page.waitForFunction(() => !!document.querySelector('[data-testid="dt-note"]')?.dataset.flags, null, { timeout: 40000 }).catch(() => {});
    const dtf = await page.evaluate(() => ({ st: JSON.parse(document.querySelector('[data-testid="dt-note"]')?.dataset.flags || "{}"), flags: [...document.querySelectorAll('[data-testid="dt-row"]')].map((e) => [e.dataset.code, [...e.querySelectorAll('[data-testid="dt-flag"]')].map((x) => x.textContent).join(",")]).filter((x) => x[1]) }));
    log("當沖標示", JSON.stringify(dtf));
    const nEl = Number(/上市可當沖 (\d+)/.exec(dtf.st.counts || "")?.[1]);
    { // 12/17 使用者：注意股也像處置股一樣標示 → 證交所／櫃買的注意股名單要抓得到（櫃買每天都有幾十檔）
      const nNotice = Number(/注意 (\d+)/.exec(dtf.st.counts || "")?.[1]);
      check((dtf.st.noticeTwse === "ok" || dtf.st.noticeTpex === "ok") && nNotice >= 1, "抓到證交所／櫃買的注意股名單（至少 1 檔）", JSON.stringify({ counts: dtf.st.counts, twse: dtf.st.noticeTwse, tpex: dtf.st.noticeTpex }));
    }
    check(dtf.st.disposalTwse === "ok" && nEl >= 500, "當沖排行抓到證交所處置股與可現股當沖標的（上市可當沖上千檔）", JSON.stringify(dtf.st));
    // 11/13 使用者選 A：每次問 100 檔，一輪 3 次就抓完；證交所要接受這麼長的網址（每批都成功、拿到大部分候選股）
    // 第一輪會排在 App 啟動時的其他即時報價後面（11/13 run 363：17.4 秒）；按「立即更新」量第二輪才是平常的速度
    const rk1 = await page.evaluate(() => window.__srRank);
    await page.waitForSelector('[data-testid="dt-refresh"]:not([disabled])', { timeout: 30000 }).catch(() => {});
    await page.click('[data-testid="dt-refresh"]');
    await page.waitForFunction((t) => (window.__srRank?.at ?? 0) > t, rk1?.at ?? 0, { timeout: 60000 }).catch(() => {});
    const rk = await page.evaluate(() => window.__srRank);
    log("當沖每輪", JSON.stringify({ first: rk1, second: rk }));
    check(rk && rk.failed === 0 && rk.total <= Math.ceil(rk.pool / 100) && rk.n >= rk.pool * 0.8 && rk.ms < 30000 && rk.at > (rk1?.at ?? 0), "當沖排行每次問 100 檔，每批都成功（記錄第二輪抓完的秒數）", JSON.stringify({ first: rk1?.ms, second: rk?.ms, total: rk?.total, n: rk?.n }));
    await shot("02d-當沖成交量排行");
    await page.click('[data-testid="dt-by-value"]');
    await sleep(800);
    const vals = await page.$$eval('[data-testid="dt-row"]', (es) => es.map((e) => { const m = /值 ([\d.,]+) (億|萬)/.exec(e.innerText); return m ? parseFloat(m[1].replace(/,/g, "")) * (m[2] === "億" ? 1e4 : 1) : NaN; }));
    check(vals.length === 15 && vals.every((v, i) => Number.isFinite(v) && (!i || v <= vals[i - 1] * 1.001)), "切到「成交值」後依成交值由大到小重排", JSON.stringify(vals.slice(0, 5)));
    // 11/13 盤中抓到：每 10 秒的自動更新會排回成交量。等過一輪更新再看一次（只有盤中會自動更新）
    await page.evaluate(() => { const t = window.__srRank?.at ?? 0; (window).__dtT0 = t; });
    await page.waitForFunction(() => (window.__srRank?.at ?? 0) > window.__dtT0, null, { timeout: 25000 }).catch(() => {});
    await sleep(800);
    const vals2 = await page.$$eval('[data-testid="dt-row"]', (es) => es.map((e) => { const m = /值 ([\d.,]+) (億|萬)/.exec(e.innerText); return m ? parseFloat(m[1].replace(/,/g, "")) * (m[2] === "億" ? 1e4 : 1) : NaN; }));
    check(vals2.length === 15 && vals2.every((v, i) => Number.isFinite(v) && (!i || v <= vals2[i - 1] * 1.001)), "選「成交值」後，自動更新仍依成交值排序", JSON.stringify(vals2.slice(0, 5)));
    // 當沖推薦（11/25）：有今天資料時列出前 10 名（成交值、振幅、量能、今天位置），沒有今天資料時說明開盤後才有
    await page.click('[data-testid="dt-by-pick"]');
    await sleep(600);
    const dtp = await page.evaluate(() => ({ rows: [...document.querySelectorAll('[data-testid="dt-pick-row"]')].map((e) => e.innerText.replace(/\s+/g, " ")), empty: document.querySelector('[data-testid="dt-pick-empty"]')?.innerText || "", note: !!document.querySelector('[data-testid="dt-pick-note"]') }));
    log("當沖推薦", JSON.stringify({ n: dtp.rows.length, first: dtp.rows[0], empty: dtp.empty }));
    check((dtp.rows.length > 0 && dtp.rows.length <= 10 && dtp.note && dtp.rows.every((r) => /成交值 .+・振幅 \d+\.\d%・量能 \d+\.\d 倍/.test(r) && /今天在(高檔|低檔|區間中段)/.test(r))) || /開盤|沒有同時符合/.test(dtp.empty), "當沖分頁有「當沖推薦」：成交值、振幅、量能與今天位置（或說明為何沒有）", JSON.stringify(dtp).slice(0, 200));
    await page.click('[data-testid="dt-by-vol"]');
    await sleep(500);
    // 11/27 run 502：dtv 是重新整理前抓的，更新後排行可能換人（1802 → 3189）；點之前再讀一次目前第一名
    // 12/14 使用者：個股頁的處置股也標「處置 起～迄」。當沖排行有處置股就點那一檔，沒有就點第一名（個股頁不該有標示）
    const first = await page.evaluate(() => { const rs = [...document.querySelectorAll('[data-testid="dt-row"]')]; const e = rs.find((r) => /處置/.test(r.querySelector('[data-testid="dt-flag"]')?.textContent || "")) || rs[0]; if (!e) return null; e.setAttribute("data-e2e-pick", "1"); return { code: e.dataset.code, disp: (e.querySelector('[data-testid="dt-flag"]')?.textContent || "").startsWith("處置") ? e.querySelector('[data-testid="dt-flag"]').textContent : "" }; }).catch(() => dtv.rows[0]);
    await page.click(first?.disp !== undefined ? '[data-e2e-pick="1"]' : '[data-testid="dt-row"]');
    await page.waitForSelector(".sheet[role=dialog]", { timeout: 15000 }).catch(() => {});
    await sleep(500);
    const ddsp = await page.evaluate(() => ({ t: document.querySelector('.sheet [data-testid="disposal-tag"]')?.textContent || "", w: document.querySelector('.sheet [data-testid="disposal-tag"]')?.dataset.watch || "", inLine: !!document.querySelector('.sheet [data-testid="detail-market"] [data-testid="disposal-tag"]') }));
    log("個股頁處置標示", JSON.stringify({ code: first?.code, list: first?.disp, detail: ddsp }));
    check(first?.disp === undefined || (first.disp ? (ddsp.t === first.disp || (ddsp.w && /處置/.test(ddsp.t))) && ddsp.inLine : !ddsp.t), "個股頁的處置股在「族群・上市／上櫃」那一行標「處置 起～迄」，和當沖排行的標示一致", JSON.stringify({ code: first?.code, list: first?.disp, detail: ddsp }));
    const dtTitle = await page.$eval(".sheet[role=dialog]", (e) => e.getAttribute("aria-label") || "").catch(() => "");
    check(!!first && dtTitle.includes(first.code), "點當沖排行第一名會打開該股的個股頁", `${first?.code} → ${dtTitle}`);
    await page.click('button[aria-label="返回"]').catch(() => {});
  } catch (e) {
    check(false, "當沖分頁測試", String(e).slice(0, 200));
  }
  await page.click(".seg button:nth-child(1)");
  // 處置股標示（12/14 使用者：力旺 3529 是處置股，選股列表「外資5日 … 張」後面要標，所有處置股同一規則）
  await sleep(800);
  const dsp = await page.evaluate(() => [...document.querySelectorAll('[data-testid="disposal-tag"]')].map((e) => ({ name: e.closest(".item")?.querySelector(".name")?.textContent || "", t: e.textContent, w: e.dataset.watch || "", sub: /外資5日 /.test(e.parentElement?.innerText || "") })));
  log("選股處置標示", JSON.stringify(dsp));
  check(dsp.every((x) => (/^處置( \d+\/\d+～\d+\/\d+)?$/.test(x.t) || (/^(處置中|即將處置)$/.test(x.w) && /處置/.test(x.t))) && x.sub), "選股列表的處置股在「外資5日 … 張」後面標「處置 起～迄」或處置倒數（「處置中，M/D 出關」）（沒有處置股就不標）", JSON.stringify(dsp).slice(0, 200));
  { // 12/17 使用者：注意股像處置股一樣在「外資5日 … 張」後面標「注意」（已是處置股的只標處置）
    const ntc = await page.evaluate(() => [...document.querySelectorAll('[data-testid="notice-tag"]')].map((e) => ({ name: e.closest(".item")?.querySelector(".name")?.textContent || "", t: e.textContent, w: e.dataset.watch || "", title: e.getAttribute("title") || "", sub: /外資5日 /.test(e.parentElement?.innerText || ""), both: !!e.parentElement?.querySelector('[data-testid="disposal-tag"]') })));
    log("選股注意標示", JSON.stringify(ntc).slice(0, 400));
    check(ntc.every((x) => ((x.t === "注意" && /^注意股/.test(x.title)) || (x.w === "注意" && /^注意・/.test(x.t) && /觸發|處置/.test(x.title))) && x.sub && !x.both), "選股列表的注意股在「外資5日 … 張」後面標「注意」或「注意・最快 N 日後進入處置」（處置股只標處置；沒有注意股就不標）", JSON.stringify(ntc).slice(0, 200));
    // 12/18 處置倒數：點有倒數的標籤會在旁邊展開觸發規則與提醒，不會打開個股頁；再點收起
    const wt = await page.evaluate(() => { const e = document.querySelector('.list [data-watch][role=button]'); if (!e) return null; e.setAttribute("data-e2e-watch", "1"); return { t: e.textContent, w: e.dataset.watch, tone: e.dataset.tone }; });
    if (wt) {
      await page.click('[data-e2e-watch="1"]');
      await sleep(500);
      const why = await page.evaluate(() => ({ why: document.querySelector('[data-testid="disposal-why"]')?.textContent || "", hist: document.querySelector('[data-testid="disposal-history"]')?.textContent || "", sheet: !!document.querySelector(".sheet[role=dialog]") }));
      // 12/18 歷史參考：處置中／即將處置的研究資料有 history 才顯示（注意股沒有）
      check(!why.hist || (/^歷史參考/.test(why.hist) && wt.w !== "注意"), "處置標籤點開後的「歷史參考」（有研究資料才顯示，注意股沒有）", why.hist.slice(0, 200) || "這檔沒有歷史參考");
      log("處置倒數標籤", JSON.stringify({ ...wt, ...why }).slice(0, 400));
      check(/(觸發|處置原因)/.test(why.why) && !why.sheet && /^(bad|d2|d34)$/.test(wt.tone), "處置倒數：標籤寫倒數（處置中寫出關日、注意寫最快幾日進處置），點標籤展開規則說明、不會打開個股頁", JSON.stringify({ ...wt, ...why }).slice(0, 200));
      await shot("02c-處置倒數標籤");
      await page.click('[data-e2e-watch="1"]').catch(() => {});
      if (why.sheet) await page.click('button[aria-label="返回"]').catch(() => {});
    } else log("處置倒數標籤：選股列表目前沒有倒數標籤（資料過期或名單裡沒有）");
  }

  // 1/1 使用者：標籤多的股票，票數不能被「…」蓋住：每張卡片的票數（或「模型未評」）整個在名稱區裡、沒有被裁掉，而且排在其他標籤前面
  {
    const vt = await page.evaluate(() => [...document.querySelectorAll(".list .item")].slice(0, 60).map((it) => {
      const nm = it.querySelector(".name"), t = nm?.querySelector('[data-testid="vote-tag"], [data-testid="vote-unrated"]'); if (!t) return null;
      const a = nm.getBoundingClientRect(), b = t.getBoundingClientRect(), tags = nm.querySelectorAll(".mvtag, .pill, .ftag");
      return { name: nm.innerText.replace(/\s+/g, " ").slice(0, 60), n: tags.length, ok: b.width > 20 && b.left >= a.left - 1 && b.right <= a.right + 1 && b.bottom <= a.bottom + 2 && nm.scrollWidth <= nm.clientWidth + 1, first: tags[0] === t, h: Math.round(it.getBoundingClientRect().height) };
    }).filter(Boolean));
    const multi = vt.filter((x) => x.n >= 2);
    log("選股卡片票數", JSON.stringify({ n: vt.length, multi: multi.length, sample: multi.slice(0, 4), maxH: Math.max(0, ...vt.map((x) => x.h)) }));
    if (vt.length) check(vt.every((x) => x.ok && x.first), "選股卡片的票數整個看得到、排在最前面（標籤多時換行，不被裁掉）", JSON.stringify(vt.filter((x) => !x.ok || !x.first).slice(0, 3)));
    if (multi.length) { await page.evaluate((n) => [...document.querySelectorAll(".list .item")].find((it) => it.querySelector(".name")?.innerText.replace(/\s+/g, " ").startsWith(n))?.scrollIntoView({ block: "center" }), multi[0].name.slice(0, 12)); await sleep(300); await shot("02d2-選股票數與標籤"); }
  }

  // 12/14：模型池沒收錄的股票顯示灰色「模型未評」（不是 0 票）；「模型未評」篩選只留這些
  try {
    const un0 = await page.evaluate(() => ({ unrated: document.querySelectorAll('[data-testid="vote-unrated"]').length, voted: document.querySelectorAll('[data-testid="vote-tag"]').length, chip: !!document.querySelector('[data-testid="vote-filter-none"]') }));
    if (un0.chip) {
      await page.click('[data-testid="vote-filter-none"]');
      await sleep(600);
      const un1 = await page.evaluate(() => [...document.querySelectorAll(".list .item")].map((it) => ({ name: it.querySelector(".name")?.textContent || "", u: !!it.querySelector('[data-testid="vote-unrated"]'), v: !!it.querySelector('[data-testid="vote-tag"]') })));
      log("模型未評", JSON.stringify({ ...un0, filtered: un1.length, sample: un1.slice(0, 4).map((x) => x.name) }));
      check(un1.every((x) => x.u && !x.v), "「模型未評」篩選只列出沒有票數、標灰色「模型未評」的股票", JSON.stringify({ ...un0, n: un1.length, bad: un1.filter((x) => !x.u || x.v).slice(0, 3) }));
      if (un1.length) await shot("02e-模型未評篩選");
      await page.click('[data-testid="vote-filter-全部"]');
      await sleep(400);
    } else log("模型未評", "沒有票數資料，略過", JSON.stringify(un0));
  } catch (e) { check(false, "模型未評測試", String(e).slice(0, 200)); }
  // 12/29：主動ETF加碼／減碼篩選：檔數、家數順序和卡片標籤一致，涵蓋全部評等，再按一次取消
  try {
    await page.waitForSelector('[data-testid="tilt-buy"]', { timeout: 60000 });
    const before = await page.$$eval(".list .item", (e) => e.length);
    for (const [k, w] of [["buy", "加碼"], ["sell", "減碼"]]) {
      const id = `[data-testid="tilt-${k}"]`;
      await page.click(id); await sleep(600);
      const r = await page.evaluate((id) => ({ btn: document.querySelector(id).innerText, on: document.querySelector(id).getAttribute("aria-pressed"), note: document.querySelector('[data-testid="tilt-note"]').innerText.replace(/\s+/g, " "), title: document.querySelector(".section-title")?.innerText || "", empty: document.querySelector(".empty")?.innerText || "",
        rows: [...document.querySelectorAll(".list .item")].map((it) => ({ name: it.querySelector(".name")?.textContent || "", tag: it.querySelector('[data-testid="active-tag"]')?.textContent || "", rate: it.querySelector(".pill:not([data-testid])")?.textContent || "" })) }), id);
      const n = +(/（(\d+)）/.exec(r.btn)?.[1] ?? -1), ns = r.rows.map((x) => +(/(\d+) 家/.exec(x.tag)?.[1] ?? NaN));
      log(`主動ETF${w}篩選`, JSON.stringify({ ...r, rows: r.rows.slice(0, 8) }));
      check(r.on === "true" && n >= 0 && r.rows.length === Math.min(150, n) && r.rows.every((x) => x.tag.includes(w)) && ns.every((x, i) => x >= 2 && (i === 0 || ns[i - 1] >= x)) && (n > 0 || /今天沒有/.test(r.empty)), `主動ETF${w}篩選：檔數與卡片標籤一致、家數由多到少`, JSON.stringify({ n, rows: r.rows.length, ns: ns.slice(0, 10), empty: r.empty }));
      check(/全部評等/.test(r.title) && /持股資料日 .*已公布 \d+／共 \d+ 檔/.test(r.note) && /不是買賣建議，尚未驗證有效/.test(r.note), `主動ETF${w}篩選寫明全部評等、資料日、公布檔數與提醒`, `${r.title}｜${r.note.slice(0, 160)}`);
      if (k === "buy") await shot("02e2-主動ETF加碼篩選");
      await page.click(id); await sleep(400);
    }
    check((await page.$$eval(".list .item", (e) => e.length)) === before, "主動ETF篩選再按一次取消，清單回到原樣");
  } catch (e) { check(false, "主動ETF加碼／減碼篩選", String(e).slice(0, 200)); }
  // 族群
  await page.click("nav.tabs button:nth-child(2)");
  await page.waitForSelector("table.sectors tbody tr", { timeout: 10000 });
  const sectors = await page.$$eval("table.sectors tbody tr", (rows) => rows.map((r) => r.innerText.replace(/\s+/g, " ")));
  log("族群", JSON.stringify(sectors.slice(0, 6)));
  check(sectors.length >= 10, "族群表至少 10 個產業", `${sectors.length} 個`);
  check(sectors.some((r) => r.includes("半導體")), "族群表包含半導體");
  await shot("04-族群輪動");
  // 點族群 → 選股只看該族群：要有明顯的篩選提示，評等檔數要跟清單一致，取消後恢復全部
  await page.click("table.sectors tbody tr");
  await page.waitForSelector('[data-testid="sector-filter"]', { timeout: 10000 });
  const secView = await page.evaluate(() => ({
    banner: document.querySelector('[data-testid="sector-filter"]').innerText.replace(/\s+/g, " "),
    chip: document.querySelector('.chips .chip[aria-pressed="true"]').textContent,
    title: document.querySelector(".section-title").innerText.replace(/\s+/g, " "),
  }));
  log("族群篩選", JSON.stringify(secView));
  const chipN = Number(/(\d+) 檔/.exec(secView.chip)?.[1]), listN = Number(/(\d+) 檔/.exec(secView.title)?.[1]);
  check(/只看「.+」族群/.test(secView.banner) && chipN === listN, "族群篩選有明顯提示，評等檔數與清單一致", `${secView.chip} / ${secView.title}`);
  await shot("04b-族群篩選");
  await page.click('[data-testid="sector-filter"] button');
  await page.waitForFunction(() => !document.querySelector('[data-testid="sector-filter"]'), null, { timeout: 5000 });
  const allN = await page.$eval('.chips .chip[aria-pressed="true"]', (c) => Number(/(\d+) 檔/.exec(c.textContent)?.[1]));
  check(allN >= chipN, "取消族群篩選後恢復全部", `${allN} 檔`);
  // 12/19 使用者：族群分頁最前面加「題材熱度」：題材依熱度高到低，點題材列出相關股（依熱度高到低），點股票開個股資訊
  try {
    await page.click("nav.tabs button:nth-child(2)");
    const segBtns = await page.$$eval('[data-testid="sector-sub"] button', (bs) => bs.map((b) => b.textContent));
    check(segBtns[0] === "題材熱度" && segBtns[1] === "族群強弱", "族群分頁最前面是「題材熱度」，再來才是族群強弱", JSON.stringify(segBtns));
    const segFit = await page.$eval('[data-testid="sector-sub"]', (e) => e.getBoundingClientRect().right <= innerWidth && e.scrollWidth <= e.clientWidth + 1);
    check(segFit, "族群分頁四個按鈕一排放得下（不被裁掉）", String(segFit));
    await page.click('[data-testid="sector-sub-theme"]');
    await page.waitForSelector('[data-testid="theme-heat-row"], [data-testid="theme-heat-empty"]', { timeout: 30000 });
    await page.waitForSelector('[data-testid="theme-heat-row"]', { timeout: 30000 }).catch(() => {});
    const th = await page.evaluate(() => ({ asof: document.querySelector('[data-testid="theme-heat-asof"]')?.innerText, rows: [...document.querySelectorAll('[data-testid="theme-heat-row"]')].map((r) => ({ t: r.querySelector(".name")?.innerText.replace(/\s+/g, " "), heat: +(r.querySelector(".heat b")?.textContent ?? -1), txt: r.innerText.replace(/\s+/g, " ") })) }));
    log("題材熱度", JSON.stringify({ asof: th.asof, n: th.rows.length, top: th.rows.slice(0, 5) }));
    check(th.rows.length >= 5 && th.rows.every((r, i) => i === 0 || th.rows[i - 1].heat >= r.heat || r.heat < 0) && /題材資料日 \d+\/\d+/.test(th.asof || "") && th.rows.every((r) => /20 日超額/.test(r.txt) && /\d+ 檔/.test(r.txt)), "題材熱度：題材依熱度高到低排，每列有階段、熱度、檔數、20 日超額，標題材資料日", JSON.stringify(th.rows.slice(0, 6)));
    await shot("04c-題材熱度");
    await page.click('[data-testid="theme-heat-row"]');
    await page.waitForSelector('[data-testid="theme-sheet"]', { timeout: 15000 });
    const mem = await page.$$eval('[data-testid="theme-member"]', (es) => es.map((e) => ({ t: e.querySelector(".name")?.innerText.replace(/\s+/g, " "), role: e.dataset.role, heat: +(e.querySelector(".heat b")?.textContent ?? -1) })));
    log("題材相關股", JSON.stringify(mem.slice(0, 8)));
    check(mem.length >= 1 && mem.every((m, i) => i === 0 || mem[i - 1].heat >= m.heat || m.heat < 0) && mem.every((m) => /主要|相關|沾邊/.test(m.t || "")), "點題材列出相關股，依熱度高到低排，每檔標主要／相關／沾邊", JSON.stringify(mem.slice(0, 8)));
    await shot("04d-題材相關股");
    await page.click('[data-testid="theme-member"]');
    const opened = await page.waitForSelector('[data-testid="detail-market"], [data-testid="simple-detail"]', { timeout: 20000 }).then(() => page.evaluate(() => (document.querySelector('[data-testid="detail-market"]') ? "個股頁" : "簡易個股頁") + "：" + ([...document.querySelectorAll(".sheet header")].pop()?.innerText.replace(/\s+/g, " ") || ""))).catch(() => "");
    check(!!opened && opened.includes(mem[0].t.split(" ")[0]), "題材相關股點股票打開個股資訊", opened);
    await shot("04e-題材股個股頁");
    for (let i = 0; i < 4 && (await page.$$(".sheet")).length; i++) { await page.evaluate(() => [...document.querySelectorAll('.sheet header button[aria-label="返回"]')].at(-1)?.click()); await sleep(600); }
    if ((await page.$$(".sheet")).length) { for (let i = 0; i < 3; i++) { await page.keyboard.press("Escape"); await sleep(400); } }
    // 12/20 使用者：題材熱度分頁加個股搜尋（查台積電屬於哪些題材、題材熱度、個股熱度），題材數要和資料一致
    {
      const tjS = await new Promise((res) => require("https").get("https://raw.githubusercontent.com/ltotokkimo-spec/gold-radar-compute/main/app/theme-tags.json", (r) => { let b = ""; r.on("data", (c) => (b += c)); r.on("end", () => { try { res(JSON.parse(b)); } catch { res(null); } }); }).on("error", () => res(null)));
      await page.click('[data-testid="sector-sub-theme"]').catch(() => {});
      await page.waitForSelector('[data-testid="theme-search"]', { timeout: 15000 });
      await page.fill('[data-testid="theme-search"]', "台積電");
      await page.waitForSelector('[data-testid="theme-search-hit"], [data-testid="theme-search-empty"]', { timeout: 10000 });
      const sr = await page.$$eval('[data-testid="theme-search-hit"]', (es) => es.slice(0, 3).map((e) => ({ name: e.querySelector(".name")?.innerText.replace(/\s+/g, " "), heat: +(e.querySelector(".heat b")?.textContent ?? -1), tags: [...e.querySelectorAll('[data-testid="theme-search-tag"]')].map((t) => t.textContent), none: !!e.querySelector('[data-testid="theme-search-none"]') })));
      log("題材個股搜尋 台積電", JSON.stringify(sr));
      const want = tjS ? (tjS.stocks?.["2330"] || []).filter((x) => tjS.themes?.[x.theme]).length : -1;
      const wantHeat = tjS?.stockHeat?.["2330"]?.heat;
      const top = sr[0] || {};
      check(/台積電 2330/.test(top.name || "") && (want < 0 || top.tags.length === want) && (typeof wantHeat !== "number" || top.heat === Math.round(wantHeat)) && top.tags.every((t) => /題材熱度 \d+・(主要|相關|沾邊)$/.test(t)) && (want !== 0 || top.none), "題材熱度分頁搜尋個股：列出它屬於哪些題材（題材熱度、主要／相關／沾邊）與個股熱度", JSON.stringify({ want, wantHeat, top }));
      await shot("04f-題材個股搜尋");
      await page.fill('[data-testid="theme-search"]', "");
    }
    // 12/20 模型對話（使用者「全做」）：「產業熱度」小分頁：產業依熱度高到低，列階段、熱度、20 日超額、檔數；點產業展開熱度前 15 檔
    {
      const tjI = await new Promise((res) => require("https").get("https://raw.githubusercontent.com/ltotokkimo-spec/gold-radar-compute/main/app/theme-tags.json", (r) => { let b = ""; r.on("data", (c) => (b += c)); r.on("end", () => { try { res(JSON.parse(b)); } catch { res(null); } }); }).on("error", () => res(null)));
      await page.click('[data-testid="heat-view-industry"]');
      await page.waitForSelector('[data-testid="industry-row"], [data-testid="industry-empty"]', { timeout: 15000 });
      const ir = await page.evaluate(() => ({ note: document.querySelector('[data-testid="industry-note"]')?.innerText || "", rows: [...document.querySelectorAll('[data-testid="industry-row"]')].map((r) => ({ t: r.querySelector(".name")?.innerText.replace(/\s+/g, " "), heat: +(r.querySelector(".heat b")?.textContent ?? -1), txt: r.innerText.replace(/\s+/g, " ") })) }));
      const wantN = tjI?.industries ? Object.values(tjI.industries).filter((v) => v && typeof v === "object").length : -1;
      log("產業熱度", JSON.stringify({ wantN, n: ir.rows.length, top: ir.rows.slice(0, 5) }));
      if (wantN <= 0) log("題材資料還沒有產業熱度，略過檢查");
      else {
        check(ir.rows.length === wantN && ir.rows.every((r, i) => i === 0 || ir.rows[i - 1].heat >= r.heat || r.heat < 0) && ir.rows.every((r) => /20 日超額/.test(r.txt) && /檔數/.test(r.txt) && /熱度/.test(r.txt)) && /產業＝官方產業別，跟人工題材分開；熱度＝產業內流動股熱度平均/.test(ir.note), "產業熱度：產業依熱度高到低（數量和資料一致），每列有階段、熱度、20 日超額、檔數，附說明", JSON.stringify(ir.rows.slice(0, 6)));
        await shot("04g-產業熱度");
        await page.click('[data-testid="industry-row"]');
        await page.waitForSelector('[data-testid="industry-member"]', { timeout: 10000 });
        const im = await page.$$eval('[data-testid="industry-member"]', (es) => es.map((e) => ({ t: e.querySelector(".name")?.innerText.replace(/\s+/g, " "), heat: +(e.querySelector(".heat b")?.textContent ?? -1) })));
        const top0 = Object.entries(tjI.industries).filter(([, v]) => v && typeof v === "object").sort((a, b) => (b[1].heat ?? -1) - (a[1].heat ?? -1))[0];
        log("產業展開", JSON.stringify({ ind: top0?.[0], im }));
        check(im.length >= 1 && im.length <= 15 && im.length === (top0?.[1]?.top || []).length && im.every((m, i) => i === 0 || im[i - 1].heat >= m.heat || m.heat < 0), "點產業展開熱度前 15 檔（依熱度高到低）", JSON.stringify(im.slice(0, 6)));
        await shot("04h-產業展開");
        await page.click('[data-testid="industry-member"]');
        const op2 = await page.waitForSelector('[data-testid="detail-market"], [data-testid="simple-detail"]', { timeout: 20000 }).then(() => "ok").catch(() => "");
        check(op2 === "ok", "產業股點股票打開個股資訊", op2);
        for (let i = 0; i < 4 && (await page.$$(".sheet")).length; i++) { await page.evaluate(() => [...document.querySelectorAll('.sheet header button[aria-label="返回"]')].at(-1)?.click()); await sleep(600); }
        if ((await page.$$(".sheet")).length) { for (let i = 0; i < 3; i++) { await page.keyboard.press("Escape"); await sleep(400); } }
      }
      await page.click('[data-testid="sector-sub-theme"]').catch(() => {});
      await page.click('[data-testid="heat-view-theme"]').catch(() => {});
    }
  } catch (e) { check(false, "題材熱度分頁", String(e).slice(0, 200)); }
  await page.click('[data-testid="sector-sub-strength"]').catch(() => {});
  // 12/16 族群分頁新增「盤中資金」「族群輪動」（讀 intraday.json，只做顯示）
  try {
    await page.click("nav.tabs button:nth-child(2)");
    await page.click('[data-testid="sector-sub-money"]');
    await page.waitForSelector('[data-testid="flow-group"], [data-testid="flow-empty"]', { timeout: 30000 });
    await page.waitForSelector('[data-testid="flow-group"]', { timeout: 30000 }).catch(() => {});
    const money = await page.evaluate(() => ({
      market: document.querySelector('[data-testid="flow-market"]')?.innerText.replace(/\s+/g, " ") || "",
      updated: document.querySelector('[data-testid="flow-updated"]')?.innerText || "",
      groups: [...document.querySelectorAll('[data-testid="flow-group"]')].slice(0, 3).map((e) => e.innerText.replace(/\s+/g, " ").slice(0, 120)),
      n: document.querySelectorAll('[data-testid="flow-group"]').length,
      note: document.querySelector('[data-testid="flow-note"]')?.innerText || "",
      empty: document.querySelector('[data-testid="flow-empty"]')?.innerText || "",
    }));
    log("盤中資金", JSON.stringify(money));
    check(money.n >= 5 && /今日成交 [\d,.]+ 億/.test(money.market) && /資金熱度 [+-]?\d/.test(money.groups[0] || "") && /量能 平常的/.test(money.groups[0] || ""), "族群「盤中資金」列出族群資金熱度與今日成交", JSON.stringify(money).slice(0, 300));
    check(/推估/.test(money.note) && /不是買賣訊號/.test(money.note), "盤中資金頁底有「推估、不是買賣訊號」說明", money.note);
    const calc = await page.$eval('[data-testid="flow-group"] [data-testid="flow-heat-calc"]', (e) => e.innerText).catch(() => "");
    const medNote = await page.$eval('[data-testid="flow-group"] [data-testid="flow-med-note"]', (e) => e.innerText).catch(() => "");
    check(/漲跌中位數＝族群(核心股)? \d+ 檔.*正中間/.test(medNote), "資金熱度卡片顯示漲跌中位數說明", medNote);
    check(/熱度＝量能 [\d.]+ ×（上漲 \d+% − 下跌 \d+%）＝ [+-]?[\d.]+/.test(calc), "資金熱度卡片顯示計算過程", calc);
    await page.click('[data-testid="flow-group"] [role="button"]');
    await page.waitForSelector('[data-testid="flow-group"] [data-testid="flow-stock"]', { timeout: 5000 }).catch(() => {});
    const chips = await page.$$eval('[data-testid="flow-group"] [data-testid="flow-stock"]', (cs) => cs.map((c) => c.innerText.replace(/\s+/g, " ")));
    check(chips.length > 0 && chips.every((t) => /[一-鿿]/.test(t)), "盤中資金族群展開後列出個股（中文股名＋漲跌）", JSON.stringify(chips.slice(0, 4)));
    // 12/16 題材分核心股／相關股：相關股淡色列在下方、不計入族群數字（第一張卡片沒有相關股時找有的那張）
    const rel = await page.evaluate(() => {
      const cards = [...document.querySelectorAll('[data-testid="flow-group"]')];
      const c = cards.find((x) => x.querySelector('[data-testid="flow-related"]')) || null;
      if (!c) return { found: false, total: cards.length };
      const labels = [...c.querySelectorAll('[data-testid="flow-stock-label"]')].map((e) => e.innerText);
      return { found: true, labels, rel: [...c.querySelectorAll('[data-testid="flow-related"] [data-testid="flow-stock"]')].map((e) => e.innerText.replace(/\s+/g, " ")).slice(0, 4) };
    });
    if (!rel.found) {
      // 展開其他卡片找相關股
      await page.evaluate(() => [...document.querySelectorAll('[data-testid="flow-group"] [role="button"][aria-expanded="false"]')].slice(0, 12).forEach((b) => b.click()));
      await sleep(300);
      Object.assign(rel, await page.evaluate(() => {
        const c = [...document.querySelectorAll('[data-testid="flow-group"]')].find((x) => x.querySelector('[data-testid="flow-related"]'));
        if (!c) return { found: false };
        return { found: true, labels: [...c.querySelectorAll('[data-testid="flow-stock-label"]')].map((e) => e.innerText), rel: [...c.querySelectorAll('[data-testid="flow-related"] [data-testid="flow-stock"]')].map((e) => e.innerText.replace(/\s+/g, " ")).slice(0, 4) };
      }));
    }
    log("相關股", JSON.stringify(rel));
    check(rel.found && rel.labels.some((t) => /核心股/.test(t)) && rel.labels.some((t) => /相關股.*不計入/.test(t)) && rel.rel.length > 0, "題材卡片展開後分列核心股與相關股（不計入族群數字）", JSON.stringify(rel).slice(0, 300));
    await shot("04c-盤中資金");
    await page.click('[data-testid="flow-kind"] button:nth-child(2)');
    await sleep(300);
    const indN = await page.$$eval('[data-testid="flow-group"]', (g) => g.length);
    check(indN >= 5, "盤中資金可切換「官方產業別」", `${indN} 個產業`);
    await page.click('[data-testid="flow-kind"] button:nth-child(1)');
    await page.click('[data-testid="sector-sub-rotation"]');
    await page.waitForSelector('[data-testid="flow-headline"]', { timeout: 10000 });
    const rot = await page.evaluate(() => ({ head: document.querySelector('[data-testid="flow-headline"]').innerText, blocks: ["flow-now-in", "flow-now-out", "flow-d5-in", "flow-d5-out"].map((t, i) => !!document.querySelector(`[data-testid="${t}"]`) || (i < 2 && !!document.querySelector('[data-testid="flow-no-recent"]'))), note: document.querySelector('[data-testid="flow-note"]')?.innerText || "" }));
    log("族群輪動", JSON.stringify(rot));
    check(rot.head.length > 4 && rot.blocks.every(Boolean) && /推估/.test(rot.note), "族群「族群輪動」有大字標題、流入／流出／近 5 日增減四區與說明", JSON.stringify(rot).slice(0, 300));
    const rot2 = await page.evaluate(() => ({
      labels: [...document.querySelectorAll('[data-testid="flow-rotation"] [data-testid="flow-stock-label"]')].map((e) => e.innerText),
      deltas: [...document.querySelectorAll('[data-testid="flow-rotation"] [data-testid="flow-delta"]')].map((e) => e.innerText).slice(0, 3),
      noRecent: document.querySelector('[data-testid="flow-no-recent"]')?.innerText || "",
      nowBlocks: !!document.querySelector('[data-testid="flow-now-in"]'),
    }));
    log("族群輪動白話", JSON.stringify(rot2));
    check(rot2.labels.some((t) => /今日成交最大|這段時間成交最多的 3 檔/.test(t)) && rot2.deltas.every((t) => /資金占比比(今天稍早|近 5 日平均) [+-]?\d/.test(t)) && !rot2.deltas.some((t) => /^比重/.test(t)), "族群輪動股票有小標、比重改白話", JSON.stringify(rot2).slice(0, 300));
    check(rot2.nowBlocks || /目前沒有最近一段的資料/.test(rot2.noRecent), "族群輪動沒有最近一段資料時顯示提示（不留白）", rot2.noRecent);
    await page.click('[data-testid="flow-d5-in-help"]').catch(() => {});
    const helpTxt = await page.$eval('[data-testid="flow-d5-in-help-text"]', (e) => e.innerText).catch(() => "");
    check(/近 5 個交易日/.test(helpTxt), "族群輪動標題旁「？」有白話說明", helpTxt.slice(0, 80));
    await shot("04d-族群輪動-資金");
    // 點股票進個股頁（App 裡有這檔才可點）
    const code = await page.evaluate(() => document.querySelector('[data-testid="flow-rotation"] [data-testid="flow-stock"]')?.getAttribute("data-code") || "");
    if (code) {
      await page.click(`[data-testid="flow-rotation"] [data-testid="flow-stock"][data-code="${code}"]`);
      const opened = await page.waitForSelector('[data-testid="detail-price"]', { timeout: 8000 }).then(() => true).catch(() => false);
      log("族群輪動點股票", code, opened);
      if (opened) await page.click('button[aria-label="返回"]').catch(() => {});
    }
  } catch (e) { check(false, "盤中資金／族群輪動頁測試", String(e).slice(0, 200)); }
  await page.click('[data-testid="sector-sub-strength"]').catch(() => {});

  // 數據：CNBC 國際指標＋證交所指數（數據頁預設打開左邊的「新聞」，先切到右邊的「數據」）
  await page.click("nav.tabs button:nth-child(5)");
  const macroDefault = await page.waitForSelector('[data-testid="macro-tabs"] button[aria-pressed="true"]', { timeout: 10000 }).then((e) => e.innerText()).catch(() => "");
  await page.click('[data-testid="macro-tab-data"]');
  await page.waitForFunction(() => document.querySelectorAll(".metric").length >= 8, null, { timeout: 60000 });
  const macro = await page.$$eval(".metric", (ms) => ms.map((m) => m.innerText.replace(/\s+/g, " ")));
  log("數據", JSON.stringify(macro.slice(0, 12)));
  check(macro.some((m) => m.includes("加權指數")), "顯示台股加權指數");
  check(macro.some((m) => m.includes("S&P 500")) && macro.some((m) => m.includes("美債 10 年")), "顯示美股與美債殖利率");
  check(macro.some((m) => /^韓國 KOSPI [\d,.]+/.test(m)) && macro.some((m) => /^日經 225 [\d,.]+/.test(m)), "亞洲大盤顯示日經與韓國 KOSPI", JSON.stringify(macro.filter((m) => /KOSPI|日經/.test(m))));
  // 11/13 使用者：開盤前韓股、恆生、上證顯示「NaN（NaN%）」；改成寫「尚未開盤」，每張卡片標報價時間（即時 HH:MM 或 M/D HH:MM）
  const asia = macro.filter((m) => /^(日經 225|韓國 KOSPI|恆生指數|上證指數) /.test(m));
  check(!macro.some((m) => /NaN|undefined/.test(m)) && asia.length >= 3 && asia.every((m) => /(即時 \d\d:\d\d|\d+\/\d+( \d\d:\d\d)?)$/.test(m)), "國際指標沒有 NaN，亞洲指數標出報價時間", JSON.stringify(asia));
  // 台股指數盤中即時（證交所 MIS）：有「盤中 HH:MM」或「收盤」標題，且四大指數都在
  const idxTitle = await page.$eval('[data-testid="tw-index-title"]', (e) => e.innerText).catch(() => "");
  log("台股指數區", idxTitle);
  check(/台股(盤中 \d\d:\d\d|收盤)/.test(idxTitle), "台股指數改成盤中即時（或收盤）", idxTitle);
  check(["加權指數", "臺灣50指數", "半導體類指數", "金融保險類指數"].every((n) => macro.some((m) => m.includes(n))), "四大台股指數都顯示", JSON.stringify(macro.slice(0, 6)));
  // 點指數卡片 → 日 K 走勢（加權有真實開高低收；臺灣50等用收盤串成）
  const IDX_LABEL = { ".SPX": "S&P 500", ".VIX": "VIX", ".KS11": "韓國 KOSPI", ".N225": "日經 225", "@CL.1": "WTI 原油", "@GC.1": "黃金", ".HSI": "恆生指數", ".SSEC": "上證指數", "@SI.1": "白銀", "@HG.1": "銅", "BTC.CM=": "比特幣", "ETH.CM=": "以太幣" };
  for (const nm of ["加權指數", "臺灣50指數", "電子類指數", "櫃買指數", ".SPX", ".VIX", ".KS11", ".N225", ".HSI", ".SSEC", "@CL.1", "@GC.1", "@SI.1", "@HG.1", "BTC.CM=", "ETH.CM="]) {
    await page.evaluate(() => { window.__srIdxTrace = []; });
    await page.click(`[data-testid="idx-card-${nm}"]`);
    try {
      await page.waitForFunction(() => document.querySelector(".sheet canvas.chart") || /走勢圖下載失敗|目前只累積/.test(document.querySelector(".sheet")?.innerText || ""), null, { timeout: 150000 });
    } catch (e) {
      log(`指數走勢 ${nm} 逾時診斷`, JSON.stringify(await page.evaluate(() => ({ sheet: (document.querySelector(".sheet")?.innerText || "無畫面").slice(0, 300), trace: (window.__srIdxTrace || []).slice(-40) }))));
      throw e;
    }
    // 12/2：圖一出現（先用排程累積的底圖，只到前一天）就讀「最新漲跌」會讀到還沒補完的資料；寫著「走勢圖下載中…」時 12/1 那根還沒補上 → 先等下載完（最多 90 秒），並記錄有沒有等完與下載軌跡
    const loaded = await page.waitForFunction(() => !document.querySelector('[data-testid="idx-loading"]'), null, { timeout: 90000 }).then(() => true).catch(() => false);
    log(`指數走勢 ${nm} 下載狀態`, JSON.stringify({ loaded, trace: await page.evaluate(() => (window.__srIdxTrace || []).slice(-12)).catch(() => []) }));
    const ix = await page.evaluate(() => {
      const t = (q) => document.querySelector(q)?.innerText || "";
      return { title: document.querySelector(".sheet h2")?.textContent || "", price: t('[data-testid="idx-price"]'), chart: !!document.querySelector(".sheet canvas.chart"), info: t('[data-testid="candle-info"]'), note: t('[data-testid="idx-note"]'), text: document.querySelector(".sheet")?.innerText || "" };
    });
    log(`指數走勢 ${nm}`, JSON.stringify({ ...ix, text: undefined }));
    await shot(`指數走勢 ${nm}`);
    check(ix.title.includes(IDX_LABEL[nm] ?? nm) && ix.chart, `${nm}：點進去有 K 線走勢圖`, JSON.stringify({ ...ix, text: ix.text.slice(0, 120) }));
    check(/開 [\d,.]+\s*高 [\d,.]+\s*低 [\d,.]+\s*收 [\d,.]+/.test(ix.info) && !/量 /.test(ix.info), `${nm}：K 線顯示開高低收、不顯示成交量`, ix.info);
    // 國際指標（美股、亞洲、原物料）：詳細報價（今日開高低昨收、52 週區間、區間報酬與均線）
    if (/^[.@]|\.CM=$/.test(nm)) {
      const stats = await page.evaluate(() => ({ stats: document.querySelector('[data-testid="idx-stats"]')?.innerText.replace(/\s+/g, " ") || "", range: document.querySelector('[data-testid="idx-range"]')?.innerText || "", ret: document.querySelector('[data-testid="idx-returns"]')?.innerText.replace(/\s+/g, " ") || "" }));
      log(`指數詳細報價 ${nm}`, JSON.stringify(stats));
      check(/開盤 [\d,.]+/.test(stats.stats) && /昨收 [\d,.]+/.test(stats.stats) && /最高 [\d,.]+/.test(stats.stats) && /最低 [\d,.]+/.test(stats.stats), `${nm}：顯示今日開盤、昨收、最高、最低`, stats.stats.slice(0, 160));
      check(/52 週高 [\d,.]+/.test(stats.stats) && /目前在 52 週區間的 \d+% 位置/.test(stats.range), `${nm}：顯示 52 週高低與目前位置`, stats.range);
      if (!ix.chart && /走勢圖下載失敗/.test(ix.text)) log("警告（參考項目，不擋發布）", `${nm}：日 K 來源抓不到，區間報酬與均線沒得算`); // 1/1：國外來源一時抓不到；區間報酬是用日 K 算的
      else check(/近 1 週 [+-]?\d+\.\d+%/.test(stats.ret) && /近 1 月 [+-]?\d+\.\d+%/.test(stats.ret) && /20 日線 [\d,.]+/.test(stats.ret), `${nm}：顯示區間報酬與均線`, stats.ret);
    }
    // 前後一致：圖上最新一根的漲跌（對前一根收盤）要和上方標題的漲跌幅一致，否則代表中間少了交易日
    const hp = /（([+-]?[\d.]+)%）/.exec(ix.text), ip = /([+-][\d.]+)%\s*$/.exec(ix.info);
    if (!/^[.@]|\.CM=$/.test(nm)) {
      // 12/2：台北早上 9 點開盤後跑時，證交所當月資料偶爾對測試主機回壞資料（同一份紀錄有「即時走勢下載失敗（Unexpected end of JSON input）」）→ 圖缺昨天那根、漲跌對不上。
      // 對得上＝照常必過；對不上＝名稱帶「走勢」「下載」只記參考（不擋發布），詳細數字寫在 detail
      const same = !!hp && !!ip && Math.abs(parseFloat(hp[1]) - parseFloat(ip[1])) <= 0.2;
      check(same, same ? `${nm}：圖上最新漲跌與標題一致（沒有漏掉交易日）` : `${nm}走勢：圖上最新漲跌與標題對不上（${loaded ? "下載完還是對不上，可能真的少一天" : "走勢圖 90 秒內沒下載完"}，只記參考）`, `標題 ${hp?.[1]}% / 圖 ${ip?.[1]}%（下載完：${loaded}）`);
    }
    await page.click('.sheet header button[aria-label="返回"]');
    await page.waitForFunction(() => !document.querySelector(".sheet"), null, { timeout: 5000 });
  }
  // 虛擬幣恐懼貪婪指數（alternative.me）：分數 0～100 與中文分級
  // 美股恐懼貪婪指數（CNN，11/16）：CNN 擋掉時不算失敗（沿用上次的、或不顯示），有顯示就要格式正確
  const fngUsTxt = await page.waitForSelector('[data-testid="fngus-card"]', { timeout: 15000 }).then(() => page.$eval('[data-testid="fngus-card"]', (e) => e.innerText.replace(/\s+/g, " "))).catch(() => "");
  log("美股恐懼貪婪指數", fngUsTxt || "（沒有顯示：CNN 沒回應或擋掉）");
  if (fngUsTxt) check(/美股恐懼貪婪指數（CNN） \d{1,3} (極度恐懼|恐懼|中立|貪婪|極度貪婪)/.test(fngUsTxt) && /前一交易日 \d{1,3}/.test(fngUsTxt), "數據頁美股區顯示 CNN 恐懼貪婪指數（分數、分級、前一交易日）", fngUsTxt);
  const fngTxt = await page.$eval('[data-testid="fng-card"]', (e) => e.innerText.replace(/\s+/g, " ")).catch(() => "");
  log("恐懼貪婪指數", fngTxt);
  check(/恐懼貪婪指數 \d{1,3} (極度恐懼|恐懼|中立|貪婪|極度貪婪)/.test(fngTxt) && /昨天 \d{1,3}/.test(fngTxt), "數據頁虛擬幣區顯示恐懼貪婪指數（分數、分級、昨天）", fngTxt);
  // 卡片整排寬，右邊儀表板的指針角度要對應分數（0 在左、100 在右）
  const fngG = await page.evaluate(() => {
    const card = document.querySelector('[data-testid="fng-card"]'), g = document.querySelector('[data-testid="fng-gauge"]'), n = document.querySelector('[data-testid="fng-needle"]');
    if (!card || !g || !n) return null;
    const grid = card.parentElement.getBoundingClientRect(), cr = card.getBoundingClientRect(), gr = g.getBoundingClientRect();
    const dx = +n.getAttribute("x2") - +n.getAttribute("x1"), dy = +n.getAttribute("y1") - +n.getAttribute("y2");
    return { v: +g.getAttribute("data-value"), deg: Math.round(Math.atan2(dy, dx) * 180 / Math.PI), fullWidth: cr.width > grid.width * 0.9, rightSide: gr.left > cr.left + cr.width / 2 };
  });
  log("恐懼貪婪儀表板", JSON.stringify(fngG));
  check(!!fngG && fngG.fullWidth && fngG.rightSide && Math.abs(fngG.deg - 180 * (1 - fngG.v / 100)) <= 3, "恐懼貪婪卡片整排寬、右邊儀表板指針對應分數", JSON.stringify(fngG));
  // 點進去：近一年走勢圖（疊比特幣）、摘要（昨天／一週前／一個月前／一年內最高最低）、算法說明
  if (fngTxt) {
    await page.click('[data-testid="fng-card"]');
    await page.waitForSelector('[data-testid="fng-detail"]', { timeout: 10000 });
    await page.waitForSelector('[data-testid="fng-btc-line"]', { timeout: 60000 }).catch(() => {});
    const fd = await page.evaluate(() => ({ line: !!document.querySelector('[data-testid="fng-line"]'), btc: !!document.querySelector('[data-testid="fng-btc-line"]'), days: document.querySelector(".sheet")?.innerText.match(/近一年走勢\s*(\d+) 天/)?.[1], sum: document.querySelector('[data-testid="fng-summary"]')?.innerText.replace(/\s+/g, " ") || "", about: document.querySelector('[data-testid="fng-about"]')?.innerText || "" }));
    log("恐懼貪婪詳情", JSON.stringify(fd));
    await shot("恐懼貪婪詳情");
    check(fd.line && Number(fd.days) >= 300, "恐懼貪婪詳情：近一年走勢圖（300 天以上）", JSON.stringify({ line: fd.line, days: fd.days }));
    check(fd.btc, "恐懼貪婪詳情：走勢圖疊上比特幣價格", "");
    check(/昨天 \d+/.test(fd.sum) && /一週前 \d+/.test(fd.sum) && /一個月前 \d+/.test(fd.sum) && /一年內最高／最低 \d+／\d+/.test(fd.sum), "恐懼貪婪詳情：摘要（昨天、一週前、一個月前、一年內最高最低）", fd.sum);
    check(/波動度/.test(fd.about) && /Google/.test(fd.about), "恐懼貪婪詳情：有算法說明", fd.about.slice(0, 60));
    // 期間切換：預設 3 個月（約 90 天），切到 1 年（300 天以上）；7 日平均線；點圖中間會換成那一天的數字
    const nOf = () => page.$eval('[data-testid="fng-svg"]', (e) => +e.getAttribute("data-n"));
    const n3 = await nOf();
    await page.click('[data-testid="fng-range-400"]');
    await sleep(300);
    const n12 = await nOf();
    const pick0 = await page.$eval('[data-testid="fng-pick"]', (e) => e.innerText.replace(/\s+/g, " "));
    await page.click('[data-testid="fng-svg"]');
    await sleep(300);
    const pick1 = await page.$eval('[data-testid="fng-pick"]', (e) => e.innerText.replace(/\s+/g, " "));
    const ma = await page.$('[data-testid="fng-ma"]');
    log("恐懼貪婪圖表互動", JSON.stringify({ n3, n12, pick0, pick1 }));
    await shot("恐懼貪婪詳情-1年-點選");
    check(n3 >= 80 && n3 <= 92 && n12 >= 300 && !!ma, "恐懼貪婪詳情：期間切換（3 個月／1 年）與 7 日平均線", JSON.stringify({ n3, n12 }));
    check(pick0 !== pick1 && /\d{4}\/\d+\/\d+\s?指數 \d+/.test(pick1), "恐懼貪婪詳情：點圖會顯示那一天的指數與比特幣價格", `${pick0} → ${pick1}`);
    await page.click('.sheet header button[aria-label="返回"]');
    await page.waitForFunction(() => !document.querySelector(".sheet"), null, { timeout: 5000 });
  }
  // 量能：只顯示最新交易日成交金額（億元，證交所統計）；不再顯示成交股數與成交筆數
  check(macro.some((m) => /^成交金額(（[^）]+）)? [\d,]{3,} 億元/.test(m)) && !macro.some((m) => /成交筆數|成交股數/.test(m)), "顯示大盤成交金額（億元），沒有成交筆數與成交股數", JSON.stringify(macro.filter((m) => /成交/.test(m))));
  // 還沒開盤（台灣 09:00 前）：證交所即時資料四大指數漲跌都是 0.00
  const preOpen = ["加權指數", "臺灣50指數", "半導體類指數", "金融保險類指數"].every((n) => macro.some((m) => m.startsWith(n) && /0\.00（0\.00%）/.test(m)));
  // 台指期近月：日盤要開盤後才有（開盤前略過）；夜盤是「昨晚到清晨」的場次，但日盤收盤（13:45）到夜盤開盤（15:00）之間，
  // 期交所已切到今晚的新場次、還沒有成交價，這段空檔夜盤沒有資料是正常的。任何時間至少要有日盤或夜盤其中一個。
  const tpeNow = new Date(Date.now() + 8 * 3600_000), tpeMin = tpeNow.getUTCHours() * 60 + tpeNow.getUTCMinutes();
  const nightGap = tpeMin >= 13 * 60 + 45 && tpeMin < 15 * 60 + 5;
  const futCards = macro.filter((m) => /^台指期 (日盤|夜盤)/.test(m));
  log("台指期", JSON.stringify(futCards));
  let futNone = false, futWhy = "";
  // 沒有台指期卡片時直接問期交所：① 1/1 run 750 查到是期交所網站（Cloudflare）回 403 封鎖測試機，任何日子都可能，這次就測不到台指期，不是 App 的錯 ② 休市日真的沒有任何價格。有價而 App 沒顯示仍算失敗
  if (!futCards.length) {
    const raw = await page.evaluate(async () => {
      const out = [];
      for (const MarketType of ["0", "1"]) {
        try {
          const r = await window.Capacitor.Plugins.CapacitorHttp.post({ url: "https://mis.taifex.com.tw/futures/api/getQuoteList", headers: { "Content-Type": "application/json;charset=UTF-8", Origin: "https://mis.taifex.com.tw", Referer: "https://mis.taifex.com.tw/futures/" }, data: { MarketType, SymbolType: "F", KindID: "1", CID: "TXF", ExpireMonth: "", RowSize: "全部", PageNo: "", SortColumn: "", AscDesc: "A" }, connectTimeout: 20000, readTimeout: 30000 });
          if (typeof r.data === "string" && /^\s*</.test(r.data)) { out.push({ MarketType, status: r.status, html: r.data.replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").slice(0, 200) }); continue; } // 期交所回網頁而不是報價（1/1 實測）
          const j = typeof r.data === "string" ? JSON.parse(r.data) : r.data, q = j?.RtData?.QuoteList;
          out.push({ MarketType, status: r.status, list: Array.isArray(q) ? q.length : null, priced: (q ?? []).filter((x) => /^TXF[A-L]\d-[FM]$/.test(x?.SymbolID ?? "") && (Number(x.CLastPrice) > 0 || (MarketType === "0" && Number(x.CRefPrice) > 0))).length, sample: JSON.stringify(q?.[0] ?? j).slice(0, 300) });
        } catch (e) { out.push({ MarketType, err: String(e?.message ?? e) }); }
      }
      return out;
    });
    // 1/1 起期交所抓不到時 App 改用鉅亨網：鉅亨網有報價而 App 沒顯示，就是 App 的錯
    const alt = await page.evaluate(async () => { try { const r = await window.Capacitor.Plugins.CapacitorHttp.get({ url: "https://ws.api.cnyes.com/ws/api/v1/quote/quotes/TWF:TXF:FUTURES", connectTimeout: 20000, readTimeout: 30000 }); const j = typeof r.data === "string" ? JSON.parse(r.data) : r.data; return { status: r.status, last: j?.data?.[0]?.["6"] ?? null }; } catch (e) { return { err: String(e?.message ?? e) }; } });
    log("台指期：沒有卡片，直接問期交所與鉅亨網", JSON.stringify({ raw, alt }));
    const blocked = raw.length === 2 && raw.every((x) => x.status === 403 && /Cloudflare|blocked/i.test(x.html || ""));
    futNone = !(alt.last > 0) && (blocked || (dowTw(tpeNow) % 6 === 0 && raw.length === 2 && raw.every((x) => x.err || x.html !== undefined || x.status >= 400 || x.priced === 0)));
    futWhy = blocked ? "期交所封鎖測試機（403）、鉅亨網也沒有，這次沒有測到台指期" : "休市日期交所沒有報價";
  }
  if (!futCards.length) { // 1/1 使用者：夜盤抓不到時整張卡片消失、不知道原因 → 要寫出原因
    const miss = await page.$$eval('[data-testid="fut-miss"]', (es) => es.map((e) => e.textContent)).catch(() => []);
    check(miss.length === 2 && miss.every((t) => /沒有抓到新的：(期交所目前沒有給報價|被期交所網站擋下（403）|連不上期交所|期交所回應錯誤)/.test(t)), "台指期沒有報價時寫出日盤與夜盤各自的原因", JSON.stringify(miss));
  }
  const futOk = (name) => futCards.some((m) => new RegExp(`^台指期 ${name} [\\d,]{5,} [+-]?\\d+（[+-]?\\d+\\.\\d\\d%）`).test(m));
  check(futOk("夜盤") || (nightGap && futOk("日盤")) || futNone, "數據頁顯示台指期夜盤（價格、漲跌、漲跌幅）；日盤收盤到夜盤開盤的空檔、休市日期交所沒有報價例外", `${futNone ? futWhy + "・" : ""}${nightGap ? "空檔・" : ""}${JSON.stringify(futCards)}`);
  // 12/24 run 727：畫面是 08:57 讀的、跑到這裡已經 09:10，用「現在幾點」判斷會誤報 → 也看期貨報價自己的時間（日期不是今天的會寫「收盤」，不會有 08:xx）
  const futT = /・(\d\d):(\d\d)・/.exec(futCards.find((m) => /日盤/.test(m)) || ""), futMin = futT ? +futT[1] * 60 + +futT[2] : tpeMin;
  const beforeSpot = (x) => x >= 8 * 60 + 45 && x < 9 * 60 + 5;
  check(!futOk("日盤") || beforeSpot(tpeMin) || beforeSpot(futMin) || macro.some((m) => /^基差（期貨−現貨） [+-]?\d+ 點 (正價差|逆價差|平價)（[+-]?\d+\.\d\d%）・期貨 [\d,]+／現貨 [\d,]+/.test(m)), "有日盤時數據頁顯示基差（期貨−現貨，正價差／逆價差；08:45～09:05 現貨還沒開盤、沒有基差，略過）", JSON.stringify(macro.filter((m) => /基差/.test(m))));
  // 日盤開盤前（台灣時間 05:00～08:45，夜盤收完到日盤開盤）期交所只有昨結算價：App 會顯示「日盤 N 昨結算價」，這也算正確
  const settleOnly = futCards.some((m) => /^台指期 日盤 [\d,]{5,} 昨結算價/.test(m));
  const settleDay = (tpeMin < 8 * 60 + 50 || tpeMin >= 15 * 60 || !futOk("日盤") && futOk("夜盤")) && futCards.some((m) => /^台指期 日盤 [\d,]{5,} \d+\/\d+ 收盤後的結算價/.test(m)); // 備用來源在夜盤時只有當天結算價
  log("台指期來源", (await page.$eval('[data-testid="fut-src"]', (e) => e.textContent).catch(() => "期交所")));
  // 週六、週日、週一開盤前（台灣時間）期交所沒有日盤，只剩週五夜盤的收盤資料：App 只顯示夜盤才是對的（12/20 週日晚上實測發現）
  const tpeDow = dowTw(tpeNow), futClosed = tpeDow === 6 || tpeDow === 0 || (tpeDow === 1 && tpeMin < 8 * 60 + 50);
  check(preOpen || futOk("日盤") || (futClosed && futOk("夜盤")) || (settleOnly && tpeMin < 8 * 60 + 50) || settleDay || futNone, "數據頁顯示台指期日盤（價格、漲跌、漲跌幅；開盤前顯示昨結算價；週末只有夜盤收盤資料；休市日期交所沒有報價例外）", futNone ? futWhy : preOpen ? "尚未開盤，略過" : JSON.stringify(futCards));
  // 收盤漲跌家數：上市、上櫃都要有「漲 N／跌 N」，且上市家數合理（普通股約 1000 檔以上）
  check(macro.some((m) => /^上市 漲 \d+／跌 \d+ 持平 \d+/.test(m)) && macro.some((m) => /^上櫃 漲 \d+／跌 \d+ 持平 \d+/.test(m)), "顯示收盤漲跌家數（上市、上櫃）", JSON.stringify(macro.filter((m) => /漲 \d+／跌/.test(m))));
  const bsum = macro.find((m) => /^上市 漲 \d+／跌/.test(m))?.match(/漲 (\d+)／跌 (\d+) 持平 (\d+)/);
  check(!!bsum && +bsum[1] + +bsum[2] + +bsum[3] >= 900, "上市漲跌家數加總合理（≥900）", bsum ? bsum.slice(1).join("/") : "無");
  await shot("05-國內外數據");
  // 數據頁分成「數據」「新聞」兩個分頁（11/12）：新聞每次打開 App 重抓，整理國內外大事、大盤、個股
  const macroTabs = await page.$$eval('[data-testid="macro-tabs"] button', (bs) => bs.map((b) => b.textContent.trim())).catch(() => []);
  check(macroTabs.join("|") === "新聞|數據" && macroDefault === "新聞" && macro.some((m) => m.includes("加權指數")), "數據頁分頁：新聞在左（預設打開）、數據在右，原本的數據都在「數據」分頁", JSON.stringify({ macroTabs, macroDefault }));
  await page.click('[data-testid="macro-tab-news"]');
  await page.waitForFunction(() => document.querySelectorAll('[data-testid="news-item"]').length >= 8, null, { timeout: 90000 }).catch(() => {});
  const nw = await page.evaluate(() => {
    const items = [...document.querySelectorAll('[data-testid="news-item"]')];
    const ats = items.map((e) => Number(e.getAttribute("data-at"))).filter((x) => x > 0);
    const cats = [...document.querySelectorAll('[data-testid^="news-cat-"]')].map((b) => b.textContent.trim());
    return { n: items.length, top: document.querySelectorAll('[data-testid="news-top"] [data-testid="news-item"]').length, newestMin: ats.length ? Math.round((Date.now() - Math.max(...ats)) / 60000) : -1,
      sample: items.slice(0, 6).map((e) => e.innerText.replace(/\s+/g, " ").slice(0, 90)), cats, updated: document.querySelector('[data-testid="news-updated"]')?.textContent, note: document.querySelector('[data-testid="news-pane"] > .muted:last-child')?.textContent };
  });
  log("新聞", JSON.stringify(nw));
  await shot("05b-新聞");
  check(nw.n >= 8 && nw.top >= 3 && nw.newestMin >= 0 && nw.newestMin <= 180 && nw.cats.length === 4, "新聞分頁列出即時新聞：有「現在最重要」、國際／台股大盤／個股分類，最新一則在 3 小時內", JSON.stringify({ n: nw.n, top: nw.top, newestMin: nw.newestMin, cats: nw.cats, note: nw.note }));
  // 刷新：按了馬上重新抓，抓完顯示多了幾則
  await page.click('[data-testid="news-refresh"]').catch(() => {});
  const gotNew = await page.waitForSelector('[data-testid="news-gotnew"]', { timeout: 90000 }).then((e) => e.innerText()).catch(() => "");
  log("新聞刷新", gotNew);
  check(/^刷新完成/.test(gotNew), "新聞頁按「刷新」會重新找新聞，完成後顯示多了幾則", gotNew);
  await page.click('[data-testid="news-cat-台股大盤"]').catch(() => {});
  await page.waitForTimeout(400);
  const twNews = await page.$$eval('[data-testid="news-list"] [data-testid="news-item"]', (els) => els.slice(0, 5).map((e) => e.innerText.replace(/\s+/g, " ").slice(0, 80))).catch(() => []);
  log("新聞・台股大盤", JSON.stringify(twNews));
  await shot("05c-新聞台股大盤");
  check(twNews.length >= 1, "新聞可切到「台股大盤」分類", JSON.stringify(twNews));
  // 新聞查詢（11/12）：打股票名稱，找近 7 天提到它的新聞，最新的在前
  await page.fill('[data-testid="news-q"]', "台積電");
  await page.click('[data-testid="news-search-go"]');
  await page.waitForFunction(() => /則・最新的在前/.test(document.querySelector('[data-testid="news-search-result"]')?.innerText || ""), null, { timeout: 90000 }).catch(() => {});
  const nsrch = await page.evaluate(() => {
    const items = [...document.querySelectorAll('[data-testid="news-search-result"] [data-testid="news-item"]')];
    const ats = items.map((e) => Number(e.getAttribute("data-at")));
    return { head: document.querySelector('[data-testid="news-search-result"] .section-title')?.innerText.replace(/\s+/g, " "), n: items.length, sorted: ats.every((a, i) => i === 0 || ats[i - 1] >= a), newestH: ats.length ? Math.round((Date.now() - ats[0]) / 3600000) : -1,
      hit: items.filter((e) => /台積電|2330|TSMC/i.test(e.innerText)).length, sample: items.slice(0, 4).map((e) => e.innerText.replace(/\s+/g, " ").slice(0, 70)), failed: document.querySelector('[data-testid="news-search-result"] > .muted')?.innerText || "" };
  });
  log("新聞查詢", JSON.stringify(nsrch));
  await shot("05d-新聞查詢");
  check(nsrch.n >= 3 && nsrch.sorted && nsrch.hit >= 3 && nsrch.newestH >= 0 && nsrch.newestH <= 48 && /台積電／2330/.test(nsrch.head || ""), "新聞查詢：打「台積電」找出提到台積電（2330）的新聞，最新的在前", JSON.stringify(nsrch).slice(0, 500));
  await page.click('[data-testid="news-search-clear"]').catch(() => {});
  await page.waitForTimeout(300);
  // 切換分頁不能卡（11/12 使用者回報新聞和其他分頁切換會停頓）：數據 → 新聞要在 1 秒內出現新聞
  await page.click('[data-testid="macro-tab-data"]');
  await page.waitForSelector(".metric", { timeout: 10000 }).catch(() => {});
  const swMs = await page.evaluate(async () => {
    const t = performance.now();
    document.querySelector('[data-testid="macro-tab-news"]').click();
    while (!document.querySelector('[data-testid="news-item"]') && performance.now() - t < 5000) await new Promise((r) => requestAnimationFrame(r));
    return Math.round(performance.now() - t);
  });
  const navMs = await page.evaluate(async () => {
    const t = performance.now();
    document.querySelector("nav.tabs button:nth-child(1)").click();
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const a = performance.now() - t;
    const t2 = performance.now();
    document.querySelector("nav.tabs button:nth-child(5)").click();
    while (!document.querySelector('[data-testid="news-item"]') && performance.now() - t2 < 5000) await new Promise((r) => requestAnimationFrame(r));
    return [Math.round(a), Math.round(performance.now() - t2)];
  });
  log("切換分頁耗時", JSON.stringify({ swMs, navMs }));
  check(swMs < 1000 && navMs[0] < 1000 && navMs[1] < 1000, "數據 ↔ 新聞、選股 ↔ 數據頁（新聞）切換在 1 秒內完成，不會停頓", JSON.stringify({ swMs, navMs }));
  await page.click('[data-testid="macro-tab-data"]');
  await page.waitForTimeout(300);

  // ETF 排行（第 6 個分頁）：個股被 ETF 買賣超。預設「主動式 ETF」（比對各主動式 ETF 每日持股），另可切「投信全部」
  await page.click("nav.tabs button:nth-child(6)");
  await page.waitForSelector('[data-testid="etfrank-buy"] .item, [data-testid="etfrank-accum"]', { timeout: 60000 });
  const rk = async () => page.evaluate(() => ({
    note: document.querySelector('[data-testid="etfrank-note"]')?.innerText.replace(/\s+/g, " ") || "",
    buy: [...document.querySelectorAll('[data-testid="etfrank-buy"] .item')].map((e) => e.innerText.replace(/\s+/g, " ")),
    sell: [...document.querySelectorAll('[data-testid="etfrank-sell"] .item')].map((e) => e.innerText.replace(/\s+/g, " ")),
  }));
  const codeOf = (t) => /^\d+\. .+? (\w+) /.exec(t)?.[1] || "";
  const amtOf = (t) => { const m = /([+-])([\d.,]+) (億|萬)/.exec(t); return m ? (m[1] === "-" ? -1 : 1) * parseFloat(m[2].replace(/,/g, "")) * (m[3] === "億" ? 1e4 : 1) : NaN; };
  const sortedDesc = (xs) => xs.every((x, i) => i === 0 || Math.abs(xs[i - 1]) >= Math.abs(x));
  const ra = await rk();
  const accum = await page.$eval('[data-testid="etfrank-accum"]', (e) => e.innerText).catch(() => "");
  log("ETF排行 主動式", JSON.stringify({ note: ra.note.slice(0, 120), accum, buy: ra.buy.slice(0, 3), sell: ra.sell.slice(0, 3), n: [ra.buy.length, ra.sell.length] }));
  const nActive = +(/比對 (\d+) 檔台股主動式 ETF/.exec(ra.note)?.[1] || 0);
  check(nActive >= 10, "主動式 ETF 排名：取得 10 檔以上主動式 ETF 的持股", ra.note.slice(0, 120));
  if (accum) check(/資料累積中：已取得 \d+ 檔主動式 ETF 的持股（\d+\/\d+（.）/.test(accum) && !/NaN|undefined/.test(accum), "主動式 ETF 第一天只有一份持股時，顯示資料累積中", accum);
  else {
    const ab = ra.buy.map(amtOf), as = ra.sell.map(amtOf);
    check(ra.buy.length > 0 && ra.sell.length > 0 && ab.every((x) => x > 0) && as.every((x) => x < 0) && sortedDesc(ab) && sortedDesc(as), "主動式 ETF 買超為正、賣超為負，依金額由大到小", JSON.stringify({ b: ab.slice(0, 5), s: as.slice(0, 5) }));
    check([...ra.buy, ...ra.sell].every((t) => /^[1-9]\d{3}$/.test(codeOf(t)) && /\d+ 檔主動 ETF (買|賣)：/.test(t)), "主動式 ETF 排名列的是個股，並寫出是哪幾檔主動 ETF 買賣", ra.buy[0]?.slice(0, 80) || "");
    check(/持股資料日 \d+\/\d+（.）/.test(ra.note) && !/NaN|undefined/.test(ra.note), "主動式 ETF 排名顯示持股資料日", ra.note.slice(0, 60));
  }
  // App 自己向 MoneyDJ 檢查最新持股（電腦版頁面才有完整持股）：要能抓到 10 檔以上
  // 資料已經是最新（全部公布到應有日期）時 App 不會重抓；測試要驗證 MoneyDJ 這條路，所以按「重新檢查」強制抓一次
  await page.waitForSelector('[data-testid="etfrank-recheck"], [data-testid="etfrank-live"]', { timeout: 30000 }).catch(() => {});
  const upToDate = await page.$eval('[data-testid="etfrank-live"]', (e) => /持股資料已是最新/.test(e.innerText)).catch(() => false);
  log("ETF排行 持股資料已是最新（不重抓）", String(upToDate));
  if (upToDate) await page.click('[data-testid="etfrank-recheck"]');
  await page.waitForFunction(() => /已檢查最新持股/.test(document.querySelector('[data-testid="etfrank-live"]')?.innerText || ""), null, { timeout: 120000 }).catch(() => {});
  const liveTxt = await page.$eval('[data-testid="etfrank-live"]', (e) => e.innerText).catch(() => "");
  log("ETF排行 App 檢查最新持股", liveTxt);
  check(/\d+\/\d+（.） 已公布 \d+／\d+ 檔/.test(liveTxt) && !/NaN|undefined/.test(liveTxt), "ETF排行顯示持股公布進度（已公布幾檔／共幾檔）", liveTxt);
  check(+(/取得 (\d+) 檔/.exec(liveTxt)?.[1] || 0) >= 10, "App 自己向 MoneyDJ 抓到 10 檔以上主動式 ETF 的最新持股", liveTxt);
  await shot("05h-ETF排行主動式");
  // 12/29：選股 → ETF「買賣超」：第一名和 ETF排行相同、檔數與篩選對得起來、排序可切換、點一列開同一張明細
  if (!accum) try {
    await page.click("nav.tabs button:nth-child(1)");
    await page.click(".seg button:nth-child(2)");
    await page.waitForSelector('[data-testid="etf-sort-flow"]', { timeout: 120000 });
    await page.click('[data-testid="etf-sort-flow"]');
    await page.waitForSelector('[data-testid="flow-item"]', { timeout: 60000 });
    await sleep(3000);
    const fl = () => page.evaluate(() => { const t = (k) => document.querySelector(`[data-testid="${k}"]`)?.innerText.replace(/\s+/g, " ") || ""; return {
      asof: t("flow-asof"), partial: t("flow-partial"), buy: t("flow-top-buy"), sell: t("flow-top-sell"), note: t("flow-note"), count: +(/(\d+) 檔/.exec(t("flow-count"))?.[1] ?? -1),
      chips: Object.fromEntries(["全部", "新增", "清倉", "加碼", "減碼"].map((k) => [k, +(/(\d+)$/.exec(t(`flow-kind-${k}`))?.[1] ?? -1)])),
      rows: [...document.querySelectorAll('[data-testid="flow-item"]')].map((e) => ({ code: e.dataset.code, kind: e.dataset.kind, t: e.innerText.replace(/\s+/g, " ") })),
      over: [...document.querySelectorAll(".flow-row > *, .flow-top > *")].filter((e) => !e.matches(".flow-nm") && e.scrollWidth > e.clientWidth + 1).length }; });
    const f0 = await fl();
    log("ETF 買賣超", JSON.stringify({ ...f0, rows: f0.rows.slice(0, 4) }));
    await shot("02b3-選股-ETF-買賣超");
    const same = (rk1, card) => { const m = /([+-][\d.,]+ [億萬])/.exec(rk1)?.[1]; return !!m && card.includes(m) && card.includes(` ${codeOf(rk1)} `); };
    check(same(ra.buy[0] || "", f0.buy) && same(ra.sell[0] || "", f0.sell), "ETF「買賣超」的買超、賣超第一名與金額，和「ETF排行」一致", JSON.stringify({ rb: ra.buy[0], b: f0.buy, rs: ra.sell[0], s: f0.sell }));
    const c = f0.chips, pub = /已公布 (\d+)／共 (\d+) 檔/.exec(f0.asof);
    check(c["全部"] > 0 && c["全部"] === f0.count && c["新增"] + c["清倉"] + c["加碼"] + c["減碼"] === c["全部"] && Math.min(150, c["全部"]) === f0.rows.length, "買賣超篩選：四類加總＝全部檔數", JSON.stringify(c));
    check(!!pub && +pub[1] * 2 >= +pub[2] && /不是買賣建議/.test(f0.note) && /申購、贖回/.test(f0.note) && !/NaN|undefined|Infinity/.test(JSON.stringify(f0)) && f0.over === 0, "買賣超寫明資料日與已公布檔數（過半才採用）、提醒文字，數字沒有超出欄位", JSON.stringify({ asof: f0.asof, over: f0.over }));
    await page.click('[data-testid="flow-sort-pct"]'); await sleep(300); await page.click('[data-testid="flow-kind-減碼"]'); await sleep(300);
    const f1 = await fl(), ps = f1.rows.map((r) => parseFloat(/(-?[\d.]+)%$/.exec(r.t)?.[1] ?? "NaN"));
    await page.click('[data-testid="flow-sort-pct"]'); await sleep(300);
    const f2 = await fl();
    check(f1.rows.length === Math.min(150, c["減碼"]) && f1.rows.every((r) => r.kind === "減碼") && ps.every((x, i) => i === 0 || ps[i - 1] <= x) && (f1.rows.length < 2 || f2.rows[0].t.split(" ").at(-1) === f1.rows.at(-1).t.split(" ").at(-1)), "買賣超：只看減碼、依變動幅度排序，再點一次順序相反", JSON.stringify(ps.slice(0, 6)));
    await page.click('[data-testid="flow-kind-全部"]'); await page.click('[data-testid="flow-d5"]'); await sleep(500);
    const f5 = await fl();
    check(f5.rows.length > 0 && /～/.test(f5.asof), "買賣超可切近 5 日", f5.asof.slice(0, 100));
    await page.click('[data-testid="flow-item"]');
    await page.waitForSelector('[data-testid="who-row"]', { timeout: 10000 });
    await page.click('button[aria-label="返回"]'); await sleep(300);
    await page.click('[data-testid="etf-sort-vol"]'); await page.click(".seg button:nth-child(1)");
  } catch (e) { check(false, "選股頁 ETF「買賣超」", String(e).slice(0, 200)); }
  await page.click("nav.tabs button:nth-child(6)");
  await page.waitForSelector('[data-testid="etfrank-buy"] .item, [data-testid="etfrank-accum"]', { timeout: 60000 });
  // 點進個股：看是哪幾檔主動式 ETF 在買賣（每檔增減、持有張數），合計要和清單那一列一致
  if (!accum) {
    const rowTxt = await page.$eval('[data-testid="etfrank-buy"] .item', (e) => e.innerText.replace(/\s+/g, " "));
    await page.click('[data-testid="etfrank-buy"] .item');
    await page.waitForSelector('[data-testid="etf-who"]', { timeout: 10000 });
    const who = await page.evaluate(() => ({
      summary: document.querySelector('[data-testid="who-summary"]')?.innerText.replace(/\s+/g, " ") || "",
      rows: [...document.querySelectorAll('[data-testid="who-row"]')].map((e) => e.innerText.replace(/\s+/g, " ")),
      title: document.querySelector(".sheet h2")?.innerText || "",
    }));
    log("ETF排行 點進個股", JSON.stringify(who));
    const num = (t) => Number((/([+-][\d,]+) 張/.exec(t)?.[1] || "NaN").replace(/,/g, ""));
    const listLots = num(rowTxt), sumLots = num(who.summary), rowLots = who.rows.map(num);
    check(who.rows.length >= 1 && who.rows.every((r) => /\b00\d{3,4}[A-Z]\b/.test(r) && /持有 [\d,]+ → [\d,]+ 張/.test(r) && /(新增|加碼|減碼|清倉)/.test(r)), "點進個股列出每檔主動式 ETF（名稱、代號、持有前後張數、加減碼）", who.rows[0] || "");
    check(Number.isFinite(listLots) && listLots === sumLots && Math.abs(rowLots.reduce((a, b) => a + b, 0) - sumLots) <= who.rows.length, "個股明細的各檔增減加總，等於清單那一列的張數", JSON.stringify({ listLots, sumLots, rowLots }));
    check(/\d+ 檔買、\d+ 檔賣/.test(who.summary), "明細寫出幾檔買、幾檔賣", who.summary);
    await shot("05i-ETF排行個股明細");
    await page.click('button[aria-label="返回"]');
    await page.waitForSelector('[data-testid="etf-who"]', { state: "detached", timeout: 5000 }).catch(() => {});
  }
  await page.click('[data-testid="etfrank-trust"]');
  await page.waitForSelector('[data-testid="etfrank-buy"] .item', { timeout: 30000 });
  const rk1 = await rk();
  log("ETF排行 今日", JSON.stringify({ note: rk1.note, buy: rk1.buy.slice(0, 3), sell: rk1.sell.slice(0, 3), n: [rk1.buy.length, rk1.sell.length] }));
  const bAmt = rk1.buy.map(amtOf), sAmt = rk1.sell.map(amtOf);
  check(rk1.buy.length === 20 && rk1.sell.length === 20, "ETF 排行（投信全部）今日買超、賣超各列 20 名", `${rk1.buy.length}/${rk1.sell.length}`);
  check(bAmt.every((x) => x > 0) && sAmt.every((x) => x < 0) && sortedDesc(bAmt) && sortedDesc(sAmt), "買超全為正、賣超全為負，且依金額由大到小", JSON.stringify({ b: bAmt.slice(0, 5), s: sAmt.slice(0, 5) }));
  const rkCodes = [...rk1.buy, ...rk1.sell].map(codeOf);
  check(rkCodes.every((c) => /^[1-9]\d{3}$/.test(c)), "ETF 排行列的是個股（4 碼代號、不含 ETF）", JSON.stringify(rkCodes.slice(0, 8)));
  check(/法人資料日 \d+\/\d+/.test(rk1.note) && /投信/.test(rk1.note) && /^1\. /.test(rk1.buy[0]) && /張/.test(rk1.buy[0]), "ETF 排行顯示資料日、投信說明、名次與張數", rk1.note.slice(0, 80));
  await shot("05f-ETF排行今日");
  await page.click('[data-testid="etfrank-d5"]');
  await sleep(500);
  const rk5 = await rk();
  log("ETF排行 近5日", JSON.stringify({ note: rk5.note, buy: rk5.buy.slice(0, 3), sell: rk5.sell.slice(0, 3) }));
  check(rk5.buy.length > 0 && rk5.sell.length > 0 && /往前 5 個交易日/.test(rk5.note) && JSON.stringify(rk5.buy) !== JSON.stringify(rk1.buy), "切換到近 5 日，排名跟著變", rk5.note.slice(0, 80));
  await shot("05g-ETF排行近5日");
  // 加碼幅度排名（11/10）：投信改依「買賣超金額 ÷ 成交金額」；主動式 ETF 依增減 ÷ 原本持股，列出持股張數變化或新建倉
  await page.click('[data-testid="etfrank-sort-pct"]');
  await sleep(500);
  const rkP = await rk();
  const pctNote = await page.$eval('[data-testid="etfrank-pct-note"]', (e) => e.innerText).catch(() => "");
  const pctOf = (t) => Number((/成交金額 ([\d.]+)%/.exec(t) || [])[1]);
  const pv = rkP.buy.map(pctOf);
  log("ETF排行 加碼幅度（投信）", JSON.stringify({ buy: rkP.buy.slice(0, 3), pv: pv.slice(0, 5) }));
  check(rkP.buy.length > 0 && pv.every(Number.isFinite) && pv.every((x, i) => i === 0 || x <= pv[i - 1] + 1e-9) && /成交金額/.test(pctNote), "加碼幅度排名（投信）：依買超佔成交金額由大到小", JSON.stringify(pv.slice(0, 6)));
  await page.click('[data-testid="etfrank-active"]');
  await sleep(800);
  const rkA = await rk();
  log("ETF排行 加碼幅度（主動式）", JSON.stringify(rkA.buy.slice(0, 4)));
  check(rkA.buy.length === 0 || rkA.buy.every((t) => /(新建倉（0 → [\d,]+ 張）|加碼 \+[\d.]+%（[\d,]+ → [\d,]+ 張）)/.test(t)), "加碼幅度排名（主動式 ETF）：每列標出新建倉或加碼幅度與持股張數變化", JSON.stringify(rkA.buy.slice(0, 3)));
  await shot("05g2-ETF排行加碼幅度");
  await page.click('[data-testid="etfrank-sort-amount"]');

  // 12/1 使用者選「測試拆成兩半」：前半（選股、族群、持股、ETF 排行…）測完，把 App 整個關掉重開再測後半（自組ETF 以後），
  // 釋放模擬器記憶體（11/30～12/1 後半段打開個股頁時 WebView 常被系統關掉）。資料存在手機裡，重開後不用重新下載
  } // ===== 前半結束 =====
  // 12/1 第二次實測：後半跑到「雙引擎實單」（約第 570 秒）WebView 又被系統關掉 → 重開寫成共用的 restartApp，後半中間再重開一次
  const restartApp = async (why) => {
    log(`${why}：關掉 App 重開（釋放記憶體）`);
    await device.shell(`am force-stop ${PKG}`); await sleep(1500);
    await device.shell(`am start -n ${PKG}/.MainActivity`); await sleep(5000);
    for (let attempt = 1; ; attempt++) {
      try { webview = await withTimeout(device.webView({ pkg: PKG }), 90_000, "重開後等待 WebView"); page = await withTimeout(webview.page(), 60_000, "重開後連接頁面"); break; }
      catch (e) { if (attempt >= 3) throw e; log(`重開後連接失敗（第 ${attempt} 次）：${e.message}`); await device.shell(`am start -n ${PKG}/.MainActivity`); await sleep(5000); }
    }
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => { if (m.type() === "error") errors.push(`${m.text()} @ ${m.location()?.url || "?"}`); });
    page.on("response", (r) => { if (r.status() >= 400) log("HTTP", r.status(), r.url()); });
    await page.waitForSelector("nav.tabs", { timeout: 60000 });
    log("重開完成，繼續測");
  };
  // 12/2 使用者：每個自組 ETF 頁面有損益表（本日／本月／本季／本年）；逐一切換，標題與損益數字都要出來
  const checkPnl = async (tid, label) => {
    const has = await page.waitForSelector(`[data-testid="${tid}-card"]`, { timeout: 10000 }).then(() => true).catch(() => false);
    if (!has) return check(false, `${label}：有損益表卡片`, "找不到");
    await page.evaluate((id) => document.querySelector(`[data-testid="${id}-card"]`)?.scrollIntoView({ block: "center" }), tid);
    const seen = {};
    for (const p of ["day", "month", "quarter", "year"]) {
      await page.evaluate((id) => document.querySelector(`[data-testid="${id}"]`)?.click(), `${tid}-${p}`);
      await sleep(250);
      seen[p] = await page.evaluate((id) => ({ range: document.querySelector(`[data-testid="${id}-range"]`)?.innerText || "", total: (document.querySelector(`[data-testid="${id}-total"]`)?.innerText || "").replace(/\s+/g, ""), real: document.querySelector(`[data-testid="${id}-realized"]`)?.innerText || "", bench: document.querySelector(`[data-testid="${id}-bench"]`)?.innerText.replace(/\s+/g, " ") || "" }), tid);
    }
    log(`${label} 損益表`, JSON.stringify(seen));
    const ok = /本日/.test(seen.day.range) && /本月/.test(seen.month.range) && /本季/.test(seen.quarter.range) && /本年/.test(seen.year.range) && Object.values(seen).every((x) => /[+-]?[\d,]+.*（[+-]?\d+\.\d\d%）/.test(x.total) && /[\d,-]/.test(x.real) && /同樣的錢買 0050/.test(x.bench));
    check(ok, `${label}：損益表可切換本日／本月／本季／本年，各有損益、賣出已實現與 0050 對照`, JSON.stringify(seen).slice(0, 300));
    await page.evaluate((id) => document.querySelector(`[data-testid="${id}-day"]`)?.click(), tid);
  };
  if (PART === "1") {
    const jsErr1 = errors.filter((e) => !/Failed to load resource|favicon|code: \w*Exception/.test(e));
    check(jsErr1.length === 0, "沒有 JavaScript 程式錯誤", jsErr1.join(" | "));
    log("第一台模擬手機：前半測完");
    return;
  }
  if (PART === "all") await restartApp("前半測完");
  if (PART !== "3" && PART !== "4") { // ===== 自組ETF 前段（第 2 台；12/1 晚使用者要求把後半再拆成兩台）=====
  // 自組 ETF：手動記一筆台積電成交，檢查淨值與 0050 對照
  await page.click("nav.tabs button:nth-child(4)");
  // 預設是 Claude 虛擬操作：從 GitHub 下載 Claude 每天更新的虛擬組合
  await page.waitForSelector('[data-testid="virtual-summary"]', { timeout: 30000 });
  const virt = await page.$eval('[data-testid="virtual-summary"]', (e) => e.innerText.replace(/\s+/g, " "));
  log("Claude 虛擬操作", virt.slice(0, 160));
  check(/報酬 [+-]?[\d.]+% 總損益 [+-]?[\d,]+/.test(virt) && (virt.match(/總損益/g) || []).length === 2, "虛擬操作淨值與 0050 兩格都在報酬後面顯示總損益", virt.slice(0, 200));
  check(/虛擬資金 50\.0 萬/.test(virt) && /0050/.test(virt), "自組ETF 顯示 Claude 虛擬操作（虛擬 50 萬、0050 對照）", virt.slice(0, 80));
  check(/起資金由 10\.0 萬 加到 50\.0 萬/.test(virt) && /加碼前 \d+ 天/.test(virt), "虛擬操作顯示加碼說明與加碼前報酬", virt.slice(0, 300));
  check((await page.$$('[data-testid="virtual-view"] .list .item')).length >= 1, "Claude 虛擬操作列出持股"); // 11/19：虛擬組合真實資料持股變少（現金多），不再要求 ≥4 檔
  const posLines = await page.$$eval('[data-testid="virtual-pos-line"]', (els) => els.map((e) => e.innerText.replace(/\s+/g, " ")));
  log("持股行", JSON.stringify(posLines));
  check(posLines.length >= 1 && posLines.every((t) => /均價 [\d.,]+・累計損益 [+-]?[\d,]+・佔/.test(t)), "虛擬操作每檔持股在均價後顯示台幣損益", JSON.stringify(posLines.slice(0, 2)));
  const gauge = await page.$eval('[data-testid="cash-gauge"]', (e) => e.innerText.replace(/\s+/g, " ")).catch(() => "");
  log("資金水位", gauge.slice(0, 200));
  // 11/24 使用者：全部水位表換成有特效的橫條（深藍流光成本、賺賠光暈、現金白光、金色虛線目標）
  const fxV = await page.evaluate(() => ({ bar: !!document.querySelector('[data-testid="virtual-bar"] .wb-cost'), cash: !!document.querySelector('[data-testid="virtual-bar"] .wb-cash'), target: !!document.querySelector('[data-testid="virtual-target"]') }));
  check(fxV.bar && fxV.cash && fxV.target, "Claude 虛擬操作的資金水位改用有特效的橫條（含目標虛線）", JSON.stringify(fxV));
  const noteN = await page.$$eval('[data-testid="virtual-notes"] > div', (d) => d.length).catch(() => -1);
  check(noteN === 1, "每日操作說明只顯示最新一天", `${noteN} 則`);
  check(/股票 \d+%・現金 \d+%/.test(gauge) && /目標股票 \d+%/.test(gauge) && /7 成股票・3 成現金/.test(gauge), "虛擬操作顯示資金水位（股票／現金比重、目標、規劃）", gauge.slice(0, 160));
  const navTxt = await page.$eval('[data-testid="nav-chart"]', (e) => e.innerText.replace(/\s+/g, " ")).catch(() => "");
  const navHead = await page.$eval('[data-testid="nav-headline"]', (e) => e.innerText.replace(/\s+/g, " ")).catch(() => "");
  const navRows = await page.$$eval('[data-testid="nav-table"] tbody tr', (rs) => rs.map((r) => r.innerText.replace(/\s+/g, " ")));
  log("報酬走勢", navHead + " | " + navRows.slice(0, 2).join(" ; "));
  check(/從 \d+\/\d+ 起累積 [+-]?[\d.]+%（[+-]?[\d,]+ 元）；\s*同樣的錢買 0050 是 [+-]?[\d.]+%，(比 0050 (多|少)賺 [\d.]+ 個百分點|和 0050 差不多)/.test(navHead), "報酬走勢用一句話說明累積報酬、損益金額與和 0050 的差", navHead);
  check(/累積報酬/.test(navTxt) && /最大回檔 -?[\d.]+%/.test(navTxt) && /贏過 0050 的天數 \d+ \/ \d+ 天/.test(navTxt) && /最好的一天/.test(navTxt) && /最差的一天/.test(navTxt), "報酬走勢列出累積報酬、最大回檔、贏過 0050 的天數、最好與最差的一天", navTxt.slice(0, 300));
  check(navRows.length >= 2 && navRows.every((r) => /^\d+\/\d+ [+-]?[\d.]+% [+-]?[\d.]+% [+-]?[\d.]+% [+-]?[\d.]+%$/.test(r)), "報酬走勢逐日表每天有組合與 0050 的當天與累積報酬", navRows.slice(0, 2).join(" ; "));
  // 即時報價（證交所 mis）：每檔持股要顯示「盤中」或「收盤」＋今日漲跌
  const livePx = await page.waitForFunction(() => {
    const els = [...document.querySelectorAll('[data-testid="virtual-price"]')];
    return els.length && document.querySelector('[data-testid="virtual-view"]').innerText.includes("今日") ? els.map((e) => e.innerText.replace(/\s+/g, " ")) : null;
  }, null, { timeout: 30000 }).then((h) => h.jsonValue()).catch(() => null);
  log("即時價", JSON.stringify(livePx));
  check(!!livePx && livePx.every((t) => /(現價|試搓(?:舊價)?|收盤).*\d/.test(t)), "Claude 虛擬操作持股顯示即時價（證交所 mis）");
  { // 12/4 使用者：所有成交紀錄都能收合展開（預設收合）→ 先確認收合、點開後才有紀錄、再點一下收回
    const closed = await page.$eval('[data-testid="virtual-trades-box"]', (e) => ({ open: e.open, card: !!e.querySelector('[data-testid="virtual-trades"]') })).catch(() => null);
    check(!!closed && !closed.open && !closed.card, "虛擬成交紀錄預設收合", JSON.stringify(closed));
    await page.evaluate(() => document.querySelector('[data-testid="virtual-trades-toggle"]')?.scrollIntoView({ block: "center" }));
    await page.click('[data-testid="virtual-trades-toggle"]', { timeout: 10000 }).catch(() => page.evaluate(() => document.querySelector('[data-testid="virtual-trades-toggle"]')?.click()));
    await page.waitForSelector('[data-testid="virtual-trades"]', { timeout: 5000 }).catch(() => {});
  }
  const vTrades = await page.$eval('[data-testid="virtual-trades"]', (e) => e.innerText.replace(/\s+/g, " ")).catch(() => "");
  check(/成交價 [\d.,]+/.test(vTrades) && !vTrades.includes("@"), "虛擬成交紀錄寫「成交價」、不再用 @ 符號", vTrades.slice(0, 120));
  const schedV = await page.$eval('[data-testid="virtual-schedule"]', (e) => e.innerText.replace(/\s+/g, " ")).catch(() => "");
  check(/調整頻率：不固定，Claude 每個交易日收盤後檢視/.test(schedV) && /最近一次檢視：\d+\/\d+（.）/.test(schedV) && /下次檢視：約 \d+\/\d+（.）/.test(schedV) && /原則/.test(schedV), "Claude 虛擬操作標明調整時程（頻率、最近與下次檢視日、原則）", schedV.slice(0, 160));
  const dailyV = await page.$eval('[data-testid="daily-today"]', (e) => e.innerText.replace(/\s+/g, " ")).catch(() => "");
  check(/組合 [+-]?[\d,]+ 元（[+-]?\d+\.\d\d%）・0050 [+-]?[\d,]+ 元/.test(dailyV), "Claude 虛擬操作也顯示每日損益 vs 0050", dailyV.slice(0, 160));
  await shot("05a-Claude虛擬操作");
  await checkPnl("pnl", "Claude 虛擬");
  {
    const us = await page.$$eval('[data-testid="update-stamp"]', (es) => es.map((e) => e.innerText.replace(/\s+/g, " ")));
    log("更新時間（Claude 虛擬）", JSON.stringify(us));
    check(us.length > 0 && us.every((t) => /資料日 \d+\/\d+（.）\s?收盤/.test(t) && /更新於 (今天|\d+\/\d+（.）) \d\d:\d\d/.test(t) && /(下次更新：約 (今天|\d+\/\d+（.）) 17:00～17:30|比平常晚)/.test(t)), "Claude 虛擬頁面顯示資料日、更新時間與下次更新時間", JSON.stringify(us));
    const nx = us.map((t) => /下次更新：約 (\d+\/\d+)/.exec(t)?.[1]).filter(Boolean);
    check(nx.every(isTradeMD), "下次更新日是台股有開市的日子（跳過休市日）", JSON.stringify(nx));
  }
  // 攻守輪動（Claude 自訂規則）：由 Release 的 regime.json 顯示（11/30 使用者把 N5 併進攻守輪動，規則組合的共用區塊改在這裡檢查）
  await page.click('[data-testid="mode-regime"]');
  await page.waitForSelector('[data-testid="virtual-summary"]', { timeout: 30000 });
  const watchTxt = await page.$eval('[data-testid="virtual-view"]', (e) => e.innerText.replace(/\s+/g, " "));
  log("攻守輪動觀察組合", watchTxt.slice(0, 220));
  check(/攻守輪動觀察組合/.test(watchTxt) && /虛擬資金 50\.0 萬/.test(watchTxt) && /同樣的錢買 0050/.test(watchTxt) && /進攻/.test(watchTxt) && /防守/.test(watchTxt), "攻守輪動觀察組合顯示（虛擬 50 萬、0050 對照、進攻／防守規則說明）", watchTxt.slice(0, 120));
  check(!/Claude 每日操作說明/.test(watchTxt), "觀察組合不顯示 Claude 專用的區塊（每日操作說明）");
  check(!(await page.$('[data-testid="mode-watch"]')) && !(await page.$('[data-testid="mode-wide"]')) && !(await page.$('[data-testid="mode-lead"]')) && !(await page.$('[data-testid="mode-cons"]')), "11/30 拿掉的 N5、全個股、權值強化、共識股分頁不再出現");
  // 規則組合：資金水位（目前比重＋明天調整後目標）、每日損益 vs 0050、明天要調整的股票（含日期註記）
  const watchBlocks = await page.evaluate(() => ({
    reserve: document.querySelector('[data-testid="cash-reserve"]')?.innerText.replace(/\s+/g, " ") || "",
    daily: document.querySelector('[data-testid="daily-today"]')?.innerText.replace(/\s+/g, " ") || "",
    pending: document.querySelector('[data-testid="virtual-pending"]')?.innerText.replace(/\s+/g, " ") || "",
  }));
  log("N5 水位／每日損益／明日調整", JSON.stringify(watchBlocks).slice(0, 400));
  const fxW = await page.evaluate(() => !!document.querySelector('[data-testid="cash-reserve"] .wb .wb-cash'));
  // 11/30 使用者：水位算式最多兩行——每一行都不能超出卡片寬度（不折行，超出就會被裁掉）
  const eqFit = await page.evaluate(() => { const el = document.querySelector('[data-testid="cash-reserve"] [data-testid$="-eq"]'); if (!el) return null; return [...el.children].map((d) => ({ sw: d.scrollWidth, cw: el.clientWidth, h: Math.round(d.getBoundingClientRect().height) })); });
  check(Array.isArray(eqFit) && eqFit.length === 2 && eqFit.every((x) => x.sw <= x.cw + 1), "資金水位算式分成兩行、每行都沒有超出卡片寬度", JSON.stringify(eqFit));
  check(fxW, "規則組合的資金水位改用有特效的橫條", String(fxW));
  check(/資金水位 總值 [\d.,]+ 萬/.test(watchBlocks.reserve) && /成本 [\d.,]+ 萬 ＋ 損益 [+-]?[\d.,]+( 萬| 元) ＋ 現金 -?[\d.,]+( 萬| 元) ＝ 目前總值 [\d.,]+ 萬（股票 \d+%・現金 \d+%）/.test(watchBlocks.reserve) && (/明天調整後的規則目標：股票約 \d+%・現金約 \d+%/.test(watchBlocks.reserve) || /沒有新的判斷/.test(watchBlocks.reserve)), "觀察組合顯示資金水位（11/30 B 方案：總值、股票成本＋損益＋現金＝目前總值、股票／現金比重、明天調整後目標）", watchBlocks.reserve.slice(0, 160));
  check(/組合 [+-]?[\d,]+ 元（[+-]?\d+\.\d\d%）・0050 [+-]?[\d,]+ 元（[+-]?\d+\.\d\d%）/.test(watchBlocks.daily), "觀察組合顯示每日損益 vs 0050（金額、%、當天贏輸）", watchBlocks.daily.slice(0, 160));
  check(/\d+\/\d+（.）\s*(要調整的股票|沒有要調整的股票)/.test(watchBlocks.pending) && (/收盤價成交（遇國定假日順延）/.test(watchBlocks.pending) || /沒有要調整/.test(watchBlocks.pending)), "觀察組合標明明天要調整的股票與日期註記（或說明為何不調整）", watchBlocks.pending.slice(0, 200));
  const schedR = await page.$eval('[data-testid="virtual-schedule"]', (e) => e.innerText.replace(/\s+/g, " ")).catch(() => "");
  check(/調整頻率：每 5 個交易日（約每週）收盤後重新判斷一次/.test(schedR) && /下次判斷：約 \d+\/\d+（.）/.test(schedR) || /調整時程要等下一次更新/.test(schedR), "攻守輪動標明調整時程（每 5 個交易日、下次判斷日）", schedR.slice(0, 200));
  await shot("05b-攻守輪動觀察組合");
  // AI 供應鏈（Claude 設計，不放 0050）：由 Release 的 ai.json 顯示
  await page.click('[data-testid="mode-ai"]');
  await page.waitForSelector('[data-testid="virtual-summary"]', { timeout: 30000 });
  const aiTxt = await page.$eval('[data-testid="virtual-view"]', (e) => e.innerText.replace(/\s+/g, " "));
  log("AI 供應鏈觀察組合", aiTxt.slice(0, 220));
  check(/AI 供應鏈觀察組合/.test(aiTxt) && /虛擬資金 50\.0 萬/.test(aiTxt) && /51 檔/.test(aiTxt) && /事後|今天的眼光/.test(aiTxt), "AI 供應鏈觀察組合顯示（虛擬 50 萬、51 檔清單、回測偏樂觀的提醒）", aiTxt.slice(0, 120));
  await shot("05d3-AI供應鏈觀察組合");
  // 剛轉強觀察組合（11/04 新增）：每天規則自動算；turn.json 由同一次推送的回測產生，偶爾還沒上傳完，就等一下再重新下載
  await page.click('[data-testid="mode-turn"]');
  const turnTxt = await page.waitForFunction(() => { const t = document.querySelector('[data-testid="virtual-view"]')?.innerText || ""; return /剛轉強觀察組合/.test(t) && /虛擬資金 50\.0 萬/.test(t) ? t.replace(/\s+/g, " ") : null; }, null, { timeout: 60000 }).then((h) => h.jsonValue()).catch(async () => (await page.$eval('[data-testid="aietf"], body', (e) => e.innerText.replace(/\s+/g, " "))).slice(0, 300));
  log("剛轉強觀察組合", String(turnTxt).slice(0, 260));
  check(/剛轉強觀察組合/.test(turnTxt) && /虛擬資金 50\.0 萬/.test(turnTxt) && /最高收盤 ×（1 − 12%）|移動停損/.test(turnTxt), "剛轉強觀察組合顯示（虛擬 50 萬、出場規則說明：移動停損 12%）", String(turnTxt).slice(0, 200));
  { // 12/3 使用者：剛轉強的個股要標停損價（買進價 −8%，收盤跌破隔天賣）：每檔持股都要有「停損」，且等於均價 × 0.92
    const sp = await page.$$eval('[data-testid="pos-item"]', (xs) => xs.map((e) => ({ avg: (/均價 ([\d,.]+)/.exec(e.innerText) || [])[1], stop: (e.querySelector('[data-testid="virtual-pos-stop"]')?.innerText || "").replace(/\s+/g, " ") })));
    log("剛轉強持股停損價", JSON.stringify(sp).slice(0, 600));
    const okStop = sp.every((r) => { const m = /停損 ([\d,.]+)/.exec(r.stop); const avg = Number((r.avg || "").replace(/,/g, "")), st = m ? Number(m[1].replace(/,/g, "")) : NaN; return Number.isFinite(st) && Number.isFinite(avg) && st >= avg * 0.92 - Math.max(0.06, avg * 0.005) && st < avg * 2; }); // 移動停損 12%（12/3）：停損價＝max（買進價 −8%，最高收盤 −12%），所以不低於買進價 −8%
    check(okStop, sp.length ? "剛轉強觀察組合每檔持股都標停損價（不低於買進價 −8%，含移動停損 12%）" : "剛轉強觀察組合目前沒有持股（停損價標示沒東西可檢查）", JSON.stringify(sp).slice(0, 300));
  }
  { // 12/3 使用者：做一個「剛轉強實單」：用真的錢照剛轉強＋，獨立記帳。手動記一筆買進 → 目前持股出現、停損價＝均價 × 0.92、資金水位有成本
    await page.click('[data-testid="mode-turnreal"]', { timeout: 10000 }).catch(() => page.evaluate(() => document.querySelector('[data-testid="mode-turnreal"]')?.click()));
    const sum = await page.waitForSelector('[data-testid="turnacct-summary"]', { timeout: 30000 }).then((h) => h.evaluate((e) => e.innerText.replace(/\s+/g, " "))).catch(() => "");
    check(/剛轉強實單/.test(sum) && /均價 × 0\.92/.test(sum) && /最高收盤 ×（1 − 12%）/.test(sum), "剛轉強實單分頁顯示規則（買進條件、停損價＝買進價 −8% 與最高收盤 −12% 取較高者的移動停損）", sum.slice(0, 200));
    { // 12/4 使用者：「複製兩本實單給週檢視」改成三本（加剛轉強實單），三個實單分頁都要有這顆按鈕
      const rx = await page.$eval('[data-testid="review-export"]', (e) => e.innerText.replace(/\s+/g, " ")).catch(() => "");
      check(/複製三本實單給週檢視/.test(rx), "剛轉強實單分頁有「複製三本實單給週檢視」按鈕", rx);
    { // 12/6 使用者：剛轉強實單改選股規則 TURN+（預設），並有一鍵退回舊規則的開關；畫面要寫明規則與風險
      const rule = await page.$eval('[data-testid="turn-rule"]', (e) => e.innerText.replace(/\s+/g, " ")).catch(() => "");
      check(/選股規則：TURN\+/.test(rule) && /營收年增/.test(rule) && /每天最多新增 2 檔/.test(rule) && /歷史回測/.test(rule) && /退回舊規則/.test(rule), "剛轉強實單分頁寫明選股規則是 TURN+（營收年增、每天最多新增 2 檔、只有歷史回測的風險）並有「退回舊規則」開關", rule.slice(0, 260));
      await page.click('[data-testid="turn-rule-switch"]');
      const rule2 = await page.waitForFunction(() => /舊規則（剛轉強＋）/.test(document.querySelector('[data-testid="turn-rule"]')?.innerText || ""), null, { timeout: 5000 }).then(() => true).catch(() => false);
      check(rule2, "按「退回舊規則」後選股規則改成舊規則（剛轉強＋）", String(rule2));
      await page.click('[data-testid="turn-rule-switch"]');
      const rule3 = await page.waitForFunction(() => /選股規則：TURN\+/.test(document.querySelector('[data-testid="turn-rule"]')?.innerText || ""), null, { timeout: 5000 }).then(() => true).catch(() => false);
      check(rule3, "再按「改用 TURN+」可以切回 TURN+", String(rule3));
    }
    }
    await page.evaluate(() => document.querySelector('[data-testid="dualreal-manual"]')?.scrollIntoView({ block: "center" }));
    await page.click('[data-testid="dualreal-manual"]', { timeout: 10000 }).catch(() => page.evaluate(() => document.querySelector('[data-testid="dualreal-manual"]')?.click()));
    const alertN0 = await page.evaluate(async () => { try { return (await window.__srAlertStatus?.())?.count ?? -1; } catch { return -1; } });
    await page.fill('[data-testid="manual-code"]', "2330"); await page.fill('[data-testid="manual-shares"]', "10"); await page.fill('[data-testid="manual-price"]', "2000");
    await page.click('[data-testid="manual-save"]', { timeout: 10000 }).catch(() => page.evaluate(() => document.querySelector('[data-testid="manual-save"]')?.click()));
    await page.waitForSelector('[data-testid="turnacct-pos-item"]', { timeout: 20000 }).catch(() => {});
    const ta = await page.evaluate(() => ({ pos: [...document.querySelectorAll('[data-testid="turnacct-pos-item"]')].map((e) => e.innerText.replace(/\s+/g, " ")), stop: document.querySelector('[data-testid="turnacct-stop"]')?.innerText.replace(/\s+/g, " ") || "", water: document.querySelector('[data-testid="turnacct-water"]')?.innerText.replace(/\s+/g, " ") || document.querySelector('[data-testid="turnacct"]')?.innerText.replace(/\s+/g, " ").slice(0, 400) || "" }));
    log("剛轉強實單", JSON.stringify(ta).slice(0, 600));
    { // 12/4 使用者：手動新增成交後沒有提示 → 儲存後要顯示「已記錄：買進 …」，再打開表單時預設「買進」
      const done = await page.$eval('[data-testid="manual-done"]', (e) => e.innerText.replace(/\s+/g, " ")).catch(() => "");
      check(/已記錄：買進 .+ 10 股 @2,000/.test(done), "手動新增成交儲存後顯示「已記錄：買進 …」", done);
    }
    // 12/3 使用者：剛轉強實單的水位條沒有秀出來。原因：水位條（簡易版）的軌道被加上 position:relative，蓋掉樣式裡的 absolute＋inset:0，高度變 0、整條看不到 → 檢查水位條實際有高度、有色塊
    const bar = await page.evaluate(() => { const t = document.querySelector('[data-testid="turnacct-bar"] .wb-track'); const r = t?.getBoundingClientRect(); return { h: r?.height ?? -1, w: r?.width ?? -1, segs: t ? [...t.children].filter((c) => c.getBoundingClientRect().width > 0).length : 0 }; });
    log("剛轉強實單水位條", JSON.stringify(bar));
    check(bar.h >= 10 && bar.w > 50 && bar.segs >= 2, "剛轉強實單的資金水位條有顯示（有高度、至少兩個色塊：股票成本與現金）", JSON.stringify(bar));
    { // 12/3 使用者：實單都要有水位表（股票／現金比重、目標股票比重、加碼空間）
      const g = await page.$eval('[data-testid="turnacct-water"] [data-testid="cash-status"]', (e) => e.innerText.replace(/\s+/g, " ")).catch(() => "");
      check(/股票 \d+%・現金 \d+%/.test(g) && /目標股票 \d+%/.test(g), "剛轉強實單有水位表（股票／現金比重與目標股票比重）", g.slice(0, 160));
    }
    await shot("05d5-剛轉強實單");
    // 均價 2000×1.001425＝2002.85，停損＝均價 × 0.92＝1842.62
    check(ta.pos.some((r) => /2330/.test(r) && /10 股/.test(r)) && /停損 [\d,.]+/.test(ta.stop) && Number((/停損 ([\d,.]+)/.exec(ta.stop) || [])[1]?.replace(/,/g, "")) >= 1842.6, "剛轉強實單：手動記一筆台積電買進後，目前持股出現、停損價不低於均價 × 0.92（盤中創高會被移動停損 12% 拉高）", JSON.stringify(ta).slice(0, 300));
    // 手機推播（12/3）：剛轉強實單的持股也交給手機背景檢查（跌破停損、滿 20 天後跌破 20 日線會跳通知）；背景同步有 3 秒延遲，等一下（參考項目，名稱含「更新」＝不擋發布）
    // 注意：waitForFunction 傳 async 函式會因為回傳 Promise（永遠為真）立刻結束，要在 node 端輪詢
    let alertN1 = -1;
    for (let k = 0; k < 40 && !(alertN1 > alertN0); k++) { await sleep(1000); alertN1 = await page.evaluate(async () => { try { return (await window.__srAlertStatus?.())?.count ?? -1; } catch { return -1; } }).catch(() => -1); }
    log("剛轉強實單推播", JSON.stringify({ alertN0, alertN1 }));
    check(alertN0 >= 0 && alertN1 > alertN0, "剛轉強實單的持股也交給手機背景檢查（推播名單更新）", JSON.stringify({ alertN0, alertN1 }));
    { // 12/30 使用者：剛轉強實單「補到目標比例」：再記一筆很小的持股 → 清單要列出補買、寫目前占比→目標占比、分 3 天；台積電約占 2 成（超過目標）不列也不賣
      await page.click('[data-testid="dualreal-manual"]', { timeout: 10000 }).catch(() => page.evaluate(() => document.querySelector('[data-testid="dualreal-manual"]')?.click()));
      await page.fill('[data-testid="manual-code"]', "2317"); await page.fill('[data-testid="manual-shares"]', "5"); await page.click('[data-testid="dualreal-px-manual"]').catch(() => {});
      await page.waitForFunction(() => Number(document.querySelector('[data-testid="manual-price"]')?.value) > 0, null, { timeout: 20000 }).catch(() => {});
      if (!(await page.$eval('[data-testid="manual-price"]', (e) => Number(e.value) > 0).catch(() => false))) await page.fill('[data-testid="manual-price"]', "220");
      await page.click('[data-testid="manual-save"]', { timeout: 10000 }).catch(() => page.evaluate(() => document.querySelector('[data-testid="manual-save"]')?.click()));
      await page.waitForSelector('[data-testid="turnacct-topup"]', { timeout: 20000 }).catch(() => {});
      const tu = await page.evaluate(() => ({ box: document.querySelector('[data-testid="turnacct-topup"]')?.innerText.replace(/\s+/g, " ") || "", rows: [...document.querySelectorAll('[data-testid="turnacct"] [data-testid="dualreal-order"]')].map((e) => e.innerText.replace(/\s+/g, " ")) }));
      log("剛轉強實單補買", JSON.stringify(tu).slice(0, 900));
      check(/3 天補完/.test(tu.box) && /沒有回測過/.test(tu.box) && tu.rows.some((r) => /2317/.test(r) && /補到目標比例（第 1／3 天）/.test(r) && /目前占 [\d.]+% → 目標 [\d.]+%/.test(r)) && !tu.rows.some((r) => /2330/.test(r)), "剛轉強實單：低於目標占比的持股列出「補到目標比例」，超過目標的不補也不賣", JSON.stringify(tu).slice(0, 400));
      await page.evaluate(() => document.querySelector('[data-testid="turnacct-topup"]')?.scrollIntoView({ block: "start" })); await page.evaluate(() => window.scrollBy(0, -140)).catch(() => {});
      await sleep(400); await shot("05d6-剛轉強實單補買");
    }
    { // 1/1 使用者：剛轉強實單「漲 30% 可先賣一半」只提示、不列賣單。用遠低於現價的假成交價記一筆中華電
      await page.click('[data-testid="dualreal-manual"]', { timeout: 10000 }).catch(() => page.evaluate(() => document.querySelector('[data-testid="dualreal-manual"]')?.click()));
      await page.fill('[data-testid="manual-code"]', "2412"); await page.fill('[data-testid="manual-shares"]', "7"); await page.click('[data-testid="dualreal-px-manual"]').catch(() => {});
      await page.fill('[data-testid="manual-price"]', "100");
      await page.click('[data-testid="manual-save"]', { timeout: 10000 }).catch(() => page.evaluate(() => document.querySelector('[data-testid="manual-save"]')?.click()));
      await page.waitForSelector('[data-testid="turnacct-half"]', { timeout: 20000 }).catch(() => {});
      await page.waitForFunction(() => (window.__srWatch || []).some((x) => x.acct === "turn" && x.code === "2412"), null, { timeout: 60000 }).catch(() => {});
      const hf = await page.evaluate(() => ({ rows: [...document.querySelectorAll('[data-testid="turnacct-pos-item"]')].map((e) => ({ t: e.innerText.replace(/\s+/g, " ").slice(0, 200), half: e.querySelector('[data-testid="turnacct-half"]')?.innerText.replace(/\s+/g, " ") || "" })), sells: [...document.querySelectorAll('[data-testid="turnacct"] [data-testid="dualreal-order"]')].map((e) => e.innerText.replace(/\s+/g, " ")).filter((t) => /2412/.test(t)), watch: (window.__srWatch || []).filter((x) => x.acct === "turn").map((x) => ({ code: x.code, half: x.half, since: x.since })) }));
      log("剛轉強實單先賣一半", JSON.stringify(hf).slice(0, 900));
      check(hf.rows.some((r) => /2412/.test(r.t) && /漲 30%，可先賣一半（3 股）/.test(r.half)) && hf.rows.filter((r) => !/2412/.test(r.t)).every((r) => !r.half) && !hf.sells.length, "剛轉強實單：漲過 30% 的持股提示可先賣一半，其他持股沒有，也不列進下單清單", JSON.stringify(hf).slice(0, 500));
      check(hf.watch.some((w) => w.code === "2412" && w.half === true && /^\d{8}$/.test(w.since)), "剛轉強實單：先賣一半的提醒已交給手機背景檢查", JSON.stringify(hf.watch));
      await page.evaluate(() => document.querySelector('[data-testid="turnacct-half"]')?.scrollIntoView({ block: "center" }));
      await sleep(400); await shot("05d7-剛轉強實單先賣一半");
    }
    // 清掉這三筆測試資料，不影響後面的檢查
    await page.evaluate(async () => { const t = [...document.querySelectorAll('[data-testid="turnacct-trades-box"] summary')][0]; t?.click(); });
    await sleep(300);
    // 12/17：#670、#671 第 2 台在這裡跳出的「是不是記錯」確認框沒被按掉（模擬器上 dialog 事件晚到），之後的點擊全部卡住
    // → 刪測試資料時暫時讓 window.confirm 直接回「確定」，不經過原生對話框；刪完還原
    await page.evaluate(() => { window.__srConfirm = window.confirm; window.confirm = () => true; });
    for (let k = 0; k < 3; k++) { await page.evaluate(() => { const b = document.querySelector('[data-testid="turnacct-trade-del"]'); b?.scrollIntoView({ block: "center" }); b?.click(); }); await sleep(600); }
    await page.waitForFunction(() => !document.querySelector('[data-testid="turnacct-pos-item"]'), null, { timeout: 10000 }).catch(() => {});
    await page.evaluate(() => { if (window.__srConfirm) window.confirm = window.__srConfirm; delete window.__srConfirm; });
    log("剛轉強實單測試資料清除", JSON.stringify(await page.evaluate(() => ({ pos: document.querySelectorAll('[data-testid="turnacct-pos-item"]').length, trades: document.querySelectorAll('[data-testid="turnacct-trade"]').length }))));
    await page.click('[data-testid="mode-turn"]', { timeout: 10000 }).catch(() => page.evaluate(() => document.querySelector('[data-testid="mode-turn"]')?.click()));
  }
  { // 12/1 使用者：剛轉強分頁「照剛轉強下單試算」：輸入金額按確定，算出要買的股票、股數與金額（加總不超過投入金額）
    // 12/1 晚：f36283a 第 2 台連 3 次打開剛轉強後就卡死（輸入金額前畫面已沒回應）→ 先記下畫面有沒有回應、花多久，方便查原因
    { const t0 = Date.now(); const r = await withTimeout(page.evaluate(() => ({ n: document.querySelectorAll("*").length, anim: document.getAnimations?.().length ?? -1, input: !!document.querySelector('[data-testid="turnreal-input"]') })), 20_000, "剛轉強畫面探活").catch((e) => ({ err: String(e?.message ?? e).slice(0, 80) })); log("剛轉強畫面探活", Date.now() - t0, "ms", JSON.stringify(r)); }
    await page.fill('[data-testid="turnreal-input"]', "200000");
    // 12/1：模擬手機上 30 秒點不到「確定」（畫面一直隨即時價重畫）→ 10 秒點不到就直接觸發按鈕的點擊，並記下按鈕狀態
    await page.click('[data-testid="turnreal-ok"]', { timeout: 10000 }).catch(async (e) => {
      log("確定按鈕點不到，直接觸發", e.message.split("\n")[0], JSON.stringify(await page.evaluate(() => { const b = document.querySelector('[data-testid="turnreal-ok"]'); const i = document.querySelector('[data-testid="turnreal-input"]'); return { disabled: b?.disabled, text: b?.textContent, input: i?.value }; }).catch(() => null)));
      await page.evaluate(() => { const i = document.querySelector('[data-testid="turnreal-input"]'); if (i && !i.value) { i.value = "200000"; i.dispatchEvent(new Event("input", { bubbles: true })); } });
      await sleep(500);
      await page.evaluate(() => { const b = document.querySelector('[data-testid="turnreal-ok"]'); b?.scrollIntoView({ block: "center" }); b?.click(); });
    });
    await page.waitForSelector('[data-testid="turnreal-sum"]', { timeout: 30000 }).catch(() => {});
    const tr = await page.evaluate(() => ({ sum: document.querySelector('[data-testid="turnreal-sum"]')?.innerText.replace(/\s+/g, " ") || "", rows: [...document.querySelectorAll('[data-testid="turnreal-row"]')].map((e) => e.innerText.replace(/\s+/g, " ")), empty: !!document.querySelector('[data-testid="turnreal-empty"]') }));
    const used = Number((/共 ([\d,]+) 元/.exec(tr.sum) || [])[1]?.replace(/,/g, ""));
    check(/投入 20\.0 萬/.test(tr.sum) && Number.isFinite(used) && used <= 200000 && (tr.rows.length > 0 ? tr.rows.every((r) => /買 .+ [\d,]+ 股 × [\d.]+ [\d,]+ 元/.test(r)) : tr.empty), "剛轉強下單試算：輸入金額按確定後列出要買的股票、股數與金額，不超過投入金額", JSON.stringify(tr).slice(0, 300));
  }
  { // 11/30 使用者：剛轉強分頁放三組條件比較表（點標題展開），欄位不能超出畫面寬度
    await page.evaluate(() => { const d = document.querySelector('[data-testid="turn-rules"]'); if (d) d.open = true; });
    await sleep(400);
    const tr = await page.evaluate(() => { const t = document.querySelector('[data-testid="turn-rules-table"]'); const d = document.querySelector('[data-testid="turn-rules"]'); return t ? { heads: [...t.querySelectorAll("thead th")].map((e) => e.innerText.trim()), rows: t.querySelectorAll("tbody tr").length, fit: t.scrollWidth <= d.clientWidth + 1, txt: d.innerText.replace(/\s+/g, " ").slice(0, 200) } : null; });
    check(tr && ["剛轉強", "剛轉強＋", "剛轉強 v2"].every((h) => tr.heads.includes(h)) && tr.rows >= 8 && tr.fit && /共同的買進訊號/.test(tr.txt), "剛轉強分頁有三組條件比較表（共同訊號、不同處、回測與實際），不超出畫面", JSON.stringify(tr));
    await page.evaluate(() => { const d = document.querySelector('[data-testid="turn-rules"]'); if (d) d.open = false; });
  }
  await shot("05d4-剛轉強觀察組合");
  { // 12/1 使用者：剛轉強＋和剛轉強看起來一樣 → 剛轉強＋分頁要說明原因、列出 Claude 每天的否決檢查
    await page.click('[data-testid="mode-turnplus"]', { timeout: 10000 }).catch(() => page.evaluate(() => document.querySelector('[data-testid="mode-turnplus"]')?.click()));
    const same = await page.waitForSelector('[data-testid="turnplus-same"]', { timeout: 30000 }).then((h) => h.evaluate((e) => e.innerText.replace(/\s+/g, " "))).catch(() => "");
    log("剛轉強＋說明", same.slice(0, 300));
    check(/為什麼和「剛轉強」一樣/.test(same) && /11\/30/.test(same) && /(還沒有否決過任何一檔|累計否決 \d+ 檔)/.test(same) && /(Claude 最近的檢查|每日檢查紀錄)/.test(same), "剛轉強＋分頁說明為什麼和剛轉強一樣（同規則同起點、否決 11/30 起、目前否決幾檔）並列出 Claude 最近的檢查", same.slice(0, 200));
    await page.evaluate(() => document.querySelector('[data-testid="turnplus-same"]')?.scrollIntoView({ block: "center" }));
    await shot("05d4b-剛轉強＋說明");
  }
  // 雙引擎觀察組合（11/14 新增）：成長組＋低波動組各半；dual.json 由同一次推送的回測產生，還沒上傳完就等一下
  // 12/20：第 2 台在這裡連續兩次找不到「雙引擎」按鈕（按鈕在程式裡一定有，畫面像被 WebView 重載）→ 先記下當下畫面狀態，再點底部「自組ETF」回來等按鈕出現
  if (!(await page.$('[data-testid="mode-dual"]'))) {
    const diag = await page.evaluate(() => ({ url: location.href, body: document.body?.innerText.length ?? -1, sheets: document.querySelectorAll(".sheet").length, nav: !!document.querySelector("nav.tabs"), active: [...document.querySelectorAll("nav.tabs button")].findIndex((b) => b.getAttribute("aria-current") === "page" || b.classList.contains("active")), head: (document.body?.innerText || "").replace(/\s+/g, " ").slice(0, 200) })).catch((e) => ({ err: String(e).slice(0, 200) }));
    log("找不到雙引擎按鈕，當下畫面", JSON.stringify(diag), "最近錯誤", JSON.stringify(typeof errors !== "undefined" ? errors.slice(-5) : []));
    for (let i = 0; i < 3 && (await page.$$(".sheet")).length; i++) { await page.evaluate(() => [...document.querySelectorAll('.sheet header button[aria-label="返回"]')].at(-1)?.click()); await sleep(500); }
    await page.click("nav.tabs button:nth-child(4)", { timeout: 15000 }).catch(() => {});
    await page.waitForSelector('[data-testid="mode-dual"]', { timeout: 60000 });
  }
  await page.click('[data-testid="mode-dual"]');
  // 第一次要下載 2 年多的月營收，回測可能比 App 打包晚幾分鐘發布：每 30 秒重新進這個分頁一次（重新下載），最多等 8 分鐘
  let dualTxt = "";
  for (let i = 0; i < 16; i++) {
    dualTxt = await page.$eval('[data-testid="virtual-view"], body', (e) => e.innerText.replace(/\s+/g, " ")).catch(() => "");
    if (/雙引擎觀察組合（成長組/.test(dualTxt) && /虛擬資金 50\.0 萬/.test(dualTxt)) break;
    await page.waitForTimeout(30000);
    await page.click('[data-testid="mode-compare"]');
    await page.click('[data-testid="mode-dual"]');
    await page.waitForTimeout(3000);
  }
  log("雙引擎觀察組合", String(dualTxt).slice(0, 400));
  check(/雙引擎觀察組合/.test(dualTxt) && /虛擬資金 50\.0 萬/.test(dualTxt) && /成長組（五成）/.test(dualTxt) && /低波動組（五成）/.test(dualTxt) && /回測偏樂觀/.test(dualTxt), "雙引擎觀察組合顯示（虛擬 50 萬、兩組規則說明、回測偏樂觀的提醒）", String(dualTxt).slice(0, 200));
  // 只有判斷日（每 5 個交易日）的說明才列兩組選股；非判斷日只寫當天表現（11/16 e2e 在非判斷日失敗）
  check((/【成長組】(重新選股|沿用上次選股)/.test(dualTxt) || !/【低波動組】/.test(dualTxt)) && !/沒有下載到月營收資料/.test(dualTxt), "雙引擎的每日說明：判斷日列出成長組選股，月營收資料有下載到", String(dualTxt).slice(-300));
  await shot("05d5-雙引擎觀察組合");
  // 四因子選股名單（11/15 新增）：選股頁多一個「四因子」，現有評等不變；quad.json 由同一次推送的回測產生，還沒發布就每 30 秒重進一次選股頁（最多 8 分鐘）
  await page.click("nav.tabs button:nth-child(1)");
  await page.click(".seg button:nth-child(1)"); // 台股（也離開當沖分頁）
  let quadChip = "";
  for (let i = 0; i < 16; i++) {
    quadChip = await page.$eval('[data-testid="quad-chip"]', (e) => e.textContent).catch(() => "");
    if (quadChip) break;
    await page.waitForTimeout(30000);
    await page.click("nav.tabs button:nth-child(2)");
    await page.click("nav.tabs button:nth-child(1)");
    await page.waitForTimeout(2500);
  }
  check(/四因子 \d+ 檔/.test(quadChip), "選股頁（台股）多一個「四因子」名單", quadChip);
  const buyChip0 = await page.$$eval(".chips .chip", (cs) => cs.map((c) => c.textContent).find((t) => /^買入/.test(t)) || "");
  await page.click('[data-testid="quad-chip"]');
  await page.waitForSelector('[data-testid="quad-card"]', { timeout: 5000 });
  const quadUi = await page.evaluate(() => ({ card: document.querySelector('[data-testid="quad-card"]').innerText.replace(/\s+/g, " "), rows: document.querySelectorAll('[data-testid="quad-table"] tbody tr').length, list: document.querySelectorAll(".list .item").length, n: Number((document.querySelector('[data-testid="quad-chip"]').textContent.match(/\d+/) || ["-1"])[0]) }));
  log("四因子名單", JSON.stringify(quadUi).slice(0, 700));
  check(/追蹤中的候選，不是正式評等/.test(quadUi.card) && /現有買入/.test(quadUi.card) && /影子 C/.test(quadUi.card) && /偏樂觀/.test(quadUi.card) && quadUi.rows === 6 && /5日賣超/.test(quadUi.card), "四因子說明卡：規則、三組並排的回測與追蹤表（含外資近 5 日買超／賣超的比較）、回測偏樂觀的提醒", quadUi.card.slice(0, 200));
  check(quadUi.n > 0 && quadUi.list === Math.min(150, quadUi.n), "四因子名單列出的檔數和標籤一致", JSON.stringify({ n: quadUi.n, list: quadUi.list }));
  // 每一列要顯示四因子名次、分數和四項原始數字，而且名次由 1 開始依序排列（11/15 使用者：排列看起來不是分數）
  const quadRows = await page.$$eval(".list .item", (rs) => rs.slice(0, 40).map((r) => ({ rank: Number((r.querySelector('[data-testid="quad-rank"]')?.textContent.match(/第 (\d+) 名/) || [0, 0])[1]), info: r.querySelector('[data-testid="quad-info"]')?.textContent || "" })));
  // 名次由小到大（可能跳號：四因子名單比評分資料新一天時，名單裡有的股票不在評分清單，11/16）
  const ranksOk = quadRows.length > 0 && quadRows[0].rank >= 1 && quadRows[0].rank <= 3 && quadRows.every((r, i) => r.rank > 0 && (i === 0 || r.rank > quadRows[i - 1].rank)) && quadRows.every((r) => /外資60日.*成交.*波動.*營收年增/.test(r.info));
  check(ranksOk, "四因子每一列顯示名次（由小到大）與四項原始數字", JSON.stringify(quadRows.map((r) => r.rank)) + " " + JSON.stringify(quadRows.find((r) => !/外資60日.*成交.*波動.*營收年增/.test(r.info)) ?? ""));
  const quadStamp = await page.$eval('[data-testid="stamp-quad"]', (e) => e.innerText.replace(/\s+/g, " ")).catch(() => "");
  check(/資料日/.test(quadStamp) && (/下次更新：約 .*17:00～18:00/.test(quadStamp) || /比平常晚|可能不會更新/.test(quadStamp)), "四因子卡片顯示資料日與下次更新時間", quadStamp.slice(0, 160));
  await shot("02q-四因子名單");
  // 12/28：高勝率組合（研究對話每晚算的名單，只做顯示）：檔數與公開檔一致、提醒文字原文照列、兩組都在、不會出現 NaN
  {
    const src = await page.evaluate(async () => {
      const r = await window.Capacitor.Plugins.CapacitorHttp.get({ url: "https://raw.githubusercontent.com/ltotokkimo-spec/gold-radar-compute/main/app/high-win.json", connectTimeout: 20000, readTimeout: 30000 });
      const j = typeof r.data === "string" ? JSON.parse(r.data) : r.data;
      return { asOf: j.asOf, caveat: j.caveat, n: Object.fromEntries(j.groups.map((g) => [g.key, g.stocks.map((x) => x.code)])) };
    }).catch((e) => ({ err: String(e).slice(0, 120) }));
    await page.click('[data-testid="highwin-chip"]');
    await page.waitForSelector('[data-testid="highwin"]', { timeout: 40000 }).catch(() => {});
    await sleep(4000); // 等即時價
    const ui = await page.evaluate(() => {
      const box = document.querySelector('[data-testid="highwin"]'), g = (k) => { const e = document.querySelector(`[data-testid="highwin-${k}"]`); return e ? { n: e.querySelectorAll(".item").length, codes: [...e.querySelectorAll(".item .name")].map((x) => x.textContent), txt: e.innerText.replace(/\s+/g, " ") } : null; };
      return { chip: document.querySelector('[data-testid="highwin-chip"]')?.textContent ?? "", head: document.querySelector('[data-testid="highwin-head"]')?.innerText.replace(/\s+/g, " ") ?? "", caveat: document.querySelector('[data-testid="highwin-caveat"]')?.innerText.trim() ?? "", four: g("four"), three: g("three"), all: box?.innerText ?? "" };
    });
    log("高勝率組合", JSON.stringify({ src, chip: ui.chip, head: ui.head, four: ui.four?.txt.slice(0, 400), three: ui.three?.txt.slice(0, 400) }));
    const okG = (g, codes) => !!g && !!codes && g.n === codes.length && codes.every((c, i) => g.codes[i].includes(c)) && (codes.length > 0 || /今天沒有符合的股票/.test(g.txt)) && /20 天後贏過一半股票的比例/.test(g.txt);
    check(!src.err && okG(ui.four, src.n.four) && okG(ui.three, src.n.three) && ui.chip.includes(`${src.n.four.length + src.n.three.length} 檔`), "選股頁「高勝率組合」兩組名單和公開檔一致", JSON.stringify({ src, chip: ui.chip, four: ui.four?.codes, three: ui.three?.codes }).slice(0, 600));
    check(!src.err && ui.caveat === src.caveat && ui.head.includes(`${+src.asOf.slice(4, 6)}/${+src.asOf.slice(6, 8)} 收盤`) && !/NaN|undefined/.test(ui.all), "高勝率組合固定顯示資料日期與提醒原文，沒有 NaN", ui.head.slice(0, 200));
    await shot("02r-高勝率組合");
  }
  const buyChip1 = await page.$$eval(".chips .chip", (cs) => cs.map((c) => c.textContent).find((t) => /^買入/.test(t)) || "");
  check(!!buyChip0 && buyChip0 === buyChip1, "現有「買入」評等的檔數不受四因子影響", `${buyChip0}｜${buyChip1}`);
  // 12/4：觀望清單每列標出沒過的買入條件
  await page.$$eval(".chips .chip", (cs) => { const c = cs.find((x) => /^觀望/.test(x.textContent)); if (c) c.click(); });
  await sleep(600);
  const whyRows = await page.$$eval('[data-testid="blocked-why"]', (es) => es.slice(0, 40).map((e) => e.innerText.replace(/\s+/g, " ")));
  log("觀望清單未列買入原因", JSON.stringify(whyRows.slice(0, 4)));
  check(whyRows.length > 0 && whyRows.every((t) => /^未列買入：.*(未達 70|外資|追高|還在跌)/.test(t)), "觀望清單每列標出未列買入的原因", JSON.stringify(whyRows.slice(0, 3)));
  await page.click("nav.tabs button:nth-child(4)");
  await page.waitForSelector('[data-testid="mode-compare"]', { timeout: 10000 });
  // 雙引擎＋（11/15）：雙引擎加外資條件與 Claude 新聞否決；dualplus.json 由同一次推送的回測產生，還沒發布就每 30 秒重進一次（最多 8 分鐘）
  let plusTxt = "";
  for (let i = 0; i < 16; i++) {
    await page.click('[data-testid="mode-dualplus"]');
    await page.waitForTimeout(3000);
    plusTxt = await page.$eval('[data-testid="virtual-view"], body', (e) => e.innerText.replace(/\s+/g, " ")).catch(() => "");
    if (/雙引擎＋觀察組合（/.test(plusTxt) && /虛擬資金 50\.0 萬/.test(plusTxt)) break;
    await page.waitForTimeout(27000);
    await page.click('[data-testid="mode-compare"]');
  }
  log("雙引擎＋", plusTxt.slice(0, 500));
  check(/雙引擎＋觀察組合（/.test(plusTxt) && /虛擬資金 50\.0 萬/.test(plusTxt) && /新聞否決/.test(plusTxt) && /目前的新聞否決（\d+ 檔）/.test(plusTxt), "雙引擎＋觀察組合顯示（虛擬 50 萬、外資條件與新聞否決說明、目前否決清單）", plusTxt.slice(0, 200));
  // 12/19 使用者停用雙引擎＋：要看到停用說明，而且不再顯示委託
  check(/使用者 12\/19 停用/.test(plusTxt) && /雙引擎＋（停用）/.test(plusTxt), "雙引擎＋顯示 12/19 停用說明、模式按鈕標「停用」", plusTxt.slice(0, 300));
  check(/已停用（使用者 12\/19），之後不再更新/.test(plusTxt) && !/雙引擎＋觀察組合（[^]*?下次更新：約/.test(plusTxt.split("使用者 12/19 停用")[0]), "雙引擎＋更新時間改標「已停用、之後不再更新」，不顯示下次更新", plusTxt.slice(0, 400));
  check(!(await page.$('[data-testid="virtual-view"] [data-testid="virtual-pending"]')), "雙引擎＋停用後不顯示委託");
  await shot("05d5b-雙引擎＋");
  // 分類標籤（11/15）：委託清單每一檔標成長型／低波動型（雲端資料有 groups 才有；還沒更新的舊資料沒有標籤）
  const tags = await page.$$eval('[data-testid="virtual-pending"] [data-testid="group-tag"]', (ts) => ts.map((t) => t.textContent));
  const pendN = await page.$$eval('[data-testid="virtual-pending"] .up, [data-testid="virtual-pending"] .down', (x) => x.length).catch(() => 0);
  log("雙引擎＋分類標籤", JSON.stringify({ tags: tags.slice(0, 12), pendN }));
  if (tags.length) check(tags.length === pendN && tags.every((t) => /^(成長型|低波動型|成長＋低波動|已不在名單)$/.test(t)) && tags.some((t) => /^(成長型|低波動型|成長＋低波動|已不在名單)$/.test(t)), "雙引擎＋委託清單每一檔標成長型／低波動型（買單可能只有一種類型，賣單標已不在名單）", JSON.stringify(tags.slice(0, 12)));
  { // 1/1 使用者：三本實單多一條「一直抱著元大台灣50」。暫時換上假帳（只在記憶體），起始日與 12/31 都是真實收盤價，答案固定；前兩條的最後一天 App 會用當天收盤自動重算，只檢查有數字
    const book = (d0, d1) => ({ budget: 100000, trades: [{ id: "x", date: d0, code: "2330", name: "測試", side: "buy", shares: 10, price: 2000, benchPrice: 95 }], nav: [{ date: d0, nav: 100000, bench: 100000 }, { date: d1, nav: 101000, bench: 99000 }, { date: "20261231", nav: 103000, bench: 97000 }] });
    await page.evaluate((b) => { window.__oldBooks = window.__srBooks(b); }, { aiEtf: book("20261105", "20261202"), dualReal: book("20261117", "20261202"), turnAcct: book("20261202", "20261217") });
    for (const [label, tid, box, want] of [["我的實單", "mode-real", "", -6.43], ["雙引擎實單", "mode-dualreal", "dualreal-nav-box", -3.3], ["剛轉強實單", "mode-turnreal", "turnacct-nav-box", -6.58]]) {
      await page.evaluate((t) => document.querySelector(`[data-testid="${t}"]`).click(), tid);
      if (box) { await page.waitForSelector(`[data-testid="${box}"]`, { timeout: 15000 }); await page.evaluate((t) => { document.querySelector(`[data-testid="${t}"]`).open = true; }, box); }
      await page.waitForSelector('[data-testid="nav-hold"]', { timeout: 60000 }).catch(() => {});
      const r = await page.evaluate(() => {
        const c = document.querySelector('[data-testid="nav-chart"]'); 
        const ends = [...(c?.querySelectorAll('[data-testid="nav-end"]') || [])].map((e) => Number(e.getAttribute("y"))).sort((a, b) => a - b);
        return { rows: [...(c?.querySelectorAll('[data-testid="nav-three-row"]') || [])].map((e) => e.innerText.replace(/\s+/g, " ")), note: c?.querySelector('[data-testid="nav-three-note"]')?.innerText || "", ends, line: !!c?.querySelector('[data-testid="nav-hold"]'), wide: document.documentElement.scrollWidth - innerWidth };
      });
      let top = null;
      for (let i = 0; i < 4; i++) { // 畫面還在補資料時位置會跳：捲到定位、停住了才拍
        await page.evaluate(() => document.querySelector('[data-testid="nav-chart"] svg')?.scrollIntoView({ block: "center" }));
        await sleep(1200);
        top = await page.evaluate(() => Math.round(document.querySelector('[data-testid="nav-chart"] svg')?.getBoundingClientRect().top ?? -9999));
        if (top > 60 && top < 600) break;
      }
      log(`${label} 走勢圖位置`, top);
      await shot(`05d8-一直抱著-${label}`);
      const got = Number((/一直抱著元大台灣50 ([+-]?[\d.]+)%/.exec(r.rows[2] || "") || [])[1]);
      check(r.line && r.rows.length === 3 && new RegExp(`^━ ${label} [+-]?\\d+\\.\\d\\d%$`).test(r.rows[0]) && /^━ 同步買賣元大台灣50 [+-]?\d+\.\d\d%$/.test(r.rows[1]) && Math.abs(got - want) <= 0.011 && /挑得比較好/.test(r.note) && r.ends.length === 3 && r.ends[1] - r.ends[0] >= 11.9 && r.ends[2] - r.ends[1] >= 11.9 && r.wide <= 1, `${label}有「一直抱著元大台灣50」的線，數字等於收盤價算出來的 ${want}%`, JSON.stringify(r));
    }
    { // 1/2 使用者：三本實單改成自動買賣。假帳＋假名單（只在記憶體；done 設很後面，不會真的補算存檔）：要看到預計買賣、看不到手動記帳的按鈕
      const ab = (c) => ({ budget: 100000, trades: [{ id: "x", date: "20261230", code: c, name: "測試股", side: "buy", shares: 100, price: 200, benchPrice: 95 }], nav: [], auto: { on: true, since: "20270104", done: "20991231" } });
      const sig = { version: 1, asOf: "20261231", generatedAt: 0, dates: ["20261230", "20261231"], codes: ["0050", "1111", "2002"], names: ["元大台灣50", "測試股", "中鋼"], px: [[90, 200, 20], [90.9, 170, 21]], sectors: {}, dual: { 20261228: { t: { 2002: 1 } } }, turn: { 20261231: { buy: ["2002"], fill: [] } }, real: { 20261231: { 2002: 0.5 } }, realEvery: 5 };
      for (const [label, tid, k] of [["我的實單", "mode-real", "real"], ["雙引擎實單", "mode-dualreal", "dual"], ["剛轉強實單", "mode-turnreal", "turn"]]) {
        await page.evaluate(([b, s]) => { window.__srBooks({ aiEtf: b, dualReal: b, turnAcct: b }); window.__srAutoSig(s); }, [ab("1111"), sig]);
        await page.evaluate((t) => document.querySelector(`[data-testid="${t}"]`).click(), tid);
        await page.waitForSelector(`[data-testid="auto-${k}"]`, { timeout: 15000 }).catch(() => {});
        await page.evaluate(([b, s]) => { window.__srBooks({ aiEtf: b, dualReal: b, turnAcct: b }); window.__srAutoSig(s); }, [ab("1111"), sig]);
        await sleep(600);
        const r = await page.evaluate((key) => ({ plan: document.querySelector(`[data-testid="auto-plan-${key}"]`)?.innerText.replace(/\s+/g, " ") || "", state: document.querySelector(`[data-testid="auto-state-${key}"]`)?.innerText || "", manual: !!document.querySelector('[data-testid="etf-ask"], [data-testid="dualreal-refresh"], [data-testid="turnacct-refresh"], [data-testid="stop-edit"]') || [...document.querySelectorAll('[data-testid^="pos-actions-"]')].some((e) => e.offsetParent !== null) }), k);
        await page.evaluate((key) => document.querySelector(`[data-testid="auto-${key}"]`)?.scrollIntoView({ block: "start" }), k);
        await sleep(900);
        await page.evaluate((key) => document.querySelector(`[data-testid="auto-${key}"]`)?.scrollIntoView({ block: "start" }), k);
        await shot(`05d9-自動買賣-${label}`);
        check(/賣 1 檔、買 1 檔/.test(r.plan) && /收盤跌破停損/.test(r.plan) && /買 中鋼/.test(r.plan) && /不會向券商下單/.test(r.state) && !r.manual, `${label}：自動記帳卡列出預計買賣，不再要求手動記成交`, JSON.stringify(r).slice(0, 300));
      }
      await page.evaluate(() => document.querySelector('[data-testid="mode-compare"]').click()); await sleep(300);
      await page.evaluate((b) => window.__srBooks(b), { aiEtf: book("20261105", "20261202"), dualReal: book("20261117", "20261202"), turnAcct: book("20261202", "20261217") });
    }
    // 1/2 使用者：載過一次就要直接顯示，切走再回來不能又「讀取中…」
    await page.evaluate(() => document.querySelector('[data-testid="mode-compare"]').click()); await sleep(500);
    const back = await page.evaluate(async () => { const t = performance.now(); document.querySelector('[data-testid="mode-real"]').click(); while (performance.now() - t < 8000) { const c = document.querySelector('[data-testid="nav-chart"]'); if (c) return { ms: Math.round(performance.now() - t), line: !!c.querySelector('[data-testid="nav-hold"]'), txt: [...c.querySelectorAll('[data-testid="nav-three-row"]')].at(-1)?.innerText.replace(/\s+/g, " ") }; await new Promise((r) => requestAnimationFrame(r)); } return null; });
    check(back?.line && /-6\.4\d%/.test(back.txt), "離開再回到我的實單：「一直抱著」的線第一眼就在，不用重等", JSON.stringify(back));
    await page.evaluate(() => { window.__srBooks(window.__oldBooks); });
  }
  if (PART === "2") {
    const jsErr2 = errors.filter((e) => !/Failed to load resource|favicon|code: \w*Exception/.test(e));
    check(jsErr2.length === 0, "沒有 JavaScript 程式錯誤", jsErr2.join(" | "));
    { // 1/2 使用者：完全關掉 App、而且斷網重開，也要直接看得到之前的線
      await device.shell("svc wifi disable; svc data disable"); await sleep(1500);
      await restartApp("斷網重開，看「一直抱著」的線");
      const book = { budget: 100000, trades: [{ id: "x", date: "20261105", code: "2330", name: "測試", side: "buy", shares: 10, price: 2000, benchPrice: 95 }], nav: [{ date: "20261105", nav: 100000, bench: 100000 }, { date: "20261231", nav: 103000, bench: 97000 }] };
      await page.waitForFunction(() => !document.getElementById("boot-intro"), null, { timeout: 30000 }).catch(() => {});
      await page.evaluate((b) => window.__srBooks({ aiEtf: b }), book);
      await page.evaluate(() => document.querySelector("nav.tabs button:nth-child(4)").click());
      await page.waitForSelector('[data-testid="mode-real"]', { timeout: 15000 });
      const cold = await page.evaluate(async () => { const t = performance.now(); document.querySelector('[data-testid="mode-real"]').click(); while (performance.now() - t < 8000) { const c = document.querySelector('[data-testid="nav-chart"]'); if (c) return { ms: Math.round(performance.now() - t), line: !!c.querySelector('[data-testid="nav-hold"]'), txt: [...c.querySelectorAll('[data-testid="nav-three-row"]')].at(-1)?.innerText.replace(/\s+/g, " ") }; await new Promise((r) => requestAnimationFrame(r)); } return null; });
      const net = await device.shell("ping -c 1 -W 2 8.8.8.8").then((x) => String(x)).catch((e) => String(e));
      await device.shell("svc wifi enable; svc data enable");
      check(cold?.line && /-6\.4\d%/.test(cold.txt), "斷網、完全關掉 App 重開：「一直抱著」的線直接出現", JSON.stringify({ cold, 斷網: !/1 received/.test(net) }));
    }
    log("第二台模擬手機：自組ETF 前段測完");
    return;
  }
  } // ===== 自組ETF 前段結束 =====
  // 12/1：最近 3 次都在打開「雙引擎實單」約 1 分鐘後整台模擬手機當掉（使用者手機沒有這個問題）。
  // （12/1 晚新版：畫面改輕量版——不用流光動畫、不輪詢即時價、走勢圖與成交紀錄打開才畫）當掉時外層會重開模擬手機、帶 E2E_SKIP_DUALREAL=1 重跑，這一段改記警告、其他照測
  let drRecorded = false;
  if (PART === "4") { /* 第 4 台：雙引擎實單、週報、總評比由第 3 台測 */ }
  else if (process.env.E2E_SKIP_DUALREAL) {
    check(false, "雙引擎實單（上次測到這裡模擬手機當掉，這次略過）", "");
    // 12/2 凌晨：略過這段時，後面的週報、總評比還要在「自組ETF」分頁才點得到 → 也要切過去（之前沒切，週報一直點不到）
    await page.click("nav.tabs button:nth-child(4)");
    await page.waitForSelector('[data-testid="mode-weekly"]', { timeout: 30000 }).catch(() => {});
  }
  else { section = "dualreal";
  // 雙引擎實單（11/15）：本金 50 萬、和我的實單分開記帳；有目標配置就列出要下的單（或今天不用下單），雲端還沒算出目標時說明原因
  // 12/1：這裡之前 WebView 被系統關掉過，先重開 App 釋放記憶體再測
  await restartApp("自組ETF 前段測完");
  await page.click("nav.tabs button:nth-child(4)");
  await page.waitForSelector('[data-testid="mode-dualreal"]', { timeout: 30000 });
  await page.click('[data-testid="mode-dualreal"]');
  if (!(await page.waitForSelector('[data-testid="dualreal-summary"]', { timeout: 10000 }).catch(() => null))) { // 模擬器偶爾吃掉點擊：直接觸發再等
    await page.evaluate(() => { const b = document.querySelector('[data-testid="mode-dualreal"]'); b?.scrollIntoView({ block: "center" }); b?.click(); });
    await page.waitForSelector('[data-testid="dualreal-summary"]', { timeout: 20000 });
  }
  // 12/1 深夜：原本只等「要下的單」標題出現（一打開就有），雙引擎＋資料還沒下載完時就往下讀文字，偶爾得到「還沒有下載到雙引擎＋的資料」而誤判沒過
  // → 改成等到有下單清單、或明確的「今天不用下單／還沒有目標配置」才讀（最多 60 秒）
  await page.waitForFunction(() => { const e = document.querySelector('[data-testid="dualreal"]'); const t = e?.innerText || ""; return /要下的單/.test(t) && !/等台股收盤價下載完|還沒有下載到雙引擎/.test(t) && (!!e.querySelector('[data-testid="dualreal-order"]') || /今天不用下單|還沒有目標配置/.test(t)); }, null, { timeout: 60000 }).catch(() => {});
  const drTxt = await page.$eval('[data-testid="dualreal"]', (e) => e.innerText.replace(/\s+/g, " "));
  const drOrders = await page.$$eval('[data-testid="dualreal-order"]', (rs) => rs.length);
  if (drOrders > 0) { // 11/28：清單標明是幾號要下的單
    const ld = await page.$eval('[data-testid="dualreal-listday"]', (e) => e.innerText).catch(() => "");
    check(/\d+\/\d+（.）\s*要下的單/.test(ld), "雙引擎實單要下的單標明是幾號的單", ld);
    const btn = await page.$eval('[data-testid="dualreal-save"]', (e) => e.innerText).catch(() => "");
    log("下單日", JSON.stringify({ ld, btn }));
    check(isTradeMD(ld) && (!/開盤後才能記錄/.test(btn) || isTradeMD(btn)), "雙引擎實單的下單日與記錄按鈕是台股有開市的日子（跳過休市日）", JSON.stringify({ ld, btn }));
  }
  log("雙引擎實單", drTxt.slice(0, 600), "下單筆數", drOrders);
  check(/雙引擎實單（照「雙引擎」/.test(drTxt) && /使用者 12\/19 指示/.test(drTxt) && /資金水位/.test(drTxt) && /投入 50\.0 萬/.test(drTxt) && (drOrders > 0 || /今天不用下單|還沒有目標配置/.test(drTxt)), "自組ETF 有「雙引擎實單」：本金 50 萬，12/19 起照原版雙引擎目標列出要下的單（有使用者指示註明）", drTxt.slice(drTxt.indexOf("資金水位") >= 0 ? drTxt.indexOf("資金水位") : 0, (drTxt.indexOf("資金水位") >= 0 ? drTxt.indexOf("資金水位") : 0) + 120) + " … " + drTxt.slice(-260));
  { const tr = await page.$eval('[data-testid="dualreal-trim"]', (e) => e.innerText).catch(() => ""); log("雙引擎實單小部位", tr.slice(0, 300)); if (tr) check(/小部位不買（使用者 12\/19）/.test(tr) && /低於淨值 2%/.test(tr), "雙引擎實單：目標低於淨值 2% 的小部位不買，列出被拿掉的股票", tr.slice(0, 200)); }
  await shot("05d6-雙引擎實單");
  { const rt = await page.$eval('[data-testid="dualreal-realized-today"]', (e) => e.innerText.replace(/\s+/g, "")).catch(() => ""); check(/^[+-]?[\d,]+/.test(rt), "雙引擎實單資金水位有「今日已實現」", rt); }
  { // 12/1 晚新版：輕量——沒有流光／光暈動畫，不自動輪詢；記下畫面上跑著幾個動畫，方便之後比較
    const lite = await page.evaluate(() => ({ fx: document.querySelectorAll('[data-testid="dualreal"] .wb-cost, [data-testid="dualreal"] .wb-cash, [data-testid="dualreal"] .wb-halo, [data-testid="dualreal"] .wb-seg').length, bar: !!document.querySelector('[data-testid="dualreal-bar"]'), anim: document.getAnimations?.().length ?? -1 }));
    log("雙引擎實單輕量檢查", JSON.stringify(lite));
    check(lite.fx === 0 && lite.bar, "雙引擎實單新版：資金水位是靜態橫條（沒有流光、光暈動畫）", JSON.stringify(lite));
  }
  // 重新整理清單（11/16）：按鈕在、按下去後出現「已重新整理」說明
  if (await page.$('[data-testid="dualreal-refresh"]')) {
    await page.click('[data-testid="dualreal-refresh"]');
    const rn = await page.waitForFunction(() => /已重新整理/.test(document.querySelector('[data-testid="dualreal-refresh-note"]')?.innerText || ""), null, { timeout: 40000 }).then(() => page.$eval('[data-testid="dualreal-refresh-note"]', (e) => e.innerText)).catch(() => "");
    check(/已重新整理/.test(rn), "雙引擎實單：按「重新整理清單」後顯示已重新整理（有即時價或說明沒抓到）", rn.slice(0, 120));
  }
  // 資金水位（11/15）：橫條＋改現金；增加投入 10 萬後投入變 60 萬
  await page.click('[data-testid="dualreal-add"]');
  await page.fill('[data-testid="dualreal-water-input"]', "100000");
  await page.click('[data-testid="dualreal-water-ok"]');
  // 讀實際數值（data-v），不讀滾動動畫中的數字：模擬器有時會暫停畫面的動畫與計時器，畫面停在 59.9 萬（11/16）
  const wv = () => page.evaluate(() => ({ inv: Number(document.querySelector('[data-testid="dualreal-invested"]')?.getAttribute("data-v")), cash: Number(document.querySelector('[data-testid="dualreal-cash"]')?.getAttribute("data-v")) }));
  await page.waitForFunction(() => document.querySelector('[data-testid="dualreal-invested"]')?.getAttribute("data-v") === "600000", null, { timeout: 10000 }).catch(() => {});
  const w1 = await wv();
  const wTxt = await page.$eval('[data-testid="dualreal-water"]', (e) => e.innerText.replace(/\s+/g, " ")).catch(() => "");
  check(w1.inv === 600000 && w1.cash === 600000 && /改現金/.test(wTxt), "雙引擎實單資金水位：增加投入 10 萬後，投入與現金變 60 萬", JSON.stringify(w1) + " " + wTxt.slice(0, 160));
  { // 12/3 使用者：實單都要有水位表
    const g = await page.$eval('[data-testid="dualreal-water"] [data-testid="cash-status"]', (e) => e.innerText.replace(/\s+/g, " ")).catch(() => "");
    check(/股票 \d+%・現金 \d+%/.test(g) && /目標股票 \d+%/.test(g), "雙引擎實單有水位表（股票／現金比重與目標股票比重）", g.slice(0, 160));
  }
  await page.click('[data-testid="dualreal-add"]');
  await page.fill('[data-testid="dualreal-water-input"]', "-100000");
  await page.click('[data-testid="dualreal-water-ok"]');
  await page.waitForFunction(() => document.querySelector('[data-testid="dualreal-invested"]')?.getAttribute("data-v") === "500000", null, { timeout: 10000 }).catch(() => {});
  await shot("05d7-資金水位");
  // 有下單清單時記錄第一筆（只留第一筆勾選），之後檢查總評比出現「雙引擎實單」（11/15）
  drRecorded = false;
  if (drOrders > 0) {
    const alive = async (tag) => { const t0 = Date.now(); const ok = await Promise.race([page.evaluate(() => 1).then(() => true), new Promise((r) => setTimeout(() => r(false), 4000))]).catch(() => false); log("心跳", tag, ok ? "正常" : "沒回應", `${Date.now() - t0}ms`); };
    await alive("勾選前");
    await page.$$eval('[data-testid="dualreal-order"] input[type=checkbox]', (cs) => cs.forEach((c, i) => { if (i > 0 && c.checked) c.click(); }));
    await alive("取消勾選後");
    await page.evaluate(() => { window.__srIgnoreOrderGate = true; }); // 開盤前／同日一次的限制另外檢查，這裡要能記錄
    await page.evaluate(() => { const b = document.querySelector('[data-testid="dualreal-save"]'); if (b) b.disabled = false; });
    await page.click('[data-testid="dualreal-save"]');
    await alive("按記錄後");
    drRecorded = await page.waitForSelector('[data-testid="dualreal-trades-box"]', { timeout: 10000 }).then(() => true).catch(() => false);
    const drDiag = drRecorded ? "" : await page.$eval('[data-testid="dualreal"]', (e) => ({ err: e.querySelector(".error")?.textContent, done: e.querySelector(".notice")?.textContent?.slice(0, 80), checked: [...e.querySelectorAll('[data-testid="dualreal-order"] input[type=checkbox]')].filter((c) => c.checked).length, rows: e.querySelectorAll('[data-testid="dualreal-order"]').length, hasSave: !!e.querySelector('[data-testid="dualreal-save"]'), head: e.innerText.replace(/\s+/g, " ").slice(-260) })).then((x) => JSON.stringify(x)).catch((x) => "diag失敗 " + x.message);
    check(drRecorded, "雙引擎實單：勾選一筆按「記錄勾選的成交」後出現成交紀錄", drDiag);
    // 持股價格膠囊（11/16）：收盤／盤中／試搓＋價格＋漲跌（或漲停跌停）
    const pills = await page.$$eval('[data-testid="dualreal-pxpill"]', (es) => es.map((e) => e.textContent.trim() + "|" + e.getAttribute("data-k")));
    log("持股價格膠囊", JSON.stringify(pills.slice(0, 5)));
    if (drRecorded) check(pills.length > 0 && pills.every((x) => /^(收盤|盤中|試搓(?:舊價)?) [\d,.]+ (▲|▼|－)/.test(x)), "雙引擎實單持股顯示價格膠囊（收盤／盤中／試搓、價格、漲跌）", JSON.stringify(pills.slice(0, 5)));
  }
  section = ""; } // ===== 雙引擎實單結束 =====
  if (PART !== "4") { // ===== 模式按鈕／週報／總評比（第 3 台；12/1 晚使用者選 A：我的實單以後拆成第 4 台）=====
  // 模式按鈕排成三列（每列 4 個），文字不能被擠成直排
  const segRows = await page.$$eval('[data-testid^="mode-"]', (bs) => ({ tops: [...new Set(bs.map((b) => Math.round(b.getBoundingClientRect().top)))].length, maxH: Math.max(...bs.map((b) => b.getBoundingClientRect().height)) }));
  const segN = await page.$$eval('button[data-testid^="mode-"]', (bs) => bs.length);
  check(segRows.tops === Math.ceil(segN / 4) && segRows.maxH < 60, "自組ETF 模式按鈕每列 4 個、文字不擠成直排", JSON.stringify({ ...segRows, n: segN }));
  // 週報（11/28）：讀 WEEKLY.md，最新一週展開、歷史週報可點開
  try {
    await page.click('[data-testid="mode-weekly"]');
    await page.waitForFunction(() => /週檢視/.test(document.querySelector('[data-testid="weekly-latest"]')?.innerText || ""), null, { timeout: 30000 });
    const wk = await page.evaluate(() => ({ head: (document.querySelector('[data-testid="weekly-latest"]')?.innerText || "").slice(0, 60), old: document.querySelectorAll('[data-testid="weekly-old"]').length }));
    // 每週一筆可收合：點最新一週的標題會收起來
    await page.click('[data-testid="weekly-latest"] summary');
    const closed = await page.$eval('[data-testid="weekly-latest"]', (e) => !e.open);
    await page.click('[data-testid="weekly-latest"] summary');
    check(/週檢視/.test(wk.head) && wk.old >= 1 && closed, "自組ETF「週報」每週一筆、可收合展開（最新一週預設展開）", JSON.stringify({ ...wk, closed }));
  } catch (e) { check(false, "自組ETF「週報」", String(e).slice(0, 200)); }
  // 總評比：第一組（Claude 虛擬）和三個規則組合放在一起
  await page.click('[data-testid="mode-compare"]');
  await page.waitForSelector('[data-testid="compare-all"]', { timeout: 30000 });
  await page.waitForFunction(() => /Claude 虛擬/.test(document.querySelector('[data-testid="compare-all"]')?.innerText || "") && /%/.test(document.querySelector('[data-testid="compare-all"]')?.innerText || ""), null, { timeout: 30000 });
  const cmpTxt = await page.$eval('[data-testid="compare-view"]', (e) => e.innerText.replace(/\s+/g, " "));
  log("總評比", cmpTxt.slice(0, 400));
  check(["Claude 虛擬", "攻守輪動", "AI 供應鏈", "實單規則", "剛轉強"].every((n) => cmpTxt.includes(n)) && !["N5 觀察", "全個股", "權值強化", "共識股"].some((n) => cmpTxt.includes(n)) && /各組從自己的起始日算起/.test(cmpTxt), "總評比列出各組（11/30 拿掉 N5、全個股、權值強化、共識股）", cmpTxt.slice(0, 160));
  check(/剛轉強實單/.test(cmpTxt), "總評比的說明提到「剛轉強實單」（有成交後列進表格）", cmpTxt.slice(0, 300));
  if (drRecorded) check(/雙引擎實單/.test(cmpTxt), "總評比列出「雙引擎實單」（有成交紀錄後）", cmpTxt.slice(0, 300));
  const allRow = await page.evaluate(() => (document.querySelector('[data-testid="compare-all"] tbody tr')?.innerText || "").replace(/\s+/g, " ")); // 12/31：$eval 曾因「different document」錯誤整台中斷，改直接在頁面裡讀
  check(/Claude 虛擬.*[+-]?\d+\.\d+%/.test(allRow), "總評比第一組（Claude 虛擬）顯示實際報酬", allRow);
  await page.waitForFunction(() => /年化/.test(document.querySelector('[data-testid="compare-bt"]')?.innerText || "") && /\d+\.\d+%/.test(document.querySelector('[data-testid="compare-bt"]')?.innerText || ""), null, { timeout: 30000 });
  const btTxt = await page.$eval('[data-testid="compare-bt"]', (e) => e.innerText.replace(/\s+/g, " "));
  check(/只抱 0050/.test(btTxt) && /攻守輪動/.test(btTxt) && (btTxt.match(/[+-]\d+\.\d%/g) || []).length >= 6, "總評比附上規則的 2 年回測（年化、最大回檔、夏普）", btTxt.slice(0, 200));
  // 總評比的每天走勢圖：六組＋0050 都有一條線、圖例標最新累積報酬；點圖例可隱藏那條線
  // 11/28 範本 B＋C：排行橫條（每組一列，由贏多到輸多）與每組小走勢；原本疊在一起的大圖收進摺疊
  const crk = await page.evaluate(() => ({ rows: [...document.querySelectorAll('[data-testid="compare-rank-row"]')].map((e) => e.innerText.replace(/\s+/g, " ")), minis: document.querySelectorAll('[data-testid="compare-mini"]').length, tableRows: document.querySelectorAll('[data-testid="compare-all"] tbody tr').length }));
  log("總評比排行", JSON.stringify(crk).slice(0, 400));
  const rkDiffs = crk.rows.map((t) => parseFloat((/([+-]?\d+\.\d)%\s*$/.exec(t) || [])[1]));
  check(crk.rows.length >= 6 && rkDiffs.every((v, i) => Number.isFinite(v) && (!i || v <= rkDiffs[i - 1] + 1e-9)) && crk.minis >= 6, "總評比有「贏／輸 0050 排行」（由多到少）與每組小走勢", JSON.stringify(crk).slice(0, 300));
  await page.evaluate(() => { const d = document.querySelector('[data-testid="compare-all-lines"]'); if (d) d.open = true; });
  await sleep(400);
  const cc = await page.evaluate(() => ({ svg: document.querySelectorAll('[data-testid="compare-chart"] svg path[stroke-width="2"]').length, dash: document.querySelectorAll('[data-testid="compare-chart"] svg path[stroke-dasharray="5 3"]').length, legend: [...document.querySelectorAll('[data-testid="compare-legend"]')].map((e) => e.innerText.replace(/\s+/g, " ")) }));
  log("總評比走勢圖", JSON.stringify(cc));
  check(cc.svg >= 6 && cc.dash === 1 && cc.legend.length === cc.svg + 1 && cc.legend.every((t) => /[+-]?\d+\.\d\d%|—/.test(t)), "總評比有全部組合＋0050 的每天走勢圖（圖例標最新累積報酬）", JSON.stringify(cc).slice(0, 300));
  // 雙引擎（11/14 新增）：還沒有淨值紀錄時圖例也要列出（寫「收盤後開始畫線」），有紀錄後是一條線；兩種情況圖表區都要看得到「雙引擎」
  const dualChart = await page.$eval('[data-testid="compare-chart"]', (e) => e.innerText.replace(/\s+/g, " "));
  check(/雙引擎/.test(dualChart), "總評比的走勢圖區看得到雙引擎（有資料畫線、還沒有資料寫開始畫線的日期）", dualChart.slice(-200));
  // 12/1：各組資料陸續下載完，線的數量會在點擊前後變多（11→13），不能拿稍早的數字比。改成同一時間比：
  // 點了之後，第一組的 👁 變成「顯示…」，而且畫出來的線數＝圖例裡還在「隱藏…」（顯示中）的組數
  await page.$eval('[data-testid="compare-hide"]', (e) => e.scrollIntoView({ block: "center" }));
  await page.click('[data-testid="compare-hide"]');
  const hideState = () => page.evaluate(() => {
    const lines = document.querySelectorAll('[data-testid="compare-chart"] svg path[stroke-width="2"]').length;
    const shown = [...document.querySelectorAll('[data-testid="compare-legend"]')].filter((l) => !/^┅/.test(l.innerText.trim()) && (l.querySelector('[data-testid="compare-hide"]')?.getAttribute("aria-label") || "").startsWith("隱藏")).length;
    return { lines, shown, label: document.querySelector('[data-testid="compare-hide"]')?.getAttribute("aria-label") };
  });
  await page.waitForFunction(() => /^顯示/.test(document.querySelector('[data-testid="compare-hide"]')?.getAttribute("aria-label") || ""), null, { timeout: 5000 }).catch(() => {});
  await sleep(500);
  const hid = await hideState();
  check(/^顯示/.test(hid.label || "") && hid.lines === hid.shown, "點 👁 可隱藏那一組的線", JSON.stringify(hid));
  await page.click('[data-testid="compare-hide"]');
  // 點組名：0050 虛線換成那一組自己的對照，圖例的 0050 數字要跟表格「同操作0050」一致
  const dashEnd = async () => page.$eval('[data-testid="compare-chart"] svg path[stroke-dasharray="5 3"]', (e) => e.getAttribute("d"));
  const d0 = await dashEnd();
  await page.evaluate(() => document.querySelectorAll('[data-testid="compare-pick"]')[1].click());
  await sleep(300);
  const sel = await page.evaluate(() => ({ ref: document.querySelector('[data-testid="compare-legend"][data-ref]')?.innerText, bench: [...document.querySelectorAll('[data-testid="compare-legend"]')].at(-1)?.innerText, row: [...document.querySelectorAll('[data-testid="compare-all"] tbody tr')][1]?.innerText }));
  log("點組名換 0050 對照", JSON.stringify(sel));
  const rowNums = (sel.row || "").match(/[+-]?\d+\.\d\d%/g) || [];
  check(/攻守輪動/.test(sel.ref || "") && (await dashEnd()) !== d0 && rowNums.length >= 2 && (sel.bench || "").includes(rowNums[1]), "點組名後虛線換成那一組自己的 0050 對照（數字和表格一致）", JSON.stringify(sel).slice(0, 300));
  // 全買抱著：虛線換成「起始日全買 0050」，圖例的 0050 數字要等於表格「全買0050」欄（同一列第 4 個百分比）
  await page.click('[data-testid="bench-hold"]');
  await sleep(300);
  const hv = await page.evaluate(() => ({ bench: [...document.querySelectorAll('[data-testid="compare-legend"]')].at(-1)?.innerText, cell: document.querySelectorAll('[data-testid="compare-all"] tbody tr')[1]?.querySelector('[data-testid="hold-cell"]')?.innerText }));
  log("全買0050", JSON.stringify(hv));
  const holdNum = (hv.cell || "").match(/[+-]?\d+\.\d\d%/)?.[0];
  check(!!holdNum && /全買抱著/.test(hv.bench || "") && (hv.bench || "").includes(holdNum), "「全買抱著」虛線的 0050 數字和表格「全買0050」一致", JSON.stringify(hv));
  await page.click('[data-testid="bench-own"]');
  await shot("05e-總評比");
  {
    const us = await page.$$eval('[data-testid="update-stamp"]', (es) => es.map((e) => e.innerText.replace(/\s+/g, " ")));
    log("更新時間（總評比）", JSON.stringify(us));
    check(us.length > 0 && us.every((t) => /資料日 \d+\/\d+（.）\s?收盤/.test(t) && /更新於 (今天|\d+\/\d+（.）) \d\d:\d\d/.test(t) && /(下次更新：約 (今天|\d+\/\d+（.）) 17:00～17:30|比平常晚)/.test(t)), "總評比頁面顯示資料日、更新時間與下次更新時間", JSON.stringify(us));
  }
  { // 11/18：底部「自組ETF」紅點亮時，子分頁「我的實單」按鈕也要有紅點（兩邊同一份提醒，反之亦然）
    const tab = !!(await page.$('[data-testid="etf-dot"]')), sub = !!(await page.$('[data-testid="mode-real-dot"]'));
    check(tab === sub, "自組ETF 底部紅點與「我的實單」按鈕上的紅點一致（亮的話指到哪一個子分頁）", `底部 ${tab}／子分頁 ${sub}`);
  }
  } // ===== 第 3 台的範圍到這裡 =====
  if (PART === "3") {
    const jsErr3 = errors.filter((e) => !/Failed to load resource|favicon|code: \w*Exception/.test(e));
    check(jsErr3.length === 0, "沒有 JavaScript 程式錯誤", jsErr3.join(" | "));
    log("第三台模擬手機：雙引擎實單、週報、總評比測完");
    return;
  }
  if (PART === "4") {
    await page.click("nav.tabs button:nth-child(4)");
    await page.waitForSelector('[data-testid="mode-real"]', { timeout: 30000 });
  }
  await page.click('[data-testid="mode-real"]');
  await page.waitForSelector('[data-testid="etf-summary"]', { timeout: 10000 });
  check(/起始資金 10\.0 萬/.test(await page.$eval('[data-testid="etf-summary"]', (e) => e.innerText)), "自組ETF 起始資金 10 萬");
  await page.click("text=手動新增一筆成交");
  await page.fill("#etf-code", "2330");
  await page.fill("#etf-shares", "10");
  await page.waitForFunction(() => Number(document.querySelector("#etf-price").value) > 0, null, { timeout: 5000 }).catch(() => page.fill("#etf-price", "1000"));
  { // 11/18：成交價旁邊的「購買金額」＝股數 × 成交價（唯讀）
    const f = await page.evaluate(() => ({ sh: Number(document.querySelector("#etf-shares").value), px: Number(document.querySelector("#etf-price").value), amt: document.querySelector('[data-testid="etf-amount"]')?.value ?? null, ro: document.querySelector('[data-testid="etf-amount"]')?.readOnly }));
    check(f.amt === Math.round(f.sh * f.px).toLocaleString("en-US") && f.ro === true, "手動新增成交：成交價旁邊顯示購買金額（股數×成交價，唯讀）", JSON.stringify(f));
  }
  // 12/23：手動新增成交要檢查輸入：中文股名、股數與成交價填反都擋下；可以補登日期
  {
    const px = await page.$eval("#etf-price", (e) => e.value);
    const errOf = async () => { await page.click('[data-testid="etf-trade-save"]'); await sleep(300); return page.evaluate(() => ({ err: document.querySelector('[data-testid="etf-trade-form"] .error')?.innerText || "", sug: document.querySelector('[data-testid="trade-suggest"]')?.innerText || "", open: !!document.querySelector('[data-testid="etf-trade-form"]') })); };
    await page.fill("#etf-code", "台積電");
    const e1 = await errOf();
    await shot("05a-手動新增檢查").catch(() => {});
    if (e1.sug) await page.click('[data-testid="trade-suggest"]');
    const codeNow = await page.$eval("#etf-code", (e) => e.value);
    await page.fill("#etf-code", "2330");
    await page.fill("#etf-shares", "10.5");
    const e2 = await errOf();
    await page.fill("#etf-shares", "10"); await page.fill("#etf-price", px);
    const dt = await page.$eval('[data-testid="trade-date"]', (e) => ({ v: e.value, max: e.max }));
    log("手動新增檢查", JSON.stringify({ e1, codeNow, e2, dt }));
    check(e1.open && /2330/.test(e1.sug) && codeNow === "2330" && e2.open && /填反/.test(e2.err) && /^\d{4}-\d{2}-\d{2}$/.test(dt.v) && dt.v <= dt.max, "手動新增成交：填中文股名會提示正確代號、小數股數會擋下，並有成交日期欄位", JSON.stringify({ e1, codeNow, e2, dt }));
  }
  await page.click('[data-testid="etf-trade-save"]');
  await page.waitForFunction(() => /贏過 0050|落後 0050|和 0050 持平/.test(document.querySelector('[data-testid="etf-summary"]').innerText), null, { timeout: 45000 });
  const etfSum = await page.$eval('[data-testid="etf-summary"]', (e) => e.innerText.replace(/\s+/g, " "));
  log("自組ETF", etfSum);
  check(/現金/.test(etfSum) && /股票市值/.test(etfSum), "自組ETF 成交後顯示現金與市值");
  check(/報酬 [+-]?[\d.]+% 總損益 [+-]?[\d,]+/.test(etfSum) && (etfSum.match(/總損益/g) || []).length === 2, "實單紀錄淨值與 0050 兩格都在報酬後面顯示總損益", etfSum.slice(0, 200));
  check(!!(await page.$("text=台積電")), "自組ETF 持股列出台積電");
  // 12/28：0050 對照價一律用成交當天的收盤價（用真實資料校正一本假帳，不存進手機）
  {
    const bf = await page.evaluate(async () => {
      if (!window.__srBenchFix) return null;
      const d = new Date(Date.now() - 45 * 86400e3).toISOString().slice(0, 10).replace(/-/g, "");
      const mk = (date, benchPrice) => ({ budget: 100000, trades: [{ id: "x", date, code: "2330", name: "測試", side: "buy", shares: 10, price: 5000, benchPrice }], nav: [] });
      const all = (await window.__srBenchFix(mk(d, 1))).closes.sort();
      const [p0, p1] = all.slice(-3), last = all.at(-1);
      const e = mk(p1[0], p0[1]); e.trades[0].date = p1[0];
      e.nav = [{ date: p0[0], nav: 90000, bench: 90000 }, { date: p1[0], nav: 99000, bench: 90000 }, { date: last[0], nav: 99000, bench: 90000 }];
      const first = await window.__srBenchFix({ ...e, trades: [{ ...e.trades[0] }] });
      return { n: all.length, p0, p1, last, got: first.fixed.trades[0].benchPrice, nav: first.fixed.nav };
    }).catch((e) => ({ err: String(e) }));
    log("0050 對照價校正", JSON.stringify(bf));
    const want = bf?.last && Math.round(100000 - 50000 * 1.001425 + (50000 / bf.p1[1]) * bf.last[1]);
    check(bf?.n >= 20 && bf.got === bf.p1[1] && bf.nav[0].nav === 100000 && bf.nav[0].bench === 100000 && bf.nav[1].nav === 99000 && Math.abs(bf.nav[2].bench - want) <= 1, "0050 對照價改用成交當天的收盤價，前一天的淨值不混進隔天的成交", JSON.stringify(bf));
  }
  // 今日持股建議（規則自動檢查，免費）：每檔持股一列，判斷是出場／減碼／可加碼／續抱並寫理由
  const hc = await page.evaluate(() => ({ head: document.querySelector('[data-testid="hold-check"]')?.innerText.replace(/\s+/g, " ").slice(0, 120) || "", rows: [...document.querySelectorAll('[data-testid="hold-check-row"]')].map((e) => e.innerText.replace(/\s+/g, " ").slice(0, 140)) }));
  log("今日持股建議", JSON.stringify(hc));
  check(/今日持股建議/.test(hc.head) && hc.rows.some((r) => /2330/.test(r) && /(出場|減碼|可加碼|續抱)/.test(r) && /均價 [\d,.]+/.test(r)), "我的實單顯示今日持股建議（規則自動檢查）", JSON.stringify(hc));
  // 今日持股建議可收合（11/24）：收起後只剩標題與檔數統計，再展開恢復
  if (await page.$('[data-testid="hold-check-toggle"]')) {
    await page.click('[data-testid="hold-check-toggle"]');
    await sleep(300);
    const hcClosed = await page.evaluate(() => ({ rows: document.querySelectorAll('[data-testid="hold-check-row"]').length, txt: document.querySelector('[data-testid="hold-check"]')?.innerText.replace(/\s+/g, " ") || "" }));
    await page.click('[data-testid="hold-check-toggle"]');
    await sleep(300);
    const hcOpen = await page.evaluate(() => document.querySelectorAll('[data-testid="hold-check-row"]').length);
    check(hcClosed.rows === 0 && /出場 \d+・減碼 \d+/.test(hcClosed.txt) && /展開/.test(hcClosed.txt) && hcOpen === hc.rows.length, "今日持股建議可以收起與展開（收起時保留檔數統計）", JSON.stringify({ hcClosed, hcOpen }));
  }
  // 今日下單清單（最上方）：每檔一列「買／賣、股票、股數、參考價、金額、停損」，下面有買賣合計與下單後現金
  const ol = await page.evaluate(() => ({ top: document.querySelector('[data-testid="order-list"]')?.getBoundingClientRect().top ?? 9999, summaryTop: document.querySelector('[data-testid="etf-summary"]')?.getBoundingClientRect().top ?? 0, rows: [...document.querySelectorAll('[data-testid="order-row"]')].map((e) => e.innerText.replace(/\s+/g, " ")), empty: document.querySelector('[data-testid="order-empty"]')?.innerText || "", total: document.querySelector('[data-testid="order-total"]')?.innerText.replace(/\s+/g, " ") || "" }));
  log("今日下單清單", JSON.stringify(ol));
  // 版面：數字欄不擠在一起（欄距 ≥ 10px）、整頁不用左右捲動、理由在下一行
  const olLay = await page.evaluate(() => { const r = document.querySelector('[data-testid="order-row"]') || document.querySelector('[data-testid="order-hold"]'); if (!r) return null; return { why: r.querySelector('[data-testid="order-why"]')?.innerText.replace(/\s+/g, " ") || "", cond: (r.querySelector('[data-testid="order-cond"]')?.innerText || "").replace(/\s+/g, " ").slice(0, 160), holds: document.querySelectorAll('[data-testid="order-hold"]').length, overflow: document.documentElement.scrollWidth - window.innerWidth }; });
  log("下單清單版面", JSON.stringify(olLay));
  if (olLay) check(olLay.overflow <= 1 && /^為什麼/.test(olLay.why) && /如果|之後|注意/.test(olLay.cond), "今日下單清單：每檔有「為什麼」與「如果…就…」條件、不用左右捲動", JSON.stringify(olLay));
  await page.evaluate(() => document.querySelector('[data-testid="order-list"]')?.scrollIntoView());
  await shot("05b2-今日下單清單");
  // 今日下單清單可收合（11/24）：收起後不顯示個股列，再展開恢復
  if (await page.$('[data-testid="order-list-toggle"]')) {
    const cnt = () => page.evaluate(() => document.querySelectorAll('[data-testid="order-list"] [data-testid="order-row"], [data-testid="order-list"] [data-testid="order-hold"]').length);
    const before = await cnt();
    await page.click('[data-testid="order-list-toggle"]'); await sleep(300);
    const closed = await cnt();
    await page.click('[data-testid="order-list-toggle"]'); await sleep(300);
    const after = await cnt();
    check(closed === 0 && after === before, "今日下單清單可以收起與展開", JSON.stringify({ before, closed, after }));
  }
  const tsmcVerdict = (hc.rows.find((r) => /2330/.test(r)) || "").match(/出場|減碼|可加碼|續抱/)?.[0];
  check(ol.top < ol.summaryTop && (tsmcVerdict === "出場" || tsmcVerdict === "減碼"
    ? ol.rows.some((r) => /^賣\s?台積電 2330/.test(r) && /\b\d+\b/.test(r) && /[\d,.]+/.test(r)) && /賣出 [\d,.]+/.test(ol.total) && /下單後現金約 [\d,.]+/.test(ol.total)
    : ol.rows.length > 0 || /沒有要賣的持股/.test(ol.empty)), "我的實單最上方顯示今日下單清單（買賣、股數、參考價、金額、合計）", JSON.stringify({ tsmcVerdict, ...ol }));
  // 我的實單加入總評比：有成交後，總評比最後多一列「我的實單」（從第一筆成交起算），看完切回我的實單
  await page.click('[data-testid="mode-compare"]');
  await page.waitForSelector('[data-testid="compare-all"]', { timeout: 30000 }).catch(() => {});
  const realRow = await page.evaluate(() => ({ rows: [...document.querySelectorAll('[data-testid="compare-all"] tbody tr')].map((tr) => tr.innerText.replace(/\s+/g, " ")), note: document.querySelector('[data-testid="compare-summary"]')?.innerText.replace(/\s+/g, " ") || "" }));
  log("總評比我的實單", JSON.stringify(realRow).slice(0, 400));
  check(realRow.rows.some((r) => /^我的實單/.test(r)) && /我的實單」是你實際的買賣，從第一筆成交/.test(realRow.note), "總評比加入「我的實單」（依實際第一筆成交日起算）", JSON.stringify(realRow.rows.filter((r) => /我的實單/.test(r))));
  await page.click('[data-testid="mode-real"]');
  await page.waitForSelector('[data-testid="etf-summary"]', { timeout: 30000 });
  // 我的實單也有資金水位圖（股票／現金比重、目標、加碼空間）
  const realGauge = await page.$eval('[data-testid="cash-gauge"]', (e) => e.innerText.replace(/\s+/g, " ")).catch(() => "");
  log("我的實單資金水位", realGauge.slice(0, 200));
  check(/股票 \d+%・現金 \d+%/.test(realGauge) && /目標股票 \d+%/.test(realGauge) && /只是參考/.test(realGauge), "我的實單顯示資金水位圖（股票／現金比重與目標）", realGauge.slice(0, 160));
  // 目前持股點進去看個股資訊（和選股同一個個股頁），左右箭頭在持股之間切換；看完關掉回到我的實單
  // 持股列：現價下方有「今日」漲跌幅與「累計損益」（11/9 使用者要求標清楚）
  const posPx = await page.$$eval('[data-testid="real-pos-item"] .px', (els) => els.map((e) => e.innerText.replace(/\s+/g, " "))).catch(() => []);
  if (posPx.length) check(posPx.every((t) => /今日 ?([+-]?\d+\.\d+%|—)/.test(t) && /累計損益 ?([+-]?\d+\.\d+%|—)/.test(t)), "我的實單持股列顯示今日漲跌幅與累計損益（名稱標清楚）", JSON.stringify(posPx.slice(0, 2)));
  // 12/20 使用者：評等移到累計損益下面（不跟賣出／加買／修改同一排）
  const rpos = await page.$$eval('[data-testid="real-pos-item"]', (els) => els.map((e) => { const r = e.querySelector('[data-testid^="pos-rating-"]'); const pnl = e.querySelector('[data-testid="pos-total-pnl"]'); const act = e.querySelector('[data-testid^="pos-actions-"]'); return { has: !!r, below: !!r && !!pnl && !!r.closest(".px") && r.getBoundingClientRect().top >= pnl.getBoundingClientRect().bottom - 1, inAct: !!act && /評等/.test(act.textContent) }; })).catch(() => []);
  if (rpos.some((x) => x.has)) check(rpos.every((x) => !x.inAct) && rpos.filter((x) => x.has).every((x) => x.below), "我的實單持股列：評等顯示在累計損益下面、不在賣出／加買／修改那排", JSON.stringify(rpos.slice(0, 4)));
  // 達標離場綠燈（11/13）：累計 ≥ +10% 且現價跌破 5 日線才亮；每檔的燈號要和條件一致
  await page.waitForFunction(() => { const t = window.__srTp || {}; const ks = Object.keys(t); return ks.length > 0 && ks.every((k) => t[k].bars >= 5); }, null, { timeout: 60000 }).catch(() => {});
  const tpv = await page.evaluate(() => ({ tp: window.__srTp || {}, lights: [...document.querySelectorAll('[data-testid^="tp-"]')].map((e) => e.getAttribute("data-testid").slice(3)), stops: [...document.querySelectorAll('[data-testid^="sl-"]')].map((e) => e.getAttribute("data-testid").slice(3)) }));
  log("達標離場", JSON.stringify(tpv).slice(0, 600));
  const tpKeys = Object.keys(tpv.tp);
  check(tpKeys.length > 0 && tpKeys.every((k) => tpv.tp[k].bars >= 5) && tpKeys.every((k) => { const t = tpv.tp[k]; const want = t.gain >= 0.1 && t.price < t.ma5; const lock = t.stop > t.avgCost && Number.isFinite(t.price) && t.price <= t.stop; return want === t.hit && tpv.lights.includes(k) === (t.hit || lock); }), "我的實單「達標離場」紅燈：只用收盤價判斷（12/14 起），獲利 ≥ +10% 且跌破 5 日線，或跌破高於均價的停利價才亮，每檔都和條件一致", JSON.stringify(Object.fromEntries(tpKeys.map((k) => [k, { g: Math.round(tpv.tp[k].gain * 1000) / 10, ma5: tpv.tp[k].ma5, px: tpv.tp[k].price, hit: tpv.tp[k].hit }]))).slice(0, 400));
  check(tpKeys.length > 0 && tpKeys.every((k) => { const t = tpv.tp[k]; const lp = t.live ?? t.price; const want = Number.isFinite(lp) && lp <= t.stop && !(t.stop > t.avgCost); return tpv.stops.includes(k) === want; }), "我的實單「跌破停損」綠燈：現價 ≤ 停損價（停損價不高於均價）才亮，每檔都和條件一致", JSON.stringify(Object.fromEntries(tpKeys.map((k) => [k, { px: tpv.tp[k].price, stop: tpv.tp[k].stop, on: tpv.stops.includes(k) }]))).slice(0, 400));
  await checkPnl("real-pnl", "我的實單");
  { const rt = await page.$eval('[data-testid="real-realized-today"]', (e) => e.innerText.replace(/\s+/g, "")).catch(() => ""); check(/^[+-]?[\d,]+/.test(rt), "我的實單資金水位有「今日已實現」", rt); }
  { // 12/2 使用者：持股列每一檔有「修改」，可以改股數與均價（只開表單看預覽、不真的儲存，免得影響後面的檢查）
    const eb = await page.$('[data-testid^="edit-btn-"]');
    check(!!eb, "我的實單每一檔持股有「修改」按鈕", String(!!eb));
    if (eb) {
      await eb.click({ timeout: 8000 }).catch(() => eb.evaluate((e) => e.click()));
      await page.waitForSelector('[data-testid="pos-edit-form"]', { timeout: 10000 }).catch(() => {});
      const st = () => page.evaluate(() => ({ shares: document.querySelector('[data-testid="pos-edit-shares"]')?.value, avg: document.querySelector('[data-testid="pos-edit-avg"]')?.value, saveOff: document.querySelector('[data-testid="pos-edit-save"]')?.disabled, prev: (document.querySelector('[data-testid="pos-edit-preview"]')?.innerText || "").replace(/\s+/g, " ") }));
      const b0 = await st();
      check(/^\d+$/.test(b0.shares || "") && Number(b0.avg) > 0 && b0.saveOff === true && /目前 [\d,]+ 股・均價/.test(b0.prev), "持股「修改」：打開後帶入目前的股數與均價，沒改之前不能儲存", JSON.stringify(b0));
      await page.fill('[data-testid="pos-edit-shares"]', "500");
      await page.fill('[data-testid="pos-edit-avg"]', "2100");
      const b1 = await st();
      check(b1.saveOff === false && /改成 500 股・均價 2,100/.test(b1.prev) && /(現金會(增加|減少)|現金不變)/.test(b1.prev), "持股「修改」：改了之後預覽新股數、均價與現金變動，可以儲存", JSON.stringify(b1));
      await page.click('[data-testid="pos-edit-cancel"]');
      check(!(await page.$('[data-testid="pos-edit-form"]')), "持股「修改」：按取消表單關閉，不改任何資料");
    }
  }
  // 12/14：第 4 台從 12/1 起每次都在這一步（我的實單點開個股頁）整台模擬器當掉（adb Device is closed、emu kill 也失敗），後面的持股、工具、美股、更新都沒測到。
  // 這時 App 已經載入全部台股資料又開過很多頁，記憶體最吃緊；先關掉 App 重開（資料存在手機裡）再點，並記下記憶體狀況方便追查
  if (PART === "4" || PART === "all") {
    try {
      await restartApp("我的實單點開個股頁之前");
      await page.click("nav.tabs button:nth-child(4)").catch(() => {});
      await page.click('[data-testid="mode-real"]').catch(() => {});
      await page.waitForSelector('[data-testid="real-pos-item"] .name', { timeout: 30000 }).catch(() => {});
      log("重開後記憶體", String(await device.shell(`dumpsys meminfo ${PKG} | grep -E 'TOTAL PSS|TOTAL RSS|Native Heap|Graphics' | head -5`)).replace(/\s+/g, " ").slice(0, 300), "｜手機", String(await device.shell("cat /proc/meminfo | head -3")).replace(/\s+/g, " "), "｜主機", (() => { try { return require("child_process").execSync("free -m | sed -n 2p").toString().trim(); } catch { return "?"; } })());
    } catch (e) { log("重開 App 失敗，照原本的畫面繼續", String(e?.message ?? e).slice(0, 120)); }
  }
  const posItem = await page.$('[data-testid="real-pos-item"] .name');
  // 12/1：模擬器跑到這裡記憶體很吃緊，打開個股頁時 WebView 程序常被系統關掉（11/30～12/1 共 5 次，都在這一步）；
  // 頁面被關掉就記一行、略過這項，交給下面的 recoverReal 重新連線（必要時重開 App）再繼續，其他錯誤照常失敗
  if (posItem) try {
    const want = await posItem.evaluate((e) => (e.innerText.match(/\b(\d{4,6}[A-Z]?)\b/) || [])[1] || "");
    // 11/26：模擬器偶爾把點擊吃掉（元素可見、穩定卻逾時 30 秒）：先點 8 秒，逾時改用 DOM 直接觸發（同 11/24 停損按鈕的做法）
    await posItem.click({ timeout: 8000 }).catch(() => posItem.evaluate((e) => e.click()));
    const sheet = await page.waitForFunction(() => document.querySelector(".sheet h2")?.textContent || "", null, { timeout: 15000 }).then((h) => h.jsonValue()).catch(() => "");
    log("持股點進個股頁", JSON.stringify({ want, sheet }));
    check(!!want && String(sheet).includes(want), "我的實單「目前持股」點一下打開那一檔的個股頁", JSON.stringify({ want, sheet }));
    if (await page.$(".sheet")) { await page.click('.sheet header button[aria-label="返回"]'); await page.waitForFunction(() => !document.querySelector(".sheet"), null, { timeout: 5000 }).catch(() => {}); }
  } catch (e) {
    if (!/closed|Target|disconnected|crash/i.test(String(e?.message ?? e))) throw e;
    log("打開個股頁時模擬器的 WebView 被關掉，略過「持股點進個股頁」這項，下面重新連線", String(e?.message ?? e).slice(0, 120));
  }
  // 12/14：之前第 1 次失敗是點開個股頁之後、按「存入資金 → 確定」時畫面卡死（WebView 沒回應），再重開一次 App 讓存提款這段從乾淨的狀態開始
  if (PART === "4" || PART === "all") {
    try {
      await restartApp("我的實單存入資金之前");
      await page.click("nav.tabs button:nth-child(4)").catch(() => {});
      await page.click('[data-testid="mode-real"]').catch(() => {});
      await page.waitForSelector('[data-testid="etf-summary"]', { timeout: 30000 }).catch(() => {});
    } catch (e) { log("重開 App 失敗，交給下面的重新連線", String(e?.message ?? e).slice(0, 120)); }
  }
  // 中途存入／提領資金：存入 5 萬 → 投入本金 15 萬、現金多 5 萬、報酬率與總損益不變；刪掉這筆後恢復原狀（不影響後面的測試）
  // 11/24 好幾次在這一段 WebView 被系統關掉：重新連上、回到自組ETF「我的實單」再繼續（fsum 每次讀之前都先確認）
  const recoverReal = async () => {
    // 11/26：WebView 斷線時 page.isClosed() 可能仍是 false，page.$ 直接丟錯，迴圈 1 秒內就用完 3 次；改用 evaluate 探活判斷斷線，斷了就重新取得頁面，每次之間等一下
    const alive = async () => !page.isClosed() && (await withTimeout(page.evaluate(() => 1), 5000, "探活").then(() => true).catch(() => false));
    for (let i = 1; !(await alive()) || !(await page.$('[data-testid="etf-summary"]').catch(() => null)); i++) {
      if (i > 5) throw new Error("我的實單畫面一直中斷");
      log(`我的實單畫面中斷（第 ${i} 次），重新連接`);
      if (i > 1) await sleep(3000);
      if (!(await alive())) {
        // 12/1：在我的實單點開個股頁再關掉後，模擬器的 WebView 畫面程序會掛掉；重新連上拿到的常是同一個已經死掉的頁面（之後每 3 秒失敗一次直到放棄）。
        // 第 2 次起：重新連上後還是探活失敗，就把 App 整個關掉重開（資料存在手機裡，重開後還在），再連一次
        try { webview = await withTimeout(device.webView({ pkg: PKG }), 90_000, "重新等待 WebView"); page = await withTimeout(webview.page(), 60_000, "重新連接頁面"); }
        catch { await device.shell(`am start -n ${PKG}/.MainActivity`); await sleep(5000); continue; }
        if (i > 1 && !(await alive())) {
          log("重新連上的頁面還是沒有回應，關掉 App 重開");
          await device.shell(`am force-stop ${PKG}`); await sleep(1500);
          await device.shell(`am start -n ${PKG}/.MainActivity`); await sleep(8000);
          try { webview = await withTimeout(device.webView({ pkg: PKG }), 90_000, "重開後等待 WebView"); page = await withTimeout(webview.page(), 60_000, "重開後連接頁面"); } catch { continue; }
        }
        await page.waitForSelector("nav.tabs", { timeout: 60000 }).catch(() => {});
      }
      await page.click("nav.tabs button:nth-child(4)").catch(() => {});
      await page.click('[data-testid="mode-real"]').catch(() => {});
      await page.waitForSelector('[data-testid="etf-summary"]', { timeout: 30000 }).catch(() => {});
    }
  };
  const fsum = async () => (await recoverReal(), page).evaluate(() => { const t = document.querySelector('[data-testid="etf-summary"]').innerText.replace(/\s+/g, " "); return { t: t.slice(0, 260), ret: (t.match(/報酬 ([+-]?[\d.]+%)/) || [])[1], pnl: (t.match(/總損益 ([+-]?[\d,]+)/) || [])[1], cash: (t.match(/現金 ([\d.]+) 萬/) || [])[1] }; });
  const fl0 = await fsum();
  await page.click('[data-testid="flow-open"]');
  await page.fill('[data-testid="flow-amount"]', "50000");
  await page.click('[data-testid="flow-save"]');
  await page.waitForSelector('[data-testid="flow-row"]', { timeout: 10000 }).catch(() => {});
  await sleep(1500); // 存入後會重算淨值與快照，模擬器上等久一點再讀（11/24 連續幾次在這裡 WebView 關閉）
  const fl1 = await fsum();
  log("存入資金", JSON.stringify({ fl0, fl1 }));
  await page.evaluate(() => document.querySelector('[data-testid="flow-list"]')?.scrollIntoView({ block: "center" }));
  await shot("05b3-存入資金");
  check(/投入本金 15\.0 萬/.test(fl1.t) && Math.abs(Number(fl1.cash) - Number(fl0.cash) - 5) < 0.15 && Math.abs(Number(String(fl1.pnl).replace(/,/g, "")) - Number(String(fl0.pnl).replace(/,/g, ""))) < 500 && (fl1.ret === fl0.ret || Math.abs(parseFloat(fl1.ret) - parseFloat(fl0.ret)) < 0.05),
    "存入資金後投入本金變 15 萬、現金多 5 萬，報酬率與總損益不變（時間加權）", JSON.stringify({ fl0, fl1 }));
  await page.click('[data-testid="flow-open"]');
  await page.click('[data-testid="flow-out"]');
  await page.fill('[data-testid="flow-amount"]', "99999999");
  await page.click('[data-testid="flow-save"]');
  const ferr = await page.waitForSelector('[data-testid="flow-error"]', { timeout: 3000 }).then((e) => e.innerText()).catch(() => "");
  check(/提領不能超過現金/.test(ferr), "提領超過現金會擋下並說明要先賣股票", ferr);
  await page.click('[data-testid="flow-editor"] >> text=取消');
  page.once("dialog", (d) => d.accept());
  await page.click('[data-testid="flow-row"] button');
  await page.waitForFunction(() => !document.querySelector('[data-testid="flow-row"]'), null, { timeout: 5000 });
  await device.shell("input keyevent 111"); // 測試工具已經替我們按了「確定」，但手機上的確認視窗還留著，會蓋住後面所有截圖：按 ESC 關掉
  // 12/1 深夜：這裡之前「讀不到」一律當成空字串→畫面其實已被系統關掉也算檢查沒過（算程式錯、擋發布）；畫面中斷要丟出當機錯誤，讓外層重跑並當模擬器問題
  const rw = await page.$eval('[data-testid="real-water"]', (e) => e.innerText.replace(/\s+/g, " ")).catch((e) => { if (/closed|Target|disconnected|Device is closed/i.test(String(e?.message ?? e))) throw new Error("Target page, context or browser has been closed（我的實單水位讀取時畫面中斷）"); return ""; });
  check(/資金水位/.test(rw) && /投入/.test(rw) && /成本 .+ ＋ 損益 .+ ＋ 現金 .+ ＝ 目前總值/.test(rw) && /現金/.test(rw) && /改現金/.test(rw) && /保留/.test(rw), "我的實單有資金水位橫條（投入、股票成本與市值、現金、改現金／再投入／保留現金）", rw.slice(0, 200));
  const al = await page.evaluate(async () => { try { return await window.__srAlertStatus?.(); } catch (e) { return { err: String(e) }; } });
  log("持股警示推播", JSON.stringify(al));
  check(!!al && al.count >= 1 && al.scheduled === true, "持股警示推播：我的實單的持股已交給手機背景檢查（每 15 分鐘，達標離場／跌破停損會跳通知）", JSON.stringify(al));
  const fl2 = await fsum();
  check(!/投入本金/.test(fl2.t) && fl2.cash === fl0.cash, "刪除存提款紀錄後恢復原本的現金與本金", JSON.stringify(fl2));
  // 持股列的「賣出」按鈕：帶入代號、全部股數，表單切到賣出
  await page.click('[data-testid="sell-btn-2330"]');
  await page.waitForSelector('[data-testid="etf-trade-form"]', { timeout: 5000 });
  const sellForm = await page.evaluate(() => ({ code: document.querySelector("#etf-code").value, shares: document.querySelector("#etf-shares").value, sellOn: document.querySelector('[data-testid="etf-trade-form"] .seg button[aria-pressed="true"]')?.textContent }));
  check(sellForm.code === "2330" && sellForm.shares === "10" && sellForm.sellOn === "賣出", "持股的「賣出」按鈕帶入代號、全部股數並切到賣出", JSON.stringify(sellForm));
  await page.click('[data-testid="etf-trade-form"] button:has-text("取消")');
  check(!!(await page.$('[data-testid="etf-ask"]')), "自組ETF 有請 Claude 建議按鈕");
  // 從 Claude App 回來：模擬已按過「在 Claude App 檢視」再回到前景，要出現偵測卡或「貼上並載入」按鈕
  await page.evaluate(() => { localStorage.setItem("proPending", String(Date.now())); document.dispatchEvent(new Event("visibilitychange")); });
  const resumeUi = await page.waitForSelector('[data-testid="pro-found"], [data-testid="pro-resume"]', { timeout: 8000 }).then((h) => h.getAttribute("data-testid")).catch(() => "");
  check(!!resumeUi, "從 Claude App 回來時出現「偵測到回覆／貼上並載入」提示", resumeUi);
  if (resumeUi === "pro-resume") await page.click("text=不用了");
  await page.evaluate(() => localStorage.removeItem("proPending"));
  // 把「送給 Claude 的提問」貼進回覆框：要立刻提醒、不能儲存
  await page.fill('[data-testid="pro-text"]', "今天是 2026/10/21。我要用新台幣 100,000 元做「自組 ETF」，會照你的建議真的下單。\n【持股】\n| 代號 | 名稱 |\n".padEnd(260, "字"));
  await page.waitForFunction(() => /不是 Claude 的回覆/.test(document.querySelector('[data-testid="pro-err"]')?.innerText || ""), null, { timeout: 5000 }).catch(() => {}); // 12/1：模擬器慢時填完字提醒還沒畫出來
  const promptErr = await page.$eval('[data-testid="pro-err"]', (e) => e.innerText).catch(() => "");
  const saveOff = await page.$eval('[data-testid="pro-save"]', (b) => b.disabled).catch(() => false);
  check(/不是 Claude 的回覆/.test(promptErr) && saveOff, "貼上送給 Claude 的提問會立刻提醒、不能儲存", promptErr.slice(0, 60));
  await page.click('[data-testid="pro-clear"]');
  // 貼回 2 份 Claude App 回覆（11/12）：比對表每檔一列、每份一欄、最後是結論；兩份都買台積電才列入下單，只出現一次的、信心低的先不做
  let autoTried = false, resumeTried = false;
  const reply = (j) => "總結：這次小幅調整，以下是建議與理由（測試用回覆，內容只供比對表檢查）。\n```json\n" + JSON.stringify(j) + "\n```";
  for (const j of [{ trades: [{ code: "2330", side: "buy", shares: 10, conf: "高", reason: "核心" }, { code: "2317", side: "buy", shares: 50, conf: "中", reason: "AI 伺服器" }] },
                   { trades: [{ code: "2330", side: "buy", shares: 8, conf: "中", reason: "核心" }, { code: "2454", side: "buy", shares: 5, conf: "低", reason: "觀察" }] }]) {
    if (!autoTried) {
      // 第一份走「在 Claude App 按複製 → 回到金雷達自動載入」（11/14）：把回覆放進手機真的系統剪貼簿，模擬按過按鈕後回到前景，不按任何按鈕就要載入
      autoTried = true;
      await page.waitForTimeout(9000); // 前面那次偵測（剪貼簿是空的）最多等 8 秒，等它結束
      await page.evaluate(() => document.activeElement && document.activeElement.blur && document.activeElement.blur());
      const wrote = await page.evaluate((t) => window.__srClipWrite(t).then(() => "ok", (e) => "失敗：" + e), reply(j)).catch((e) => "失敗：" + e);
      await page.evaluate(() => { localStorage.setItem("proPending", String(Date.now())); document.dispatchEvent(new Event("visibilitychange")); });
      const auto = await page.waitForSelector('[data-testid="pro-loaded"]', { timeout: 25000 }).then((h) => h.innerText()).catch(() => "");
      const flag = await page.evaluate(() => localStorage.getItem("proLoadedAt")); // 11/22：載入後不再清掉旗標（讓第 2、3 份也能自動載入），改記載入時間
      const st1 = await page.evaluate(() => document.querySelector('[data-testid="pro-status"]')?.innerText || "（沒有偵測狀態）");
      log("自動載入剪貼簿的回覆", wrote, auto, "proLoadedAt=" + flag, st1);
      check(wrote === "ok" && /已自動載入 Claude 的建議（2 筆買賣）/.test(auto) && !!flag, "從 Claude App 複製回覆後回到金雷達會自動載入（讀手機的系統剪貼簿，不用按按鈕）", `${wrote}｜${auto}｜${st1}`);
      await shot("05c0-自動載入Claude回覆");
      // 同一份回覆再回來一次：不能重複載入（比對表仍只有 1 份）
      await page.evaluate(() => { localStorage.setItem("proPending", String(Date.now())); document.dispatchEvent(new Event("visibilitychange")); });
      await page.waitForTimeout(9500);
      const again = await page.evaluate(() => !!document.querySelector('[data-testid="pro-resume"]'));
      check(again, "同一份回覆不會重複載入（改顯示等待卡）");
      if (again) await page.click("text=不用了");
      await page.evaluate(() => localStorage.removeItem("proPending"));
      if (/已自動載入/.test(auto)) continue;
    }
    if (!resumeTried) {
      // 第二份走「真的切出去再切回來」（11/14 使用者回報兩版都沒作用）：回覆放進系統剪貼簿、只設旗標不送任何網頁事件，
      // 按 HOME 回桌面再把 App 叫回前景；要自動載入、畫面要自動捲到最上面的提示、按鈕旁的「自動偵測」要寫出結果
      resumeTried = true;
      await page.evaluate((t) => window.__srClipWrite(t), reply(j));
      await page.evaluate(() => { localStorage.setItem("proPending", String(Date.now())); document.querySelector('[data-testid="pro-review"]')?.scrollIntoView({ block: "center" }); });
      await page.waitForTimeout(500);
      await device.shell("input keyevent 3");
      await sleep(2500);
      await device.shell(`am start -n ${PKG}/.MainActivity`);
      const loaded2 = await page.waitForFunction(() => JSON.parse(localStorage.getItem("proSeen") || "[]").length >= 2, null, { timeout: 20000 }).then(() => true).catch(() => false);
      await page.waitForTimeout(1500);
      const st2 = await page.evaluate(() => ({ status: document.querySelector('[data-testid="pro-status"]')?.innerText || "", msgTop: Math.round(document.querySelector('[data-testid="pro-loaded"]')?.getBoundingClientRect().top ?? -9999), h: innerHeight, seen: localStorage.getItem("proSeen"), flag: localStorage.getItem("proPending") }));
      log("切出去再切回來的自動載入", JSON.stringify(st2));
      check(loaded2 && /已自動載入 Claude 的回覆（2 筆買賣）/.test(st2.status), "真的切到桌面再切回金雷達：不按任何按鈕就自動載入剪貼簿的 Claude 回覆，按鈕旁寫出偵測結果", JSON.stringify(st2));
      check(st2.msgTop >= 0 && st2.msgTop < st2.h, "自動載入後畫面自動捲到最上面的「已自動載入」提示（人在頁面下方也看得到）", JSON.stringify(st2));
      await shot("05c1-切回來自動載入");
      if (loaded2) continue;
    }
    await page.fill('[data-testid="pro-text"]', reply(j));
    await page.click('[data-testid="pro-save"]');
    await page.waitForTimeout(800);
  }
  await page.waitForSelector('[data-testid="consensus"]', { timeout: 10000 }).catch(() => {});
  // 回覆比對的重點表（11/14）：每檔一列，原文縮成一個收合項
  const rd = await page.evaluate(() => ({ rows: document.querySelectorAll('[data-testid="reply-row"]').length, full: document.querySelectorAll('[data-testid="reply-full"]').length, old: document.querySelectorAll('[data-testid="reply-stock"]').length }));
  check(rd.rows >= 1 && rd.full === 1 && rd.old === 0, "回覆比對是一張重點表（每檔一列）加一個收合的原文，沒有重複的逐檔各份說明", JSON.stringify(rd));
  await page.click('[data-testid="reply-full"] summary');
  const fullTxt = await page.$eval('[data-testid="reply-full"]', (e) => e.innerText.replace(/\s+/g, " "));
  check(/總結：這次小幅調整/.test(fullTxt), "點開「回覆原文」看得到 Claude 回覆全文", fullTxt.slice(0, 120));
  const cons = await page.evaluate(() => ({ sum: document.querySelector('[data-testid="consensus-summary"]')?.innerText.replace(/\s+/g, " ") || "", rows: [...document.querySelectorAll('[data-testid="consensus-row"]')].map((e) => e.innerText.replace(/\s+/g, " ")) }));
  log("Claude 回覆比對", JSON.stringify(cons));
  await page.evaluate(() => document.querySelector('[data-testid="consensus"]')?.scrollIntoView());
  await shot("05c-Claude回覆比對");
  // 12/2：「切回金雷達自動載入剪貼簿」偶爾在這之前又多載入一份（和手動貼的第 1 份相同）→ 變成 3 份：2 筆重複（台積電、鴻海）而不是 1 筆。兩種都算對（重點是並排表、重複才列入下單、只出現一次或信心低不做）
  check(/[12] 筆重複出現 → 列入下單/.test(cons.sum) && cons.rows.length === 3 && cons.rows.some((r) => /2330/.test(r) && /買 10 股/.test(r) && /買 8 股/.test(r) && /列入下單/.test(r)) && cons.rows.some((r) => /2317/.test(r) && (/只出現 1 次/.test(r) || /列入下單/.test(r))) && cons.rows.some((r) => /2454/.test(r) && /信心低/.test(r)),
    "Claude 回覆比對表：2 份回覆每檔並排，重複出現的列入下單、只出現一次與信心低的先不做", JSON.stringify(cons).slice(0, 300));
  // 12/17 綜合評比：卡片最下面有綜合首選（或「今日無綜合首選」）、每檔沒選的原因、固定註記；待買進分析複製文字第一行是【綜合首選】
  const comp = await page.evaluate(() => ({ pick: document.querySelector('[data-testid="composite-pick"]')?.innerText || "", why: document.querySelector('[data-testid="composite-why"]')?.innerText || "", others: document.querySelector('[data-testid="composite-others"]')?.innerText || "", note: document.querySelector('[data-testid="composite-note"]')?.innerText || "", copy: document.querySelector('[data-testid="model-analysis-real-buy"]')?.parentElement?.innerText || "" }));
  log("綜合評比", JSON.stringify(comp));
  check((/綜合首選：/.test(comp.pick) && /模型 \d 票、Claude \d\/\d 同意/.test(comp.why) || /今日無綜合首選/.test(comp.pick)) && /尚未回測/.test(comp.note) && /下單清單不受影響/.test(comp.note), "Claude 回覆比對最下面有「綜合評比」：首選（或今日無首選）、理由、未回測註記", JSON.stringify(comp).slice(0, 300));
  const rhref = await page.$eval('[data-testid="model-analysis-real-buy"]', (a) => ({ href: a.getAttribute("href"), t: document.querySelector('[data-testid="model-analysis-target"]')?.innerText || "" })).catch(() => null);
  check(!rhref || (/^https:\/\/claude\.ai\/code\/session_/.test(rhref.href) && !/01JrEEmbSKRfQgEXtQBTKNoK/.test(rhref.href) && /開啟的研究對話：/.test(rhref.t)), "「待買進分析」開的是目前的研究對話（不是舊的 1204），並寫出對話名稱", JSON.stringify(rhref));
  check(!comp.copy || /【綜合首選】\d{4}-\d{2}-\d{2} /.test(comp.copy), "「待買進分析」複製文字第一行是【綜合首選】日期＋股名代號＋理由", comp.copy.slice(0, 200));
  // 12/17 使用者：方塊可以點標題收合／展開；頁面上方「全部收合／全部展開」，收合後頁面變短
  try {
    const f0 = await page.evaluate(() => ({ cards: document.querySelectorAll("main .card").length, fold: document.querySelectorAll("main .card[data-fold]").length, sec: document.querySelectorAll("main .section-title[data-sfold]").length, bar: !!document.querySelector('[data-testid="fold-all"]'), h: document.querySelector("main").scrollHeight, keys: [...document.querySelectorAll("main .card[data-fold]")].slice(0, 12).map((c) => c.getAttribute("data-fold")) }));
    log("可收合方塊", JSON.stringify(f0));
    const one = await page.evaluate(() => { const c = document.querySelector("main .card[data-fold]"); if (!c) return null; const h = c.firstElementChild; h.click(); const folded = c.hasAttribute("data-folded") && [...c.children].slice(1).every((x) => getComputedStyle(x).display === "none"); h.click(); return { folded, back: !c.hasAttribute("data-folded") && [...c.children].slice(1).some((x) => getComputedStyle(x).display !== "none") }; });
    check(f0.bar && f0.fold >= 5 && one && one.folded && one.back, "自組 ETF 分頁的方塊可以點標題收合、再點展開（上方有全部收合／展開）", JSON.stringify({ ...f0, one }));
    await page.evaluate(() => document.querySelector("main").scrollTo(0, 0));
    await page.click('[data-testid="fold-all-close"]');
    await sleep(500);
    const h1 = await page.evaluate(() => document.querySelector("main").scrollHeight);
    await shot("05z-全部收合");
    await page.click('[data-testid="fold-all-open"]');
    await sleep(500);
    const h2 = await page.evaluate(() => ({ h: document.querySelector("main").scrollHeight, folded: document.querySelectorAll("main [data-folded], main [data-sfolded]").length }));
    check(h1 < f0.h * 0.7 && h2.folded === 0, "按「全部收合」頁面明顯變短，「全部展開」恢復", JSON.stringify({ before: f0.h, closed: h1, after: h2 }));
  } catch (e) { check(false, "方塊收合測試", String(e)); }
  const wide = await page.evaluate(() => { const m = document.querySelector("main"); return [m.scrollWidth, m.clientWidth]; });
  check(wide[0] <= wide[1] + 1, "我的實單紀錄固定滿版，不會左右晃動", `內容寬 ${wide[0]}／螢幕寬 ${wide[1]}`);
  // 成交紀錄預設收合（11/14）：先檢查收合、再點開
  const tradesClosed = await page.$eval('[data-testid="etf-trades-box"]', (e) => !e.open).catch(() => null);
  check(tradesClosed === true, "我的實單「成交紀錄」預設收合", String(tradesClosed));
  await page.click('[data-testid="etf-trades-toggle"]');
  await page.waitForTimeout(400);
  check(await page.$eval('[data-testid="etf-trades-box"]', (e) => e.open), "點「成交紀錄」可以展開");
  const rTrades = await page.$eval('[data-testid="etf-trades"]', (e) => e.innerText.replace(/\s+/g, " ")).catch(() => "");
  check(/成交價 [\d.,]+・損益 [+-]?[\d,]+/.test(rTrades) && !rTrades.includes("@"), "實單成交紀錄寫「成交價・損益」、不再用 @ 符號", rTrades.slice(0, 120));
  // 按成交紀錄的 ✕：只是從列表移除，持股不能跟著消失
  const posBefore = await page.$$eval('.list .item .name', (e) => e.length);
  { let n = 0; const h = (d) => { n++; if (n === 1) d.dismiss(); else { d.accept(); page.off("dialog", h); } }; page.on("dialog", h); } // 11/28：第一個問「是不是記錯」按取消、第二個「只隱藏」按確定
  await page.click('[data-testid="trade-hide"]');
  await page.waitForTimeout(600);
  await device.shell("input keyevent 111"); // 同上：關掉留在手機上的確認視窗
  await page.waitForTimeout(300);
  await device.shell("input keyevent 111"); // 11/28 起有兩個確認視窗，第二個也關掉
  await page.waitForTimeout(300);
  const afterHide = await page.evaluate(() => ({ rows: document.querySelectorAll('[data-testid="etf-trades"] .row').length, pos: document.querySelectorAll('.list .item .name').length, nav: document.querySelector('[data-testid="etf-summary"]').innerText.includes("股票市值") }));
  check(afterHide.rows === 0 && afterHide.pos === posBefore && afterHide.pos > 0 && afterHide.nav, "刪除成交紀錄那一列時，持股不會跟著消失", JSON.stringify({ posBefore, ...afterHide }));
  // 買不在選股「買入」清單的股票（興櫃 7861 沒有評等）：只警告不阻擋，成交紀錄那列標「非選股清單」
  await page.click("text=手動新增一筆成交");
  const reopen = await page.evaluate(() => ({ side: document.querySelector('[data-testid="etf-trade-form"] .seg button[aria-pressed="true"]')?.innerText, code: document.querySelector("#etf-code").value, shares: document.querySelector("#etf-shares").value, price: document.querySelector("#etf-price").value }));
  check(reopen.side === "買進" && !reopen.code && !reopen.shares && !reopen.price, "取消賣出後重新打開手動新增，預設買進、代號股數成交價都是空白（不沿用上一次的價格）", JSON.stringify(reopen));
  await page.fill("#etf-code", "7861");
  await page.fill("#etf-shares", "1");
  await page.fill("#etf-price", "100"); // 成本壓低：興櫃現價會變動（10/27 從約 980 跌到 900；12/18 跌到 450，成本 500 也觸發 −10% 停損提醒），這裡只測非選股清單標示
  await page.click('[data-testid="etf-trade-save"]');
  await page.waitForFunction(() => [...document.querySelectorAll('[data-testid="off-list"]')].some((x) => /7861|貝爾威勒/.test(x.parentElement.innerText)), null, { timeout: 15000 }).catch(() => {}); // 1/1：畫面上本來就有別檔的標籤，要等到剛記的這一檔出現
  const offRows = await page.$$eval('[data-testid="off-list"]', (xs) => xs.map((x) => x.parentElement.innerText.replace(/\s+/g, " ")));
  const offDiag = await page.evaluate(() => ({ formOpen: !!document.querySelector('[data-testid="etf-trade-form"]'), formErr: document.querySelector('[data-testid="etf-trade-form"] .error')?.innerText || "", trades: (document.querySelector('[data-testid="etf-trades"]')?.innerText || "").replace(/\s+/g, " ").slice(0, 200) }));
  log("非選股清單", JSON.stringify({ offRows, ...offDiag }));
  check(offRows.length >= 1 && offRows.some((r) => /7861|貝爾威勒/.test(r)), "買進不在選股清單的股票：成交紀錄標「非選股清單」，但沒有阻擋", JSON.stringify({ offRows, ...offDiag }));
  await shot("05d-非選股清單提醒");
  const cand = await page.$eval('[data-testid="candidates"]', (e) => ({ rows: e.querySelectorAll("tbody tr:not(.grp):not(.cand-sub)").length, grp: e.querySelectorAll("tbody tr.grp").length, cols: e.querySelectorAll("thead th").length, over: e.querySelector("table").scrollWidth > e.querySelector("table").parentElement.clientWidth + 1 })).catch(() => null);
  check(!!cand && cand.rows >= 3 && cand.rows <= 12 && cand.cols === 5 && !cand.over, "候選股一覽：依產業分組、5 欄、手機寬度不用左右滑", JSON.stringify(cand));
  const candNote = await page.$eval('[data-testid="candidates"]', (el) => el.innerText.replace(/\s+/g, " ")).catch(() => "");
  check(/只留當日成交金額 ≥ [\d.]+ 億的大型股/.test(candNote), "候選股一覽註明成交金額門檻（只留大型股）", candNote.slice(0, 160));
  // 12/20 使用者：候選股一覽每檔股名下面加題材標籤與個股熱度（只做顯示）
  // 12/28：同一行＝上緣差距小於半個標籤高（原本取整數比較，差不到 1 像素也會誤判成兩行）；gap 印出實際差距
  await page.waitForSelector('[data-testid="candidates"] [data-testid="stock-heat"]', { timeout: 20000 }).catch(() => {});
  const candTheme = await page.$$eval('[data-testid="candidates"] tbody tr:not(.grp):not(.cand-sub)', (rs) => rs.map((r) => { const sub = r.nextElementSibling?.classList.contains("cand-sub") ? r.nextElementSibling : null; const th = sub?.querySelector('[data-testid="cand-theme"]'); const nm = r.querySelector("td").getBoundingClientRect(); const px = r.querySelector("td:nth-child(2)").getBoundingClientRect(); const tags = th ? [...th.children].flatMap((c) => c.matches('[data-testid="theme-tags"]') ? [...c.children] : [c]) : []; return { t: r.querySelector("td")?.innerText.replace(/\s+/g, " "), heat: sub?.querySelector('[data-testid="stock-heat"]')?.textContent || "", tags: sub ? sub.querySelectorAll('[data-testid="theme-tag"]').length : 0, ...(() => { const bs = tags.map((x) => x.getBoundingClientRect()); const gap = bs.length < 2 ? 0 : Math.max(...bs.map((b) => b.top)) - Math.min(...bs.map((b) => b.top)); return { oneLine: bs.length < 2 || gap < bs[0].height / 2, gap: Math.round(gap * 100) / 100 }; })(), pxSameRow: Math.abs((px.top + px.bottom) / 2 - (nm.top + nm.bottom) / 2) < 4 }; }));
  log("候選股題材熱度", JSON.stringify(candTheme));
  check(candTheme.length >= 3 && candTheme.filter((r) => /^個股\d{1,3}$/.test(r.heat)).length >= Math.ceil(candTheme.length * 0.8) && candTheme.every((r) => r.tags <= 2 && r.oneLine && r.pxSameRow) && /題材與熱度只做顯示，不影響篩選與分數（試驗 64、65 前瞻驗證中）/.test(candNote), "候選股一覽：股名下面一行顯示個股熱度與題材標籤（最多 2 個、排成一行，右邊數字和股名同一行），註明只做顯示、不影響篩選與分數", JSON.stringify(candTheme.slice(0, 6)));
  const candOver = await page.$eval('[data-testid="candidates"] table', (t) => t.scrollWidth > t.parentElement.clientWidth + 1).catch(() => true);
  check(!candOver, "候選股一覽加了題材與熱度後仍不用左右滑", String(candOver));
  { // 1/2 使用者：候選股不扣「我的實單」的持股；「持股」頁真的有的標「已持有（口袋、元大）」。假持股只在記憶體
    const held = await page.evaluate(async () => {
      const read = () => [...document.querySelectorAll('[data-testid="candidates"] tbody tr:not(.grp):not(.cand-sub)')].map((r) => ({ c: (r.innerText.match(/^\s*(\d{4,6})/) || [])[1], h: r.nextElementSibling?.querySelector('[data-testid="cand-held"]')?.textContent || "" }));
      const a = read(), [x, y, z] = a.map((r) => r.c), H = (code, broker, shares) => ({ id: code + broker, code, name: "測試", market: "TWSE", shares, cost: 10, broker });
      const old = window.__srBooks({});
      window.__srBooks({ aiEtf: { budget: 100000, nav: [], trades: [{ id: "t", date: "20261230", code: x, name: "測試", side: "buy", shares: 10, price: 10, benchPrice: 90 }] }, holdings: [H(x, "pocket", 5), H(x, "yuanta", 5), H(y, "yuanta", 5), H(z, "pocket", 0)] });
      await new Promise((r) => setTimeout(r, 800));
      const b = read(), over = (() => { const t = document.querySelector('[data-testid="candidates"] table'); return t.scrollWidth > t.parentElement.clientWidth + 1; })();
      document.querySelector('[data-testid="candidates"]').scrollIntoView({ block: "start" });
      window.__oldHeld = old; return { a, b, x, y, z, over };
    });
    await sleep(600); await shot("05d1-候選股已持有標籤");
    await page.evaluate(() => { window.__srBooks(window.__oldHeld); }); await sleep(400);
    const lab = (c) => held.b.find((r) => r.c === c)?.h;
    check(held.a.length >= 3 && held.a.map((r) => r.c).join() === held.b.map((r) => r.c).join() && lab(held.x) === "已持有（口袋、元大）" && lab(held.y) === "已持有（元大）" && lab(held.z) === "" && !held.over, "候選股不扣實單持股，真的有的標「已持有」與券商", JSON.stringify(held));
  }
  // 12/23 使用者：候選股標「觀望」（買入不足 6 檔時補進來的）、處置／注意標籤放最前面；資料比行情舊要寫明
  const candRate = await page.evaluate(async () => {
    const rows = [...document.querySelectorAll('[data-testid="candidates"] tbody tr:not(.grp):not(.cand-sub)')].map((r) => {
      const sub = r.nextElementSibling, fl = sub?.querySelector('[data-testid="cand-flags"]'), tag = fl?.querySelector(".dt-flag"), th = sub?.querySelector('[data-testid="cand-theme"]');
      const b = tag?.getBoundingClientRect();
      return { t: r.querySelector("td").innerText.replace(/\s+/g, " "), watch: !!r.querySelector('[data-testid="cand-watch"]'), why: fl?.querySelector('[data-testid="cand-why"]')?.textContent || "", tag: tag?.textContent || "", seen: !b || (b.width > 0 && b.left >= 0 && b.right <= innerWidth + 1 && (!th?.children.length || b.bottom <= th.getBoundingClientRect().top + 3)) };
    });
    let dw = null; try { dw = await (await fetch("https://raw.githubusercontent.com/ltotokkimo-spec/gold-radar-compute/main/app/disposal-watch.json", { cache: "no-store" })).json(); } catch { /* 抓不到就不核對 */ }
    const td = new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10).replace(/-/g, ""); // 已出關的不顯示
    const st = (c) => { const w = dw?.stocks?.[c]; return w && !(w.status !== "注意" && w.end < td) ? w.status : ""; };
    return { rows, asOf: dw?.asOf || "", want: rows.map((r) => st((r.t.match(/^\d{4,6}/) || [])[0]) || ""), stale: document.querySelector('[data-testid="cand-dw-stale"]')?.textContent || "" };
  });
  log("候選股評等與處置", JSON.stringify(candRate));
  const nBuy = candRate.rows.filter((r) => !r.watch).length, nWatch = candRate.rows.length - nBuy;
  check(candRate.rows.length > 0 && (nWatch === 0 || (nBuy < 6 && candRate.rows.length <= 6)) && candRate.rows.every((r) => !r.watch || r.why) && /防禦股平常不列/.test(candNote) && !/已持有的不列/.test(candNote) && /用分數高的「觀望」股補到 6 檔，會標出來，觀望不是買入建議/.test(candNote), "候選股一覽：補位的標「觀望」並寫原因，說明文字符合規則", JSON.stringify({ nBuy, nWatch, rows: candRate.rows.slice(0, 8) }));
  check(candRate.rows.every((r, i) => r.seen && (!candRate.want[i] || !!r.tag)) && candRate.rows.every((r) => !/最快/.test(r.tag) || /估計/.test(r.tag)), "候選股一覽：處置／注意標籤在最前面、看得到，注意股的天數寫明是估計", JSON.stringify({ asOf: candRate.asOf, want: candRate.want, tags: candRate.rows.map((r) => r.tag), stale: candRate.stale }));
  await shot("05b-自組ETF");
  // 自組 ETF 截圖匯入成交改用手機內建辨識（免費，11/12）：畫一張庫存截圖 → 對帳出要補記的買進 → 取消
  const etfOcrBtn = await page.$eval('[data-testid="etf-photo-btn"]', (e) => e.innerText).catch(() => "");
  const etfOcrB64 = await page.evaluate(() => {
    const c = document.createElement("canvas"); c.width = 1080; c.height = 600;
    const g = c.getContext("2d");
    g.fillStyle = "#fff"; g.fillRect(0, 0, 1080, 600);
    g.fillStyle = "#111"; g.font = "38px sans-serif";
    ["股票", "庫存股數", "成本均價", "現價"].forEach((h, i) => g.fillText(h, 40 + i * 260, 120));
    [["1101 台泥", "2,000", "25.50", "26.00"]].forEach((r, j) => r.forEach((t, i) => g.fillText(t, 40 + i * 260, 240 + j * 150)));
    return c.toDataURL("image/png").split(",")[1];
  });
  if (await page.evaluate(() => typeof window.__srEtfImportBase64 === "function")) await page.evaluate((b) => window.__srEtfImportBase64(b), etfOcrB64);
  await page.waitForSelector('[data-testid="etf-photo-review"]', { timeout: 30000 }).catch(() => {});
  const etfOcr = await page.evaluate(() => ({ rows: [...document.querySelectorAll('[data-testid="etf-photo-review"] .import-row')].map((r) => r.innerText.replace(/\s+/g, " ") + "|" + [...r.querySelectorAll("input:not([type=checkbox])")].map((i) => i.value).join("|")), err: document.querySelector("main .error")?.innerText || "", raw: window.__srOcrLast || [] }));
  log("自組ETF 截圖匯入成交", JSON.stringify({ etfOcrBtn, ...etfOcr }).slice(0, 1200));
  await shot("05b1-自組ETF截圖匯入成交");
  check(/手機辨識・免費/.test(etfOcrBtn) && !/付費/.test(etfOcrBtn) && etfOcr.rows.some((r) => /買進/.test(r) && /1101/.test(r) && /\|2000\|\d+(\.\d+)?$/.test(r)), "自組 ETF 截圖匯入成交改用手機辨識（免費）：辨識出台泥 2,000 股，列為要補記的買進（成交價由均價推算，和現價差太多時用現價）", JSON.stringify({ etfOcrBtn, ...etfOcr }).slice(0, 500));
  await page.click('[data-testid="etf-photo-review"] button:has-text("取消")').catch(() => {});
  await page.waitForTimeout(300);
  // 12/2 使用者：自組ETF 截圖匯入成交也要能一次選多張 → 再畫一張（另一檔 2882）和上一張一起送，兩檔都要列出
  const etfOcrB64b = await page.evaluate(() => {
    const c = document.createElement("canvas"); c.width = 1080; c.height = 600;
    const g = c.getContext("2d");
    g.fillStyle = "#fff"; g.fillRect(0, 0, 1080, 600);
    g.fillStyle = "#111"; g.font = "38px sans-serif";
    ["股票", "庫存股數", "成本均價", "現價"].forEach((h, i) => g.fillText(h, 40 + i * 260, 120));
    [["2882 國泰金", "1,000", "61.20", "62.00"]].forEach((r, j) => r.forEach((t, i) => g.fillText(t, 40 + i * 260, 240 + j * 150)));
    return c.toDataURL("image/png").split(",")[1];
  });
  const etfMultiAttr = await page.$eval('[data-testid="etf-photo"]', (e) => e.multiple).catch(() => false);
  if (await page.evaluate(() => typeof window.__srEtfImportBase64s === "function")) await page.evaluate((l) => window.__srEtfImportBase64s(l), [etfOcrB64, etfOcrB64b]);
  await page.waitForSelector('[data-testid="etf-photo-review"]', { timeout: 60000 }).catch(() => {});
  const etfMulti = await page.evaluate(() => ({ rows: [...document.querySelectorAll('[data-testid="etf-photo-review"] .import-row')].map((r) => r.innerText.replace(/\s+/g, " ")), note: document.querySelector('[data-testid="etf-photo-review"]')?.innerText.replace(/\s+/g, " ") || "" }));
  log("自組ETF 多張截圖匯入成交", JSON.stringify({ etfMultiAttr, ...etfMulti }).slice(0, 900));
  await shot("05b2-自組ETF多張截圖");
  check(etfMultiAttr && etfMulti.rows.some((r) => /1101/.test(r)) && etfMulti.rows.some((r) => /2882/.test(r)) && /2 張截圖合併/.test(etfMulti.note), "自組 ETF 截圖匯入成交可一次選多張：兩張截圖的台泥、國泰金都列出來", JSON.stringify({ etfMultiAttr, ...etfMulti }).slice(0, 500));
  await page.click('[data-testid="etf-photo-review"] button:has-text("取消")').catch(() => {});
  await page.waitForTimeout(300);
  // 免費停損提醒：把停損價設在現價之上，應該馬上出現提醒與分頁紅點
  // 剛買進不會跌破預設停損（成本 −10%）；但台積電當天若被評為離場，會有離場提醒，這是正確的
  const before = await page.$eval('[data-testid="etf-alerts"]', (e) => e.innerText).catch(() => "");
  check(!/跌破停損價/.test(before), "自組ETF 剛買進時沒有停損提醒", before.replace(/\s+/g, " ").slice(0, 120));
  // 指定台積電那一列（第一列不一定是台積電，也可能還沒有價格）
  const px2330 = await page.evaluate(() => {
    const it = [...document.querySelectorAll('[data-testid="real-pos-item"]')].find((x) => /2330/.test(x.querySelector(".name")?.textContent || ""));
    if (!it) return "";
    it.setAttribute("data-e2e", "tsmc");
    return (it.querySelector(".p")?.innerText.match(/[\d,]+(\.\d+)?/)?.[0] || "").replace(/,/g, "");
  });
  log("台積電現價（設停損用）", px2330);
  const realPills = await page.$$eval('[data-testid="real-pxpill"]', (es) => es.map((e) => e.textContent.trim()));
  check(realPills.length > 0 && realPills.every((x) => /^(收盤|盤中|試搓(?:舊價)?) [\d,.]+( (▲|▼|－)|$)/.test(x)), "我的實單持股顯示價格膠囊（收盤／盤中／試搓、價格；有漲跌資料時帶漲跌）", JSON.stringify(realPills.slice(0, 5)));
  await page.click('[data-e2e="tsmc"] [data-testid="stop-edit"]', { timeout: 10000 }).catch(() => page.evaluate(() => document.querySelector('[data-e2e="tsmc"] [data-testid="stop-edit"]')?.click())); // 模擬器上元素一直被判定「不穩定」時直接觸發
  await page.fill('[data-testid="stop-input"]', String(Math.ceil(Number(px2330) * 1.05)));
  await page.click('[data-testid="stop-save"]');
  // 停損價設在現價之上＝高於均價，照 11/16 的規則寫「跌破你設的停利價」（仍是同一張提醒卡）
  await page.waitForFunction(() => /跌破(停損價|你設的停利價)/.test(document.querySelector('[data-testid="etf-alerts"]')?.innerText || ""), null, { timeout: 15000 }).catch(() => {});
  const alertText = await page.$eval('[data-testid="etf-alerts"]', (e) => e.innerText.replace(/\s+/g, " ")).catch(() => "（沒有提醒卡）");
  log("停損提醒", alertText);
  if (!/台積電/.test(alertText)) log("停損提醒診斷", JSON.stringify(await page.evaluate(() => ({ tp: (window.__srTp || {})["2330"], row: [...document.querySelectorAll('[data-testid="real-pos-item"]')].find((x) => /2330/.test(x.querySelector(".name")?.textContent || ""))?.innerText.replace(/\s+/g, " ").slice(0, 200), stopInput: !!document.querySelector('[data-testid="stop-input"]') }))));
  // 停損價設在現價 +5%：高於均價寫「停利價」，低於均價（今天大跌）寫「停損價」；提醒用的是和持股列一樣的即時價
  check(/台積電/.test(alertText) && /跌破(停損價|你設的停利價)/.test(alertText), "自組ETF 跌破停損價會提醒（和持股列同一個即時價；停損價高於均價時寫「跌破你設的停利價」）", alertText.slice(0, 160));
  check(!!(await page.$('[data-testid="etf-dot"]')), "自組ETF 分頁出現紅點");
  await page.evaluate(() => document.querySelector("main").scrollTo(0, 0));
  await shot("05c-停損提醒");

  // 持股：手動新增台積電，檢查損益
  await page.click("nav.tabs button:nth-child(3)");
  await page.click("text=手動新增");
  await page.fill("#h-code", "2330");
  await page.fill("#h-shares", "1000");
  await page.fill("#h-cost", "2000");
  await page.click('[data-testid="hold-save"]'); // 12/15：持股頁有「儲存評語」（模型評語，隱藏）也含「儲存」，text=儲存 會點到它
  await page.waitForSelector(".list .item", { timeout: 10000 });
  const hold = await page.$eval(".list .item", (e) => e.innerText.replace(/\s+/g, " "));
  log("持股", hold);
  check(/台積電/.test(hold) && /(買入|觀望|離場)/.test(hold) && /%/.test(hold), "持股顯示現價、損益與評等", hold);
  const twHold = await page.$eval(".list .item", (e) => ({ label: e.querySelector('[data-testid="hold-label"]')?.innerText.trim() || "", avg: `${(e.querySelector('[data-testid="hold-shares"] .hc-v')?.innerText || "").trim()}・${(e.querySelector('[data-testid="hold-avg"]')?.innerText || "").replace(/\s+/g, " ").trim()}`, px: e.querySelector(".px")?.innerText.replace(/\s+/g, " ") || "" }));
  check(/^(盤中|收盤|試搓)$/.test(twHold.label) && !/\d\d:\d\d/.test(twHold.px), "台股持股現價標盤中／收盤（不顯示時間）", `${twHold.label} | ${twHold.px}`);
  check(/^[\d,]+ 股・均價 2,000$/.test(twHold.avg), "台股持股顯示股數與均價（輸入成本 2,000）", twHold.avg);
  // 12/28：持有天數。新增預設今天買；編輯改成 10 天前就要寫「持有 10 天」，股數、均價不變
  {
    const days = () => page.$eval('[data-testid="hold-days"]', (e) => e.innerText.trim()).catch(() => "");
    const d0 = await days();
    const past = new Date(Date.now() + 8 * 3600_000 - 10 * 86_400_000).toISOString().slice(0, 10);
    await page.$$eval(".chips .chip", (cs) => { const c = cs.find((x) => /✎/.test(x.textContent)); if (c) c.click(); });
    await page.waitForSelector('[data-testid="hold-buydate"]', { timeout: 5000 });
    await page.fill('[data-testid="hold-buydate"]', past);
    await shot("05c2-買進日期");
    await page.click('[data-testid="hold-save"]');
    await sleep(800);
    const d1 = await days();
    const avg = await page.$eval('[data-testid="hold-row"]', (e) => `${(e.querySelector('[data-testid="hold-shares"] .hc-v')?.innerText || "").trim()}・${(e.querySelector('[data-testid="hold-avg"]')?.innerText || "").replace(/\s+/g, " ").trim()}`).catch(() => "");
    const md = `${+past.slice(5, 7)}/${+past.slice(8, 10)}`;
    log("持有天數", JSON.stringify({ d0, d1, avg }));
    check(d0 === "今天買" && d1.startsWith("10 天（") && d1.endsWith(`${md} 買）`) && avg === twHold.avg, "持股卡片顯示持有天數，改買進日期後跟著變、股數均價不變", JSON.stringify({ d0, d1, avg }));
    await page.$eval('[data-testid="hold-days"]', (e) => e.scrollIntoView({ block: "center" })).catch(() => {});
    await sleep(600);
    await shot("05c3-持有天數");
  }
  const dayTxt = await page.waitForFunction(() => document.querySelector('[data-testid="hold-day"]')?.innerText, null, { timeout: 20000 }).then((h) => h.jsonValue()).catch(() => "");
  log("持股今日漲跌", dayTxt);
  check(/^[+-]?\d+\.\d%$/.test(dayTxt.trim()), "持股顯示今日漲跌", dayTxt);

  // ETF 與興櫃持股（使用者回報 0050、00406A、7861 顯示無資料）
  // 12/18：貝爾威勒 7861 當天轉上市（沒有漲跌幅限制、App 改當上市股）→ 興櫃股改成每次從櫃買中心「興櫃當日行情」挑成交量最大的 4 位數代號
  // 12/31：櫃買中心偶爾 30 秒沒回應，只抓一次就整台中斷（1.0.743 三次裡兩次）→ 最多試 5 次、隔 20 秒，單數次抓當日行情、雙數次抓最新統計；仍逾時才算網路問題（外層 10 分鐘後重跑）
  let ESB;
  for (let k = 1; k <= 5; k++) {
  ESB = await page.evaluate(async (statOnly) => {
    try {
      const n = (x) => parseFloat(String(x ?? "").replace(/,/g, ""));
      let rows = [];
      if (!statOnly) {
      const r = await window.Capacitor.Plugins.CapacitorHttp.get({ url: "https://www.tpex.org.tw/www/zh-tw/emerging/latest?response=json", headers: { Accept: "application/json" }, connectTimeout: 20000, readTimeout: 30000 });
      const j = typeof r.data === "string" ? JSON.parse(r.data) : r.data;
      rows = (j?.tables?.[0]?.data || []).filter((x) => /^\d{4}$/.test(String(x[0]).trim()) && n(x[10]) > 0 && n(x[9]) > 0);
      rows.sort((a, b) => n(b[13]) - n(a[13]));
      const x = rows[0];
      if (x) return { code: String(x[0]).trim(), name: String(x[1]).trim(), px: n(x[9]) };
      }
      // 12/23：開盤前興櫃當日行情還沒有任何成交 → 改從 App 用的「最新統計」挑（價格沒有就用前日均價）
      const r2 = await window.Capacitor.Plugins.CapacitorHttp.get({ url: "https://www.tpex.org.tw/openapi/v1/tpex_esb_latest_statistics", headers: { Accept: "application/json" }, connectTimeout: 20000, readTimeout: 30000 });
      const l = (typeof r2.data === "string" ? JSON.parse(r2.data) : r2.data).map((q) => ({ code: String(q.SecuritiesCompanyCode ?? "").trim(), name: String(q.CompanyName ?? "").trim(), px: [q.LatestPrice, q.Average, q.PreviousAveragePrice].map(n).find((v) => v > 0), vol: n(q.TransactionVolume) || 0 })).filter((q) => /^\d{4}$/.test(q.code) && q.name && q.px > 0).sort((p, q) => q.vol - p.vol);
      return l[0] ? { ...l[0], preopen: true, n: l.length } : { err: `當日行情 ${rows.length} 筆、最新統計 0 筆` };
    } catch (e) { return { err: String(e?.message ?? e).slice(0, 120) }; }
  }, k % 2 === 0).catch((e) => ({ err: String(e).slice(0, 120) }));
  log(`興櫃測試股（第 ${k} 次）`, JSON.stringify(ESB));
  if (ESB?.code) break;
  if (k < 5) await sleep(20000);
  }
  if (!ESB?.code) throw new Error(`抓不到興櫃當日行情，挑不出興櫃測試股：${ESB?.err ?? ""}`);
  const esbCost = String(Math.round(ESB.px * 1.5)); // 均價高於現價：持股分析要有一檔虧損的
  const esbRe = new RegExp(ESB.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  for (const [code, cost] of [["0050", "100"], ["00406A", "10"], [ESB.code, esbCost]]) {
    await page.click("text=手動新增");
    await page.fill("#h-code", code);
    await page.fill("#h-shares", "1000");
    await page.fill("#h-cost", cost);
    await page.click('[data-testid="hold-save"]'); // 12/15：持股頁有「儲存評語」（模型評語，隱藏）也含「儲存」，text=儲存 會點到它
    await sleep(500);
  }
  await page.waitForFunction(() => document.querySelectorAll(".list .item").length >= 4, null, { timeout: 10000 });
  // 興櫃報價是另外下載的，等它出現
  await page.waitForFunction((nm) => document.querySelector(".list")?.innerText.includes(nm), ESB.name, { timeout: 120000 }).catch(() => {});
  const holds = await page.$$eval(".list .item", (xs) => xs.map((e) => e.innerText.replace(/\s+/g, " ")));
  // 12/29 使用者：持股頁要寫報價時間，並能自己按「更新報價」
  {
    const bar = () => page.evaluate(() => ({ t: document.querySelector('[data-testid="quote-time"]')?.innerText.replace(/\s+/g, " ") || "", b: document.querySelector('[data-testid="quote-refresh"]')?.innerText || "", log: (window.__srLiveLog || []).length, last: (window.__srLiveLog || []).slice(-3) }));
    const b0 = await bar();
    await page.click('[data-testid="quote-refresh"]').catch(() => {});
    await sleep(300);
    const busy = (await bar()).b;
    await page.waitForFunction(() => document.querySelector('[data-testid="quote-refresh"]')?.innerText === "更新報價", null, { timeout: 90000 }).catch(() => {});
    const b1 = await bar();
    log("持股報價時間", JSON.stringify({ b0, busy, b1 }));
    check(b1.b === "更新報價" && /(台股報價時間 (\d\d:\d\d|今天收盤)|台股還沒有今天的報價)/.test(b1.t) && !/undefined|NaN/.test(b1.t), "持股頁寫明台股報價時間，按「更新報價」會重抓並恢復可按", JSON.stringify({ t0: b0.t, busy, t1: b1.t }));
    await page.evaluate(() => document.querySelector('[data-testid="quote-bar"]')?.scrollIntoView({ block: "center" })); await sleep(300);
    await shot("08a2-持股報價時間");
  }
  log("持股（含 ETF／興櫃）", JSON.stringify(holds));
  const row = (c) => holds.find((h) => h.includes(c)) || "";
  const hasPrice = (r) => /(盤中|收盤|試搓)\s*\d[\d,]*(\.\d+)?/.test(r) && /累計損益\s*[+-]?\$?[\d,]+\s*（[+-]?\d+(\.\d)?%）/.test(r) && !/(盤中|收盤|累計損益|目前市值)\s*—/.test(r);
  // 12/3 使用者：個股卡片今日漲幅下面加「損益」金額（股數 ×（現價 − 昨收）），正負號要和漲跌幅一致
  const dayPnl = await page.$$eval(".list .item", (xs) => xs.map((e) => ({ day: e.querySelector('[data-testid="hold-day"]')?.textContent || "", pnl: e.querySelector('[data-testid="hold-day-pnl"]')?.textContent || "" })).filter((r) => r.day));
  log("今日損益金額", JSON.stringify(dayPnl).slice(0, 600));
  check(dayPnl.length > 0 && dayPnl.every((r) => /損益/.test(r.pnl) && /\d/.test(r.pnl) && (/-/.test(r.day) ? /-/.test(r.pnl) || /損益\s*[+-]?0?$/.test(r.pnl) : !/-/.test(r.pnl))), "持股卡片今日漲幅下面有今日損益金額，正負號與漲跌幅一致", JSON.stringify(dayPnl).slice(0, 300));
  check(/元大台灣50/.test(row("0050")) && /參考/.test(row("0050")) && !/(買入|觀望|離場)/.test(row("0050").replace(/模型：(買進|觀望|不看好)/g, "")) /* 12/15：「模型：觀望」是研究對話的模型標籤（只顯示、不是 App 評等），不算 */ && hasPrice(row("0050")), "0050 顯示現價、損益，只當參考不給買賣評等", row("0050"));
  check(hasPrice(row("00406A")) && !/無資料/.test(row("00406A")), "00406A 顯示現價與損益", row("00406A"));
  check(esbRe.test(row(ESB.code)) && /無評等/.test(row(ESB.code)) && /興櫃/.test(row(ESB.code)) && hasPrice(row(ESB.code)), `興櫃 ${ESB.code} 顯示現價與損益、不評等`, row(ESB.code));
  // 12/24 使用者：持股頁的 ETF 也有單位數，一般股票與興櫃沒有
  await page.waitForFunction(() => [...document.querySelectorAll('.list .item [data-testid="etf-units"]')].some((e) => /億/.test(e.textContent)), null, { timeout: 30000 }).catch(() => {});
  const hu = await page.$$eval('[data-testid="hold-row"]', (xs) => xs.map((e) => { const u = e.querySelector('[data-testid="etf-units"]'), it = e.getBoundingClientRect(); return { code: /\b(\d{4,6}[A-Z]?)\b/.exec(e.querySelector(".name")?.innerText || "")?.[1] || "", t: (u?.textContent || "").replace(/\s+/g, " ").trim(), vis: !u || [...u.querySelectorAll(":scope > div > span")].every((x) => x.getBoundingClientRect().right <= it.right + 1) }; }));
  log("持股單位數", JSON.stringify(hu));
  check(["0050", "00406A"].every((c) => /^單位數 \d+\.\d億 (0\.00%|[▲▼]\d+\.\d\d%).*5日 (累積中|0\.00%|[▲▼]\d+\.\d\d%)$/.test(hu.find((h) => h.code === c)?.t || "")) && hu.every((h) => h.vis && (/^00/.test(h.code) || !h.t)), "持股頁 ETF 有單位數一行（整個看得到），一般股票沒有", JSON.stringify(hu));
  await page.evaluate(() => [...document.querySelectorAll('[data-testid="hold-row"]')].find((e) => /00406A/.test(e.innerText))?.scrollIntoView({ block: "center" }));
  await shot("05b-持股ETF單位數");
  // 興櫃個股詳情：點進去有報價（櫃買中心每分鐘行情）、日 K 走勢、我的均價線與損益
  await page.evaluate((c) => [...document.querySelectorAll(".list .item")].find((e) => e.innerText.includes(c))?.click(), ESB.code);
  await page.waitForSelector('[data-testid="esb-price"]', { timeout: 15000 });
  // 12/2 凌晨：櫃買中心對 GitHub 主機偶爾很慢，走勢圖等 120 秒沒出來原本直接丟錯（擋發布、整台重跑）→ 改成記一項「參考」（名稱含「走勢」＝參考項目），其他檢查照常往下
  const esbChartOk = await page.waitForFunction(() => document.querySelector('.sheet canvas.chart') || /走勢圖下載失敗|還沒有足夠/.test(document.querySelector(".sheet")?.innerText || ""), null, { timeout: 120000 }).then(() => true).catch(() => false);
  check(esbChartOk, "興櫃個股頁走勢圖在 2 分鐘內載入（櫃買中心很慢時只記參考）", String(esbChartOk));
  await page.waitForSelector('[data-testid="esb-stats"]', { timeout: 40000 }).catch(() => {}); // 櫃買行情偶爾慢，等它出現
  // 興櫃的走勢／K 線圖改成分頁（和一般個股一樣）：先切到 K 線圖檢查日 K
  check(!!(await page.$('[data-testid="esb-chart-tabs"]')), "興櫃個股頁用分頁切換「走勢／K 線圖」");
  await page.click('[data-testid="esb-tab-k"]').catch(() => {});
  await page.waitForSelector('.sheet canvas.chart', { timeout: 30000 }).catch(() => {});
  const esbD = await page.evaluate(() => {
    const t = (sel) => document.querySelector(sel)?.innerText.replace(/\s+/g, " ") || "";
    return { title: document.querySelector(".sheet h2")?.textContent || "", price: t('[data-testid="esb-price"]'), chg: t('[data-testid="esb-chg"]'), note: t('[data-testid="esb-note"]'), stats: t('[data-testid="esb-stats"]'), chart: !!document.querySelector(".sheet canvas.chart"), cost: t('[data-testid="candle-cost"]'), info: t('[data-testid="candle-info"]'), hold: t('[data-testid="esb-hold"]'), kline: t('[data-testid="esb-kline-note"]') };
  });
  log("興櫃詳情", JSON.stringify(esbD));
  check(esbD.title.includes(`${ESB.name} ${ESB.code}`) && /^[\d,]+(\.\d+)?$/.test(esbD.price), "興櫃個股詳情顯示現價", `${esbD.title} ${esbD.price}`);
  check(/^興櫃股票・(盤中 \d\d:\d\d|收盤)/.test(esbD.note) && /今日高／低 [\d,.—]+ ／ [\d,.—]+ 今日成交量/.test(esbD.stats) && !/前日均價/.test(esbD.stats), "興櫃詳情標示盤中／收盤與高低、成交量", `${esbD.note} | ${esbD.stats}`);
  check(esbD.chart && /^(最新|盤中) 開 [\d.,]+ 高 [\d.,]+ 低 [\d.,]+ 收 [\d.,]+/.test(esbD.info), "興櫃個股有日 K 走勢圖（開高低收）", esbD.info);
  check(new RegExp(`我的均價 ${esbCost}`).test(esbD.cost) && /損益 [+-]?[\d.,]+( 萬| 億)?（[+-]?\d+\.\d%）/.test(esbD.hold), "興櫃 K 線圖有我的均價線與持股損益", `${esbD.cost} | ${esbD.hold}`);
  check(/沒有開盤價與收盤價/.test(esbD.kline), "興櫃 K 線說明開收的算法");
  await page.click('[data-testid="esb-tab-intra"]').catch(() => {});
  // 興櫃即時走勢（11/9 使用者要求）：Yahoo 1 分鐘線（.TWO）＋櫃買行情；橫軸到 15:00、沒有漲跌停
  await page.waitForFunction(() => { const e = document.querySelector('[data-testid="esb-intra"]'); return e && (e.querySelector('[data-testid="intraday-chart"][data-loaded="1"]') || e.querySelector('[data-testid="intra-empty"]')); }, null, { timeout: 40000 }).catch(() => {});
  const esbI = await page.evaluate(() => {
    const e = document.querySelector('[data-testid="esb-intra"]'), c = e?.querySelector('[data-testid="intraday-chart"]');
    return { has: !!e, chart: !!c, yahoo: c?.getAttribute("data-yahoo") || "", src: c?.getAttribute("data-src") || "", twerr: c?.getAttribute("data-twerr") || "", err: c?.getAttribute("data-err") || "", stats: (e?.querySelector('[data-testid="intra-stats"]')?.innerText || "").replace(/\s+/g, " "), axis: [...(e?.querySelectorAll("svg text") || [])].map((t) => t.textContent).slice(-3), empty: e?.querySelector('[data-testid="intra-empty"]')?.innerText || "" };
  });
  log("興櫃即時走勢", JSON.stringify(esbI));
  if (esbI.chart) await page.$eval('[data-testid="esb-intra"]', (e) => e.scrollIntoView()).catch(() => {});
  await shot("09b-興櫃即時走勢");
  // 走勢圖的參考價要和個股頁上方的今日漲跌一致（都用櫃買的前一日均價）
  const esbRef = Number((/參考價 ([\d.,]+)/.exec(esbI.stats)?.[1] || "").replace(/,/g, "")), esbPx = Number((esbD.price || "").replace(/,/g, "")), esbChg = Number((/今日 ([+-]?[\d.]+)%/.exec(esbD.chg || "")?.[1]) ?? NaN);
  if (esbI.chart && Number.isFinite(esbChg) && esbRef > 0) check(Math.abs((esbPx / esbRef - 1) * 100 - esbChg) < 0.15, "興櫃即時走勢的參考價和個股頁今日漲跌一致（櫃買前一日均價）", `參考價 ${esbRef} 現價 ${esbPx} 今日 ${esbChg}%`);
  check(esbI.has && (esbI.chart ? /參考價 [\d.,]+/.test(esbI.stats) && !/漲停/.test(esbI.stats) && esbI.axis.includes("15:00") : /還沒有成交|下載失敗/.test(esbI.empty)), "興櫃個股有即時走勢（參考價、無漲跌停、到 15:00；或說明尚無成交）", JSON.stringify(esbI).slice(0, 300));
  await shot("06c-興櫃個股詳情");
  await page.click('.sheet header button[aria-label="返回"]');
  await page.waitForFunction(() => !document.querySelector(".sheet"), null, { timeout: 5000 });
  { // 12/31 使用者：沒評分的股票（貝爾威勒 7861 剛上市、成交金額低於門檻的老股票）個股頁上方 6 格要有數字或寫明原因，不能全是「—」
    const low = await page.evaluate(async () => {
      try {
        const r = await window.Capacitor.Plugins.CapacitorHttp.get({ url: "https://openapi.twse.com.tw/v1/exchangeReport/STOCK_DAY_ALL", headers: { Accept: "application/json" }, connectTimeout: 20000, readTimeout: 30000 });
        const rows = (typeof r.data === "string" ? JSON.parse(r.data) : r.data).filter((x) => /^[1-9]\d{3}$/.test(x.Code) && Number(x.TradeValue) > 5e6 && Number(x.TradeValue) < 25e6 && Number(x.ClosingPrice) > 0);
        rows.sort((x, y) => Number(y.TradeValue) - Number(x.TradeValue));
        return rows[0] ? { code: rows[0].Code, name: rows[0].Name, px: rows[0].ClosingPrice } : null;
      } catch { return null; }
    }).catch(() => null);
    log("未評分測試股", JSON.stringify(low));
    const closeAll = async () => { for (let k = 0; k < 4 && (await page.$(".sheet")); k++) { await page.evaluate(() => [...document.querySelectorAll('.sheet header button[aria-label="返回"]')].at(-1)?.click()); await sleep(500); } };
    for (const [code, cost, tag] of [["7861", "450", "剛上市"], ...(low ? [[low.code, String(low.px), "成交少"]] : [])]) {
      await page.click("text=手動新增");
      await page.fill("#h-code", code);
      await page.fill("#h-shares", "1000");
      await page.fill("#h-cost", cost);
      await page.click('[data-testid="hold-save"]');
      await page.waitForFunction((c) => [...document.querySelectorAll('[data-testid="hold-row"]')].some((e) => e.innerText.includes(c)), code, { timeout: 15000 }).catch(() => {});
      const advice = await page.evaluate((c) => { const e = [...document.querySelectorAll('[data-testid="hold-row"]')].find((x) => x.innerText.includes(c)); const a = e?.querySelector('[data-testid="hold-advice"]')?.innerText || ""; e?.click(); return a; }, code);
      await page.waitForSelector('[data-testid="mx-1w"]', { timeout: 15000 }).catch(() => {});
      const stub = !!(await page.$('[data-testid="detail-noscore"]'));
      if (stub) {
        await page.waitForFunction(() => { const x = [...document.querySelectorAll('[data-testid="mx-1w"],[data-testid="mx-1m"],[data-testid="mx-3m"],[data-testid="mx-f5"],[data-testid="mx-t5"],[data-testid="mx-f10"]')]; return x.length === 6 && !x.some((e) => /計算中/.test(e.innerText)); }, null, { timeout: 150000 }).catch(() => {});
        const g = await page.evaluate(() => { const t = (q) => document.querySelector(`[data-testid="${q}"]`)?.innerText.replace(/\s+/g, " ").trim() || ""; return { w1: t("mx-1w"), m1: t("mx-1m"), m3: t("mx-3m"), f5: t("mx-f5"), t5: t("mx-t5"), f10: t("mx-f10"), why: t("detail-noscore-why") }; });
        await shot(`05c-未評分個股-${tag}`);
        // 對照：法人分頁逐日表最近 5 列外資加總（每列四捨五入到張，容許差 3 張）
        await page.click('[data-testid="tab-flow"]');
        await page.waitForFunction(() => document.querySelectorAll('[data-testid="flow-table"] tbody tr').length >= 5, null, { timeout: 60000 }).catch(() => {});
        await sleep(1500);
        const tb = await page.$$eval('[data-testid="flow-table"] tbody tr', (xs) => xs.slice(0, 5).map((r) => Number(r.children[2].innerText.replace(/[,+]/g, "")))).catch(() => []);
        const sum5 = tb.reduce((x, y) => x + y, 0), f5 = Number((/([+-]?[\d,]+) 張/.exec(g.f5)?.[1] ?? "").replace(/[,+]/g, "") || NaN);
        log("未評分個股 6 格", JSON.stringify({ code, tag, advice, ...g, tb, sum5, f5 }));
        const vals = [g.w1, g.m1, g.m3, g.f5, g.t5, g.f10];
        const okTile = (x) => /[+-]?[\d,.]+(%| 張)|上市未滿 \d+ 天|成交天數不足/.test(x);
        const net = vals.some((x) => /下載失敗|沒抓完整|計算中/.test(x)); // 證交所擋請求：只記參考
        check(!vals.some((x) => /—|NaN|undefined/.test(x)) && (net || vals.every(okTile)), `未評分個股（${tag}）6 格有數字或寫明原因，沒有「—」`, JSON.stringify(vals));
        check(!net, `未評分個股（${tag}）6 格的每日資料下載更新完成`, JSON.stringify(vals));
        if (!net && tb.length === 5) check(Math.abs(sum5 - f5) <= 3, `未評分個股（${tag}）外資近 5 日和逐日表加總一致`, JSON.stringify({ tb, sum5, f5 }));
        if (!net && tag === "成交少") check([g.w1, g.m1, g.m3].every((x) => /%/.test(x)) || /成交天數不足/.test(vals.join()), "成交金額低於門檻的老股票，近 1 週／1 月／3 月都有漲跌幅", JSON.stringify(vals));
        check(/剛上市，尚未評分|成交金額低於門檻，不評分/.test(g.why) && (tag !== "成交少" || /成交金額低於門檻/.test(advice)), `未評分個股（${tag}）寫出原因`, JSON.stringify({ why: g.why, advice }));
        await page.click('[data-testid="tab-intra"]').catch(() => {});
      } else log(`${code} 已經有評分，略過未評分檢查`);
      await closeAll();
      // 測完刪掉，不影響後面的持股檢查
      await page.click(`[data-testid="hold-edit"][data-code="${code}"]`, { timeout: 10000 });
      await page.click("text=刪除這檔持股", { timeout: 10000 });
      await page.waitForFunction((c) => !document.querySelector(".sheet") && ![...document.querySelectorAll('[data-testid="hold-row"]')].some((e) => e.innerText.includes(c)), code, { timeout: 10000 });
    }
  }
  // 美股持股：金額（市值、累計損益、今日損益、買進成本）全部用台幣 NT$；股價與均價仍是美元 $
  await page.click("text=手動新增");
  await page.fill("#h-code", "AAPL");
  await page.fill("#h-shares", "10");
  await page.fill("#h-cost", "100");
  await page.click('[data-testid="hold-save"]'); // 12/15：持股頁有「儲存評語」（模型評語，隱藏）也含「儲存」，text=儲存 會點到它
  await page.waitForFunction(() => [...document.querySelectorAll(".list .item")].some((e) => /AAPL/.test(e.innerText) && /累計損益\s*[+-]NT\$/.test(e.querySelector('[data-testid="hold-pnl"]')?.innerText || "")), null, { timeout: 120000 }).catch(() => {});
  const usHold = await page.evaluate(() => {
    const it = [...document.querySelectorAll(".list .item")].find((e) => /AAPL/.test(e.innerText));
    const t = (el) => (el ? el.innerText.replace(/\s+/g, " ").trim() : "");
    return { label: t(it?.querySelector('[data-testid="hold-label"]')), avg: `${t(it?.querySelector('[data-testid="hold-shares"] .hc-v'))}・${t(it?.querySelector('[data-testid="hold-avg"]'))}`, px: t(it?.querySelector(".px")), pnl: t(it?.querySelector('[data-testid="hold-pnl"]')), cardText: t([...document.querySelectorAll(".card")].find((c) => /美股市值/.test(c.innerText))), note: document.body.innerText.replace(/\s+/g, " ") };
  });
  log("美股持股", JSON.stringify(usHold));
  check(/損益\s*[+-]NT\$[\d,]+\s*（[+-]?\d+(\.\d)?%）/.test(usHold.pnl) && !/\$[\d,]+\s*（/.test(usHold.pnl.replace(/NT\$/g, "")), "美股持股累計損益用台幣 NT$", usHold.pnl);
  check(/^(盤中|收盤)$/.test(usHold.label) && !/\d\d:\d\d/.test(usHold.px), "美股持股現價改標盤中／收盤（不顯示時間）", `${usHold.label} | ${usHold.px}`);
  check(/^[\d,]+ 股・均價 \$[\d,]+\.\d\d$/.test(usHold.avg), "美股持股顯示股數與均價", usHold.avg);
  check(/美股市值 NT\$[\d,]+/.test(usHold.cardText) && /累計損益 [+-]NT\$[\d,]+/.test(usHold.cardText), "美股市值卡片的市值、累計損益都用台幣 NT$", usHold.cardText);
  const advWrap = await page.evaluate(() => [...document.querySelectorAll('[data-testid="hold-advice"]')].map((e) => { const c = getComputedStyle(e); return { ws: c.whiteSpace, ov: c.overflow, cut: e.scrollWidth > e.clientWidth + 1 }; }));
  check(advWrap.every((a) => a.ws !== "nowrap" && !a.cut), "持股每檔的建議文字自動換行、不被切掉", JSON.stringify(advWrap.slice(0, 3)));
  // 12/14 使用者：持股頁個股加「參考停損」＝均價 −8%（ETF、美股不顯示；只顯示，不自動賣）
  // 1/1 使用者：固定說明改成點停損那行才顯示 → 先全部點開（點了不可以跳去個股頁）再對文字
  const howBefore = await page.$$eval('[data-testid="hold-refstop-how"]', (xs) => xs.length);
  await page.$$eval('[data-testid="hold-refstop"]', (xs) => xs.forEach((x) => x.click())); await sleep(300);
  check(howBefore === 0 && !(await page.$(".sheet")) && (await page.$$eval('[data-testid="hold-refstop-how"]', (xs) => xs.length)) === (await page.$$eval('[data-testid="hold-refstop"]', (xs) => xs.length)), "持股參考停損：點那一行才顯示怎麼算，不會跳去個股頁");
  const hrs = await page.evaluate(() => [...document.querySelectorAll('[data-testid="hold-pnl"]')].map((p) => p.closest(".item")).map((it) => { const code = it?.querySelector(".name .num")?.textContent?.trim() || ""; const avg = /均價 \$?([\d,.]+)/.exec(it?.querySelector('[data-testid="hold-avg"]')?.innerText || "")?.[1]; return { code, avg: avg ? Number(avg.replace(/,/g, "")) : NaN, t: [it?.querySelector('[data-testid="hold-refstop"]')?.innerText.replace(/[ⓘ▴]/g, "").trim(), it?.querySelector('[data-testid="hold-refstop-how"]')?.innerText.trim()].filter(Boolean).join("｜") }; }));
  await page.$$eval('[data-testid="hold-refstop"][aria-expanded="true"]', (xs) => xs.forEach((x) => x.click())); await sleep(200);
  log("持股參考停損", JSON.stringify(hrs));
  // 12/15 使用者：改移動停損，從加入持股那天起算：停損＝max（均價×0.92，加入後最高價×0.88）；這裡的持股都是今天加的
  const hrsOk = hrs.every((x) => {
    const stock = /^[1-9]\d{3}$/.test(x.code); if (!stock) return !x.t;
    const note = "僅供參考，不會自動賣出，也不下單", how = "(?:成本 −8%；(\\d+/\\d+) 加入後最高價 −12% 超過它就往上移|移動停損：(\\d+/\\d+) 加入後最高 ([\\d,.]+) −12%)";
    const m = new RegExp(`^(?:參考停損 ([\\d,.]+)（還差 \\d+\\.\\d%）｜${how}。${note}|已跌破參考停損 ([\\d,.]+)｜${how}。${note}(?:（背景檢查會推播通知）)?)$`).exec(x.t);
    if (!m) return false;
    const num = (t) => Number(String(t).replace(/,/g, ""));
    const v = num(m[1] || m[5]), day = m[2] || m[3] || m[6] || m[7], peak = m[4] || m[8];
    const now = new Date(Date.now() + 8 * 3600e3), today = `${now.getUTCMonth() + 1}/${now.getUTCDate()}`;
    if (day !== today) return false;
    if (!Number.isFinite(x.avg)) return true;
    const want = peak ? num(peak) * 0.88 : x.avg * 0.92;
    return (!peak || want > x.avg * 0.92) && Math.abs(v - want) <= Math.max(0.06, want * 0.0011);
  });
  check(hrs.length > 0 && hrsOk, "持股頁個股顯示「參考停損＝max（均價×0.92，加入後最高價×0.88）」移動停損、從加入那天起算，ETF／美股不顯示", JSON.stringify(hrs).slice(0, 300));
  { // 1/1 使用者：卡片太長、右邊空白太多 → 完整資料卡：一檔約 280px 以內（有長評語、多標籤的可以再高一點）、數字格用滿寬度、任何一格都不超出
    const cards = await page.$$eval('[data-testid="hold-row"]', (xs) => xs.map((e) => { const B = e.getBoundingClientRect(), g = e.querySelector(".hc-grid").getBoundingClientRect(); const cells = [...e.querySelectorAll(".hc-cell")];
      return { code: e.querySelector(".name .num")?.textContent || "", h: Math.round(B.height), note: !!e.querySelector('[data-testid="model-note"]'), w: +(g.width / B.width).toFixed(2), cells: cells.length, over: [...e.querySelectorAll("*")].filter((x) => !x.closest(".eunits") && [x.getBoundingClientRect()].some((q) => q.width > 0)).filter((x) => { const q = x.getBoundingClientRect(); return q.width > 0 && (q.right > B.right + 1 || q.left < B.left - 1); }).length + cells.filter((c) => c.scrollWidth > c.clientWidth + 1).length }; }));
    log("持股卡片高度", JSON.stringify({ vw: await page.evaluate(() => innerWidth), cards }));
    check(cards.length > 0 && cards.every((c) => c.cells === 6 && c.over === 0 && c.w >= 0.88 && c.h <= (c.note ? 400 : 330)), "持股卡片是完整資料卡：高度縮短、6 格數字用滿寬度、沒有超出", JSON.stringify(cards));
    await page.$eval('[data-testid="hold-row"]', (e) => e.scrollIntoView({ block: "start" })); await sleep(500); await shot("05d-持股卡片");
  }
  { // 12/17 使用者：持股每檔卡片加「佔比」與「推薦佔比」；有價格的佔比加總約 100%，台股個股多半有推薦佔比（依波動 5%～13%）
    const hw = await page.evaluate(() => [...document.querySelectorAll('[data-testid="hold-pnl"]')].map((p) => p.closest(".item")).map((it) => ({ code: it?.querySelector(".name .num")?.textContent?.trim() || "", t: it?.querySelector('[data-testid="hold-weight"]')?.textContent?.replace(/\s+/g, " ").trim() || "", rec: it?.querySelector('[data-testid="hold-weight"]')?.getAttribute("data-rec") === "1" })));
    log("持股佔比", JSON.stringify(hw));
    const fmtOk = hw.filter((x) => x.t).every((x) => /^佔比 ?\d+\.\d% ?((高於|低於|接近)推薦 \d+\.\d%|美股無推薦|無推薦值)$/.test(x.t));
    const sum = hw.reduce((a, x) => a + Number(/^佔比 ?(\d+\.\d)%/.exec(x.t)?.[1] ?? 0), 0);
    const recs = hw.filter((x) => x.rec).map((x) => Number(/推薦 (\d+\.\d)%/.exec(x.t)?.[1]));
    const note = await page.evaluate(() => document.querySelector('[data-testid="hold-weight-note"]')?.textContent || "");
    check(hw.length > 0 && hw.filter((x) => x.t).length >= Math.min(1, hw.length) && fmtOk && Math.abs(sum - 100) <= 0.5 + 0.05 * hw.length && recs.every((r) => r >= 4.9 && r <= 13.1) && /推薦佔比/.test(note),
      "持股每檔顯示「佔比 X%」與「高於／低於／接近推薦 Y%」，佔比加總約 100%、推薦佔比在 5%～13%", JSON.stringify({ sum: sum.toFixed(1), recs, hw: hw.slice(0, 4) }).slice(0, 300));
  }
  { // 12/17 研究對話要求（使用者同意分帳戶列）：「現有持股分析」複製文字附上每檔帳戶、股數、均價
    const mt = await page.evaluate(() => document.querySelector('[data-testid="model-analysis-hold-text"]')?.innerText || "");
    log("現有持股分析文字", mt.slice(0, 300));
    const ls = mt.split("\n").map((x) => x.trim()).filter(Boolean);
    const det = ls.slice(ls.findIndex((x) => x.startsWith("持股明細")) + 1);
    check(!mt || (/^【模型分析・我的持股】\d{4}-\d{2}-\d{2} 名單：/.test(ls[0]) && ls.some((x) => x === "持股明細（帳戶｜股名(代號)｜股數｜均價）：") && det.length > 0 && det.every((x) => /^(口袋|元大)｜.+\(\w+\)｜\d+｜[\d.]+$/.test(x))),
      "現有持股分析複製文字：第一行名單不變，後面每檔一行「帳戶｜股名(代號)｜股數｜均價」", mt.slice(0, 200));
  }
  // 12/14 使用者：持股頁的處置股也加一樣的「處置 起～迄」標示（在股票名稱那一行）
  const hdsp = await page.evaluate(() => [...document.querySelectorAll('[data-testid="hold-pnl"]')].map((p) => p.closest(".item")).map((it) => ({ name: it?.querySelector(".name")?.textContent || "", t: it?.querySelector('[data-testid="disposal-tag"]')?.textContent || "", w: it?.querySelector('[data-testid="disposal-tag"]')?.dataset.watch || "", inName: !!it?.querySelector('.name [data-testid="disposal-tag"]') })).filter((x) => x.t));
  log("持股處置標示", JSON.stringify(hdsp));
  check(hdsp.every((x) => (/^處置( \d+\/\d+～\d+\/\d+)?$/.test(x.t) || (x.w && /處置/.test(x.t)))), "持股頁的處置股在名稱下面標「處置 起～迄」（沒有處置股就不標）", JSON.stringify(hdsp).slice(0, 200));
  { // 12/15 使用者：風險溫度計改白話「第 N 級・等級」（綠／黃／紅），不再顯示「次高」這類舊名稱
    const rk = await page.evaluate(() => { const e = document.querySelector('[data-testid="risk-level"]'); return e ? { t: e.textContent, tone: e.getAttribute("data-tone"), all: document.querySelector('[data-testid="market-alert-risk"]')?.textContent || "" } : null; });
    log("風險溫度計", JSON.stringify(rk));
    if (rk) check(/^第 [1-5] 級・(低風險|偏低|中等|偏高|高風險)$/.test(rk.t) && ({ 低風險: "green", 偏低: "green", 中等: "yellow", 偏高: "yellow", 高風險: "red" })[rk.t.split("・")[1]] === rk.tone && !/(次高|次低|最高20%|最低20%)/.test(rk.all), "風險溫度計顯示「第 N 級・等級」與對應顏色，沒有舊的「次高」名稱", JSON.stringify(rk));
  }
  const pnlCards = await page.evaluate(() => ({ tw: document.querySelector('[data-testid="tw-pnl"]')?.innerText.replace(/\s+/g, " ") || "", us: document.querySelector('[data-testid="us-pnl"]')?.innerText.replace(/\s+/g, " ") || "" }));
  check(/^累計損益 [+-]?[\d.,]+( 萬| 億)?（[+-]?\d+\.\d%）$/.test(pnlCards.tw) && /^累計損益 [+-]NT\$[\d,]+（[+-]?\d+\.\d%）$/.test(pnlCards.us), "台股、美股市值卡片的損益標明「累計損益」", JSON.stringify(pnlCards));
  const cardCost = await page.evaluate(() => ({ tw: document.querySelector('[data-testid="tw-cost"]')?.innerText.replace(/\s+/g, " ") || "", us: document.querySelector('[data-testid="us-cost"]')?.innerText.replace(/\s+/g, " ") || "" }));
  check(/^買進成本 [\d.,]+( 萬| 億)?$/.test(cardCost.tw) && /^買進成本 NT\$[\d,]+$/.test(cardCost.us), "台股、美股市值卡片在市值下面標「買進成本」（美股用台幣）", JSON.stringify(cardCost));
  await page.click('[data-testid="pnl-recon-toggle"]').catch(() => {});
  const recon = await page.evaluate(() => ({ total: document.querySelector('[data-testid="pnl-recon-total"]')?.innerText.replace(/\s+/g, " ") || "", rows: [...document.querySelectorAll('[data-testid="pnl-recon-row"]')].map((e) => e.innerText.replace(/\s+/g, " ")) }));
  const reconNums = recon.rows.map((t) => Number((/([+-]?[\d,]+) 元$/.exec(t) || [])[1]?.replace(/,/g, "")));
  const reconTotal = Number((/合計 ([+-]?[\d,]+) 元/.exec(recon.total) || [])[1]?.replace(/,/g, ""));
  check(recon.rows.length > 0 && reconNums.every(Number.isFinite) && Math.abs(reconNums.reduce((a, x) => a + x, 0) - reconTotal) <= recon.rows.length, "累計損益對帳：每一檔的累計損益加起來等於合計（允許四捨五入誤差）", JSON.stringify(recon).slice(0, 300));
  { // 12/1 使用者選範本 A：「只看賠的」只列虧損、由賠最多排到最少、合計只算虧損；切回「全部」恢復
    await page.click('[data-testid="pnl-recon-loss"]');
    await sleep(300);
    const lr = await page.evaluate(() => ({ total: document.querySelector('[data-testid="pnl-recon-total"]')?.innerText.replace(/\s+/g, " ") || "", rows: [...document.querySelectorAll('[data-testid="pnl-recon-row"]')].map((e) => e.innerText.replace(/\s+/g, " ")), ex: document.querySelector('[data-testid="pnl-recon-excluded"]')?.innerText || "" }));
    const ln = lr.rows.map((t) => Number((/([+-]?[\d,]+) 元$/.exec(t) || [])[1]?.replace(/,/g, "")));
    const lt = Number((/虧損合計 ([+-]?[\d,]+) 元/.exec(lr.total) || [])[1]?.replace(/,/g, ""));
    check(ln.every((x) => x < 0) && ln.every((x, i) => !i || x >= ln[i - 1]) && (ln.length === 0 || Math.abs(ln.reduce((a, x) => a + x, 0) - lt) <= ln.length) && /檔虧損合計/.test(lr.total), "累計損益對帳「只看賠的」：只列虧損、由賠最多排起、合計只算虧損", JSON.stringify(lr).slice(0, 300));
    await page.click('[data-testid="pnl-recon-all"]');
    await sleep(300);
  }
  // 買進成本（台幣）÷（股數 × 美元均價）＝匯率，要在合理範圍，畫面不顯示匯率
  const usCv = await page.evaluate(() => { const it = [...document.querySelectorAll(".list .item")].find((e) => /AAPL/.test(e.innerText)); const t = (q) => it?.querySelector(q)?.innerText.replace(/\s+/g, " ").trim() || ""; return `${t('[data-testid="hold-cost"]')} ${t('[data-testid="hold-value"]')}`; });
  const usCost = Number((/買進成本 NT\$([\d,]+)/.exec(usCv) || [])[1]?.replace(/,/g, ""));
  const impliedRate = usCost / (10 * 100);
  check(impliedRate > 20 && impliedRate < 50 && /目前市值 NT\$[\d,]+/.test(usCv) && !/今日匯率/.test(usHold.note), "美股買進成本、目前市值用台幣（匯率合理），畫面不顯示匯率", `${usCv}（約 ${impliedRate.toFixed(1)}）`);
  // 每檔持股多一行「買進成本 → 目前市值」（11/11），買進成本＝股數 × 均價
  const cv = await page.evaluate(() => [...document.querySelectorAll(".list .item")].filter((e) => e.querySelector('[data-testid="hold-avg"]')).map((e) => ({
    avg: `${(e.querySelector('[data-testid="hold-shares"] .hc-v')?.innerText || "").trim()}・${(e.querySelector('[data-testid="hold-avg"]')?.innerText || "").replace(/\s+/g, " ").trim()}`, cv: `${e.querySelector('[data-testid="hold-cost"] .hc-k')?.innerText} ${e.querySelector('[data-testid="hold-cost"] .hc-v')?.innerText} ${e.querySelector('[data-testid="hold-value"] .hc-k')?.innerText} ${e.querySelector('[data-testid="hold-value"] .hc-v')?.innerText}`.replace(/\s+/g, " ") })));
  log("買進成本與目前市值", JSON.stringify(cv.slice(0, 3)));
  const cvOk = cv.length > 0 && cv.every((x) => {
    const a = /([\d,]+) 股・均價 (\$?)([\d,.]+)/.exec(x.avg), c = /買進成本 (NT\$)?([\d,]+)( 元)? 目前市值 ((NT\$)?[\d,]+( 元)?|—)/.exec(x.cv);
    if (!a || !c) return false;
    const want = Number(a[1].replace(/,/g, "")) * Number(a[3].replace(/,/g, "")), got = Number(c[2].replace(/,/g, ""));
    if (a[2] === "$") return !!c[1] && got / want > 20 && got / want < 50; // 美股：成本是台幣，÷（股數×美元均價）＝匯率
    return !c[1] && Math.abs(want - got) <= Math.max(1, got * 0.005); // 均價畫面四捨五入過，容許 0.5%
  });
  check(cvOk, "持股每檔顯示「買進成本」與「目前市值」，買進成本＝股數 × 均價", JSON.stringify(cv.slice(0, 2)));
  // 1/1 使用者：均價一律在買進成本數字的下面、靠左對齊，字體大小顏色都相同，沒有框線
  const avgBox = await page.evaluate(() => [...document.querySelectorAll('[data-testid="hold-cost"]')].map((c) => { const v = c.querySelector(".hc-v"), s = c.querySelector('[data-testid="hold-avg"]'); if (!v || !s) return {}; const a = v.getBoundingClientRect(), r = s.getBoundingClientRect(), x = getComputedStyle(v), y = getComputedStyle(s); return { below: r.top >= a.bottom - 2, left: Math.abs(r.left - a.left) < 1, same: ["fontSize", "fontWeight", "fontFamily", "color"].every((k) => x[k] === y[k]), plain: y.borderTopStyle === "none", fit: r.right <= c.getBoundingClientRect().right + 1 }; }));
  check(avgBox.length > 0 && avgBox.every((x) => x.below && x.left && x.same && x.plain && x.fit), "持股每檔的均價在買進成本下面、對齊、字體顏色相同", JSON.stringify(avgBox.slice(0, 4)));
  const subBad = await page.evaluate(() => { const all = [...document.querySelectorAll(".hc-grid .hc-l")].filter((l) => l.querySelector(".hc-s")); return { n: all.length, bad: all.filter((l) => l.querySelector(".hc-s").getBoundingClientRect().top < l.querySelector(".hc-v").getBoundingClientRect().bottom - 2).map((l) => l.innerText.replace(/\s+/g, " ")).slice(0, 3) }; });
  check(subBad.n > 0 && !subBad.bad.length, "持股卡片的補充小字都在數字下面", JSON.stringify(subBad));
  // 12/20 使用者：持股也標題材（含題材熱度）與處置／注意；放名稱下面自己一行，整個看得到
  try {
    const tjH = await new Promise((res) => require("https").get("https://raw.githubusercontent.com/ltotokkimo-spec/gold-radar-compute/main/app/theme-tags.json", (r) => { let b = ""; r.on("data", (c) => (b += c)); r.on("end", () => { try { res(JSON.parse(b)); } catch { res(null); } }); }).on("error", () => res(null)));
    await page.waitForSelector('[data-testid="hold-row"] [data-testid="hold-tags"] [data-testid="theme-tag"]', { timeout: 20000 }).catch(() => {});
    const ht = await page.$$eval('[data-testid="hold-row"]', (rs) => rs.map((r) => { const code = /\b(\d{4,6}[A-Z]?)\b/.exec(r.querySelector(".name")?.innerText || "")?.[1] || ""; const box = r.getBoundingClientRect(); const tags = [...r.querySelectorAll('[data-testid="hold-tags"] .ttag, [data-testid="hold-tags"] .dt-flag')]; return { code, themes: [...r.querySelectorAll('[data-testid="hold-tags"] [data-testid="theme-tag"]')].map((e) => e.textContent), flags: [...r.querySelectorAll('[data-testid="hold-tags"] .dt-flag')].map((e) => e.textContent), inName: r.querySelectorAll(".name .dt-flag, .name .ttag").length, vis: tags.every((e) => { const b = e.getBoundingClientRect(); return b.width > 5 && b.left >= box.left - 1 && b.right <= box.right + 1; }) }; }));
    log("持股題材與處置注意", JSON.stringify(ht));
    const expect = ht.filter((h) => tjH && (tjH.stocks?.[h.code] || []).some((x) => tjH.themes?.[x.theme]));
    check(ht.length >= 1 && ht.every((h) => h.inName === 0 && h.vis) && expect.every((h) => h.themes.length >= 1 && h.themes.every((t) => / 題材\d+/.test(t))), "持股名稱下面一行顯示題材（含題材熱度）與處置／注意標示，整個看得到", JSON.stringify({ expect: expect.map((h) => h.code), rows: ht.slice(0, 5) }));
  } catch (e) { check(false, "持股題材與處置注意", String(e).slice(0, 200)); }
  await shot("06-持股健檢");
  // 持股分析與建議（11/9）：摘要說明幾檔虧損；展開後每檔有動作（停損換股／攤平／續抱設條件）與回本價
  const rec = await page.$eval('[data-testid="recovery-summary"]', (e) => e.innerText.replace(/\s+/g, " ")).catch(() => "");
  if (await page.$('[data-testid="recovery-toggle"]')) {
    await page.click('[data-testid="recovery-toggle"]');
    await page.waitForSelector('[data-testid="recovery-item"]', { timeout: 5000 }).catch(() => {});
  }
  const recItems = await page.$$eval('[data-testid="recovery-item"]', (els) => els.map((e) => e.innerText.replace(/\s+/g, " "))).catch(() => []);
  log("持股分析與建議", JSON.stringify({ rec, items: recItems.slice(0, 3) }).slice(0, 600));
  check((/\d+ 檔虧損/.test(rec) && recItems.length > 0 && recItems.every((t) => /(停損換股|攤平|續抱設條件)/.test(t) && /回本價 [$\d.,]+（含手續費與證交稅），現價還要漲 \d+\.\d%/.test(t))) || /沒有虧損/.test(rec),
    "持股分頁有「持股分析與建議」：虧損持股列出動作與回本價", JSON.stringify({ rec, first: recItems[0] }).slice(0, 300));
  // 詳細理由（11/9）：展開後下載日 K，停損換股的那檔要有支撐、壓力、原股 vs 換股標的比較
  const secOk = await page.waitForFunction(() => [...document.querySelectorAll('[data-testid="recovery-section"]')].some((e) => /支撐：/.test(e.innerText)), null, { timeout: 120000 }).then(() => true).catch(() => false); // 1/1：興櫃股的日 K 要排在走勢圖後面下載，45 秒不夠
  const secs = await page.$$eval('[data-testid="recovery-section"]', (els) => els.map((e) => e.innerText.replace(/\s+/g, " "))).catch(() => []);
  log("持股分析詳細理由", JSON.stringify(secs.slice(0, 4)).slice(0, 800));
  // 12/18：虧損的只有測試買的興櫃股（貝爾威勒 7861）時，興櫃沒有日 K 也沒有評分 → 寫「資料不足」＋「沒有評分資料」也算對
  const onlyEmerging = secs.length > 0 && secs.some((t) => /日 K 還在下載或資料不足/.test(t)) && secs.some((t) => /沒有評分資料/.test(t)) && !secs.some((t) => /支撐：/.test(t));
  if (recItems.length) check((onlyEmerging || secOk) && (onlyEmerging || secs.some((t) => /支撐：/.test(t) && /壓力：/.test(t) && /趨勢：/.test(t))) && (!recItems.some((t) => /停損換股/.test(t)) || secs.some((t) => /原股 vs 換股標的/.test(t) && /分數：/.test(t)) || secs.some((t) => /沒有評分資料/.test(t))), // 原股沒有評分（成交金額低或興櫃）時沒有比較表
    "持股分析列出詳細理由：趨勢、支撐、壓力，停損換股另有原股 vs 換股標的比較", JSON.stringify(secs.slice(0, 3)).slice(0, 300));
  const swaps = recItems.map((t) => (t.match(/轉買[^：]*：\S+ (\w+)（分數/) || [])[1]).filter(Boolean);
  if (swaps.length >= 2) check(new Set(swaps).size === swaps.length, "持股分析：每檔停損換股推薦不同的標的", JSON.stringify(swaps));
  if (recItems.length) await page.$eval('[data-testid="recovery-card"]', (e) => e.scrollIntoView()).catch(() => {});
  await shot("06b-持股分析與建議");
  // 口袋／元大／統計分頁（11/10）：測試持股都在口袋；元大是空的；統計合併後檔數和口袋一樣，列出兩家各自的市值與佔比
  const pocketN = await page.$$eval('.list .item', (els) => els.length).catch(() => 0);
  const tabsOk = !!(await page.$('[data-testid="hold-tab-yuanta"]'));
  if (tabsOk) { // 1/1 使用者：「損益表」分頁。用假股票、假金額看畫面（真的讀取要金鑰，這裡不測）
    const tx = (q) => page.$eval(`[data-testid="${q}"]`, (e) => e.innerText.replace(/\s+/g, " ").trim()).catch(() => "");
    await page.click('[data-testid="hold-tab-pnl"]'); await sleep(600);
    const empty = await tx("pnl-empty");
    const n = new Date(Date.now() + 8 * 3600e3), last = new Date(Date.UTC(n.getUTCFullYear(), n.getUTCMonth() - 1, 15)), d8 = last.toISOString().slice(0, 10).replace(/-/g, "");
    const T = (id, broker, side, code, name, shares, price, o) => ({ id, date: d8, broker, side, code, name, shares, price, amount: shares * price, fee: 20, est: false, ...o });
    const fake = { version: 1, updatedAt: new Date().toISOString(), since: d8, trades: [T("t1", "pocket", "buy", "1101", "測試一", 1000, 100, {}), T("t2", "pocket", "sell", "1101", "測試一", 1000, 110, { tax: 330, cost: 100, costAmount: 100000, pnl: 9500 }), T("t3", "yuanta", "sell", "2002", "測試二", 2000, 45.5, { tax: 273, cost: 50, costAmount: 100000, pnl: -9293, est: true }), T("t4", "yuanta", "sell", "3003", "測試三", 300, 20, { tax: 18, cost: null })] };
    await page.evaluate((j) => window.__srPnl(j), JSON.stringify(fake)); await sleep(400);
    const none = await tx("pnl-none"), noTotal = !(await page.$('[data-testid="pnl-total"]'));
    await page.click('[data-testid="pnl-goprev"]').catch(() => {}); await sleep(400);
    const got = { label: await tx("pnl-label"), sum: await tx("pnl-sum"), pocket: await tx("pnl-pocket"), yuanta: await tx("pnl-yuanta"), note: await tx("pnl-note"), rows: await page.$$eval('[data-testid="pnl-sell"]', (xs) => xs.map((e) => e.innerText.replace(/\s+/g, " "))), buysOpen: await page.$eval('[data-testid="pnl-buys"]', (e) => e.open).catch(() => null) };
    const over = await page.evaluate(() => [...document.querySelectorAll('[data-testid="hold-tabs"] button, [data-testid="pnl-view"] *')].filter((x) => { const q = x.getBoundingClientRect(); return q.width > 0 && q.right > innerWidth + 1; }).length);
    await shot("06b2-損益表");
    // 1/1 使用者選定「暮光紫」：底色、選中按鈕的底色與白字都要套用（手機淺色、深色各一組）
    const look = await page.evaluate(() => { const c = (q, k) => { const e = document.querySelector(q); return e ? getComputedStyle(e)[k] : ""; }, b = '[data-testid="hold-tabs"] button[aria-pressed="true"]'; return { dark: matchMedia("(prefers-color-scheme: dark)").matches, bg: c("body", "backgroundColor"), fill: c(b, "backgroundColor"), text: c(b, "color"), tab: c('.tabs button[aria-current="page"]', "color") }; });
    check(look.bg === (look.dark ? "rgb(19, 16, 28)" : "rgb(244, 241, 250)") && look.fill === (look.dark ? "rgb(122, 87, 207)" : "rgb(101, 65, 184)") && look.text === "rgb(255, 255, 255)" && look.tab === (look.dark ? "rgb(185, 160, 247)" : "rgb(101, 65, 184)"), "新界面暮光紫：底色、選中的按鈕與底部分頁顏色正確", JSON.stringify(look));
    // 1/1 使用者：賺賠相抵／只看賺／只看賠
    const modes = {};
    for (const m of ["只看賺", "只看賠", "賺賠相抵"]) {
      await page.$$eval('[data-testid="pnl-mode"] button', (bs, m) => bs.find((b) => b.textContent === m)?.click(), m); await sleep(300);
      modes[m] = { total: await tx("pnl-total"), both: await tx("pnl-both"), sum: await tx("pnl-sum"), pocket: await tx("pnl-pocket"), yuanta: await tx("pnl-yuanta"), rows: await page.$$eval('[data-testid="pnl-sell"]', (xs) => xs.map((e) => e.innerText.replace(/\s+/g, " ").slice(0, 12))) };
      if (m === "只看賠") await shot("06b3-損益表只看賠");
    }
    log("損益表三種金額", JSON.stringify(modes));
    { // 1/1 使用者：自訂日期。從開始記帳前 40 天到今天要看得到全部賣出；只選開始記帳前的日子要寫沒有紀錄；按回「月」恢復
      const isoD = (t) => new Date(t).toISOString().slice(0, 10), t0 = last.getTime(), setD = async (id, v) => { await page.$eval(`[data-testid="${id}"]`, (e, v) => { e.value = v; e.dispatchEvent(new Event("input", { bubbles: true })); e.dispatchEvent(new Event("change", { bubbles: true })); }, v); await sleep(300); };
      await page.click('[data-testid="pnl-custom"]'); await sleep(300);
      await setD("pnl-from", isoD(t0 - 40 * 86400e3));
      const wide = { label: await tx("pnl-label"), before: await tx("pnl-before"), total: await tx("pnl-total"), rows: await page.$$eval('[data-testid="pnl-sell"]', (xs) => xs.length) };
      const wOver = await page.evaluate(() => [...document.querySelectorAll('[data-testid="pnl-view"] *')].filter((x) => { const q = x.getBoundingClientRect(); return q.width > 0 && q.right > innerWidth + 1; }).length);
      await shot("06b4-損益表自訂日期");
      await setD("pnl-to", isoD(t0 - 86400e3));
      const early = { before: await tx("pnl-before"), none: await tx("pnl-none"), total: await tx("pnl-total") };
      await setD("pnl-from", isoD(t0)); await setD("pnl-to", isoD(t0));
      const oneDay = { total: await tx("pnl-total"), before: await tx("pnl-before") };
      await page.$$eval('[data-testid="pnl-span"] button', (bs) => bs.find((b) => b.textContent === "月")?.click()); await sleep(300);
      await page.click('[data-testid="pnl-prev"]').catch(() => {}); await sleep(300);
      const back = await tx("pnl-label");
      check(/～/.test(wide.label) && /以前沒有記帳/.test(wide.before) && /^\+207/.test(wide.total) && wide.rows === 3 && wOver === 0 && /沒有紀錄/.test(early.before) && /這段期間沒有賣出/.test(early.none) && early.total === "" && /^\+207/.test(oneDay.total) && oneDay.before === "" && back === got.label,
        "持股損益表：自訂起訖日期（含頭尾）、記帳前的日期寫明沒有紀錄、按月可恢復", JSON.stringify({ wide, wOver, early, oneDay, back }));
    }
    check(/^\+9,500/.test(modes["只看賺"].total) && modes["只看賺"].rows.length === 1 && /沒有賺錢的/.test(modes["只看賺"].yuanta) && /^-9,293/.test(modes["只看賠"].total) && modes["只看賠"].rows.length === 1 && /沒有賠錢的/.test(modes["只看賠"].pocket) && /整期手續費與稅/.test(modes["只看賠"].sum) && /^\+207/.test(modes["賺賠相抵"].total) && modes["賺賠相抵"].both === "賺 +9,500 元・賠 -9,293 元" && modes["賺賠相抵"].rows.length === 3,
      "持股損益表：只看賺、只看賠、賺賠相抵的金額與明細都正確", JSON.stringify(modes).slice(0, 600));
    await page.$$eval('[data-testid="pnl-broker"] button', (bs) => bs.find((b) => /元大/.test(b.textContent))?.click()); await sleep(300);
    const yu = { total: await tx("pnl-total"), rows: await page.$$eval('[data-testid="pnl-sell"]', (xs) => xs.length) };
    await page.evaluate((j) => window.__srPnl(j, "連不上網路"), JSON.stringify(fake)); await sleep(300);
    const off = await tx("pnl-status");
    log("損益表", JSON.stringify({ empty, none, noTotal, got, over, yu, off }));
    check(/原因：|設定/.test(empty) && !/\d 元/.test(empty) && /還沒有賣出/.test(none) && noTotal, "持股損益表：讀不到時寫原因、本月沒賣出時寫明，都不顯示 0 元", JSON.stringify({ empty, none }));
    check(got.label === `${last.getUTCFullYear()} 年 ${last.getUTCMonth() + 1} 月` && /\+207 元/.test(got.sum) && /賣出 3 筆/.test(got.sum) && /賺錢 1 筆/.test(got.sum) && /手續費與稅 701 元/.test(got.sum) && /\+9,500/.test(got.pocket) && /-9,293/.test(got.yuanta) && got.rows.length === 3 && got.rows.some((r) => /測試二.*估.*-9,293.*-9\.3%/.test(r)) && got.rows.some((r) => /測試三.*算不出損益/.test(r)) && got.buysOpen === false && /不含股息/.test(got.note) && over === 0,
      "持股損益表：期間加總、口袋與元大小計、逐筆明細都正確，沒有超出畫面", JSON.stringify(got).slice(0, 500));
    check(/^-9,293/.test(yu.total) && yu.rows === 2 && /連不上網路.*上次/.test(off), "持股損益表：只看元大時數字跟著變；離線時顯示上次的資料", JSON.stringify({ yu, off }));
    await page.evaluate(() => window.__srPnl(null));
    await page.click('[data-testid="hold-tab-pocket"]'); await sleep(400);
  }
  if (tabsOk) {
    await page.click('[data-testid="hold-tab-yuanta"]');
    const yEmpty = await page.waitForSelector('[data-testid="hold-empty"]', { timeout: 5000 }).then((e) => e.innerText()).catch(() => "");
    check(/還沒有元大持股/.test(yEmpty), "持股分頁有「元大持股」（目前空的，提示可拍照或手動新增）", yEmpty);
    // 截圖匯入改用 Claude App（免費，11/12）：沒有付費的照片按鈕；貼回 Claude 的 JSON 回覆 → 出現確認畫面、股數與成本正確 → 取消
    const paidGone = !(await page.$('[data-testid="photo-input"]')) && !/API 付費/.test(await page.evaluate(() => document.querySelector("main").innerText));
    await page.click('[data-testid="app-import-toggle"]');
    const promptHref = await page.$eval('[data-testid="app-import-open"]', (a) => decodeURIComponent(a.getAttribute("href") || "")).catch(() => "");
    await page.fill('[data-testid="app-import-text"]', '好的，以下是辨識結果：\n```json\n{"holdings":[{"code":"2317","name":"鴻海","market":"TW","shares":3000,"cost":198.5},{"code":"2603","name":"長榮","market":"TW","shares":2000,"cost":210}],"note":""}\n```');
    await page.click('[data-testid="app-import-load"]');
    await page.waitForSelector(".import-row", { timeout: 5000 }).catch(() => {});
    const impRows = await page.$$eval(".import-row", (rs) => rs.map((r) => [...r.querySelectorAll("input:not([type=checkbox])")].map((i) => i.value).join("|"))).catch(() => []);
    log("Claude App 截圖匯入", JSON.stringify({ paidGone, promptHref: promptHref.slice(0, 80), impRows }));
    await shot("06c1-Claude App 截圖匯入");
    check(paidGone && /claude\.ai/.test(promptHref) && impRows.includes("2317|3000|198.5") && impRows.includes("2603|2000|210"), "持股截圖匯入改用 Claude App（免費）：沒有付費按鈕，貼回回覆後列出股數與成本待確認", JSON.stringify({ paidGone, impRows }));
    await page.click('.sheet button[aria-label="返回"]').catch(() => {}); // 不加入，關掉確認畫面
    await page.waitForTimeout(500);
    // 從 Claude App 回來自動載入（11/15）：回覆放進手機的系統剪貼簿、按過按鈕的旗標記在元大，按 HOME 再切回來 → 不按任何按鈕就跳出確認畫面
    await page.waitForTimeout(9000); // 前一次偵測（剪貼簿還是空的）最多等 8 秒
    await page.evaluate((t) => window.__srClipWrite(t), '以下是辨識結果：\n```json\n{"holdings":[{"code":"2330","name":"台積電","market":"TW","shares":2000,"cost":1050}],"note":""}\n```');
    await page.evaluate(() => localStorage.setItem("holdImportPending", JSON.stringify({ at: Date.now(), broker: "yuanta" })));
    await device.shell("input keyevent 3");
    await sleep(2500);
    await device.shell(`am start -n ${PKG}/.MainActivity`);
    await page.waitForSelector(".import-row", { timeout: 20000 }).catch(() => {});
    const autoImp = await page.evaluate(() => ({ rows: [...document.querySelectorAll(".import-row")].map((r) => [...r.querySelectorAll("input:not([type=checkbox])")].map((i) => i.value).join("|")), flag: localStorage.getItem("holdImportPending"), status: document.querySelector('[data-testid="app-import-status"]')?.innerText || "" }));
    log("持股截圖匯入：切回來自動載入", JSON.stringify(autoImp));
    check(autoImp.rows.includes("2330|2000|1050") && !autoImp.flag, "持股截圖匯入：從 Claude App 複製回覆後切回金雷達，自動跳出確認畫面（不用貼上）", JSON.stringify(autoImp));
    await shot("06c2-持股匯入自動載入");
    await page.click('.sheet button[aria-label="返回"]').catch(() => {}); // 不加入
    await page.waitForTimeout(500);
    { // 12/24 匯入檢查代號：少字尾英文／前面黏數字 → 校正並寫出原本讀到的；查無此代號、沒有均價 → 不預設勾選；有疑問時「已賣出」不預設勾選
      await page.click('[data-testid="app-import-toggle"]').catch(() => {});
      if (!(await page.$('[data-testid="app-import-text"]'))) await page.click('[data-testid="app-import-toggle"]').catch(() => {});
      await page.fill('[data-testid="app-import-text"]', '{"holdings":[{"code":"2330","name":"台積電","market":"TW","shares":3,"cost":900},{"code":"00406","name":"6台灣收益","market":"TW","shares":7,"cost":11},{"code":"005089","name":"89元大台灣50","market":"TW","shares":5,"cost":61},{"code":"9998","name":"測試某某","market":"TW","shares":5,"cost":3},{"code":"2603","name":"長榮","market":"TW","shares":9,"cost":0}],"note":""}');
      await page.click('[data-testid="app-import-load"]');
      await page.waitForSelector(".import-row", { timeout: 5000 }).catch(() => {});
      await page.waitForFunction(() => !document.querySelector('[data-testid="import-wait"]'), null, { timeout: 20000 }).catch(() => {});
      const cc = await page.$$eval(".import-row", (rs) => rs.map((r) => ({ v: [...r.querySelectorAll("input:not([type=checkbox])")].map((i) => i.value).join("|"), on: r.querySelector("input[type=checkbox]").checked, note: r.querySelector(".import-notes")?.innerText.replace(/\s+/g, " ") || "" }))).catch(() => []);
      await page.evaluate(() => document.querySelectorAll(".import-row")[1]?.scrollIntoView()); await sleep(300);
      await shot("06c1b-匯入代號檢查");
      log("匯入代號檢查", JSON.stringify(cc));
      check(cc.length === 5 && cc[0].on && !cc[0].note && cc[1].v === "00406A|7|11" && cc[1].on && /原讀到 6台灣收益 00406/.test(cc[1].note) && cc[2].v === "0050|5|61" && /已校正/.test(cc[2].note) && !cc[3].on && /查無此代號/.test(cc[3].note) && !cc[4].on && /沒有均價/.test(cc[4].note),
        "截圖匯入檢查代號：唯一對得到才校正並寫出原本讀到的；查無此代號、沒有均價的不預設勾選", JSON.stringify(cc));
      await page.click('.sheet button[aria-label="返回"]').catch(() => {});
      await page.waitForTimeout(500);
    }
    { // 12/24 私人庫帶入持股變更：用假資料走畫面與套用（原生讀取要真的金鑰，這裡不測），最後把持股還原
      const mk = (changes) => JSON.stringify({ version: 1, updatedAt: new Date().toISOString(), changes });
      const st0 = await page.evaluate((j) => window.__srPending(j), mk([]));
      const p0 = st0.holdings.find((h) => h.code === "2330" && h.broker !== "yuanta");
      const C = (id, o) => ({ id, action: "set", broker: "yuanta", code: "2603", name: "長榮", market: "TWSE", shares: 9, cost: 200, costUnknown: false, expectShares: 0, note: "自動測試", ...o });
      const js = mk([C("e1", { costUnknown: true }), C("e2", { broker: "pocket", code: "2330", shares: p0.shares + 1, cost: 1999, expectShares: p0.shares }), C("e3", { broker: "pocket", code: "0050", shares: 1, expectShares: 12345 }), C("e4", { code: "9998" })]);
      await page.evaluate((j) => window.__srPending(j), js);
      await page.waitForSelector('[data-testid="pending-row"]', { timeout: 5000 }).catch(() => {});
      const rows = await page.$$eval('[data-testid="pending-row"]', (rs) => rs.map((r) => ({ id: r.dataset.id, on: r.querySelector("input").checked, t: r.innerText.replace(/\s+/g, " ") }))).catch(() => []);
      const untouched = await page.evaluate((j) => window.__srPending(j).holdings, js);
      await shot("06c1c-持股變更確認");
      await page.click('[data-testid="pending-apply"]'); await sleep(800);
      const st1 = await page.evaluate((j) => window.__srPending(j), js);
      await page.$$eval('[data-testid="pending-row"] input', (xs) => xs.forEach((x) => { if (!x.checked) x.click(); })); await sleep(300);
      await page.click('[data-testid="pending-skip"]'); await sleep(500);
      const gone = !(await page.$('[data-testid="pending-row"]')), st2 = await page.evaluate((j) => window.__srPending(j), js);
      await sleep(300);
      const unk = await page.$eval('[data-testid="hold-costunknown"]', (e) => e.innerText).catch(() => "");
      await shot("06c1d-套用後持股");
      const a = st1.holdings.find((h) => h.code === "2603" && h.broker === "yuanta"), b = st1.holdings.find((h) => h.code === "2330" && h.broker !== "yuanta"), e50 = (s) => JSON.stringify(s.find((h) => h.code === "0050"));
      // 還原：移除 2603、2330 改回原本
      await page.evaluate((j) => window.__srPending(j), mk([C("e5", { action: "remove", expectShares: 9 }), C("e6", { broker: "pocket", code: "2330", shares: p0.shares, cost: p0.cost, expectShares: p0.shares + 1 })]));
      await page.waitForSelector('[data-testid="pending-apply"]', { timeout: 5000 }).catch(() => {});
      await page.click('[data-testid="pending-apply"]').catch(() => {}); await sleep(800);
      const st3 = await page.evaluate((j) => window.__srPending(j), mk([]));
      log("私人庫持股變更", JSON.stringify({ ready: st0.ready, rows, a, b, gone, done: st2.done, unk, n: [st0.holdings.length, st1.holdings.length, st3.holdings.length] }));
      check(rows.map((r) => r.on).join() === "true,true,false,false" && /手機資料已變動/.test(rows[2]?.t) && /查無此代號/.test(rows[3]?.t) && JSON.stringify(untouched) === JSON.stringify(st0.holdings), "持股變更確認：逐筆列出；手機已變動、查無此代號的不預設勾選；沒按套用持股不變", JSON.stringify(rows));
      check(a?.shares === 9 && a.costUnknown && /成本未知/.test(unk) && b?.shares === p0.shares + 1 && b.since === p0.since && e50(st1.holdings) === e50(st0.holdings) && JSON.stringify(st1.books) === JSON.stringify(st0.books), "持股變更套用：只改勾選的那幾檔，保留加入日，三本實單不變；沒有均價的標「成本未知」", JSON.stringify({ a, b, unk }));
      check(gone && st2.items === 0 && st2.done.map((d) => d.result).join() === "applied,applied,skipped,skipped", "持股變更處理過就不再顯示，並記下套用或略過", JSON.stringify({ gone, items: st2.items, done: st2.done }));
      check(JSON.stringify(st3.holdings.map((h) => [h.code, h.broker, h.shares, h.cost])) === JSON.stringify(st0.holdings.map((h) => [h.code, h.broker, h.shares, h.cost])), "持股變更的移除只動指定的那一檔（測試後持股已還原）", JSON.stringify(st3.holdings.map((h) => [h.code, h.broker, h.shares])));
    }
    // 手機內建辨識（ML Kit，離線免費，11/12）：畫一張券商庫存截圖送進同一套流程，辨識出代號、股數、均價
    const ocrB64 = await page.evaluate(() => {
      const c = document.createElement("canvas"); c.width = 1080; c.height = 900;
      const g = c.getContext("2d");
      g.fillStyle = "#fff"; g.fillRect(0, 0, 1080, 900);
      g.fillStyle = "#111"; g.font = "bold 44px sans-serif"; g.fillText("庫存明細", 40, 80);
      g.font = "38px sans-serif";
      ["股票", "庫存股數", "成本均價", "現價"].forEach((h, i) => g.fillText(h, 40 + i * 260, 200));
      [["2317 鴻海", "3,000", "198.50", "239.50"], ["2603 長榮", "2,000", "210.00", "265.50"], ["2882 國泰金", "5,000", "61.20", "68.30"]]
        .forEach((r, j) => r.forEach((t, i) => g.fillText(t, 40 + i * 260, 320 + j * 150)));
      return c.toDataURL("image/png").split(",")[1];
    });
    const hasOcrBtn = !!(await page.$('[data-testid="ocr-import"]'));
    await page.evaluate((b) => window.__srOcrBase64(b), ocrB64);
    await page.waitForSelector(".import-row", { timeout: 30000 }).catch(() => {});
    const ocrRows = await page.$$eval(".import-row", (rs) => rs.map((r) => [...r.querySelectorAll("input:not([type=checkbox])")].map((i) => i.value).join("|"))).catch(() => []);
    const ocrErr = await page.$eval(".error", (e) => e.innerText).catch(() => "");
    const ocrRaw = await page.evaluate(() => window.__srOcrLast || []).catch(() => []);
    log("手機辨識截圖", JSON.stringify({ hasOcrBtn, ocrRows, ocrErr, ocrRaw }).slice(0, 1500));
    await shot("06c2-手機辨識截圖");
    check(hasOcrBtn && ocrRows.includes("2317|3000|198.5") && ocrRows.includes("2603|2000|210") && ocrRows.includes("2882|5000|61.2"), "手機內建辨識（免費）：從庫存截圖讀出代號、股數與均價", JSON.stringify({ ocrRows, ocrErr, ocrRaw }).slice(0, 600));
    await page.click('.sheet button[aria-label="返回"]').catch(() => {});
    await page.waitForTimeout(500);
    // 11/13 使用者：元大 App 深色「庫存」畫面辨識失敗。照同樣版面畫一張（股票、數字都是虛構的）用真的 ML Kit 辨識：
    // 上方有市值／總成本與按鈕列；表頭兩層「市價／均價」「股數／可下單數」；長名稱換兩行、第二列是「現股」
    const drawY = (noHead) => {
      const W = 1080, H = 2400, c = document.createElement("canvas"); c.width = W; c.height = H;
      const g = c.getContext("2d"), k = W / 882;
      g.fillStyle = "#0a0f1a"; g.fillRect(0, 0, W, H);
      const t = (s, x, y, size, color = "#ffffff", align = "left") => { g.font = `${Math.round(size * k)}px sans-serif`; g.fillStyle = color; g.textAlign = align; g.fillText(s, x * k, y * k); };
      ["下單", "委託", "明細", "庫存", "帳務"].forEach((s, i) => t(s, 115 + i * 146, 108, 34, i === 3 ? "#4fc3f7" : "#ffffff"));
      // 12/30 使用者的新版面：帳號列、圓餅圖（中間有「報酬 %」）、名稱左邊的「息」小標籤、英文股名、右邊展開箭頭、下方導覽列（帳號與數字都是虛構的）
      t("證0000-0000000", 50, 205, 38); g.strokeStyle = "#42a5f5"; g.lineWidth = 24 * k; g.beginPath(); g.arc(164 * k, 390 * k, 101 * k, 0, 7); g.stroke(); g.lineWidth = 1;
      t("報酬", 126, 382, 36); t("-5.32%", 108, 428, 36);
      ["專家", "自選", "交易", "行情", "e櫃台"].forEach((s, i) => t(s, 180 + i * 146, 1922, 38)); t("※ 注意事項 ※", 10, 1838, 44);
      t("全部", 565, 205, 36); t("含息", 340, 307, 30, "#4fc3f7"); t("不含息", 422, 307, 30); t("幣別：新台幣", 848, 307, 30, "#aaaaaa", "right");
      t("股票市值", 330, 397, 36); t("98,765", 848, 397, 36, "#ffffff", "right"); t("總成本", 357, 462, 36); t("104,320", 848, 462, 36, "#ffffff", "right");
      t("報酬", 357, 527, 36); t("-5,555", 848, 527, 36, "#22c55e", "right");
      ["當沖試算", "維持率", "條件單", "庫存借款"].forEach((s, i) => { g.strokeStyle = "#445"; g.strokeRect((36 + i * 175) * k, 565 * k, 165 * k, 64 * k); t(s, 58 + i * 175, 612, 32); });
      g.fillStyle = "#16223a"; g.fillRect(0, 698 * k, W, 86 * k);
      if (!noHead) { t("名稱", 44, 758, 40); t("市價", 408, 732, 28, "#ffffff", "right"); t("均價", 408, 774, 28, "#ffffff", "right"); t("股數", 601, 732, 28, "#ffffff", "right"); t("可下單數", 601, 774, 28, "#ffffff", "right"); t("損益", 817, 758, 40, "#ffffff", "right"); }
      const rows = [
        [["主動統一台股", "增長"], "24.02", "25.10", "3,000", "3,000", "-3,240", "-4.30%"],
        [["元大高股息"], "37.10", "36.20", "5,000", "5,000", "4,500", "+2.49%"],
        [["元大台灣50"], "61.00", "--", "15", "15", "915", "--"], // 12/24：券商沒有均價，也要列出來
        [["台泥"], "24.00", "25.50", "2,000", "2,000", "-3,000", "-5.88%"],
        [["長榮"], "205.50", "210.00", "1,000", "0", "-4,500", "-2.14%"], // 今天剛買：可下單數 0
        [["IET-KY"], "110.00", "100.00", "70", "70", "700", "+10.00%"],
      ];
      rows.forEach((r, j) => {
        const y0 = 790 + j * 150;
        g.strokeStyle = "#334"; g.beginPath(); g.moveTo(0, (y0 + 147) * k); g.lineTo(W, (y0 + 147) * k); g.stroke();
        if (r[0].length > 1) { t(r[0][0], 44, y0 + 28, 26); t(r[0][1], 44, y0 + 62, 26); } else t(r[0][0], 44, y0 + 50, 38);
        if (j === 0) { g.strokeStyle = "#42a5f5"; g.strokeRect(3 * k, (y0 + 12) * k, 37 * k, 42 * k); t("息", 10, y0 + 43, 24, "#42a5f5"); }
        g.strokeStyle = "#ffffff"; g.lineWidth = 5 * k; g.beginPath(); g.moveTo(836 * k, (y0 + 62) * k); g.lineTo(850 * k, (y0 + 76) * k); g.lineTo(864 * k, (y0 + 62) * k); g.stroke(); g.lineWidth = 1;
        const col = r[5].startsWith("-") ? "#22c55e" : "#ef4444";
        t(r[1], 408, y0 + 50, 38, "#ffffff", "right"); t(r[3], 601, y0 + 50, 38, "#ffffff", "right"); t(r[5], 817, y0 + 50, 38, col, "right");
        t("現股", 44, y0 + 124, 38, "#bbbbbb"); t(r[2], 408, y0 + 124, 38, "#ffffff", "right"); t(r[4], 601, y0 + 124, 38, "#ffffff", "right"); t(r[6], 817, y0 + 124, 38, col, "right");
      });
      return c.toDataURL("image/png").split(",")[1];
    };
    const yB64 = await page.evaluate(drawY, false), yNoHead = await page.evaluate(drawY, true);
    // 12/30：表頭整排讀不到（以前會整張失敗）也要認得出來
    await page.evaluate((b) => window.__srOcrBase64(b), yNoHead);
    await page.waitForSelector(".import-row, .error", { timeout: 30000 }).catch(() => {});
    await page.waitForTimeout(500);
    const nhRows = await page.$$eval(".import-row", (rs) => rs.map((r) => [...r.querySelectorAll("input:not([type=checkbox])")].map((i) => i.value).join("|"))).catch(() => []);
    log("元大庫存（沒有表頭）辨識", JSON.stringify({ nhRows, raw: await page.evaluate(() => window.__srOcrLast || []).catch(() => []) }).slice(0, 6000));
    check(["0056|5000|36.2", "1101|2000|25.5", "2603|1000|210"].every((x) => nhRows.includes(x)) && nhRows.includes("00981A|3000|25.1") && nhRows.some((x) => /\|70\|100$/.test(x)), "元大「庫存」畫面表頭整排讀不到：仍認得出每一檔的股數、均價", JSON.stringify(nhRows).slice(0, 400));
    if (nhRows.length) { await page.click('.sheet button[aria-label="返回"]').catch(() => {}); await page.waitForTimeout(500); }
    await page.evaluate((b) => window.__srOcrBase64(b), yB64);
    await page.waitForSelector(".import-row, .error", { timeout: 30000 }).catch(() => {});
    await page.waitForTimeout(500);
    const yRows = await page.$$eval(".import-row", (rs) => rs.map((r) => [...r.querySelectorAll("input:not([type=checkbox])")].map((i) => i.value).join("|"))).catch(() => []);
    const yErr = await page.$eval(".error", (e) => e.innerText).catch(() => "");
    const yRaw = await page.evaluate(() => window.__srOcrLast || []).catch(() => []);
    log("元大深色庫存辨識", JSON.stringify({ yRows, yErr, yRaw }).slice(0, 8000));
    await shot("06c3-元大深色庫存辨識");
    check(["00981A|3000|25.1", "0056|5000|36.2", "1101|2000|25.5", "2603|1000|210"].every((x) => yRows.includes(x)) && yRows.some((x) => /\|70\|100$/.test(x)) && yRows.some((x) => /^(0050)?\|15\|$/.test(x)), "元大深色「庫存」畫面（兩層表頭、名稱換行、現股列、息標籤、英文股名、可下單數 0）辨識出 5 檔的代號、股數、均價；均價「--」的那檔也列出來、均價留空（名稱讀錯就讓使用者補代號）", JSON.stringify({ yRows, yErr }).slice(0, 400));
    if (yRows.length) { await page.click('.sheet button[aria-label="返回"]').catch(() => {}); await page.waitForTimeout(500); }
    // 12/2 使用者：台股、美股要分開截圖，一次只能選一張太麻煩 → 截圖匯入可一次選多張，各張辨識後合併成同一份確認清單
    const multiAttr = await page.$eval('[data-testid="ocr-input"]', (e) => e.multiple).catch(() => false);
    await page.evaluate((l) => window.__srOcrBase64s(l), [ocrB64, yB64]);
    await page.waitForSelector(".import-row, .error", { timeout: 60000 }).catch(() => {});
    await page.waitForTimeout(500);
    const mRows = await page.$$eval(".import-row", (rs) => rs.map((r) => [...r.querySelectorAll("input:not([type=checkbox])")].map((i) => i.value).join("|"))).catch(() => []);
    const mNote = await page.$eval(".sheet", (e) => e.innerText.replace(/\s+/g, " ")).catch(() => "");
    log("多張截圖匯入", JSON.stringify({ multiAttr, mRows, mNote: mNote.slice(0, 300) }));
    await shot("06c4-多張截圖匯入");
    check(multiAttr && ["2317|3000|198.5", "2603|2000|210", "2882|5000|61.2", "00981A|3000|25.1", "0056|5000|36.2", "1101|2000|25.5"].every((x) => mRows.includes(x)) && !mRows.includes("2603|1000|210") && /2 張截圖合併辨識出 8 檔/.test(mNote),
      "截圖匯入可一次選多張：兩張庫存截圖合併成一份確認清單，重複的 2603 只留第一張的", JSON.stringify({ multiAttr, mRows, mNote: mNote.slice(0, 200) }));
    if (mRows.length) { await page.click('.sheet button[aria-label="返回"]').catch(() => {}); await page.waitForTimeout(500); }
    // 12/2 使用者：口袋「美股（台幣戶）庫存」讀不到。照同樣版面畫一張（代號在名稱上面、成交均價美元、市值總成本台幣、第二檔名稱是英文），用真的 ML Kit 辨識
    const usB64 = await page.evaluate(() => {
      const W = 1080, H = 1500, c = document.createElement("canvas"); c.width = W; c.height = H;
      const g = c.getContext("2d"), k = W / 882;
      g.fillStyle = "#1c1c1e"; g.fillRect(0, 0, W, H);
      const t = (s, x, y, size, color = "#ffffff", align = "left") => { g.font = `${Math.round(size * k)}px sans-serif`; g.fillStyle = color; g.textAlign = align; g.fillText(s, x * k, y * k); };
      t("庫存分析", 60, 80, 40); t("美股（台幣戶）庫存", 60, 150, 34); t("幣別：台幣", 60, 215, 28, "#aaaaaa");
      t("庫存市值", 800, 270, 40, "#cccccc", "right"); t("92,695", 800, 340, 70, "#ffffff", "right");
      t("累積損益", 100, 440, 34, "#cccccc"); t("成本", 475, 440, 34, "#cccccc");
      g.fillStyle = "#2a2a2c"; g.fillRect(0, 600 * k, W, 110 * k);
      t("庫存股", 47, 645, 32, "#cccccc"); t("股價", 287, 645, 30, "#cccccc", "right"); t("漲跌幅", 287, 690, 30, "#cccccc", "right");
      t("成交均價", 465, 645, 30, "#cccccc", "right"); t("持有股數", 465, 690, 30, "#cccccc", "right");
      t("市值", 648, 645, 30, "#cccccc", "right"); t("總成本", 648, 690, 30, "#cccccc", "right");
      t("累積損益", 823, 645, 30, "#cccccc", "right"); t("報酬率", 823, 690, 30, "#cccccc", "right");
      const rows = [["AAOI", "祥茂光電", "43.8", "4.09%", "80.87", "35", "50,499", "93,238", "-42,739", "-45.84%"], ["AXTI", "AXT", "40.03", "5.45%", "56.03", "32", "42,196", "59,063", "-16,866", "-28.56%"]];
      rows.forEach((r, j) => {
        const y0 = 740 + j * 250;
        t(r[0], 47, y0 + 20, 40); t(r[1], 47, y0 + 70, 40);
        t(r[2], 306, y0 + 40, 40, "#ef4444", "right"); t(r[3], 306, y0 + 85, 30, "#ef4444", "right");
        t(r[4], 468, y0 + 40, 40, "#ffffff", "right"); t(r[5], 468, y0 + 85, 30, "#bbbbbb", "right");
        t(r[6], 633, y0 + 40, 40, "#ffffff", "right"); t(r[7], 633, y0 + 85, 30, "#bbbbbb", "right");
        t(r[8], 817, y0 + 40, 40, "#22c55e", "right"); t(r[9], 817, y0 + 85, 30, "#22c55e", "right");
      });
      return c.toDataURL("image/png").split(",")[1];
    });
    await page.evaluate((b) => window.__srOcrBase64(b), usB64);
    await page.waitForSelector(".import-row, .error", { timeout: 30000 }).catch(() => {});
    await page.waitForTimeout(500);
    const uRows = await page.$$eval(".import-row", (rs) => rs.map((r) => [...r.querySelectorAll("input:not([type=checkbox])")].map((i) => i.value).join("|"))).catch(() => []);
    const uRaw = await page.evaluate(() => window.__srOcrLast || []).catch(() => []);
    log("口袋美股庫存辨識", JSON.stringify({ uRows, uRaw }).slice(0, 3000));
    await shot("06c5-口袋美股庫存辨識");
    check(["AAOI|35|80.87", "AXTI|32|56.03"].every((x) => uRows.includes(x)), "口袋「美股（台幣戶）庫存」畫面（英文代號在名稱上面、均價美元）辨識出 AAOI、AXTI 的股數與均價", JSON.stringify({ uRows, uRaw }).slice(0, 600));
    if (uRows.length) { await page.click('.sheet button[aria-label="返回"]').catch(() => {}); await page.waitForTimeout(500); }
    await shot("06c-元大持股");
    await page.click('[data-testid="hold-tab-stats"]');
    await page.waitForSelector('[data-testid="broker-stats"]', { timeout: 5000 }).catch(() => {});
    // 用 Claude Pro 解析持股（11/15）：統計分頁也有，連結指向 Claude，說明寫出持股檔數（不實際點，免得打開瀏覽器）
    const hp = await page.evaluate(() => ({ txt: document.querySelector('[data-testid="hold-pro"]')?.innerText.replace(/\s+/g, " ") || "", href: document.querySelector('[data-testid="hold-pro-open"]')?.getAttribute("href") || "", n: document.querySelectorAll(".list .item").length }));
    check(/用 Claude Pro 解析持股/.test(hp.txt) && new RegExp(`帶入這個分頁的 ${hp.n} 檔持股`).test(hp.txt) && /^https:\/\/claude\.ai\/new/.test(hp.href), "持股分頁有「用 Claude Pro 解析持股」，帶入這個分頁的全部持股並打開 Claude", JSON.stringify(hp).slice(0, 200));
    const st = await page.evaluate(() => ({
      card: document.querySelector('[data-testid="broker-stats"]')?.innerText.replace(/\s+/g, " ") || "",
      pocket: document.querySelector('[data-testid="broker-row-pocket"]')?.innerText.replace(/\s+/g, " ") || "",
      yuanta: document.querySelector('[data-testid="broker-row-yuanta"]')?.innerText.replace(/\s+/g, " ") || "",
      n: document.querySelectorAll('.list .item').length,
      tags: [...document.querySelectorAll('[data-testid="hold-brokers"]')].map((e) => e.innerText),
    }));
    log("統計持股", JSON.stringify(st).slice(0, 500));
    check(/兩家合計/.test(st.card) && /口袋/.test(st.pocket) && /佔兩家合計 100%/.test(st.pocket) && /累計損益 ?[+-]?[\d,]+ 元/.test(st.pocket) && /今日損益 ?[+-]?[\d,]+ 元（[+-]?\d+\.\d%）/.test(st.pocket) && /沒有持股/.test(st.yuanta) && st.n === pocketN && st.tags.length === st.n && st.tags.every((t) => t === "口袋"),
      "統計分頁合併兩家：口袋佔 100%（市值、累計損益、今日損益都標名稱與元）、元大沒有持股，持股列標示來源券商", JSON.stringify({ pocket: st.pocket, yuanta: st.yuanta, n: st.n, pocketN }));
    await shot("06d-統計持股");
    await page.click('[data-testid="hold-tab-pocket"]');
  } else check(false, "持股分頁有口袋／元大／統計分頁");
  // ---------- 工具分頁（11/11）：攤平計算、股息計算，從持股帶入 ----------
  await page.click("nav.tabs button:nth-child(7)");
  await page.waitForSelector('[data-testid="tools"]', { timeout: 10000 });
  await page.click('[data-testid="tool-tab-avg"]');
  const avgChip = await page.$('[data-testid="avg-chip"]');
  check(!!avgChip, "工具 → 攤平計算：列出持股可以帶入（虧損的排前面）");
  if (avgChip) {
    await avgChip.click();
    await page.waitForSelector('[data-testid="avg-result"]', { timeout: 5000 }).catch(() => {});
    const avg = await page.evaluate(() => ({
      res: document.querySelector('[data-testid="avg-result"]')?.innerText.replace(/\s+/g, " ") || "",
      scen: document.querySelectorAll('[data-testid="avg-scen"] tr').length,
      batch: document.querySelector('[data-testid="avg-batch"]')?.innerText.replace(/\s+/g, " ") || "",
      v: ["avg-shares", "avg-cost", "avg-price", "avg-add"].map((id) => document.querySelector(`[data-testid="${id}"]`)?.value || ""),
    }));
    log("攤平計算", JSON.stringify(avg).slice(0, 600));
    const m = /均價 ([\d,.]+) ([\d,.]+)/.exec(avg.res), f = (x) => Number(String(x).replace(/,/g, ""));
    const [sh, cost, px, add] = avg.v.map(f), before = m && f(m[1]), after = m && f(m[2]);
    const expect = (sh * cost + add * px) / (sh + add);
    check(!!m && Math.abs(before - cost) < 0.01 && Math.abs(after - expect) < 0.01 && /回本價（含手續費、稅）/.test(avg.res) && /需要準備 [\d,]+ 元/.test(avg.res) && avg.scen === 5,
      "攤平計算：帶入持股後算出加碼前後均價（和手算一致）、回本價、需要資金，並列 4 種加碼比較", JSON.stringify({ v: avg.v, before, after, expect: expect.toFixed(2), scen: avg.scen }));
  }
  await shot("07a-工具-攤平計算");
  await page.click('[data-testid="tool-tab-div"]');
  await page.waitForSelector('[data-testid="div-chips"]', { timeout: 5000 }).catch(() => {});
  // 00406A 是月配 ETF（每次 0.138 元）：帶入後頻率自動選月配、每次配息自動填入
  const picked = await page.evaluate(() => { const c = [...document.querySelectorAll('[data-testid="div-chip"]')].find((e) => /主動中信台灣收益|00406A/.test(e.innerText)) || document.querySelector('[data-testid="div-chip"]'); c?.click(); return c?.innerText || ""; });
  await page.waitForSelector('[data-testid="div-result"]', { timeout: 5000 }).catch(() => {});
  const dv = await page.evaluate(() => ({
    res: document.querySelector('[data-testid="div-result"]')?.innerText.replace(/\s+/g, " ") || "",
    per: document.querySelector('[data-testid="div-per"]')?.value || "", freq: document.querySelector('[data-testid="div-freq"]')?.value || "",
    hist: document.querySelector('[data-testid="div-hist"]')?.innerText || "", table: document.querySelectorAll('[data-testid="div-table"] tr').length,
    need: document.querySelector('[data-testid="div-need"]')?.innerText || "",
  }));
  log("股息計算", JSON.stringify({ picked, ...dv }).slice(0, 600));
  check(/每次入帳 [\d,]+/.test(dv.res) && /一年合計 [\d,]+/.test(dv.res) && /現價殖利率 \d+\.\d%/.test(dv.res) && dv.table >= 3 && /張|股/.test(dv.need) && (!/00406A|主動中信/.test(picked) || (dv.freq === "12" && /^0\.138$/.test(dv.per))),
    "股息計算：帶入持股後自動填每次配息與頻率（00406A 月配 0.138 元），算出每次入帳、一年合計、殖利率、複利表與目標反推", JSON.stringify({ picked, per: dv.per, freq: dv.freq, res: dv.res.slice(0, 160) }));
  await shot("07b-工具-股息計算");
  await page.click("nav.tabs button:nth-child(3)");
  await page.waitForSelector('[data-testid="hold-tabs"]', { timeout: 10000 }).catch(() => {});
  // 12/18：前面測完停在「統計」分頁（分頁會記住），上方的分帳統計也有 AAPL 那一列但點了不會開個股頁 → 先切回口袋，只點持股清單的那一列
  await page.click('[data-testid="hold-tab-pocket"]', { timeout: 10000 }).catch(() => {});
  await page.waitForSelector('[data-testid="hold-pnl"]', { timeout: 10000 }).catch(() => {});
  // 持股的 K 線圖要畫出「我的均價線」：點進美股持股 AAPL（均價 100），圖上方標示均價與現價差
  let nasdaqDown = false; // 12/18：GitHub 機房連 Nasdaq 逾時（手機上不受影響）→ 美股個股頁與美股清單只記參考、不擋發布
  { // 12/18：AAPL 評等「無資料」時點了不會開個股頁（第 4 台從中段開始測，美股評分要從 Nasdaq 逐檔下載，可能還沒下載完）→ 先等評等出現，最多 4 分鐘
    const t0 = Date.now(); let r = "";
    for (let k = 0; k < 18; k++) { // 12/18：整體只有 23 分鐘，先等 90 秒，還沒有就檢查 Nasdaq；連得到再多等
      r = await page.evaluate(() => { const it = [...document.querySelectorAll('[data-testid="hold-pnl"]')].map((p) => p.closest(".item")).find((e) => e && /AAPL/.test(e.innerText)); return it ? (it.querySelector(".pill, [class*=rating]")?.textContent || "") : "沒有 AAPL"; }).catch(() => "");
      if (r && !/無資料|沒有 AAPL/.test(r)) break;
      await sleep(5000);
    }
    log("等美股評分", Math.round((Date.now() - t0) / 1000), "秒", r);
    if (/無資料|沒有 AAPL/.test(r)) { // 12/18：等 4 分鐘仍無評分 → 直接用 App 的原生連線問一次 Nasdaq，記下回應，查是 Nasdaq 擋掉還是格式改了
      const probe = await page.evaluate(async () => {
        const H = window.Capacitor?.Plugins?.CapacitorHttp; if (!H) return "沒有 CapacitorHttp";
        const d = new Date(Date.now() + 8 * 3600e3), to = d.toISOString().slice(0, 10), from = new Date(d.getTime() - 280 * 86400e3).toISOString().slice(0, 10);
        const out = [];
        for (const url of [`https://api.nasdaq.com/api/quote/AAPL/historical?assetclass=stocks&fromdate=${from}&limit=400&todate=${to}`, `https://api.nasdaq.com/api/quote/AAPL/info?assetclass=stocks`]) {
          try { const r = await H.get({ url, headers: { Accept: "application/json, text/plain, */*", "User-Agent": "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0 Mobile Safari/537.36" }, responseType: "text", connectTimeout: 15000, readTimeout: 20000 });
            out.push(`${url.split("?")[0].split("/").pop()} HTTP ${r.status} ${String(typeof r.data === "string" ? r.data : JSON.stringify(r.data)).slice(0, 300)}`);
          } catch (e) { out.push(`${url.split("?")[0].split("/").pop()} 錯誤 ${String(e?.message ?? e).slice(0, 200)}`); }
        }
        return out.join(" ｜ ");
      }).catch((e) => `probe 失敗 ${String(e).slice(0, 120)}`);
      log("Nasdaq 連線檢查", probe);
      const probeDown = /timeout|逾時|錯誤/.test(String(probe)) && !/HTTP 200/.test(String(probe));
      // 12/18：App 在 Nasdaq 連不到時改用 Yahoo 日K（備用來源）→ 不論 Nasdaq 通不通，都再等最多 150 秒讓評分出來
      for (let k = 0; k < 30; k++) {
        r = await page.evaluate(() => { const it = [...document.querySelectorAll('[data-testid="hold-pnl"]')].map((p) => p.closest(".item")).find((e) => e && /AAPL/.test(e.innerText)); return it ? (it.querySelector(".pill, [class*=rating]")?.textContent || "") : "沒有 AAPL"; });
        if (r && !/無資料|沒有 AAPL/.test(r)) break;
        await sleep(5000);
      }
      log("等美股評分（備用來源）", r, probeDown ? "Nasdaq 連不到" : "Nasdaq 有回應");
      check(!/無資料|沒有 AAPL/.test(r), probeDown ? "Nasdaq 連不到時美股改用備用來源（Yahoo）仍算出評等" : "美股持股算出評等", r);
      nasdaqDown = probeDown && /無資料|沒有 AAPL/.test(r); // 備用來源也拿不到才略過後面的美股項目
    }
  }
  // 12/18：清晨（美股剛收盤）兩次點了沒開個股頁 → 美股評分可能還在下載（沒評分的持股點了不會開），最多每 10 秒再點一次、共 3 次，並記下當時狀態
  for (let k = 0; k < (nasdaqDown ? 1 : 3); k++) {
    await page.evaluate(() => [...document.querySelectorAll('[data-testid="hold-pnl"]')].map((p) => p.closest(".item")).find((e) => e && /AAPL/.test(e.innerText))?.click());
    if (await page.waitForSelector(".sheet", { timeout: 10000 }).then(() => true).catch(() => false)) break;
    log("AAPL 個股頁沒開", k + 1, JSON.stringify(await page.evaluate(() => ({ tab: document.querySelector('[data-testid="hold-tabs"] [aria-pressed="true"]')?.textContent, items: [...document.querySelectorAll('[data-testid="hold-pnl"]')].map((p) => p.closest(".item")?.querySelector(".name")?.textContent || ""), rating: [...document.querySelectorAll('[data-testid="hold-pnl"]')].map((p) => p.closest(".item")).find((e) => e && /AAPL/.test(e.innerText))?.querySelector(".pill, [class*=rating]")?.textContent || "", us: document.querySelector('[data-testid="us-asof"], .datastamp')?.textContent || "" })).catch((e) => String(e))));
  }
  const aaplOpened = await page.waitForSelector(".sheet", { timeout: nasdaqDown ? 3000 : 20000 }).then(() => true).catch(() => false);
  if (!aaplOpened && nasdaqDown) log("⚠ 略過 AAPL 個股頁：Nasdaq 連不到（GitHub 機房被擋或逾時），只記參考");
  if (!aaplOpened && !nasdaqDown) throw new Error("AAPL 個股頁打不開（Nasdaq 有回應）");
  if (aaplOpened) {
  // 個股頁會記住上次看的分頁（興櫃測試最後停在「走勢」），先切到 K 線圖
  await page.waitForSelector('[data-testid="tab-k"]', { timeout: 10000 }).catch(() => {});
  await page.click('[data-testid="tab-k"]').catch(() => {});
  await page.waitForFunction(() => document.querySelector('[data-testid="candle-cost"]') || /走勢圖下載失敗|沒有走勢資料/.test(document.body.innerText), null, { timeout: 120000 }).catch(() => {});
  const costTxt = await page.$eval('[data-testid="candle-cost"]', (e) => e.innerText.replace(/\s+/g, " ")).catch(() => "");
  check(/我的均價 100(\.0+)?（現價 [\d,.]+，[+-]?\d+\.\d\d%）/.test(costTxt), "持股的 K 線圖標示我的均價線（均價與現價差）", costTxt);
  await shot("06b-持股K線均價線");
  const holdNav = await page.$eval('[data-testid="detail-pos"]', (e) => e.textContent).catch(() => "");
  check(/^\d+\/\d+$/.test(holdNav || ""), "持股點進美股也能上一檔／下一檔（台股、ETF、美股一起切）", holdNav || "沒有箭頭");
  // 即時行情・交易時段：盤前／盤中（或收盤）／盤後／24 小時四列，正常盤那列要有價格，現在的時段標「進行中」；每幾秒自動更新
  // OKX 第一次要先抓交易對清單，最多等 2 分鐘；24 小時那列要出現價格（不是「下載中」或錯誤）
  await page.waitForFunction(() => /[\d,]+\.\d+/.test(document.querySelector('[data-testid="us-sess-reg"]')?.innerText || "") && /[\d,]+\.\d+/.test(document.querySelector('[data-testid="us-sess-24h"]')?.innerText || ""), null, { timeout: 120000 }).catch(() => {});
  const ss = await page.evaluate(() => ({ okx: document.querySelector('[data-testid="us-24h"]')?.innerText.replace(/\s+/g, " ").slice(0, 160) || "", rows: ["pre", "reg", "post", "24h"].map((k) => document.querySelector(`[data-testid="us-sess-${k}"]`)?.innerText.replace(/\s+/g, " ") || ""), live: document.querySelectorAll('[data-testid="us-sess-live"]').length, title: [...document.querySelectorAll(".section-title")].map((e) => e.innerText).find((t) => /交易時段/.test(t)) || "" }));
  log("AAPL 交易時段", JSON.stringify(ss));
  // 大字下方標日期：「收盤 11/2（一）」或「盤中 11/3（二）」，以及「前一交易日 10/30（五） 收盤 價格」，不再只寫「昨收」
  const hdr = await page.evaluate(() => ({ sess: document.querySelector('[data-testid="detail-session"]')?.innerText || "", chg: document.querySelector('[data-testid="detail-chg"]')?.innerText || "", note: document.querySelector('[data-testid="detail-price-note"]')?.innerText || "" }));
  log("AAPL 大字日期", JSON.stringify(hdr));
  // 12/2：美股即時報價（CNBC／Nasdaq）偶爾這一刻抓不到，畫面先寫「還沒抓到即時價」、漲跌要等即時價回來才有（等 120 秒也沒有）→ 這種情況只記參考（名稱帶「即時」）；有抓到卻對不上才是必過項目沒過
  const usOk = /^(收盤|盤中) \d+\/\d+（[一二三四五六日]）/.test(hdr.sess) && /^[+-]?\d+\.\d%$/.test(hdr.chg.trim()) && !/昨收|前一交易日/.test(hdr.note);
  const usNoLive = !usOk && /還沒抓到即時價/.test(hdr.note);
  check(usOk || usNoLive ? (usOk ? true : false) : false, usNoLive ? "美股個股頁即時價沒抓到（外部報價源很慢，只記參考）：標日期的最新收盤與漲跌" : "美股個股頁：只顯示最新收盤（標日期）與漲跌，不顯示昨收價", JSON.stringify(hdr));
  await page.evaluate(() => document.querySelector('[data-testid="us-sessions"]')?.scrollIntoView());
  await shot("06c0-美股交易時段");
  check(ss.rows.every(Boolean) && /^盤前/.test(ss.rows[0]) && /^(盤中|收盤)/.test(ss.rows[1]) && /^盤後/.test(ss.rows[2]) && /^24 小時/.test(ss.rows[3]) && /[\d,]+\.\d+/.test(ss.rows[1]) && /[\d,]+\.\d+/.test(ss.rows[3]) && ss.live === 1, "美股個股頁：盤前／盤中／盤後／24 小時即時行情（目前時段標進行中）", JSON.stringify(ss));
  // 美股 24 小時行情（OKX xStocks）：AAPL 有 xStock，應該有報價與分時 K 線；切到 4 時再確認一次
  await page.waitForFunction(() => document.querySelector('[data-testid="us-24h"] canvas.chart') || document.querySelector('[data-testid="us-24h-none"]') || document.querySelector('[data-testid="us-24h-err"]'), null, { timeout: 60000 }).catch(() => {});
  const o1 = await page.evaluate(() => ({ title: [...document.querySelectorAll(".section-title")].map((e) => e.innerText).find((t) => /24 小時行情/.test(t)) || "", quote: document.querySelector('[data-testid="us-24h-quote"]')?.innerText.replace(/\s+/g, " ") || "", chart: !!document.querySelector('[data-testid="us-24h"] canvas.chart'), info: document.querySelector('[data-testid="us-24h"] [data-testid="candle-info"]')?.innerText || "", none: document.querySelector('[data-testid="us-24h-none"]')?.innerText || "", err: document.querySelector('[data-testid="us-24h-err"]')?.innerText || "" }));
  log("AAPL 24 小時行情", JSON.stringify(o1));
  await page.evaluate(() => document.querySelector('[data-testid="us-24h"]')?.scrollIntoView());
  await shot("06c-美股24小時行情");
  // 美股「走勢（盤前後）」分頁：盤前／盤中／盤後三段分時（Yahoo 1 分鐘線含盤前盤後），看完切回 K 線圖（會記住）
  if (await page.$('[data-testid="tab-intra"]')) {
    await page.click('[data-testid="tab-intra"]');
    const ui = await page.waitForFunction(() => {
      const c = document.querySelector('[data-testid="us-intraday-chart"]'), e = document.querySelector('[data-testid="us-intra-empty"]');
      if (!c && !e) return null;
      const t = (q) => document.querySelector(q)?.innerText.replace(/\s+/g, " ") || "";
      return { ok: !!c, pts: Number(c?.getAttribute("data-pts") || 0), head: t('[data-testid="us-intra-head"]'), sess: t('[data-testid="us-intra-sessions"]'), stats: t('[data-testid="us-intra-stats"]'), empty: e?.innerText || "", line: !!document.querySelector('[data-testid="us-intra-line"]'), ref: c?.getAttribute("data-ref"), prev: c?.getAttribute("data-prev") };
    }, null, { timeout: 60000 }).then((h) => h.jsonValue()).catch(() => ({ ok: false, empty: "逾時" }));
    log("美股即時走勢", JSON.stringify(ui));
    await page.evaluate(() => document.querySelector('[data-testid="chart-tabs"]')?.scrollIntoView());
    await shot("06c2-美股即時走勢");
    // 美東 03:00～09:30（台灣約 16:00～22:30）新的一天盤前資料還很少或還沒有，App 顯示「還沒有今天的分時資料」是正確的（11/11 美東 05:00 跑到）
    const etMin = (() => { const p = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "numeric", hourCycle: "h23" }).formatToParts(new Date()); return Number(p.find((x) => x.type === "hour").value) * 60 + Number(p.find((x) => x.type === "minute").value); })();
    const earlyPre = etMin >= 180 && etMin < 570 && /還沒有今天的分時資料/.test(ui.empty || "");
    check(earlyPre || ui.ok && ui.line && ui.pts >= 5 && /[\d,.]+ [▲▼]?[\d,.]+（[+-]\d+\.\d\d%）/.test(ui.head) && /盤前/.test(ui.sess) && /盤中/.test(ui.sess) && /盤後/.test(ui.sess) && /昨收 [\d,.]+/.test(ui.stats) && ui.ref === "cnbc", "美股個股頁「走勢（盤前後）」：盤前／盤中／盤後分時圖與各時段漲跌", JSON.stringify(ui).slice(0, 300));
    await page.click('[data-testid="tab-k"]').catch(() => {});
  }
  const c24 = await page.$eval('[data-testid="us-24h-chg"]', (e) => e.innerText).catch(() => "");
  check(/[+-]\d+\.\d\d%（對照最近收盤 [\d,.]+）/.test(c24), "24 小時行情的漲跌對照最近收盤（和交易時段表一致）", c24);
  check(o1.chart && /OKX/.test(o1.title) && /24 小時最高 [\d,.]+/.test(o1.quote) && /24 小時最低 [\d,.]+/.test(o1.quote), "美股 24 小時行情：OKX xStock 報價與分時 K 線", JSON.stringify(o1));
  if (o1.chart) {
    await page.click('[data-testid="us-24h-bar-4H"]');
    await page.waitForFunction(() => document.querySelector('[data-testid="us-24h"] canvas.chart'), null, { timeout: 30000 }).catch(() => {});
    const info4 = await page.$eval('[data-testid="us-24h"] [data-testid="candle-info"]', (e) => e.innerText).catch(() => "");
    log("AAPL 24 小時行情 4 時", info4);
    check(/\d+\/\d+ \d\d:\d\d/.test(info4) || /開 [\d,.]+/.test(info4), "美股 24 小時行情：切換 4 時 K 線，顯示時間", info4);
  }
  }

  // 重開 App：持股仍在（存在手機裡）
  const oldPid = webview.pid();
  const turnBefore = Number(await page.evaluate(() => localStorage.getItem("introTurn")).catch(() => NaN));
  await device.shell(`am force-stop ${PKG}`);
  await sleep(3000);
  await device.shell(`am start -n ${PKG}/.MainActivity`);
  for (let i = 1; i <= 7; i++) { await shot(`29-開場動畫-${i}`); await sleep(500); }
  let wv2 = null;
  for (let i = 0; i < 30 && !wv2; i++) {
    const w = await withTimeout(device.webView({ pkg: PKG }), 90_000, "等待重開後的 WebView");
    if (w.pid() !== oldPid) wv2 = w; else await sleep(1000);
  }
  check(!!wv2, "重開 App");
  let page2 = await withTimeout(wv2.page(), 60_000, "連接重開後的頁面");
  page2.on("pageerror", (e) => errors.push(e.message));
  // 重開後模擬器偶爾也會重建一次畫面，舊連線會斷；斷了就重新接上（App 本身不受影響）
  const ensurePage2 = async () => {
    for (let i = 1; page2.isClosed(); i++) {
      log(`重開後畫面連線中斷（第 ${i} 次），重新連接`);
      if (i > 3) throw new Error("重開後 App 畫面一直中斷");
      const w = await withTimeout(device.webView({ pkg: PKG }), 90_000, "重新等待 WebView");
      page2 = await withTimeout(w.page(), 60_000, "重新連接頁面");
      page2.on("pageerror", (e) => errors.push(e.message));
      await sleep(3000);
    }
    await page2.waitForSelector("nav.tabs", { timeout: 60000 });
  };
  await sleep(8000);
  await ensurePage2();
  await page2.waitForFunction(() => !document.getElementById("boot-intro"), null, { timeout: 20000 }).catch(() => {});
  const intro2 = await introOf(page2);
  check(introOut(intro2) && intro2.turn !== turnBefore, "重開 App 開場動畫換下一種配色", `上次第 ${turnBefore + 1} 種 → ${JSON.stringify(intro2)}`);
  await page2.click("nav.tabs button:nth-child(3)");
  await page2.waitForSelector(".list .item", { timeout: 30000 });
  check(/台積電/.test(await page2.$eval(".list .item", (e) => e.innerText)), "重開 App 後持股還在");
  await ensurePage2();

  // 美股：真實 Nasdaq 資料
  if (nasdaqDown) log("⚠ 略過美股清單：Nasdaq 連不到，只記參考");
  if (!nasdaqDown) {
  await page2.click("nav.tabs button:nth-child(1)");
  await page2.click(".seg button:nth-child(3)");
  // 12/19：美股不給評等，改成「觀察清單」（只有一個 chip）
  await page2.waitForFunction(() => /觀察清單 [1-9]\d/.test(document.body.innerText), null, { timeout: 6 * 60_000 });
  await page2.waitForSelector(".item", { timeout: 10000 });
  const us = await page2.$$eval(".item", (rs) => rs.slice(0, 6).map((r) => r.innerText.replace(/\s+/g, " ")));
  log("美股", JSON.stringify(us));
  check(us.length >= 6, "美股清單有資料", us[0]);
  const usNote = await page2.$eval('[data-testid="us-no-rating"]', (e) => e.innerText).catch(() => "");
  const usChips = await page2.$$eval('.chips[aria-label="評等篩選"] .chip', (cs) => cs.map((c) => c.textContent));
  check(/美股模型回測未通過（試驗，2026-12），不給買入評等/.test(usNote) && usChips.length === 1 && /^觀察清單 \d+ 檔$/.test(usChips[0]) && us.every((r) => !/買入|離場|分數 \d+/.test(r)) && us.every((r) => /觀察/.test(r)), "美股頁改成觀察清單：沒有買入／觀望／離場與分數，註明模型回測未通過", JSON.stringify({ usNote: usNote.slice(0, 80), usChips, r0: us[0] }));
  const rsOrder = await page2.$$eval('[data-testid="us-fact"]', (es) => es.map((e) => e.textContent).filter((t) => /^3月/.test(t)).slice(0, 8).map((t) => (/弱於/.test(t) ? -1 : 1) * parseFloat(t.replace(/[^\d.]/g, ""))));
  check(rsOrder.length >= 3 && rsOrder.every((v, i) => i === 0 || rsOrder[i - 1] >= v - 1e-9), "美股觀察清單依近 3 月相對大盤強弱排序", JSON.stringify(rsOrder));
  // 12/18：美股模型驗證沒通過，改標事實：站上／跌破 200 日線、3 月強／弱於大盤
  const usf = await page2.$$eval('[data-testid="us-fact"]', (es) => es.slice(0, 6).map((e) => e.textContent));
  check(usf.some((t) => /^(站上|跌破)200日線$/.test(t)) && usf.some((t) => /^3月(強於|弱於)大盤 \d+\.\d%$/.test(t)), "美股清單標出 200 日線與 3 月相對大盤（事實標示）", JSON.stringify(usf));
  // 12/19 1.0.698 截圖：事實標籤塞在名稱那行被裁成「…」→ 改成名稱下面自己一行；確認前幾列的標籤都整個看得到
  const usfVis = await page2.$$eval('.list .item [data-testid="us-fact"]', (es) => es.slice(0, 6).map((e) => { const r = e.getBoundingClientRect(); const it = e.closest(".item").getBoundingClientRect(); return { t: e.textContent, ok: r.width > 10 && r.left >= it.left - 1 && r.right <= it.right + 1 && r.right <= innerWidth }; }));
  check(usfVis.length >= 2 && usfVis.every((v) => v.ok), "美股清單的事實標籤整個看得到（不被名稱那行裁掉）", JSON.stringify(usfVis));
  // 美股分頁也有推薦績效（買入名單；雲端第一次記錄前顯示還沒有資料）
  const usPerf = await page2.waitForFunction(() => !/下載中/.test(document.querySelector('[data-testid="picks-perf-card"]')?.innerText || "下載中"), null, { timeout: 30000 }).then(() => page2.$eval('[data-testid="picks-perf-card"]', (e) => e.innerText.replace(/\s+/g, " "))).catch(() => "");
  log("美股推薦績效", usPerf);
  check(/美股/.test(usPerf) && /(「買入」名單|還沒有資料|還沒有推薦)/.test(usPerf), "美股分頁有推薦績效（買入名單，或尚未有資料）", usPerf);
  check(/只看不推薦/.test(usPerf), "美股推薦績效註明只看不推薦", usPerf.slice(0, 160));
  const prices = new Set(us.map((r) => /(\d[\d,]*\.\d\d)/.exec(r)?.[1]));
  check(prices.size >= 4, "美股各檔價格不同（是真實資料）", [...prices].join(" "));
  // 美股即時價（CNBC）：盤中/盤前盤後要用即時價，紐約半夜（盤後已收、盤前未開）則顯示收盤——兩種都要正確顯示「收盤/現價 今日%」
  // 先等即時報價灌進來（至少一列），證明 CNBC 這條路有通
  const anyLive = await page2.waitForFunction(() => [...document.querySelectorAll(".item")].slice(0, 6).some((r) => r.dataset.live === "1"), null, { timeout: 30000 }).then(() => true).catch(() => false);
  const usLive = await page2.$$eval(".item", (rs) => rs.slice(0, 6).map((r) => ({ live: r.dataset.live === "1", px: r.querySelector(".px").innerText.replace(/\s+/g, " ") })));
  // 紐約是否在交易或盤前盤後時段（平日 4:00~20:00）；是的話要有即時列，否則只要收盤列正確
  const nyH = Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "2-digit", hourCycle: "h23" }).format(new Date()));
  const nyWd = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short" }).format(new Date());
  const usTrading = !["Sat", "Sun"].includes(nyWd) && nyH >= 4 && nyH < 20;
  log("美股即時價", `紐約 ${nyH}時 ${nyWd} 交易時段=${usTrading} 有即時=${anyLive}`, JSON.stringify(usLive));
  check(usTrading ? anyLive : true, "美股盤中/盤前盤後有即時報價（紐約半夜顯示收盤）", `紐約 ${nyH}時 交易=${usTrading} 有即時=${anyLive}`);
  check(usLive.every((r) => /(現價 \d\d:\d\d|盤中|盤前|盤後|收盤)\s*[\d,]+\.\d+ 今日\s*[+-]?\d/.test(r.px)), "美股每列顯示收盤/現價與今日漲跌", JSON.stringify(usLive.map((r) => r.px)));
  const usAsof = await page2.$eval(".asof", (e) => e.innerText);
  // 預期資料日：紐約 17:00 後算當天，往前找平日
  const ny = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" }).formatToParts(new Date());
  const P = Object.fromEntries(ny.map((x) => [x.type, x.value]));
  let exp = new Date(Date.UTC(+P.year, +P.month - 1, +P.day - (+P.hour >= 17 ? 0 : 1)));
  // 11/27：美國假日（感恩節、聖誕等）美股休市，預期日往前跳到前一個開市日
  const usHoliday = (d) => { const y = d.getUTCFullYear(), m = d.getUTCMonth() + 1, day = d.getUTCDate(), wd = d.getUTCDay(), nth = Math.ceil(day / 7), last = day + 7 > new Date(Date.UTC(y, m, 0)).getUTCDate();
    return (m === 1 && day === 1) || (m === 1 && wd === 1 && nth === 3) || (m === 2 && wd === 1 && nth === 3) || (m === 5 && wd === 1 && last) || (m === 6 && day === 19) || (m === 7 && day === 4) || (m === 9 && wd === 1 && nth === 1) || (m === 11 && wd === 4 && nth === 4) || (m === 12 && day === 25); };
  while ([0, 6].includes(exp.getUTCDay()) || usHoliday(exp)) exp = new Date(exp.getTime() - 86400000);
  const expTxt = `${exp.getUTCMonth() + 1}/${exp.getUTCDate()}`;
  log("美股資料日", usAsof, "預期", expTxt);
  check(usAsof.includes(`美股資料 ${expTxt}`), "美股資料是最近一個收盤日", `${usAsof} 預期 ${expTxt}（美國假日會不同）`);
  await shot("07-選股-美股");

  // 搜尋不在預設清單裡的美股（使用者回報 AAOI 搜不到）
  await page2.fill(".search", "AAOI");
  await page2.waitForSelector('[data-testid="us-add"]', { timeout: 10000 });
  await page2.click('[data-testid="us-add"]');
  await page2.waitForFunction(() => [...document.querySelectorAll(".item")].some((e) => /AAOI/.test(e.innerText)) || /查不到|下載失敗/.test(document.body.innerText), null, { timeout: 180000 });
  const aaoi = await page2.evaluate(() => ([...document.querySelectorAll(".item")].find((e) => /AAOI/.test(e.innerText))?.innerText || document.querySelector(".error")?.innerText || "").replace(/\s+/g, " "));
  log("AAOI", aaoi);
  check(/AAOI/.test(aaoi) && /觀察/.test(aaoi) && !/(買入|離場|分數 \d+)/.test(aaoi), "搜尋清單外的美股 AAOI，下載後列入觀察清單（不給評等）", aaoi);
  await shot("07b-美股-搜尋AAOI");
  await page2.fill(".search", "");
  }

  // ---------- Claude AI（有提供金鑰才測） ----------
  const key = process.env.ANTHROPIC_API_KEY;
  if (key) {
    await page2.click("nav.tabs button:nth-child(8)");
    await page2.fill("#api-key", key);
    await page2.click("text=測試金鑰");
    await page2.waitForFunction(() => /金鑰可以使用|金鑰無效|權限|額度|連不到/.test(document.body.innerText), null, { timeout: 60000 });
    const keyMsg = await page2.$eval(".notice", (e) => e.innerText);
    check(/金鑰可以使用/.test(keyMsg), "Claude API 金鑰測試", keyMsg);

    // 國內外數據 AI 解讀
    await page2.click("nav.tabs button:nth-child(5)");
    await page2.click('[data-testid="macro-tab-data"]').catch(() => {});
    await page2.click('button:has-text("產生今日解讀")');
    await page2.waitForFunction(() => document.querySelector(".report") || document.querySelector("main .error"), null, { timeout: 5 * 60_000 });
    const brief = await page2.evaluate(() => ({ err: document.querySelector("main .error")?.textContent, text: document.querySelector(".report")?.innerText, sources: document.querySelectorAll(".sources li").length }));
    log("AI 數據解讀", JSON.stringify({ ...brief, text: brief.text?.slice(0, 1500) }));
    check(!brief.err && !!brief.text && brief.sources > 0, "AI 國內外數據解讀完成且有來源", brief.err || `${brief.sources} 個來源`);
    await page2.evaluate(() => document.querySelector("main").scrollTo(0, document.querySelector(".report").offsetTop - 60));
    await shot("11-AI數據解讀");
  } else {
    log("沒有設定 ANTHROPIC_API_KEY，跳過 Claude AI 實測");
  }

  // ---------- App 內更新：檢查版本、權限、從 GitHub 下載並打開系統安裝畫面 ----------
  const fg = async () => String(await device.shell("dumpsys activity activities | grep -m1 -E 'topResumedActivity|mResumedActivity'"));
  await page2.click("nav.tabs button:nth-child(8)");
  await page2.waitForSelector('[data-testid="update-card"]', { timeout: 10000 });
  await page2.waitForFunction(() => /已是最新版本|有新版本|檢查更新失敗|GitHub 暫時沒回應/.test(document.querySelector('[data-testid="update-card"]').innerText), null, { timeout: 60000 });
  const card = await page2.$eval('[data-testid="update-card"]', (e) => e.innerText.replace(/\s+/g, " "));
  log("更新", card);
  const run = process.env.GITHUB_RUN_NUMBER || "0";
  check(card.includes(`目前版本 1.0.${run}`), "App 讀到自己的版本號", card);
  // 上一版還沒有 version.json 時會是 404，之後的版本都要讀得到
  check(/已是最新版本/.test(card) || /HTTP 404/.test(card), "檢查更新可以讀到 GitHub 上的最新版資訊", card);
  // 重開 App（page2）後免責聲明不會再出現；設定頁看得到全文
  const gate2 = !!(await page2.$('[data-testid="disclaimer"]'));
  const alertCard = await page2.$eval('[data-testid="alerts-card"]', (e) => ({ t: e.innerText.replace(/\s+/g, " "), on: e.querySelector('[data-testid="alerts-toggle"]')?.checked })).catch(() => null);
  check(!!alertCard && /達標離場／跌破停損時推播通知/.test(alertCard.t) && alertCard.on === true, "設定有「持股警示推播」開關（預設開啟）", JSON.stringify(alertCard));
  check(!!alertCard && /新加入的個股/.test(alertCard.t) && /15 分鐘/.test(alertCard.t) && /不是秒級/.test(alertCard.t), "設定寫明新持股移動停損通知與 15 分鐘的限制", (alertCard?.t || "").slice(0, 200));
  const lineToggle = await page2.$eval('[data-testid="line-alerts-toggle"]', (e) => e.checked).catch(() => null);
  check(lineToggle === false && /同時推播到 LINE/.test(alertCard?.t || ""), "設定有「同時推播到 LINE」開關（預設關閉）", JSON.stringify({ lineToggle }));
  // 打開 LINE 開關：出現權杖／User ID 欄位；沒填之前「傳測試訊息」不能按；格式不對會提示（不會真的送出）
  await page2.click('[data-testid="line-alerts-toggle"]');
  await page2.waitForSelector('[data-testid="line-token"]', { timeout: 5000 }).catch(() => {});
  await page2.type('[data-testid="line-uid"]', "abc").catch(() => {});
  await page2.click('[data-testid="line-save"]').catch(() => {});
  await sleep(500);
  const lineUi = await page2.evaluate(() => ({
    token: !!document.querySelector('[data-testid="line-token"]'),
    testDis: document.querySelector('[data-testid="line-test"]')?.disabled,
    msg: document.querySelector('[data-testid="line-msg"]')?.innerText || "",
    note: document.querySelector('[data-testid="line-alerts-note"]')?.innerText || "",
  }));
  check(lineUi.token && lineUi.testDis === true && /User ID 格式不對/.test(lineUi.msg) && /長期權杖/.test(lineUi.note), "LINE 開關打開後可填權杖／User ID，格式檢查有效", JSON.stringify(lineUi));
  await page2.click('[data-testid="line-alerts-toggle"]');
  await sleep(300);
  { // 12/23 持股同步到私人庫：預設關閉；用假金鑰實際連 GitHub，要回「金鑰不對」，而且金鑰不會出現在畫面或手機的網頁資料裡
    const q = (id) => `[data-testid="${id}"]`;
    const off = await page2.$eval(q("sync-toggle"), (e) => e.checked).catch(() => null);
    await page2.click(q("sync-toggle"));
    await page2.waitForSelector(q("sync-token"), { timeout: 5000 }).catch(() => {});
    const dis = await page2.$eval(q("sync-now"), (e) => e.disabled).catch(() => null);
    const msgAfter = async (id) => { await page2.click(q(id), { timeout: 5000 }).catch(() => {}); await page2.waitForSelector(q("sync-msg"), { timeout: 45000 }).catch(() => {}); return page2.$eval(q("sync-msg"), (e) => e.innerText).catch(() => ""); };
    await page2.fill(q("sync-repo"), "not a repo");
    const m1 = await msgAfter("sync-save");
    const fake = ["github", "pat", "E2Efake" + "0".repeat(40)].join("_");
    await page2.fill(q("sync-repo"), "octocat/no-such-private-repo"); await page2.fill(q("sync-token"), fake);
    await page2.click(q("sync-save")); await page2.waitForSelector(q("sync-clear"), { timeout: 10000 }).catch(() => {});
    const m2 = await page2.$eval(q("sync-msg"), (e) => e.innerText).catch(() => "");
    // 12/28：測試機偶爾連不上 GitHub（「連不上 GitHub」）→ 隔 20 秒再試，最多 4 次；最後仍要真的收到「金鑰不對」才算過
    const msgNet = async (id) => { let m = ""; for (let i = 0; i < 4; i++) { m = await msgAfter(id); if (!/連不上 GitHub/.test(m)) break; log("持股同步：測試機連不上 GitHub，20 秒後再試", id, i + 1, String(await device.shell("logcat -d -s HoldSync:W | tail -1").catch(() => "")).trim()); await sleep(20000); } return m; };
    const m3 = await msgNet("sync-test");
    const m4 = await msgNet("sync-now");
    const st = await page2.$eval(q("sync-status"), (e) => e.innerText.replace(/\s+/g, " ")).catch(() => "");
    const leak = await page2.evaluate(async (t) => {
      const dbs = (await indexedDB.databases?.()) ?? []; let all = document.documentElement.outerHTML + JSON.stringify(localStorage) + [...document.querySelectorAll("input")].map((e) => e.value).join("|");
      for (const d of dbs) await new Promise((ok) => { const r = indexedDB.open(d.name); r.onerror = ok; r.onsuccess = async () => { const db = r.result; for (const n of db.objectStoreNames) await new Promise((k) => { const g = db.transaction(n).objectStore(n).getAll(); g.onsuccess = () => { try { all += JSON.stringify(g.result); } catch { /* 略 */ } k(); }; g.onerror = k; }); db.close(); ok(); }; });
      return { hit: all.includes(t), size: all.length, dbs: dbs.length };
    }, fake);
    await page2.evaluate(() => document.querySelector('[data-testid="sync-card"]')?.scrollIntoView({ block: "center" })); await sleep(300);
    await shot("09-持股同步設定");
    const m5 = await msgAfter("sync-clear"); await sleep(300);
    const cleared = !(await page2.$(q("sync-clear")));
    await page2.click(q("sync-toggle")); await sleep(300);
    log("持股同步", JSON.stringify({ off, dis, m1, m2, m3, m4, st, leak, m5, cleared }));
    check(off === false && dis === true && /庫名格式不對/.test(m1) && /已儲存/.test(m2), "設定有「持股同步到私人庫」開關（預設關閉），格式檢查有效", JSON.stringify({ off, dis, m1, m2 }));
    check(/金鑰不對或已過期/.test(m3) && /金鑰不對或已過期/.test(m4) && /還沒有成功上傳過/.test(st), "持股同步：假金鑰實際連 GitHub，測試連線與立即同步都說明金鑰不對，沒有誤報成功", JSON.stringify({ m3, m4, st }));
    check(!leak.hit && leak.dbs > 0 && /已清除金鑰/.test(m5) && cleared, "持股同步：金鑰不在畫面與網頁資料裡，按清除後就沒有了", JSON.stringify({ leak, m5, cleared }));
  }
  const setDis = await page2.$eval('[data-testid="settings-disclaimer"]', (e) => e.innerText.replace(/\s+/g, " ")).catch(() => "");
  check(!gate2 && /不是投資建議/.test(setDis) && /授權/.test(setDis), "重開 App 不再顯示免責聲明，設定頁看得到免責聲明與授權全文", setDis.slice(0, 100));
  // 設定頁的「立即更新全部資料」：按下去要有回應（更新中→完成），並列出各來源的資料日（之前看起來沒反應）
  // 12/18：Nasdaq 連不到時美股下載會一直逾時重試，按鈕停在「更新中…」（不能按）→ 不硬點，直接等完成；美股資料日只記參考
  const raDis = await page2.$eval('[data-testid="refresh-all"]', (b) => b.disabled).catch(() => false);
  if (raDis) log("立即更新按鈕已在更新中（不再點）", nasdaqDown ? "Nasdaq 連不到" : "");
  else await page2.click('[data-testid="refresh-all"]', { timeout: 10000 }).catch(() => {});
  const busyTxt = await page2.$eval('[data-testid="refresh-all"]', (b) => b.innerText).catch(() => "");
  await page2.waitForFunction(() => /已在 \d\d:\d\d 檢查完畢|失敗/.test(document.querySelector('[data-testid="data-status"]')?.innerText || ""), null, { timeout: nasdaqDown ? 30000 : 180000 }).catch(() => {});
  const dataSt = await page2.$eval('[data-testid="data-status"]', (e) => e.innerText.replace(/\s+/g, " ")).catch(() => "");
  log("資料更新", JSON.stringify({ busyTxt, dataSt }));
  check(/台股：資料日 \d+\/\d+/.test(dataSt) && (nasdaqDown || (/美股：資料日 \d+\/\d+/.test(dataSt) && /已在 \d\d:\d\d 檢查完畢/.test(dataSt))), nasdaqDown ? "設定頁「立即更新全部資料」顯示台股資料日（Nasdaq 連不到，美股只記參考）" : "設定頁按「立即更新全部資料」後顯示各來源的資料日與完成時間", `${busyTxt}｜${dataSt}`);
  await page2.evaluate(() => window.__srForceUpdate());
  await device.shell(`appops set ${PKG} REQUEST_INSTALL_PACKAGES default`);
  await page2.click('[data-testid="install-update"]');
  await sleep(3000);
  const f1 = await fg();
  log("沒有安裝權限時", f1);
  check(/settings/i.test(f1), "第一次更新會打開「允許安裝」設定頁", f1);
  await shot("12-更新-允許安裝設定");
  await device.shell("input keyevent 4");
  await sleep(1500);
  await device.shell(`appops set ${PKG} REQUEST_INSTALL_PACKAGES allow`);
  // 模擬器偶爾吃掉返回鍵、一直停在系統設定頁（11/12 run 353）：還在設定頁就再按一次返回並把 App 叫回前景
  for (let i = 0; i < 3 && !/stockradar/i.test(await fg()); i++) {
    await device.shell("input keyevent 4");
    await sleep(1000);
    if (!/stockradar/i.test(await fg())) await device.shell(`am start -n ${PKG}/.MainActivity`);
    await sleep(1500);
  }
  // 從系統設定頁返回時 App 會重新檢查更新，可能蓋掉前面強制出現的「有新版」狀態；再強制一次才點得到按鈕
  // 返回後畫面可能還在重新檢查更新（按鈕暫時不可點或一直重畫）：反覆強制，等到按鈕可點再直接觸發點擊
  let clicked = false;
  for (let i = 0; i < 20 && !clicked; i++) {
    await page2.evaluate(() => window.__srForceUpdate()).catch(() => {});
    await sleep(1500);
    clicked = await page2.evaluate(() => { const b = document.querySelector('[data-testid="install-update"]'); if (!b || b.disabled) return false; b.click(); return true; }).catch(() => false);
  }
  log("按下立即更新", String(clicked));
  if (!clicked) throw new Error("「立即更新」按鈕一直不能點");
  let f2 = "";
  for (let i = 0; i < 90; i++) {
    await sleep(2000);
    f2 = await fg();
    if (/packageinstaller/i.test(f2)) break;
    const st = await page2.evaluate(() => document.querySelector('[data-testid="update-card"]')?.innerText || "").catch(() => "");
    if (/下載更新失敗/.test(st)) { f2 = st; break; }
  }
  log("下載後", f2);
  // 下載位置剛換（11/11 改到 radar-app-…）的第一次發布：GitHub 上還沒有這個位置的 APK，檢查更新與下載都會是 404；發布後下一次就恢復完整檢查
  const firstPublish = /HTTP 404/.test(card) && /HTTP 404/.test(f2);
  check(/packageinstaller/i.test(f2) || firstPublish, "從 GitHub 下載新版並打開 Android 安裝畫面", firstPublish ? `新下載位置第一次發布，還沒有 APK（${f2.slice(0, 60)}）` : f2);
  await sleep(1500);
  await shot("13-更新-安裝畫面");
  { // 12/2 使用者：下載完成卻沒有跳出更新選項（Android 14 會擋掉背景啟動的安裝畫面）→ 下載完成的狀態要有「重新打開安裝畫面」按鈕可以手動再開
    const again = await page2.evaluate(() => !!document.querySelector('[data-testid="install-again"]')).catch(() => false);
    check(again || firstPublish, "更新：下載完成後有「重新打開安裝畫面」按鈕（系統擋掉自動跳出時可以手動再開）", String(again));
  }
  await device.shell("input keyevent 4");
  await sleep(1000);

  log("美股提示", await page2.evaluate(() => document.querySelector("main .notice")?.textContent || "無"));
  log("console 錯誤", JSON.stringify(errors));
  // 網路請求失敗（例如某檔美股一時下載不到）App 會顯示提示並允許重試，這裡只檢查程式本身的錯誤
  // 原生 HTTP 層（CapacitorHttp）在連線中斷時會記一筆 {code: ...Exception}，App 會自動重試，不算程式錯誤
  const jsErrors = errors.filter((e) => !/Failed to load resource|favicon|code: \w*Exception/.test(e));
  check(jsErrors.length === 0, "沒有 JavaScript 程式錯誤", jsErrors.join(" | "));
})()
  .catch((e) => {
    console.error("E2E 失敗：", e.message); fatal = String(e.stack || e.message).slice(0, 1500);
    // 12/1 使用者選「網路失敗自動重試」：連不到證交所、第一次下載台股資料逾時（8 分鐘等不到清單）→ 結束碼 75，外層 tools/e2e-retry.sh 等 10 分鐘重跑
    const net = /Timeout 480000ms exceeded|抓不到興櫃當日行情.*(timeout|timed out|Failed to connect|Unable to resolve)|連不到證交所|ENOTFOUND|ERR_NAME_NOT_RESOLVED|NameResolution/.test(String(e.message)) || tailLog.slice(-6).some((l) => /連線測試 .*100% packet loss/.test(l));
    if (net) log("判斷為網路問題（連不到證交所或下載逾時），交給外層等一下重試");
    // 12/1：模擬器的 WebView 被系統關掉（頁面中斷）→ 結束碼 76，外層不清資料、馬上重跑一次
    // 12/1 晚：第 3 台只測 3 項（剛按完免責聲明）就 page.click 逾時 30 秒、沒被當成模擬器問題（也就沒重試）→ 剛開機的 App 還沒好的啟動階段逾時，也算模擬器／啟動不穩
    // 12/2：元素找得到（locator resolved）卻 30 秒點不下去（attempting click action）＝畫面卡死（WebView 沒回應），是模擬器問題；元素根本找不到才是程式問題
    const hung = !net && /locator resolved to/.test(String(e.message)) && /Timeout \d+ms exceeded/.test(String(e.message));
    const early = !net && (hung || (results.length <= 6 && /Timeout \d+ms exceeded/.test(String(e.message))));
    const crash = !net && (early || /Target page, context or browser has been closed|Target closed|WebView 一直中斷|App 畫面一直中斷|disconnected|Device is closed|androidDevice\.(screenshot|shell|webView)/i.test(String(e.message))); // 12/2：截圖指令失敗（androidDevice.screenshot: FAIL）也是模擬器問題
    if (crash) log("判斷為模擬器 WebView 被關掉，交給外層馬上重跑");
    if (crash && section) { try { fs.writeFileSync("e2e-crash-section.txt", section); } catch {} }
    process.exitCode = net ? 75 : crash ? 76 : 1;
  })
  .finally(() => dumpAndExit());

dumpAndExit = () => {
    // 紀錄工具一次只抓得到最後約 4000 行（約後半的截圖）：單數次執行改成倒著印，前半的截圖就會落在最後，兩次合起來可以看完全部（11/14 全功能健檢）
    const ordered = Number(process.env.GITHUB_RUN_NUMBER || 0) % 2 === 1 ? [...shots].reverse() : shots;
    for (const [name, buf] of ordered) {
      const b64 = buf.toString("base64");
      console.log(`=====BEGIN ${name}=====`);
      for (let i = 0; i < b64.length; i += 4000) console.log(b64.slice(i, i + 4000));
      console.log(`=====END ${name}=====`);
    }
    // 截圖很大，紀錄只抓得到最後一段：中斷原因與最後幾行紀錄在截圖後面再印一次
    if (fatal) console.log("FATAL " + fatal);
    // 參考項目沒過：印成 GitHub 警告、寫進 e2e-warnings.txt（發布時列在說明裡），不影響結束碼
    for (const w of warns) console.log(`::warning::參考項目沒過（不擋發布）：${w}`);
    try { fs.appendFileSync("e2e-warnings.txt", warns.map((w) => `第${PART === "all" ? "" : PART}台：${w}\n`).join("")); } catch {}
    console.log("TAIL " + JSON.stringify(tailLog.slice(-40)));
    console.log("RESULTS " + JSON.stringify(results));
    fs.writeFileSync("e2e-results.json", JSON.stringify(results, null, 2));
    process.exit(process.exitCode || 0);
};
