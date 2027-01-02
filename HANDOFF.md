# 交接檔：金雷達（stock-app，10/27 由「掃雷專區」改名「掃金雷達」，10/28 再改「金雷達」）與周邊排程

> **待辦現況（2027-01-01，使用者要求全部清空）：目前沒有待開工的功能。** 下面各節寫的「待辦／未決」都是當時的歷史紀錄，不要再抄出來列給使用者；列待辦時只列使用者之後新提的事，並寫明是誰提的。
> 已排定、由排程自動追蹤的不算待辦，照舊進行：1/5 四因子檢討；週六週檢視裡的「買入 10% 版」累積、雙引擎金融股換手、影子評分。

> **2027-01-02：三本實單改成自動買賣的參考帳（使用者：「那三份實單就由你自動操作，我現在也是只當參考」）**。使用者真正買賣改看「持股」頁；三本不再是真錢，不向券商下單。
> - 使用者選：「我的實單」照候選股固定規則（每 5 個交易日候選前 8 檔等權，判斷日從 20261231 起算）；三本接著現有持股繼續，第一批 1/4 收盤成交。停損仍是各本原本的停損價（含移動停損 12%），只看收盤。
> - 雲端：`src/engine/autoSig.ts` → `autosig.json`（上傳 `radar-data-vug13iw701`）：近 30 個交易日每天的判斷（雙引擎目標、TURN+ 新訊號與補位、候選前 8）＋全市場收盤價。**只有公開資料，不含持股。**
> - 手機：`src/engine/autoBook.ts` `runAutoBook`（純計算）：D 收盤判斷、D+1 收盤價成交，逐日補算，幾天沒開也補得回來，重跑不會重複。`AiEtf.auto = { on, since, done }`；成交帶 `auto`＝原因。store `refreshAuto`／`setAuto`／`migrateAuto`（只做一次，kv `autoBooks1`）。畫面 `src/ui/autoCard.tsx`。
> - 自動的帳：不跑 `applyTrailing`（由 autoBook 逐日拉停損，否則補算時會偷看到未來價格）、不送停損通知、隱藏手動下單區。剛轉強固定用 TURN+。
> - 候選股一覽（`candidateList`，1.0.776）不扣任何持股，和 LINE 晨報一致；「已持有」只看 `state.holdings`（`heldBrokers`）。請 Claude 建議的 `etfAdviceInput` 仍扣掉這本帳的持股。`defensive.ts` 若有增減，要通知模型對話同步。
> - **候選股避開防禦股**：`src/engine/defensive.ts`（金融、油電燃氣、食品產業＋電信三雄、租賃、超商藥妝、保全；鋼鐵與網通設備保留）。1.0.775 起當最後備用：一般「買入」＋「觀望」還不到 6 檔時，`withDefFill` 才補評為「買入」、分數最高的最多 3 檔（回測：觀望 10 天後平均 +14.1%、防禦股 +0.7%，樣本只有一個月）；套用在 App 候選股、`candidates.json`（LINE 晨報來源）與我的實單自動規則；評等、觀察組與歷史回測不變。`defReport.ts` 每天在回測紀錄印「防禦股回測」（近一個月）。
> **2026-12-30：剛轉強實單「補到目標比例」（使用者同意，選「分 3 天補完」）**。`src/engine/turnRealAcct.ts` 的 `turnAcctOrders({ topUp })`、`topUpProgress`、`pinStops`。已持有且低於目標占比（`sizing.json` 推薦佔比，上限 13%、沒有的 9%；合計超過 100% 等比例縮，不足 100% 不放大）的列補買；差距在目標 5% 以內不列；現金不夠等比例縮小；只補不賣；不受 40 日線限制、不減半（買新股票照舊受限）。第幾天＝持有後又買進的不同日期數（手動新增也算，「修改持股」不算）；又存入資金、賣出其他持股或 14 天沒補就重新分 3 天。停損只升不降：均價變低時 `pinStops` 記住加碼前的停損，賣光清掉。沒有回測過，畫面有註明。

> **2026-12-29：持股盤中價格沒更新（使用者回報、同意修）**。雲端實測證交所 `getStockInfo.jsp`：約三分之二回 HTTP 502「安全性考量」頁，請求越多越容易被擋；成功的內容常是快取（`cachedAlive`＝放了幾毫秒，常 1～1.5 分鐘）；`z` 常空白，最後成交在 `trade.z`。改法：`parseLive` 讀 `trade.z`（背景停損通知 `AlertWorker` 也是）；報價的 `at` 扣掉快取時間；`mergeQuotes` 不讓較舊的快照蓋掉較新的；連續失敗兩輪後間隔拉長到 1～2 分鐘；`rescueQuotes` 對超過 90 秒的持股改抓走勢圖分鐘價；`QuoteBar`（staleNote.tsx）顯示時間、原因、「更新報價」。手機上的被擋比例沒有量到。

> **2026-12-29：主動ETF加碼／減碼篩選（使用者同意）**。`src/ui/activeTag.tsx` 的 `tiltSide` 是卡片標籤與選股頁篩選共用的判斷（至少 2 檔且多於反方）；按下時涵蓋全部評等、依家數排序，可和模型票數併用；搜尋時不套用。只做顯示。

> **2026-12-29：選股 → ETF「買賣超」（使用者同意）**。`src/ui/etfFlow.tsx`＋`src/lib/activeEtf.ts` 的 `activeMoves`／`sortMoves`；算法、日期採用（公布過半，`pickDays`）、點開的 `WhoSheet` 都和「ETF排行」共用，兩邊第一名必須一致（e2e 會比對）。差別：這裡會列出沒有評分的股票（用收盤價表補）。持股更新的自動檢查抽成 `etfRank.tsx` 的 `useActiveFresh`。`stock-active-etf.yml` 加了 `workflow_dispatch`，給晚間補抓用（使用者 12/29 同意；定時檔在預設分支 `stock-active-etf-evening.yml`，平日 21:43、22:37 備援）。

> **2026-12-28 晚：高勝率組合＋持有天數（使用者同意）**。(1) 選股頁台股 chip「高勝率組合」：`src/engine/highWin.ts`（格式檢查）、`src/ui/highWin.tsx`、store `refreshHighWin`，讀公開檔 `gold-radar-compute/main/app/high-win.json`（交易日約 21:30～22:00 更新）；只做顯示，不進評等／候選股／通知；提醒文字照 JSON 原文，`beatMedian` 一律寫「20 天後贏過一半股票的比例」，不可簡寫成勝率。(2) 持有天數：`src/engine/holdDays.ts`，持股多一欄 `buyDate`（YYYYMMDD，使用者填；沒填就用 `since` 寫「至少」）。**不要改 `since`**：移動停損最高價與停損通知都從它起算。`stampHoldings` 會在加碼、截圖匯入、待確認變更時帶回 `buyDate`（空字串＝清掉）；私人庫同步檔 holdings 有填才多 `buyDate`。

> **2026-12-28：0050 對照價校正（使用者同意）**。`src/engine/benchFix.ts` 的 `fixBench`：三本實單每筆成交的 `benchPrice` 一律改成成交當天的 0050 收盤（休市日用前一交易日；當天收盤未出、或該月沒下載到就不動），並重算每天的對照淨值與存提款前一刻的對照；`store.ts` 的 `fixBenchAll` 在每次收盤資料更新後執行，重跑結果不變。另外 `snapshot*Nav` 改用 `asOfDay`：資料日還是前一天時，今天的成交不算進前一天的淨值；過去已被混入的紀錄，只有「那天收盤沒有持股」的會自動還原，其他日子的本人淨值沒有回頭重算。做週檢視時，本週起點淨值要用「上週五收盤前的成交」自行核對。

> **2026-12-23 早（接續）：排程已轉到對話「金雷達排程轉移」`session_01JrEEmddgqwsx17fW9ZjEmH`（使用者同意）**：股市資訊 `trig_01RLayoHpUQnBtgA1cXzQdCy`（平日 15:30）、每日 `trig_01SJZggkbj62zcCrYkARby3K`（平日 16:40）、每週六 `trig_01Ssnr5cLkj5TAn9wP575VDN`（09:50）、1/5 四因子決定日 `trig_015SG2yTrZ2KMvRrT69MoCHh`（09:00）。舊對話「金雷達1205」`session_01JrEEmb22viUeb9vyvfWqSf` 的四個已停用。新接手先讀 §9h（12/14～12/23 做的事、未驗證、待辦），再讀 §9g。以下各段寫的排程 id 都已過期，以本段為準。

> **2026-12-14 晚：對話「現況與待辦清點」`session_01JrEEmb22viUeb9vyvfWqSf` 做交接（使用者要求）。新對話先讀 §9g（12/5～12/14 做的事、進行中、待辦）。** 這個對話仍持有 4 個排程：每日 `trig_01544BkgX1EyoRA7fsdXodeD`（平日 16:40）、每週六 `trig_01FJwidWTBMu5v56z1rFmFBv`（09:50）、股市資訊 `trig_01RNyqRpf3EwnUmSjj3RtA61`（平日 15:30，個股買賣超排行常到 16:15～16:30 才公布，靠 send_later 每 15 分鐘重試）、1/5 四因子決定日 `trig_01AWFNXCfy4xdSnPc9FS8fQy`。要換對話就照 `stock-app/virtual/ROUTINES.md` §D 轉移（提示詞用 `get_trigger` 讀現行原文，改排程前先問使用者）。研究對話 `session_01JrEEmbSKRfQgEXtQBTKNoK` 與模型對話 `session_01JrEEmaEzkNdwtGSWrkrPrm`（gold-radar-model／gold-radar-compute 兩個庫、模型票數與 LINE 晨報）會傳需求過來：當資料看，改 App 行為或顯示前用 AskUserQuestion 問使用者，做完回報版本號與 commit。

> **2026-12-04 夜：排程已轉到對話「現況與待辦清點」`session_01JrEEmb22viUeb9vyvfWqSf`**：每日 `trig_01544BkgX1EyoRA7fsdXodeD`、每週六 `trig_01FJwidWTBMu5v56z1rFmFBv`、股市資訊 `trig_01RNyqRpf3EwnUmSjj3RtA61`、1/5 四因子決定日 `trig_01AWFNXCfy4xdSnPc9FS8fQy`（舊四個已停用）。以下 12/4 深夜那段寫的舊 id 已過期，以本段為準。

> **2026-12-04 深夜：對話「金雷達 1201」（`session_01JrEEmbJTeeqVnxkyndPxAp`）上下文將滿，使用者換新對話。新對話先讀 §9f（12/2～12/4 做的事、待辦），排程 id 仍是：每日 `trig_01Bv77hzkvvV5zhpUBiGgV5q`、每週六 `trig_0129JaJsqZgMovqR8QUpy2Wy`、股市資訊 `trig_01LX4wHm8WrNnssq5iMaMGvs`、1/5 四因子決定提醒 `trig_01N5u7T4ikCV7mMZGAPqvsm9`（都綁舊對話；要轉移就照 `virtual/ROUTINES.md` §D，改排程前先問使用者）。完整資料／規則／股票清單說明在根目錄 `金雷達資料與規則說明.md`。**

> **2026-12-01 晚：對話「金雷達-1125」（`session_01JrEEmaPZT7sMSm276njmzN`）上下文將滿，使用者換新對話。新對話第一件事：照 `stock-app/virtual/ROUTINES.md` §D 轉移 3 個綁對話的排程（每日 `trig_01RJT1FieteRvuw8i22jQHQC`、每週 `trig_015gHFMUth4MzpFVHA92rzuk`、股市資訊 `trig_01B1qjmMCvx6qjBC6Qrr7Gm1`），提示詞用 `get_trigger` 讀舊排程的現行原文複製（12/1 有改過，§E 的副本可能較舊）。然後看本檔 §9e（11/26～12/1 做的事與待辦）。**

> **2026-12-01 晚（接續）：已由對話「金雷達 1201」`session_01JrEEmbJTeeqVnxkyndPxAp` 接手，排程已轉移**：每日 `trig_01Bv77hzkvvV5zhpUBiGgV5q`、每週 `trig_0129JaJsqZgMovqR8QUpy2Wy`、股市資訊 `trig_01LX4wHm8WrNnssq5iMaMGvs`（舊三個已停用）。CI 改成「一台實測過就先發布、沒過的那台之後用 rerun-failed-jobs 單獨重跑」（使用者 12/1 晚要求，publish 看 `e2e-ok-N` artifact；模擬手機連當 3 次改算這台沒過）。1.0.550 已發布（f36283a），但第 2 台在剛轉強分頁打開後連 3 次卡死（同一版 App 20:23 那次 3 秒就過，判斷是模擬器負荷），自組ETF 後半沒測到；已加「剛轉強畫面探活」記錄查原因。**12/1 深夜再改：實測拆成四台**（`E2E_PART=4` 我的實單以後；第 3 台改測雙引擎實單、週報、總評比；使用者選 A，因為「我的實單點持股開個股頁」一直讓模擬手機當掉）。雙引擎實單已重做成輕量版（1.0.557：水位條靜態、不輪詢、走勢圖與成交紀錄點開才畫、拿掉清空鈕，沿用手機 kv「dualReal」資料）。舊的說明：**12/1 晚再改（使用者要求）：實測拆成三台**（`E2E_PART=1` 前半、`2` 自組ETF 前段觀察組合、`3` 雙引擎實單以後），發布規則：沒過的台若只是模擬器當機／連不到證交所（`e2e-retry.sh` 寫 `e2e-flaky.txt` → artifact `e2e-flaky-N`）就先發布其他台測過的、註明後單獨 rerun-failed-jobs；有必過項目真的沒過（程式錯）就整版不發布。下次換對話時，新排程 id 以這段為準。


> 初版 2026-10-21，**2026-11-25 更新（11/20～11/25 新功能與回測結論見 §9d；排程仍綁「金雷達工作交接-1117」對話，新對話第一件事照 `stock-app/virtual/ROUTINES.md` §D 轉移）**；11/19 版：長期回測、雙引擎＋新規則、排程轉移（§7、§9b、§9c），供新的 Claude Code 對話接手。**排程已於 11/19 轉到「金雷達工作交接-1117」對話；若你是更新的對話，第一件事是照 `stock-app/virtual/ROUTINES.md` §D 再轉移一次。****先讀這份，再讀 `CLAUDE.md`（工作方式）與 `stock-app/virtual/DAILY.md`（虛擬 ETF 每日程序）。**
> 這份是「事實與決定」的整理，數字會變的（持股、淨值）請以檔案為準，不要照抄這裡。

## 1. 專案概況
- **金雷達**：個人用 Android 選股 App（Capacitor + Preact，繁體中文）。台股／美股／ETF 選股、族群、持股、自組 ETF、數據。
- Repo：`ltotokkimo-spec/new-1016`，本機資料夾叫 `-`。**開發分支 `claude/ui-calculator-interface-t3x9kh`**（repo 預設分支是 `claude/conversation-start-guide-ya0q8x`，每日回測的觸發 workflow 放在那邊）。
- 同一個 repo 還有計算機、小畫家（根目錄的 `calculator.py`、`paint.py`、`tests/`），與選股 App 無關。
- 已發布版本：**以 Releases `radar-app-d43m21s655` 的 version.json 為準**（11/18 最新為「購買金額」那版；下面 1.0.132 是 10/22 的舊記載，Releases `stock-radar-latest`：Releases `stock-radar-latest`：`stock-radar.apk` ＋ `version.json`；App 內按「更新」下載）。單元測試 184 項、模擬器 e2e 約 100 項檢查。
- **11/11 停用舊版 App（使用者要求，已用新載點重裝）**：雲端資料 Release 由 `stock-radar-data` 搬到 `radar-data-vug13iw701`（`stock-backtest.yml` 發布時把舊位置缺的檔案搬過來後刪除舊位置；主動式 ETF、指數歷史的累積檔先讀新位置、沒有才讀舊位置）；虛擬 ETF 狀態檔改名 `stock-app/virtual/v-2wy3g7efad1c.json`（舊版讀的 raw 網址 404）。舊版只剩手機端直接抓證交所等的選股與報價。**新版有遠端停用開關**：`stock-app/MIN_VERSION`（寫入 version.json 的 `minVersionCode`），版本號低於它的 App 打開就只顯示「此版本已停用」（記在手機上，離線也維持）。要停用某個分享出去的版本前，使用者自己要先更新到更高版本。
- **11/11 APK 下載位置改到 Releases `radar-app-d43m21s655`**（使用者要求停用昨天分享出去的舊載點；`stock-radar-latest` 由 stock-app.yml 每次發布時確認刪除，不要再建回）。App 的 `src/lib/update.ts` 讀新位置；1.0.335 以前的 App 找不到更新，使用者要從新載點重新安裝一次。repo 仍是公開，新位置在 Releases 頁看得到，只擋轉傳的舊連結。
- 使用者用 ROG Phone 6D（Android 14），沒有用 iPhone，不做 iPhone 版。

## 2. 工作方式（使用者指定，完整版在 CLAUDE.md）
- 自己查、自己修、自己驗證；完成後看過 CI 截圖才說完成。只在真的需要使用者決定時才問，要列選項並標推薦。
- 等待時先說「在等什麼、預計多久、背景執行中，不需要你操作」。
- **全部跑完的回覆第一行**要寫 `✅ 全部完成：…`／`❌ 失敗：原因`／`⏳ 還在跑：預計 N 分鐘`，並發手機推播（PushNotification）。
- 繁體中文回覆。台灣習慣：**漲紅、跌綠**。
- 使用者重視省算力（見 §7）。**現在這個對話在試用 Sonnet 5.5**，要切回 Opus 用 `/model claude-opus-5-5`。

## 3. 安全與禁忌（不可違反）
- **Anthropic API 金鑰只存在 scratchpad 的 `.key` 檔，絕不 commit、push、印出。** 新對話的 scratchpad 不同，可能沒有這個檔，要時請使用者重新提供。
- CI 只在 `workflow_dispatch` 才傳 `ANTHROPIC_API_KEY`，**不要手動觸發 dispatch**（會花使用者的錢）。要重跑失敗的測試用 REST：`gh api -X POST repos/ltotokkimo-spec/new-1016/actions/runs/<id>/rerun-failed-jobs`。
- 使用者給過一包「方舟 API」工具包（含 `config.json` 憑證）。**憑證不可放進 repo、不可傳給任何服務**；那包只讀過文件，沒接進 App。
- 其他排程使用的報表資料庫含使用者持股：**只能寫進該報表自己，不要把持股、成本、損益寫到別處**。
- 排程多半是別的對話建立的，**改之前要使用者點頭**（10/21 已改過三個，見 §7）。

## 4. 環境與已知坑
- 雲端環境**連不到證交所**，資料相關驗證一律靠 GitHub Actions（模擬器＋真實網路）。
- 每次重啟後 remote 網址會被改掉：**推送前先** `git remote set-url origin https://github.com/ltotokkimo-spec/new-1016`。
- 推送會**取消**同分支還在跑的 CI → **一次改完再推**，不要多個小提交連續推。
- 打包測試前有「證交所連線檢查」（最多等 4 分鐘）；證交所常暫時擋美國主機，失敗先看是不是這個，再用 REST 重跑一次。
- 讀 CI 紀錄：`mcp__github__get_job_logs` 輸出極大，會存成檔案；用 Python 找 `RESULTS [...]`、`E2E 失敗`、`=====BEGIN 名稱=====` 的 base64 截圖（先去掉時間戳與非 base64 字元再解碼）。`gh` 的 GraphQL 與寫入 Releases 會被擋，REST 讀取與 rerun 可用。
- 推到 `stock-app/**`（除了 `probe/`、`virtual/`）會觸發 12 分鐘完整測試；推根目錄檔案會觸發 Windows 打包，純文件變更請在提交訊息加 `[skip ci]`。
- 本機 Vite：重啟用 `setsid nohup npx vite --port 5173`，**不要 `pkill`（會殺掉 shell）**。
- e2e 的美股檢查會依「紐約現在幾點」判斷預期（半夜顯示收盤是正確的），別改成固定預期。

## 5. 程式地圖（`stock-app/`）
| 檔案 | 作用 |
|---|---|
| `src/store.ts` | 全域狀態、`autoRefresh`、`refreshTw/Us/Live/UsLive/TwIndex`、自組 ETF 與虛擬 ETF |
| `src/engine/score.ts` | 評分與買入／觀望／離場規則 |
| `src/engine/turning.ts` | 「剛轉強」：MA20/MA60/MACD/RSI/布林；由每日回測算好、App 下載 |
| `src/engine/backtest.ts` | 回測（含剛轉強過去表現）；`tools/backtest.ts` 在 CI 跑 |
| `src/engine/aiEtf.ts`、`virtualEtf.ts` | 自組 ETF 與 Claude 虛擬操作的計算 |
| `src/data/twLive.ts`、`twIndexLive.ts`、`usLive.ts` | 台股即時價／指數盤中（證交所 MIS）、美股即時價（CNBC，含盤前盤後） |
| `src/data/twLoader.ts`、`usLoader.ts` | 台股全市場、美股日 K 載入與快取 |
| `src/lib/dates.ts` | 日期與重抓規則（台北時間；美股用紐約時間判斷資料日） |
| `src/ui/screens.tsx`、`aiEtf.tsx` | 畫面 |
| `tools/e2e-android.cjs` | 模擬器真實網路測試與截圖（約 54 項檢查）；`tools/probe/*.mjs` 在 CI 探測資料來源 |
| `.github/workflows/stock-app.yml` | 打包 APK → e2e → 發布 |
| `virtual/v-2wy3g7efad1c.json`、`virtual/DAILY.md`、`tools/virtual-etf.ts` | 虛擬 ETF 狀態、每日程序、指令工具 |

## 6. 資料來源與關鍵事實
- **台股**：證交所／櫃買每日行情與三大法人；盤中用 `mis.twse.com.tw`（`tse_t00.tw` 加權、`tse_TW50.tw`、`tse_t24.tw` 半導體、`tse_t17.tw` 金融保險、`tse_t13.tw` 電子、`otc_o00.tw` 櫃買）。**MIS 指數的 `m` = 累計成交量（張）、`r` = 成交筆數**（已用官方每日量值對準）。盤中**成交金額與漲跌家數沒有免費來源**（`getStatis` 等端點都 404）。
- **美股**：Nasdaq 日 K ＋ CNBC 即時報價。Nasdaq 收盤後常晚更新，所以收盤後用 CNBC 正式收盤補當天、每 30 分鐘重試；**紐約半夜 CNBC 的 `last_time` 只剩日期、`previous_day_closing` 會等於收盤，今日漲跌要用 `change` 算昨收**。盤後漲跌自己對照收盤算（不用 CNBC 的 `change_pct`）。
- **自動重抓**：台股——沒資料、不是今天、超過 3 小時，或 16:30 後但資料是 16:30 前抓的；美股——紐約 17:00 後尚未抓到當天收盤，或資料日落後最近交易日且超過 30 分鐘。
- **剛轉強**條件：收盤在 20 日線上方 5% 內、不低於 60 日線的 98%、MACD 柱 5 天內由負轉正、RSI<70、不在布林上軌之上、外資＋投信 5 日買超、成交額 ≥ 5 千萬。**過去半年回測：之後 20 天平均只有 +0.1%、上漲機率 48%**，比 App 原本的「買入」（+3.7%）差。App 內有如實顯示。
- 其他 MCP：「台股官方」（工具前綴 `mcp__1710cc71-…__`，有即時報價、技術指標、法人、財報；上櫃歷史用 `get_otc_stock_history`，上市單日用 `get_stock_daily_trading`）。

## 7. 排程與算力（2026-11-19 重盤點；完整表與提示詞原文在 `stock-app/virtual/ROUTINES.md`）
- **綁在對話上的排程有三個，換對話必須轉移**（第三個是 11/25 新增的「股市資訊」`trig_01B1qjmMCvx6qjBC6Qrr7Gm1`，週一～五 15:30 起，三大法人與買賣超，走 LINE＋手機通知，定義在 ROUTINES.md §E-4）：每日 16:40（`trig_01RJT1FieteRvuw8i22jQHQC`，虛擬ETF＋雙引擎＋新聞否決）、每週六 09:50（`trig_015gHFMUth4MzpFVHA92rzuk`，週檢視）。**11/19 已從舊對話 `session_01JrEEmdeMmbdXWNmHqz45Ep` 轉到本對話 `session_01JrEEmaPZT7sMSm276njmzN`，舊的兩個（`trig_01N2FNVWPGY5BLFzHRPR6rkv`、`trig_011Nd3V6ANET3xfxvEhqtyR2`）已停用。**下次換對話照 ROUTINES.md §D 再轉一次。
- **貝爾威勒追蹤已停止（使用者 12/23），不要重建**（原 `trig_01MHAM59HPmLsnWaH6vs6zaX` 已不存在）。
- 不需轉移：GitHub 定時 `stock-backtest-daily.yml`（預設分支，週一～五 16:40／17:10／17:40／18:40，有「今天已成功就跳過」）。
- 已停用且不要重啟：`trig_01P8toMCwxC8oqAhFiSS27tp`、`trig_015iTBWsQ3HRo3CfsdP7Djom`、`trig_01GKTYGpLeqWRS2Nrv75CoTv`。
- 10/20 曾因 `USAGE_LIMIT_REACHED` 所有排程失敗（備援與主排程共用額度）；10/21 已精簡排程（補漏不寫 mcp_avail、15:00 拿掉興櫃、貝爾威勒改每週）。
- 6990 華鉬已從追蹤清單與興櫃營收移除。

## 8. 虛擬 ETF（Claude 用虛擬 10 萬操作）
- 狀態檔 `stock-app/virtual/v-2wy3g7efad1c.json`；App 讀 `https://raw.githubusercontent.com/ltotokkimo-spec/new-1016/claude/ui-calculator-interface-t3x9kh/stock-app/virtual/v-2wy3g7efad1c.json`。程序在 `DAILY.md`，指令 `node --experimental-strip-types tools/virtual-etf.ts <init|fill|close|order|note|show> virtual/v-2wy3g7efad1c.json …`（在 `stock-app/` 執行）。
- **模型（10/23 使用者指定：Claude 虛擬每日選股固定用 Opus 5.5）**：每日排程沒有自己的模型設定（`model` 為空），綁定對話時會沿用「那個對話目前的模型」；`update_trigger` 的 model 對綁定既有對話的排程無效。所以要在該對話（`session_01ApWNmMJa7iJ1ivpuuMR7hZ`）輸入 `/model claude-opus-5-5`，之後不要再切走；對話內若又切成 Sonnet，排程隔天就會跟著用 Sonnet。
- 排程（10/22 起）`trig_01P8toMCwxC8oqAhFiSS27tp`：平日 16:40（台北；10/27 使用者要求從 17:40 提早，和規則組合一致），**綁定 `session_01ApWNmMJa7iJ1ivpuuMR7hZ`（這個有 repo 與台股官方 MCP 的對話）**。舊排程 `trig_01GKTYGpLeqWRS2Nrv75CoTv` 綁的對話已失效：10/21 17:40 在沒有 repo、沒有 MCP 的空對話裡執行，**當天沒有更新**（狀態停在 10/20），已於 10/22 使用者同意後停用。10/21、10/22 已用證交所真實價格補跑（note 標【補跑】）。CLI 參數順序是 `指令 <state> <日期> <quotes>`。若這個對話不再可用，要重建排程並先測新對話查得到台股行情。
- 10/20 收盤：淨值 97,733（−2.27%），0050 −0.50%。持有大成鋼、元大金、長榮、儒鴻、潤泰新、中鋼；10/21 開盤的委託是賣元大金 110 股、買宏碁 250 股（限價 32.85、停損 30.9）。
- **10/21 起資金加碼到 50 萬**（`topup` 指令，加入的錢當作之前閒置的現金；App 另外列加碼前報酬），配置改成**核心＋衛星**（核心約 45%：台積電、鴻海、台達電，分批進場；使用者不要 0050）。細節在 `DAILY.md`。
- **資金水位**（10/21 使用者指定）：平常 7 成股票、3 成現金；加權指數距 20 日高點跌 5% 起最多 8 成、10% 起最多 9 成。每日排程用 `cash` 指令記錄判斷，App「資金水位」卡片顯示。
- **每週六 09:50 週檢視**：排程 `trig_015iTBWsQ3HRo3CfsdP7Djom`，綁定對話 `session_01ApWNmMJa7iJ1ivpuuMR7hZ`（新對話排程拿不到台股官方連接器與 repo，所以綁舊對話）；結果寫在 `stock-app/virtual/WEEKLY.md`，只在有數據時調整 `DAILY.md` 規則，大方向改變等使用者決定。
- 規則：買進前要「離 20 日線 5% 內、MACD 或 KD 剛翻多、RSI<70、法人買超」，持股高檔回落（跌破 5 日線＋KD 高檔死叉）就換股；觀察名單：潤泰新、中鋼、友達。目的之一是**比較「剛轉強不追高」和「動能追強勢」哪個好**。

## 8b. 評分研究與影子追蹤（2026-10-22 起，**不要改凍結的設定**）
- **回測拉長到約 2 年**（`stock-backtest.yml`、`tools/backtest.ts`：520 個平日，有下載時間預算 80 分鐘，連線重置時等 10→60 秒重試最多 6 次，單日失敗先用已下載的連續天數、進度存快取下次接著）。每天 16:40 自動跑（**10/28 16:40 的定時工作被 GitHub 漏掉**，預設分支的 `stock-backtest-daily.yml` 改成 16:40／17:10／17:40／18:40 四個 cron，每次先查「今天 16:30 之後有沒有成功的回測」，有就跳過，所以正常只跑一次；手動 dispatch 可勾 `force` 強制跑。已實測跳過邏輯）（10/27 使用者要求從 18:40 提早；當天三大法人若還沒公布，隔天重算會補正，因為空結果不快取）；推送改到 `src/engine/**`、`src/data/**`、`tools/backtest.ts` 也會觸發，約 10 分鐘（有快取）。
- 回測順便輸出兩個研究檔到 Releases `radar-data-vug13iw701`：`factors.json`（`src/engine/factors.ts`，各因子對之後 5／20 日報酬的 IC、五等分、大盤漲跌與前後半）與 `scorecompare.json`（`src/engine/scoreCompare.ts`，5 組評分權重對照＋影子追蹤）。**只是研究，不影響 App 的評分**（`score.ts` 的 `DEFAULT_WEIGHTS` 沒動；`scoreStocks` 多了可選的權重參數）。
- **2 年因子分析結論（4/14 的 9 個月結論「近 3 月漲幅反向」拉長後消失，是單一行情的巧合）**：穩定的只有「成交金額大」（20 日 IC +0.068，t 3.0）、「外資連買／外資買超佔比」微弱正向、「投信買超」穩定反向；動能、族群沒預測力；現有總分 IC≈0，大盤下跌日失效。**這 1.7 年偏多、含大型股領漲，流動性其實是大型股效應，行情轉向可能反轉。**
- 新舊評分對照（20 日，後半期）：現有 IC +0.002；A 去投信 +0.006（不如現有）；B 去投信＋流動性 15 +0.024；**C 動能20 籌碼40（外資佔比70＋連買30、無投信）族群15 流動性25 +0.043**；D 只看外資＋流動性 +0.059（但買入檔數 43→62）。依事先標準（後半期 IC 與前 5% 都優於現有等）**沒有任何一組通過**，使用者決定做樣本外**影子追蹤**。
- **離場但轉強（11/11，使用者看到頴崴漲停仍是離場）**：`scoreCompare.ts` 的 `REBOUND_RULES` 與權重組 R（短線轉強加分 10%）。結果（20250210～20261103）：**R 沒有比現有好**（20 日買入 +0.96% vs +1.12%，大盤跌日更差），不採用；離場股裡 R1「今天漲 ≥3% 且外資 5 日買超」20 日超額 +2.34%（前後半 +0.69%／+3.31%，其餘離場 -0.85%），但 5 日前半 -0.73% 未過事先標準；R2、R3 也未過。**評等不改**，R1 只在畫面標「反彈中」（`score.ts` 的 `isReboundR1`、`Scored.rebound`、RatingPill）。要改評等必須先跟使用者說並重新訂標準。
- **影子追蹤（`SHADOW_START=20261015`、`SHADOW_KEY="C"`，單元測試鎖死 C 的權重與起始日；要改就等於重新開始，必須先跟使用者說）**：只算 10/15 之後的評等日，20 日報酬成熟的評等日 ≥ 40 天（約 2027 年 1 月中旬）才判定；標準寫在 `scoreCompare.ts` 開頭與 `shadowVerdict`：C 的 IC、前 5%、買入組超額都不輸現有、大盤下跌日（≥10 天）IC 不輸、買入檔數在現有 ±30% 內。`scorecompare.json` 的 `shadow` 欄位有進度、`liqSpread`（成交金額最大減最小五分之一的報酬差，轉負＝大型股效應反轉的警訊）與最新兩份買入名單。**每週六 09:50 週檢視排程已加入讀取並回報（10/22 使用者同意）；通過或未通過時要明確寫「需要你決定」，不要自己換 App 評分。**
- **已決定（10/22 使用者指定）**：①自組 ETF 候選池加「成交金額 ≥ 全市場中位數（約 3 億）」（`pickCandidates` 的 `liquidityCut`，已發布 1.0.108）；②**虛擬 ETF 衛星新買進改成「外資連買 ≥3 天＋成交金額 ≥ 3 億」，取代「剛轉強」**（改的是 `stock-app/virtual/DAILY.md`，排程本身沒動；理由：2 年回測「剛轉強」20 日平均 +2.3% < 全部 +2.7%，贏過中位數 51%）。舊衛星持股不強賣；10/22 起新買進的 `reason` 要寫「外資連買 N 天、成交金額 X 億」，週檢視用來和舊規則的持股分開比較。
- 「買入」說明（`freeReport.ts`）已依 2 年回測更正：買入組 20 日平均只比全部略好（+3.7% vs +2.7%，贏過中位數 52%）。

## 8c. 數據頁台指期（2026-10-22）
- 期交所 MIS（`https://mis.taifex.com.tw/futures/api/getQuoteList`，**POST JSON**，`MarketType` 0 = 日盤、1 = 夜盤，`CID: "TXF"`）。解析在 `src/data/taifexLive.ts`，取清單裡第一個 `TXF[A-L]\d-[FM]`（近月）；夜盤收盤後到隔天開盤前仍回傳昨晚資料；日盤開盤前沒有成交價就不顯示。`src/lib/net.ts` 的 `postJson`（手機走 `CapacitorHttp.post`，開發走 Vite proxy）。單元測試用真實回應。
- 這個雲端環境連不到期交所；要看真實回應就在 `stock-app/tools/probe/` 放探測腳本並推送（只動 probe 不會觸發 App CI，約 1 分鐘出結果）。

## 8d. 2026-10-22～23 這個對話做的事（新接手先看）
**⚠️ 最重要：兩個排程綁在上一個對話 `session_01ApWNmMJa7iJ1ivpuuMR7hZ`**（每日虛擬 ETF `trig_01P8toMCwxC8oqAhFiSS27tp`、週六檢視 `trig_015iTBWsQ3HRo3CfsdP7Djom`）。使用者換聊天室後，排程仍會喚醒舊對話；舊對話在就會照常執行，不在就會失敗（10/21 就是這樣漏跑一天）。`update_trigger` **不能改綁定的對話**，要換就得「建新排程＋停用舊的」（改排程前要使用者同意），而且新對話**必須先實測拿得到「台股官方」MCP（呼叫一次 `get_stock_daily_trading`）與 repo**，不行就維持綁舊對話。每日提示詞已寫明 CLI 參數順序：`指令 <state> <日期> <quotes>`（`fill/close/cash/note/order` 都是 state 在前）。

**已發布的功能（都有 e2e）**
- 持股頁：美股台幣損益（NT$）、美金損益加 $、台股／美股現價改標「盤中／收盤」（盤前盤後另一行，皆不顯示時間）、每檔加「股數・均價」、上方兩張市值卡的損益標「總損益」。
- 個股／ETF 詳情頁：大字現價（ETF 加即時折溢價，來源證交所 `all_etf.txt` 預估淨值）、**K 線圖**（5/20/60 日線、成交量、KD/MACD/RSI 切換、拖曳／兩指縮放／點選看當天；`src/ui/candles.tsx`，指標在 `src/engine/indicators.ts`）、**法人分頁**（一個月三大法人買賣超柱狀圖＋逐日表，`src/ui/flows.tsx`、`src/engine/flowSeries.ts`，資料同選股用的 `tw2:f:*` 快取，今天資料公布後每 2 分鐘重試最多 15 次）。美股沒有法人分頁（美股沒有外資買賣超；替代資料見 §9）。
- 數據頁：台指期日夜盤與**基差**（期貨−現貨）、大盤成交金額（官方 FMTQIK，不是行情加總）。
- 自組／虛擬 ETF：「報酬走勢」改成一句話結論＋0% 本金線＋最大回檔／贏過 0050 天數／最好最差一天＋逐日表（`src/engine/navStats.ts`）；候選池加成交金額門檻；買進不在選股「買入」清單的標「非選股清單」（只警告）。
- **整個 App 檢修（10/22，4 位唯讀審查員＋我逐項確認，修 24 項）**：虛擬 ETF 賣光清停損價、ETF 證交稅 0.1%（`aiEtf.ts` `TAX_ETF`）、成交價四捨五入一致、本月日 K 收盤後重抓、櫃買空結果不記休市、公司清單兩邊都有才存、IndexedDB abort 不卡死、init 失敗仍可用、AI 失敗也記費用、回覆截斷加警語、parsePlan 只認買賣、重新建議失敗保留舊建議、移除美股寫回存檔、照片匯入成本可打小數且驗證、美股切換篩選、詳情持股損益用即時價、美股成交量單位、警告改琥珀色（綠色＝跌，不能當警告）、K 線 pointercancel／resize、法人輪詢上限、Markdown 小數、餘額驗證。**沒修且判斷不用修**：照片辨識失敗不記費用、AI 多文字段落串接不換行（citations 會把同一句切成多段，加換行反而壞）。
- **Android 自動備份已關閉**（`AndroidManifest.xml` `allowBackup="false"`，單元測試鎖住）：API 金鑰與持股不會備份到雲端；換手機要重新輸入、持股用「拍照／截圖匯入」。

**虛擬 ETF 現況（10/22 收盤，以檔案為準）**：10/21、10/22 當天排程沒跑成功，已用證交所真實價格補跑（note 標【補跑】）。淨值約 492,028（−1.59%），0050 對照 −1.05%；股票 62%／目標 80%（大盤距 20 日高點 −7.6%）。核心（台積電、鴻海、台達電）已買 2/3，剩 1/3 依計畫等 KD 黃金交叉或 10/24 收盤後再補；衛星新買進要「外資連買 ≥3 天＋成交金額 ≥ 3 億」，目前沒有符合的。

**CI 常見假失敗（今天遇過）**：e2e 卡在「下載中：三大法人」（RESULTS 只有「找到模擬器」）＝證交所對 GitHub 機器暫時不回應；模擬器開機失敗（adb offline、WebView segfault）。處理：用 `mcp__github__actions_run_trigger` `rerun_failed_jobs` **重跑一次**，連續失敗再問使用者要不要把 `net.ts` 單次逾時（90 秒×3 次）縮短。**不要手動 dispatch**。讀 CI 紀錄時日誌極大：存成檔案後用 Python 去掉 base64 再找 `RESULTS [`；每次改完要「一次推送」，推送會取消前一個還在跑的 CI。
**省算力**：使用者用量已超過 50%，「一個主題一個對話」；每次回合都重讀歷史，不要為小事多開回合；CI 檢查用 `send_later` 排一次，不要輪詢。

## 8e. 穩健選股研究與「N5 觀察組合」（2026-10-23，Opus 評估＋回測）

- **研究結論（2 年回測，368 個交易日，含手續費與證交稅，隔天收盤成交；全在 `src/engine/steady.ts`，結果在 Release `radar-data-vug13iw701` 的 `steady.json`）**：沒有任何不加槓桿的選股法贏過只抱 0050（年化 +90.8%、最大回檔 −18.6%）。第一版「穩健」（斜率×R²）選到暴漲小型股，年化 +14%、回檔 −36%，**不要用**。
- **方案 A**（`aPicks`）：成交金額 ≥ 3 億的普通股，近 60 日波動最小的一半 → 站上且上彎 60 日線、年化趨勢 0～100%（排除暴漲股，100% 是看過結果才定的）→ 依「趨勢×R²」取前 10 檔、每產業最多 2 檔、依波動反比配置（單檔 ≤12%）、不停損。單獨年化 +64%、回檔 −9.8%。
- **N5 = 0050 五成＋A 五成**（回測是每 5 個交易日調整；**App 上追蹤的 N5 與權值強化 10/29 起改成每天重新判斷**，`watch.ts` 的 `decide`，改頻率後歷史會從 10/23 起重算，還沒重新回測）：年化 +78.0%、最大回檔 −10.6%、夏普 2.92（0050 為 2.69）。槓桿 00631L 年化 +197% 但回檔 −31%、單日 −13.5%，使用者不要槓桿。追強勢股／ETF 輪動／相對強度都輸 0050。
- **已套用（使用者 10/23 同意「獨立觀察組合、照回測規則原樣」）**：`src/engine/watch.ts` 的 `runWatch` 每天在 Stock Backtest 工作流程（`tools/backtest.ts`）裡**從 `WATCH.start`（20261023）重算整個組合**（不需要保存狀態、不用 Claude、不花額度），輸出和 Claude 虛擬 ETF 同格式的 `n5.json` 到 Release `radar-data-vug13iw701`；App「自組ETF → N5 觀察」分頁（`VirtualView kind="watch"`，`store.refreshWatch`）顯示。選股當天收盤後決定、下一個交易日收盤價成交，虛擬 50 萬。**Claude 虛擬 ETF 與它的每日排程完全沒動**，兩個可以互相比較。
- 開始日 10/23 當天的資料收盤後才有，所以 10/23 晚上第一次排程跑完 `n5.json` 還是空的（asOf 空）、有 10/23 的選股說明；10/26（週一）收盤才會有第一批成交。回測資料每天由 `stock-backtest-daily.yml`（預設分支）觸發。
- 觀察重點：和 0050 的差距、最大回檔是否真的小；樣本只有 1.5 年且是多頭，要持續觀察幾個月再決定要不要真的用。若失敗：看 Actions 日誌的「N5 觀察組合」那行（有失敗會印出但不影響回測）。

- **第二個觀察組合「全個股」（10/23 使用者指定：不放 0050、不限檔數、每天局部修正）**：`runWatch(..., { mode: "wide" })`＋`steady.ts` 的 `wideTargets`，輸出 `wide.json`（Release `radar-data-vug13iw701`），App「自組ETF → 全個股」分頁。條件同 A 再加 R² ≥ 0.6，通過的全部持有（依波動反比、單檔 ≤ max(5%, 1.5/檔數)、單產業 ≤ 25%），已持有者用寬鬆條件才賣（波動前 2/3、趨勢 ≤150%），與目標差距 < 0.5% 淨值不動。**回測（2 年）：每天修正 W1 年化 +23.0%、回檔 −8.8%、夏普 1.67、平均 12 檔、持股 71%；每週修正 W2 年化 +27.2%、回檔 −7.3%、夏普 2.01。都遠輸 A（+64%）與 N5（+78%）**：不限檔數其實沒讓檔數變多（條件才是限制，約 12 檔），R² 門檻與每天換股拖累報酬。App 上線的是每天版（使用者指定），要改成每週版或拿掉 R² 門檻需先問使用者。
- **第三個觀察組合「攻守輪動 R1」（10/23 使用者授權「你決定規則」）**：`runWatch(..., { mode: "regime" })`＋`steady.ts` 的 `regimeStep`/`REGIME`，輸出 `regime.json`，App「自組ETF → 攻守輪動」。每 5 個交易日看 0050 與 60 日線（±2% 緩衝）：進攻 0050 七成＋A 三成；防守 0050 四成＋A 四成、其餘現金。**2 年回測：年化 +77.2%、回檔 −13.7%、夏普 2.77、換手 9.5 倍——幾乎等於「0050 七成＋A 三成」（+83.3%／−13.7%／2.89），防守切換沒有帶來額外好處**（這段多頭，0050 很少跌破 60 日線）。上線是為了在空頭時觀察，現階段它和 C 沒有實質差別。
- **「總評比」分頁（10/23，App 1.0.140）**：`src/engine/compare.ts` 的 `compareGroups` 把 Claude 虛擬（第一組）與 N5／全個股／攻守輪動並排（各自全期間＋同期＋規則 2 年回測，回測數字讀 Release 的 `steady.json`，對應鍵 N5_half0050_A／W1_wideDaily／R1_regime／0050）。Claude 虛擬沒有固定規則所以沒有回測。三個規則組合要到 10/26 收盤才有淨值。
- **證交所節流（10/27 修）**：`src/lib/net.ts` 的 `www.twse.com.tw` 間隔 3 秒，而且每次重試都要重新節流。之前 2 秒、重試不節流，連假後（往回找交易日會連打好幾個休市日）會被證交所封鎖，App 卡在「下載中：三大法人 0%」，e2e 也因此一天失敗 3 次。
- **ETF排行分頁（10/27，使用者要求）**：底部第 6 個分頁（設定移到第 7 個，e2e 的 nth-child 已跟著改）。內容是**個股被 ETF 買賣超**的排名（使用者更正過：不是 ETF 本身被法人買賣），兩種來源切換：
  - **主動式 ETF（預設）**：`tools/activeEtf.ts` 每天抓 MoneyDJ「個別ETF-全部持股」頁（`https://www.moneydj.com/ETF/X/Basic/Basic0007B.xdjhtm?etfid=00981A.TW`，電腦版 UA 才有完整持股與股數；手機版只有前 10 大），代號清單＝程式內 SEED＋證交所／櫃買 openapi 收盤行情裡 `00xxxA` 的代號；只算 4 碼台股（期貨、國外股票不算）。歷史持股存在 Releases `radar-data-vug13iw701` 的 `active-etf-hist.json`（每檔 ETF 最近 12 份），每次下載→加上最新一份→傳回去；`src/lib/activeEtf.ts` 把同一檔 ETF 相鄰兩份持股的股數差算在後一份的日期，輸出 `active-etf.json`（App 下載，`refreshActiveEtf`）。排程：`.github/workflows/stock-active-etf.yml` 是可重用 workflow，由 `stock-backtest.yml` 的 `active-etf` job 在每天 16:40 dispatch 時呼叫（不用改預設分支）；改 `tools/activeEtf.ts`／`src/lib/activeEtf.ts` 推送時也會單獨跑一次（放 `src/lib` 是為了不觸發 100 分鐘的回測）。10/27 第一次跑抓到 31 檔（資料日 10/21～10/22），只有一份所以 App 顯示「資料累積中」；之後每天多一份就有買賣超。**App 端即時補抓**（使用者 10/27 要求「不用等」）：`active-etf.json` 帶 `latest`（各 ETF 最新一份持股），打開 ETF排行 時 `refreshActiveLive()` 用 `fetchText`（CapacitorHttp、電腦版 UA，MoneyDJ 節流 400ms）抓 31 頁，`mergeLive()` 把比 latest 新的持股算成新的一天（同一天 GitHub 已算過的 ETF 不重算），10 分鐘內不重複；畫面顯示「已檢查最新持股（時間，取得 N 檔）」與「重新檢查」。**舊資料無法回補**：MoneyDJ 只有最新一份、不能指定日期；免費歷史只有 GitHub 個人專案 sarsadsl/etf_scratch 封存 7 檔（使用者選不補）；31 檔完整歷史只有付費的 ETFedge。口袋證券（CMoney）的內部 API 有試探但被安全規則擋下（不要再試）。注意：各 ETF 持股更新時間不一（有的晚一天），16:40 抓到的多半是前一天（當天的靠 App 打開時自己補抓）；漏抓一天時，差額會併到下一份的日期。
  - **投信全部**：官方沒有「ETF 買賣個股」資料時使用者先選的替代方案——證交所 T86＋櫃買的投信買賣超（含被動 ETF 與一般基金）。`src/engine/etfRank.ts` 的 `flowRank` 依買賣超**金額**（股數×收盤）排前 20，固定 `trust`、只用個股 `tw.scored`；`buildTwInputs` 多存 `flow1`／`flow5`，`TW_SNAPSHOT_VERSION` 升到 3；`MarketState.flowDate` 是法人資料日。
- **發布改用 release APK（10/27，使用者選 A）**：10/27 使用者手機更新時 Google Play 安全防護顯示「已封鎖有害的應用程式」。原因 Google 不公開，推測是側載＋App 自己下載安裝更新（REQUEST_INSTALL_PACKAGES）＋debug（可除錯）版本。現在 `stock-app.yml` 同時 `assembleDebug assembleRelease`：模擬器 e2e 仍用 debug（Playwright 要連 WebView 除錯），**發布 `app-release.apk`**；release 也用 `stock-radar.keystore` 的 stable 簽章（`build.gradle`），CI 新增步驟檢查 release 不可除錯、且 SHA-256 簽章和 debug 相同（不同就無法覆蓋更新、資料會丟）。release 關掉 lintVital（`lint { checkReleaseBuilds false }`）。未做：B 拿掉 App 內自動安裝、C 向 Google 申訴。被擋時的暫時解法：按「更多詳情」找「仍要安裝」，或暫時關閉 Play 安全防護掃描。
- **K 線圖盤中即時（10/27，使用者要求）**：`src/engine/liveBar.ts` 的 `withLiveBar` 用證交所 mis 即時報價（`twLive.ts` 新增 `volume`＝v 張×1000）拼今天暫時的一根（`live: true`），只在日 K 還沒有今天那根時加；詳情頁 `shownBars` 只給 K 線圖用（法人分頁仍用正式日 K），圖下 `kbar-live` 說明；美股也拼（10/27 加：CNBC 日期是紐約交易日，和日 K 一致；同一天且盤中就用即時價取代下載當時那根，已收盤保留正式的）。10/27 09:26 實盤驗證：大成鋼開 51.00 高 51.30 低 50.50 與證交所一致、量 2,619 張（09:34 證交所 2,897 張）。台股盤中**成交金額**仍沒有免費來源，數據頁維持收盤官方數字。`candles.tsx` 改成檔數不變時保留畫面與點選、多一根時原本在最右邊才跟著移。e2e：有盤中 K 棒時檢查標示「盤中」。
- **「AI 供應鏈」（10/26，使用者：「先做 AI 相關股回測，能超過 0050 有明顯趨勢就新增一組」）**：`steady.ts` 的 `AI_GROUPS`（7 類 51 檔，代號名稱已用證交所即時報價逐檔核對）、`aiTargets`；回測鍵 AI1_equal／**AI2_cap（上線版）**／AI3_capTrend／AI4_top20，對照 E1_elecCap／E2_elecEqual（電子相關產業）。**回測前先訂標準（AI2 全部達成才新增）**：①年化高於 0050 ②前、後半段都高於 0050 ③≥11/19 個月贏 0050 ④最大回檔不比 0050 差超過 5 個百分點 ⑤贏過電子股對照 E1。結果（2025/4/24～2026/10/22）：AI2 +118.2%／回檔 −19.0%／夏普 2.65／11/19 月；前半 +142% 後半 +96%（0050 +115%／+64%，年化 +88.1%／−18.6%／2.63）；E1 +103.5%；AI1 等權 +180.9%（回檔 −24.5%，不符④）；AI3 +125.8%／−21.0%／13/19。5 項皆通過，所以新增 `watch.ts` mode "ai"（每 20 個交易日調整，`WATCH.aiEvery`）→ Release `ai.json`，App「自組ETF → AI 供應鏈」與總評比（回測鍵 AI2_cap）。**⚠️ 必須記得的限制**：清單是 2026-10 用今天眼光挑的（有事後諸葛），回測偏樂觀；夏普 2.65 ≈ 0050 2.63，多賺的主要是承擔更高波動（年化波動 31% vs 25%、最差一天 −7.8% vs −5.9%）；台積電碰 35% 上限；AI 族群一起修正時會跌得比 0050 重。要靠 10/27 起的實際觀察，不要當結論。
- **「權值強化」（10/23，使用者：「不要 0050、Claude 設計、往贏 0050 前進」）**：`steady.ts` 的 `LEAD`／`leadTargets`，`watch.ts` mode "lead" → Release `lead.json`，App「自組ETF → 權值強化」與總評比（回測鍵 **Q5_lead**）。規則：市值前 50 檔個股依市值配置（市值＝收盤×實收資本額÷10；公司資料快取鍵改成 `tw:companies2:` 以取得實收資本額，CI 確認 1985/1985 有資料），趨勢（上彎 1／下彎 0.7／破 60 日線 0.3／60、120 都破 0）、外資 20 日買超佔量前 1/3 ×1.3 後 1/3 ×0.8、投信前 1/10 ×0.8、90 日趨勢×R² 前 1/3 ×1.2，**永遠滿倉**（減掉的權重轉給其他股），單檔上限 60%，每 5 日調整、0.5% 內不動。第一版 Q2 把趨勢打折的部分留現金：年化 +71.7%（純市值 Q0 +95.1%、0050 +90.8%），所以改成 Q5。對照組 Q0／Q1（只趨勢留現金）／Q3（前 30）／Q4（不看趨勢）／Q6（Q5 前 30）。2 年回測（4/23/2025～10/22/2026）：**Q5 年化 +99.1%、最大回檔 −16.2%、夏普 2.69、月報酬贏 0050 11/19**；Q0 +95.1%/−15.0%；Q4 +97.7%/−15.9%；Q6 +96.8%/−17.2%；0050 +90.8%/−18.6%。贏的幅度不大且樣本是多頭、規則看過回測才定（Q2→Q5），要靠實際觀察。App 1.0.143 上線；自組ETF 模式按鈕 7 個改為兩列（`.seg.tight`，`gridAutoFlow: row`，e2e 檢查兩列）。

## 9. 待辦與未決（都等使用者決定，不要自己開工）
- **（11/15）自組ETF「雙引擎＋」（使用者要雙引擎「加入法人和新聞評估」；選：每天檢查、保留原版當對照）**：`watch.ts` mode `"dualplus"` → Release `dualplus.json`；①法人：低波動組 `aPicks(..., { foreignOk: true })` 要外資近 60 日 ≥ 0（回測 `D4_dualPlus` 年化 +91.3%／回檔 −18.5%，原版 +84.1%／−18.9%，同一份已看過的資料、偏樂觀）；②新聞否決：`stock-app/virtual/dual-veto.json`（`DualVeto`：code、from、until、reason、source），由每天 16:40 排程的 Claude 照 `virtual/VETO.md` 更新（DAILY.md 6b），否決期間不買、持有的在 from 那天收盤後排賣出（非判斷日也會），那部分放現金。新聞否決**沒有歷史資料、無法回測**，只能和原版「雙引擎」並排看。「雙引擎實單」改照雙引擎＋下單。已知落差：當天新選進的股票要隔天排程才查得到。
- **（11/15）自組ETF「雙引擎實單」**（使用者選本金 50 萬、完全照觀察組合）：`src/engine/dualReal.ts` 的 `dualOrders`（依目標權重與這個帳戶自己的淨值算買賣股數，先賣後買、差距 ≥ 淨值 0.5% 才動、零股捨去）；目標權重由 `watch.ts` 輸出到 `dual.json` 的 `targets`／`targetsDate`（最近一次判斷，不論哪天）；記帳存 `kv` 的 `dualReal`（`AiEtf` 同格式，`store.addDualTrades` 等），和「我的實單」完全分開；畫面 `DualRealScreen`／`DualFill`／`DualManual`。**沒有加進總評比**（使用者沒要求）。
- **（11/16）提醒卡用即時價**：`etfAlertsNow` 改用 `alertPx`（比 tw.asOf 新的即時價優先，和持股列 `livePx` 一致）；之前盤中跌破停損時持股列亮燈、提醒卡卻用前一日收盤沒出現（e2e 抓到）。
- **（11/16）即時報價存檔**（使用者：重開都先看到舊資料）：`saveLiveSoon` 把今天的台股 `live` 存 kv "liveToday"（5 秒節流），`initInner` 讀回（同一天才用），標題「台股資料 MM/DD 盤中／收盤」與各頁即時價重開就有。
- **（11/16）美股恐懼貪婪指數（CNN）**（使用者要求）：`data/fng.ts` 的 `parseCnnFng`／`cnnFngUrl`（production.dataviz.cnn.io graphdata/一年前日期；`net.ts` 對這個 host 加 Referer／Origin，否則 CNN 回 418），state `fngUs`（kv "fngUs"），`refreshMacro` 一起抓；`FngCard`／`FngDetail` 加 `us` 參數（疊 S- **（11/16）我的實單燈號**P 500、7 項成分、期間用交易日數），儀表板 testid 前綴 `fngus-`。e2e：有顯示才檢查格式（CNN 擋掉不算失敗）。本機容器連不到 CNN，只用假資料看過畫面。
- **（11/16）我的實單燈號**（使用者選）：停損價 > 均價視為「停利價」，跌破時併入紅色「達標離場」（說明列出 5 日線與停利價兩個原因），綠色「跌破停損」只在停損價 ≤ 均價時亮；`EtfAlert.avgCost`，提醒卡寫「跌破你設的停利價」。e2e 兩個燈號檢查同步改條件。
- **（11/15）雙引擎實單「資金水位」卡**（持股與水位用 `nowPx`（今天的即時價、且比 tw.asOf 新才用，否則收盤價；持股代號每 LIVE_MS 輪詢），「要下的單」仍只在按重新整理後才用即時價；「✕ 這次先不買」（11/16 使用者要求，因為新聞否決一天只在傍晚更新一次）：`AiEtf.skipBuy {asOf, codes}`（`store.setDualSkip`），只對買進生效、asOf＝目標配置日，下次判斷自動失效，`dualOrders` 第 6 參數 skip；不影響雙引擎＋規則本身；「重新整理清單」按鈕（11/16 使用者要求）：`DualRealScreen.refresh` 重抓 dualplus.json＋`refreshLive`，之後用 `orderPx`（即時價，沒有就收盤價）重算 `dualOrders`；漲停／跌停／買進漲 5% 以上（賣出跌 5% 以上）在該檔標 ⚠；選股本身不盤中重選（資料都是收盤後的）。`DualFill` 仍用 key 重建（嘗試過依內容合併保留手動修改，e2e 在記錄成交時頁面無回應，已撤回）；`upd` 改成函式型更新，避免連續勾選互相覆蓋；「🛡 保留現金」`AiEtf.cashReserve`（`store.setDualReserve`）：`dualOrders` 買進最多只動用到現金剩這個數（賣出回收的錢算可動用），橫條現金段右側斜線標示；預設 0＝完全照觀察組合；動態效果（使用者選定）：成本段天藍流光、賺紅光暈、賠螢光綠 #00E676 光暈（無斜線）、現金慢速白光，數字 `Roll` 滾動、再投入有入帳動畫，CSS 在 styles.css 的 `.wb-*`，減少動畫時關閉；（再投入按鈕在改現金旁、展開後兩者可切換）使用者指定：原本的橫條圖、配色 1 海軍藍、不要個股水位、目標金額用目前總值算）：`dualReal.ts` 的 `waterLevel`（股票成本／賺／賠的缺口／現金各佔橫條幾 %，賠錢時橫條總長＝成本＋現金、成本線在缺口右緣）；畫面 `DualWater`（`aiEtf.tsx`，顏色在 `WATER`）。「＋增加投入」與「✎ 改現金」都走 `store.addDualFlow`：還沒成交時直接改本金，有成交後記成 `flows`（存入／提領，報酬用時間加權）；改現金＝輸入券商實際現金，和帳上的差額記成存提。`dualOrders` 本來就用 `valuate().nav`（市值＋現金）算目標，所以增加投入後「要下的單」自動放大。原本摘要卡的「本金」「改本金」欄已拿掉（由水位卡取代）。
- **（11/15）持股分頁「用 Claude Pro 解析持股」**：`claude.ts` 的 `holdingsReviewPrompt`、`screens.tsx` 的 `HoldingsProReview`（口袋／元大／統計三個分頁都有，帶入該分頁全部持股）。只打開 Claude App 讓使用者看解析、追問，**不讀回覆**（和自組 ETF 的 Pro 檢視不同）。持股多時網址超過 7000 字元，`claudeAppUrl` 只開新對話，靠剪貼簿貼上。
- **（11/15，最新）選股頁新增「四因子」名單（使用者要求重新設計選股邏輯提高勝率；看完檢驗後選「並列顯示＋一起追蹤」，不取代現有評等）**：
  - **規則（`src/engine/quad.ts` 的 `QUAD`，單元測試鎖住參數；改了等於重新開始追蹤，要先跟使用者說）**：候選＝App 當天有評分的個股裡，近 1 週漲幅 < 20%、站上且上彎 60 日線的；分數＝外資近 60 日買超佔成交量 30%＋近 20 日平均成交金額 25%＋近 60 日低波動 25%＋近 3 個月營收年增 20%（排名百分位，四項都要有）；取前 k 檔，k＝當天現有「買入」檔數。追蹤起始日 `QUAD.start`＝20261116。
  - **資料流**：`tools/backtest.ts` 每天算 `runQuad` → Release `quad.json`（最新名單＋`hist` 定案前回測＋`track` 定案後追蹤，三組並排：`old` 現有買入、`c` 影子 C、`quad`，另有 `all` 全部股票）。App：`store.refreshQuad`、選股頁評等標籤多「四因子」（`quad-chip`）、`QuadCard`。**`score.ts`、`scoreCompare.ts`、影子 C 的設定完全沒動**。
  - **檢驗結果（2025/6/5～2026/11/4，每 5 個交易日評等、隔天收盤買、持有 20 日）**：20 日勝率 現有 53.3%／影子 C 56.7%／四因子 60.9%（全部股票 50.3%）；四段分別 現有 61／52／61／48%、四因子 66／55／68／59%；大盤之後下跌的評等日 現有 33%、四因子 50%；超額 現有 +1.1%、四因子 +2.4%。**對照組「只挑成交金額最大的 45 檔」勝率就有 61%**，所以「外資 60 日＋成交金額」（62.4%）的優勢大多是大型股效應；外資 60 日的主要貢獻在下跌日防守，低波動再加強防守但降低多頭時的平均報酬，營收年增補回成長。外資看 60 日比看 5 日好（同搭配成交金額 62.4% vs 58.7%）。
  - **⚠️ 限制**：這段資料 11/14 做雙引擎時已全部看過，沒有獨立驗證期，四段都贏不等於樣本外；不要再拿這段資料調權重。判定時點比照影子 C（約 2027 年 1 月中）：看 `quad.json` 的 `track`，四因子的 20 日勝率與超額都不輸現有買入才考慮取代，**要取代必須先問使用者**。
  - 週六週檢視排程已加上讀 `quad.json` 回報三組追蹤（見排程提示詞）。研究腳本沒進 repo。
- **（11/14 晚，接下兩條）1.0.386 使用者仍回報「和原本一樣」**：問了三件事——版本確實是 1.0.386、每次都有按「在 Claude App 檢視調整」、切回來「什麼都沒出現」。原因：`<ProResume />`（提示卡、已載入訊息）和整理結果在「我的實單」頁面最上面，按鈕與貼回覆的輸入框在頁面很下面，使用者切回來時捲在下面，上面發生什麼都看不到。修正：載入後 `scrollToPro()` 自動捲到提示；`ProReview` 卡片（按鈕旁）新增 `pro-status`「自動偵測：…」一行，寫出每次偵測的結果與原因（空的／還是提問／已載入過／不像回覆／讀不到）；`ClipPlugin.handleOnResume` 發原生的 `resume` 事件（`clip.ts` 的 `onAppResume`），不只靠網頁的 visibilitychange。e2e 新增「按 HOME 回桌面再 `am start` 叫回前景」的真實情境，檢查自動載入、偵測結果文字、提示在可視範圍內。**教訓：驗證要包含「使用者當下看不看得到」，不是只驗證資料有沒有寫進去；使用者回報沒作用時先問清楚他看到什麼，不要連猜兩次。**
- **（11/14 晚，接下一條）1.0.385 的自動載入在真機上沒作用（使用者回報「和原本一樣」）**：`navigator.clipboard.readText()` 在 Capacitor 內嵌網頁裡沒有使用者手勢會被拒絕，本機 Playwright 的假剪貼簿測不到。改用原生外掛 `ClipPlugin.java`（`has`／`read`／`write`，`MainActivity` 註冊）＋`src/lib/clip.ts` 的 `readClipboard(waitFocus)`：切回 App 後先輪詢 `has()`（要有視窗焦點，不讀內容所以不會一直跳系統的「已貼上」提示，最多等 3 秒）再 `read()` 一次。e2e 用 `window.__srClipWrite` 把回覆寫進模擬器的系統剪貼簿，檢查不按按鈕就載入、同一份不重複載入。**教訓：牽涉手機系統能力（剪貼簿、分享、檔案）的功能，一定要在模擬器上測真的系統行為，不能只用瀏覽器假資料。**
- **（11/14 晚）Claude Pro 持股檢視少按一步（使用者要求「按按鈕就自動跑」）**：Pro 訂閱沒有給其他 App 呼叫的管道，全自動做不到（已向使用者說明；另兩個選項「加便宜的 API 一鍵模式」「雲端對話代跑」使用者沒選，後者因 repo 公開、持股會外流，不建議）。改成：從 Claude App 回來時剪貼簿有完整回覆就直接載入（`aiEtf.ts` 的 `proClipboardAction`／`replySig`，`aiEtf.tsx` 的 `ProResume`）；已載入或略過的回覆指紋存 `localStorage.proSeen`（最多 10 份），同一份不再載入；截斷的回覆仍先問。提問自動帶入仍受 `claudeAppUrl` 的 7000 字元（編碼後）限制，超過就要在 Claude 手動貼上，沒改。模擬器 e2e 沒辦法放剪貼簿，自動載入是用本機 Playwright（假剪貼簿）驗證的。
- **（11/14 下午，最新）自組ETF 新增「雙引擎」觀察組合（使用者要求「用數據設計最佳規則」，看完結果後同意上線）**：
  - **規則**：成長組五成＋低波動組五成，不放 0050。成長組＝20 日平均成交金額 ≥ 5 億的普通股，依「近 3 個月營收年增率、月營收創近 12 個月新高、外資近 60 日買超佔成交量」三項排名百分位平均取前 20 檔（已持有且在前 40 名續抱、每產業 ≤ 6 檔、市值平方根配置、單檔 ≤ 25%），每 20 個交易日重選；低波動組＝方案 A（`aPicks`），每 5 個交易日重選；差距 < 淨值 0.5% 不動。
  - **程式**：`src/engine/revHist.ts`（月營收解析、`knownYm`：每月 11 日起才用上個月營收、`revFactors`）；`steady.ts` 的 `GROWTH`／`DUAL`／`growthPicks`／`dualPicker`，`Ctx.rev`；`watch.ts` mode `"dual"`（**起始日 `DUAL.start`＝20261113，不是其他組的 10/23**：規則是看過 11/13 以前的資料才訂的）；`tools/backtest.ts` 下載公開資訊觀測站 `https://mopsov.twse.com.tw/nas/t21/{sii|otc}/t21sc03_{民國年}_{月}_0.html`（Big5；公布月 15 日後才存快取 `.bt-cache/rev-*.json`）→ Release `dual.json`；App「自組ETF → 雙引擎」（`VirtualView kind="dual"`、`store.refreshDual`）與總評比（回測鍵 `D1_dual`；另有 `G1_growth` 成長組單獨、`D2_dual37`、`D3_third` 供對照，沒有營收資料時這四個鍵不會出現）。月營收下載失敗時成長組那一半放現金、說明會寫「沒有下載到月營收資料」。
  - **研究過程（重要，別重做也別誤用）**：把模擬期切成設計期（2025/6/5～2026/4/17）與保留驗證期（2026/4/20～11/13）。設計期因子檢定：營收年增、營收創高、外資 60 日買超、成交金額大有效（t > 3），動能雜訊大，低波動反效果；216 種組合在設計期年化 +230～400%。**鎖定規則後跑驗證期：失敗**（成長組 +6%、回檔 −32%，0050 +28.5%、−20.6%；216 組只有 1 組夏普贏 0050）。原因是兩段風格相反：驗證期有效的是大型股與低波動，營收與動能反向；方案 A 則是前段 +36%、後段 +76%。兩段都同向的因子只有外資買超、成交金額、市值（這就是既有的「權值強化」）。**所以「各半」是看完驗證期才組的，沒有獨立驗證**，回測（CI 的 368 日視窗）D1 年化 +84.1%、回檔 −18.9%、夏普 2.38（0050 +70.9%、−20.6%、2.16；前後半 82/86 vs 88/55），偏樂觀且整段是多頭。只能靠 11/13 起的實際觀察。**不要再拿這段資料調參數**（已經沒有乾淨的驗證期）。
  - **研究資料匯出**：`stock-backtest.yml` 多了「匯出研究資料（只在推送時）」步驟，把 `.bt-cache`＋月營收 HTML 打包成 Release 的 `research-data.tgz`（約 38 MB），Claude 的雲端環境連不到證交所時可下載後在本機重跑引擎（本機重現 CI 的 steady.json 數字完全一致）。下載要用 GET（`curl -L`），GitHub 對 HEAD 不回 200。不需要時可刪掉這個步驟。研究用的腳本沒有進 repo。
  - e2e 新增雙引擎分頁檢查（最多等 8 分鐘讓回測先發布 `dual.json`）；若檢查「月營收資料有下載到」失敗，先看 Stock Backtest 紀錄裡「歷史月營收」那一行。
- **（11/14 最新，使用者同意）排程已換綁到新對話 `session_01JrEEmdeMmbdXWNmHqz45Ep`，下面 §7、§8、§10 與 10/30 那段寫的「綁舊對話 `session_01ApWNmMJa7iJ1ivpuuMR7hZ`」以此為準作廢**：每日虛擬 ETF 改為 `trig_01N2FNVWPGY5BLFzHRPR6rkv`（平日 16:40）、週六檢視改為 `trig_011Nd3V6ANET3xfxvEhqtyR2`（09:50）；舊的 `trig_01P8toMCwxC8oqAhFiSS27tp`、`trig_015iTBWsQ3HRo3CfsdP7Djom` 已停用（未刪除）。換之前已實測新對話查得到台股官方 MCP 與 repo。新對話的工作分支不是開發分支，排程提示詞已寫明要切到 `claude/ui-calculator-interface-t3x9kh` 再推送；不需要再改 remote 網址（origin 已可用）。下次再換對話要重做同樣流程（先實測 MCP＋repo → 建新排程 → 停用舊的，皆需使用者同意）。
- **（11/14 換對話前，最新）1.0.381**。11/12～11/14 這個對話做的事：
  - 選股頁「當沖」分頁：每次問證交所 100 檔（一輪約 3 秒）、表頭標單位、處置股／不可當沖／暫停先賣後買標示（`src/ui/dayTrade.tsx`、`src/engine/volRank.ts`、`src/engine/dtFlags.ts`）。
  - 個股頁新增「公司」分頁（證交所／櫃買 OpenAPI 基本資料＋Yahoo 股市「主要經營業務」，`src/ui/profile.tsx`）。
  - 主動式 ETF 成份股可點開個股頁、返回回到 ETF（`src/ui/detailNav.ts` 個股頁堆疊）。
  - 我的實單燈號：「達標離場」紅燈（累計 ≥ +10% 且跌破 5 日線）、「跌破停損」綠燈（照台股紅漲綠跌）。
  - 推薦績效：一句話成果、每天一批的成績表、清單預設先列已有結果的。
  - 數據頁國際指標：沒有漲跌寫「尚未開盤」（不再 NaN）、每張卡片標報價時間；CNBC 亞洲指數約延遲 20 分鐘。
  - 持股截圖辨識：元大深色畫面認錯字也認得（均價→均償、股數→殷數、現股→现股、名稱錯 1～2 字仍對得到代號）；辨識不到時可展開「看手機讀到的文字」。
  - （12/30，1.0.741）元大庫存加「兩列法」`parseByTwoRows`：不靠表頭，以「現股」列往上配第一列；和欄位法不同時用「損益÷報酬率＝總成本」判斷。去掉「息」標籤；英文股名（〇〇-KY）不再觸發美股模式；失敗原因 `ocrFailReason`；股數沒變只有均價不同時 `prepareRows` 先保留 App 均價（`avgShot`／`avgMine`）。使用者的原始截圖是私人資料，不可進庫。
  - （12/31，1.0.742）未評分股票的個股頁 6 格：`src/engine/unscored.ts`（`retCell`／`flowCell`／`noScoreWhy`）用同頁日 K 與 `useRecentFlows`（flows.tsx，和法人分頁同一份快取）計算；每格各自判斷天數。`twHistory` 多了 `onIncomplete`，更早月份下載失敗時不能當成「上市未滿」。`prices` 多存 `value`、`hasMonth` 用來寫沒評分的原因。只影響顯示，不改評分與流動性門檻。
  - （12/31，1.0.743）台股休市日：`src/lib/marketDays.ts`（內建表 `BUILTIN_CLOSED`、`isTradingDay`、臨時休市 `noQuotesToday`）＋雲端表 `virtual/market-holidays.json`（App 每 6 小時下載，存 kv `marketHolidays`；推送不觸發 CI）。`nextWeekday`／`orderDay`／`addWeekdays`／`weekdaysAfter` 都已改成台股交易日；**美股仍用 `isWeekday`**。颱風臨時休市可直接在 JSON 加一天。**每年 12 月證交所公布隔年開休市日期後，JSON 與內建表要一起更新**（測試會比對兩份一致；工具 `get_market_holiday_schedule`）。`AlertWorker` 只用日期是今天的報價。
  - （12/31，1.0.744）主動式 ETF 台股賣光：00998A 只剩海外股（46 列都不是台股），舊程式「沒有台股就略過」所以一直停在 12/10、「已公布 N／38 檔」永遠到不了滿。`isSoldOut`（頁面 ≥5 列、上一份台股 ≤5 檔）成立時記一份空持股，`active-etf.json` 多 `sold` 清單，不算進應公布檔數；買回台股自動加回。漏記多天時賣出算在上一份的下一個交易日（`soldOutDate`）。原本持有很多台股卻突然 0 檔＝可疑，沿用上一份並寫在 Actions 紀錄。
  - （12/31，1.0.744）元大截圖：表頭「損益」被讀成「捐益」時整欄消失、損益被當股數（均價「--」那檔 15→915）；`HEAD_WORD` 加 `^.益$`，且欄位法與兩列法都缺均價、股數不同時用兩列法。
  - （1/1，1.0.750）持股卡片改「完整資料卡」（`HoldingRow`，樣式在 `styles.css` 的 `.hcard`／`.hc-*`）：第一行名稱＋現價＋狀態、標籤一行（題材只列第一個，其餘與個股熱度收「+N」）、3 欄 × 2 列數字格、評語滿寬、停損說明點了才出現（`RefStopLine`）；提示縮短在 `engine/holdAdvice.ts`（只改文字，判斷仍在 `reviewHolding`）。數字格字級依字數分級，大字體不會拆開數字。個股頁收盤後不再寫「還沒抓到即時價」（盤中真的沒抓到才寫）。
  - （1/1，1.0.750）持股頁「損益表」（`ui/pnlBook.tsx`、`engine/pnlBook.ts`、store `loadPnl`、原生 `HoldSync.pnl`）：只讀同步用私人庫的 `pnl.json`（研究對話記帳，平日 21:13），App 不自己記賣出，避免重複；存手機供離線看，關同步／換庫／清金鑰時一起清掉。`window.__srPnl(json, err?)` 是自動測試用的假資料入口。
  - （1/1，1.0.750）選股卡片台股名稱那行可換行、票數排最前（`.name-tags`）；興櫃 K 線 `esbHistory` 的 `onPart` 讓最近月份先畫，沒登錄興櫃的空月份記 7 天。**台指期**：1/1 run 750 查到期交所網站（Cloudflare）對測試機回 403 封鎖頁，不是休市沒資料；e2e 會直接問期交所，被封鎖就註明「這次沒有測到台指期」。使用者手機瀏覽器 1/1 可開期交所日盤頁；App 有沒有被擋要看新版畫面寫的原因。**1.0.751**：夜盤也存手機（`futNight`），沒抓到新的就沿用最後一筆（`keepFut`，`stale`；盤前參考不用 stale 的夜盤），並寫出原因（`fut-miss`：沒給報價／403 被擋／連不上）。ETF 單位數以手機即時抓的證交所數字為準，可能比每日整理檔新（投信會更正）。
  - （1/1，1.0.755）損益表期間加「自訂」（`rangeOf`／`inRange`，`pnl-range`）：自選起訖日、快捷「近 30 天／近 90 天／全部紀錄」，兩個日期存 localStorage `pnlRange`；起日早於開始記帳日會寫明沒有紀錄。
  - （1/1，1.0.754）台指期備用來源：使用者手機確認期交所 MIS 回 403（官方 openapi 也 403，FinMind 要付費）→ `fillFut`／`parseCnyesFut`（`src/data/taifexLive.ts`）改用鉅亨網 `TWF:TXF:FUTURES`。它只有「目前這一盤」，另一盤用手機存的收盤價，日盤沒存到就顯示當天結算價；403 後 30 分鐘內不再敲期交所。不要用假裝瀏覽器的方式繞過期交所封鎖。成交金額也改成會存手機（`twTurnover`）。
  - （1/1，1.0.753）使用者從六種範本選定新界面「C 暮光紫」：顏色都在 `src/styles.css` 最上面的 `:root`（淺色在 `prefers-color-scheme: light`），`--fill`／`--on-fill` 是選中按鈕與主要按鈕；深色版是同色系深紫。標題與圖示維持金色、漲紅跌綠不變。新畫面不要寫死底色，用這些變數。
  - （1/1）開場動畫換新：`public/intro.js`（一般 script，在 App 前先跑，純畫布、字形已轉線條含 0～9，Reggae One OFL 授權）；五套配色依 `ORDER` 輪流，次數存手機 `introTurn`，每次重新開啟（切回背景不算）換下一套；全長 4.7 秒（`LEN`），點一下直接進 App，另有保險計時一定會移除；年份取手機日期。同一支檔案也當 Worker（OffscreenCanvas）在背景執行緒畫，App 載入資料不會卡到動畫，不支援才在主畫面畫；連續多格超過 42 毫秒會自動降解析度（`q`）。執行結果放 `window.__intro` 給 e2e 檢查。取代舊的 `#boot-radar`；Android 12 系統啟動畫面底色改 #07040F。範本網頁：claude.ai artifact「金雷達開頭動畫範本」。
  - 片頭補充（1/1）：使用者決定**不放背景音樂與音效**；亮點星芒、年份撞合電弧火花只有畫面。App 忙碌造成的停頓不計入動畫時間（最多補 1.2 秒）；連網更新（`autoRefresh`）等片頭播完才開始（`store.ts` 的 `introDone`）。
  - （1/1，1.0.752）損益表加「賺賠相抵｜只看賺｜只看賠」（`sellsBy`，`pnl-mode`）：0 元與算不出損益的只列在賺賠相抵；手續費與稅是整期合計；只看賺＋只看賠＝賺賠相抵。
  - （1/1，1.0.750）操作規則兩條（使用者選）：①雙引擎實單「達標離場」門檻 +10% → +30%（`TAKE_PROFIT_DUAL`；雙引擎畫面沒有這個燈，只影響手機通知，`AlertWatchItem.tp` 傳給 `AlertWorker`；我的實單維持 +10%）②剛轉強實單收盤漲到均價 +30% 提示「可先賣一半」（`halfSellSignal`，持股列 `turnacct-half`＋手機通知，同一輪持有只通知一次；只提醒、不列賣單；這一輪賣過就不再提示，提示中或已賣一半的不列「補到目標比例」）。`window.__srWatch` 是交給背景檢查的名單（測試用）。
  - 11/14 全功能健檢（Fable）：321 項全過，修了截斷、單位、千分位等 7 個小問題；數據頁、新聞頁截圖因紀錄只抓得到頭尾段，沒有逐張看。e2e 截圖在單數 run 倒著印，兩次合起來可以看完全部。
  - **虛擬 ETF 規則 11/14 使用者選 A**：核心股（狀態檔 `core`：2330、2317、2308）要「連續 2 天收盤跌破停損」才排賣出（`closeDay` 的 `stopWatch`），衛星照舊；DAILY.md 3b 已改。
  - 常見 CI 失敗多半是外部：證交所連不上（週末清晨、盤中）、櫃買營收表漏公司、Nasdaq 偶發失敗、模擬器開機當機；先看 FATAL/TAIL 再決定，重跑一次後再失敗要問使用者。
- **（11/12 晚）1.0.359 已發布**：新聞查詢、切換不卡頓、選股頁「當沖」分頁（成交量／值即時排名前 15，`src/ui/dayTrade.tsx`；處置股＝證交所 OpenAPI announcement/punish＋櫃買 tpex_disposal_information，可當沖標的＝證交所 OpenAPI exchangeReport/TWTB4U；上櫃可當沖標的沒有已確認的來源，只標處置）。候選池＝前一日成交量前 200 檔（＋ETF 40），盤中每 10 秒抓證交所 mis。
- **（2027-01-01 使用者：待辦全部清掉）** 原本列在這裡的穩健選股、美股內部人／機構持股、漲跌家數、iPhone 版、分析師目標價、排程減耗、10/20 缺口都已移除：不做或早已做完，**不要再提出來**。使用者沒有用 iPhone。

## 9b. 長期回測（11/16 開工，**11/17 已完成**）
- 結論：階段 A 沒有任何無偏候選勝過 0050，成本（手續費、稅、滑價）是主因；階段 B 只開封一次（11/17），只驗證 DB 對 D1 的差異，仍低於 0050。**B 不得再開**。細節：`stock-app/LONGBT.md`（進度）、`stock-app/longbt/REPORT_A.md`、`stock-app/longbt/PREREG.md`（§7 修正、§8 成本診斷、§9～10 實驗、§11 開 B 紀錄）。程式：`src/engine/longbt.ts`、`longbtGrowth.ts`、`tools/longbt-*.ts`。
- 觸發方式：推送 `stock-app/longbt/RUN`（下載）或 `stock-app/tools/probe/longbt-run.env`（回測；放 probe 下才不觸發 App 打包）。快取 7 天沒被存取會被 GitHub 清掉。

## 9c. 2026-11-17～19 這個對話做的事
- **雙引擎＋新規則（11/17，使用者同意）**：候選限定「同一天選股頁的『買入』」＋外資條件＋新聞否決；`DUALPLUS.rankFrom = 20261117`，從該日乾淨重新起算（虛擬 50 萬），調整週期以該日重新錨定。原「雙引擎」不動當對照。程式：`steady.ts` `buyCodesAt`、`watch.ts`（`plus` 分支）；測試在 `test/watch.test.ts`。
- **雙引擎實單**：使用者清除舊資料、依新方式 11/17 起買進；頁面底部「清空重新開始」會讓 App 不知道券商現有持股，要小心。
- **App 小改**：我的實單分頁按鈕紅點（`mode-real-dot`，數字＝待處理提示數）；手動加入表單新增唯讀「購買金額／賣出金額（元）」（`etf-amount`、`dualreal-amount`）；e2e 新增對應檢查。
- **CI 坑**：①`workflow_dispatch` 對只在非預設分支的 workflow 會 404→推送觸發檔 ②path 篩選看整個推送範圍，`[skip ci]` 中間提交沒用 ③`| tee` 會吃掉失敗，腳本用 `set -eo pipefail` ④e2e「剪貼簿是空的」檢查在模擬器上不穩，失敗就 `rerun_failed_jobs`（曾連 2～3 次；模擬器也曾卡到 27 分鐘逾時）；可考慮加重試，尚未做。
- 使用者決定「先不動」：不再開 B、不做 G2 選項。
- 11/19 使用者要求：舊對話（…Ep）停用，由本對話（…Ip）執行全部排程功能，已完成。

## 9d. 2026-11-20～25 這個對話做的事（新接手先看這段）
**App 新功能（都已發布，最後一版 run 488 之後還有 f996872「當沖推薦中性標示」待 CI，見文末待辦）**
- **我的實單**：成交記錄防超賣（`aiEtf.ts` `effectiveShares`／`oversold`）；Claude Pro 三份回覆（`MMDD-1~3` 標題）自動載入（`proLoadedAt`）；「帶入現價」；水位表合一；今日持股建議、今日下單清單可收合（localStorage `holdCheckOpen`、`orderListOpen`）。
- **記成交限制（11/24 使用者）**：照 Claude 建議（`PlanFill`）與雙引擎實單（`DualFill`）都要等「下單日」09:00 開盤後才能存；同一天只能照建議記一次（`AiEtf.appliedDay`）。下單日＝`nextWeekday(資料日)` 與 `orderDay(資料日, 解析時間 proAt/planAt)` 較晚者（收盤後解析→下一交易日）。e2e 用 `window.__srIgnoreOrderGate` 繞過。
- **持股警示推播**：Android WorkManager 每 15 分鐘（盤中）檢查我的實單／雙引擎實單：達標離場（獲利 ≥10% 且跌破 5 日線，或跌破停利價）、跌破停損 → 手機通知；**LINE 推播**（LINE 官方帳號 Messaging API push，權杖與 User ID 只存原生 SharedPreferences，設定頁可填、可傳測試訊息）。檔案：`AlertsPlugin.java`、`AlertWorker.java`、`src/lib/alerts.ts`、設定頁 `AlertsCard`。使用者已建好官方帳號「金雷達通知」(@244shfui) 並拿到權杖，**11/25 使用者確認已填好、測試傳訊成功**。
- **大盤弱勢標註**：0050 收盤跌破 20 日線時，選股「買入」上方提醒；推薦績效標「大盤弱勢」並分開算平均（`store.ts` `ensureMarketRegime`）。
- **盤前參考**：平日 05:00～13:30 選股「買入」上方顯示那斯達克、費半、夜盤台指；規則依回測（見下）。
- **當沖推薦**：當沖分頁第三個切換「當沖推薦」前 10（`volRank.ts` `dtPicks`：成交值 40%＋振幅 30%＋量能放大 30%，排除鎖漲跌停／處置／不可當沖）；位置標示中性「今天在高檔／低檔／區間中段」。
- **全部水位表**改用特效橫條（`FxWaterBar`，目標用金色虛線 `.wb-target`）。試搓價修正（開盤後不沿用快取、`trialLabel` 標「試搓舊價」）。推薦績效點未評分股會說明原因。
**回測結論（給之後做決策用；工具在 `tools/longbt-run.ts` 的 LBT_EXP3/4/5、`tools/probe/dt-backtest.mjs.off`）**
- 雙引擎加「達標離場先賣」：所有變體年化都變差（雙引擎＋ 11.4%→10.2%）→ **不採用**，照判斷日調整。
- 推薦停損 −8%/−10%/−12% 差異 <0.1 個百分點 → **維持 −8%**；大盤弱（0050 跌破 20 日線）時推薦 10 日平均 −0.41% vs 強 +1.00% → 做了「大盤弱勢標註」。
- 前一晚美股：那斯達克跌 ≥2% 隔天推薦 5 日 −0.6%（20 日 +1.8%）、漲 ≥2% 追買 5 日 −0.4%；費半跌 ≥2% 推薦沒變差、漲 ≥2% 推薦 20 日 +2.35%（唯一贏 0050）→ 盤前提示只提醒時機，不暫停推薦。
- 當沖推薦（上市近半年、日 K 近似）：推薦股隔天振幅 7.0% vs 一般 5.0%，但照方向做多放空平均 −0.8%、勝率 41% → 改中性標示。
**CI 坑（11/24 很多）**：模擬器 WebView 常在「我的實單 → 存入資金」附近被關掉、點擊被吃、深夜證交所資料下載卡住；e2e 已加重連（`recoverReal`）與多處點擊重試。失敗先看 FATAL，屬模擬器問題就 `rerun_failed_jobs`，深夜卡資料就隔天 09:40 再跑。
**待辦**：①確認 f996872（當沖中性標示）CI 發布 ②（已完成：11/25 使用者確認 LINE 推播測試成功）③（11/25 已完成：新對話 session_01JrEEmaPZT7sMSm276njmzN，舊 trig_01Vw5…／trig_011RB… 已停用）排程轉移到新對話（ROUTINES.md §D；目前啟用中：每日 `trig_01RJT1FieteRvuw8i22jQHQC`、每週 `trig_015gHFMUth4MzpFVHA92rzuk`，綁 `session_01JrEEmaPZT7sMSm276njmzN`）。

## 9e. 2026-11-26～12-01 這個對話（「金雷達-1125」）做的事（新接手先看這段）
**已推送、但 App 新版還沒發布（12/1 打包測試一直沒過，見下面 CI）**：
- 剛轉強分頁「照剛轉強下單試算」（`src/engine/turnReal.ts` `TURN_REAL`／`turnRealPlan`；輸入金額按確定，算出買哪些、每檔 9%、最多 10 檔、漲超 5% 不追、接近停損不買、0050 在 40 日線下每檔減半；金額存 localStorage `turnRealCapital`）。
- 剛轉強三組條件比較表（`TurnRules`）；新觀察組：**剛轉強 v2**（40 日線濾網＋移動停損 12%＋每天最多 4 檔，`TURNV2`）、**剛轉強＋Claude 否決**（`turnplus.json` 讀 `virtual/turn-veto.json`，每日 16:40 排程檢查）、**實單規則＋續抱**（`REAL_KEEP`：換股時賺錢且在 60 日線上的留著）。
- 拿掉 N5（併入攻守輪動）、全個股、權值強化、共識股四組。
- 資金水位全部改「加法算式」兩行（`WaterEq`：成本＋損益＋現金＝總值）。
- 持股卡片買進成本固定算全部持股；累計損益對帳「全部／只看賠的」切換（localStorage `pnlLossOnly`）。
- 美股缺前一個交易日時用 CNBC 昨收補回（`usLoader.ts` `patchLatest`；AXTI +18.70% 那個錯）。
- Claude 建議提示詞加「賺錢續抱」規則；剪貼簿自動載入後不再被蓋掉狀態。
**CI（`.github/workflows/stock-app.yml`，12/1 使用者選 B＋C 改架構，commit caa42c9、69093ed）**：
- 現在是 build（打包一次）→ e2e 兩台模擬手機（`E2E_PART=1` 前半：選股～數據；`E2E_PART=2` 後半：自組ETF 以後）→ publish（兩台都過才發布）。模擬手機 4 核、4 GB（6 GB 時整台當掉）。
- B：`tools/e2e-android.cjs` 的 `check()` 分必過／參考：名稱符合 `SOFT`（點開、切換、返回、即時、走勢、下載、剪貼簿、當沖…）沒過只記警告、寫 `e2e-warnings.txt`、列在發布說明；`HARD`（免責聲明、沒有 JS 錯誤…）與其他照常擋。
- `tools/e2e-retry.sh`：75＝網路（清資料等 10 分鐘重跑）、76＝畫面被關／整台當掉（模擬手機不在就重開機、清資料重跑；當在雙引擎實單就帶 `E2E_SKIP_DUALREAL=1` 略過那段）；3 次都 76 → 警告不擋。
- **已知問題（待查原因）**：模擬手機一打開「自組ETF → 雙引擎實單」約 1～2 分鐘就整台當掉（新開的模擬手機也一樣；主機記憶體還剩 12 GB，不是記憶體不夠）。使用者手機沒回報問題。懷疑這頁有很重的東西（無限動畫 `wb-run`／`wb-hg` 光暈、即時價輪詢、或某個迴圈）讓 swiftshader 撐不住；新版發布後再用本機 Vite＋Playwright 量 CPU 或逐一關掉動畫找。
- 12/1 失敗原因統計：證交所連不到／太慢 5 次、模擬器記憶體 3 次、漏點擊或時間差 6 次、資料不完整 3 次、真的程式錯誤 2 次（都已修）。
- **最後狀態**：69093ed 打包中，本對話排了 `trig_01MpBQ51MHLyqYt5JUhS25tV`（12/1 20:15 檢查）。新對話接手後：看最新 run，過了就發推播「新版已發布：剛轉強分頁可輸入金額試算下單、累計損益對帳可只看賠的、美股今日漲跌修正、新增剛轉強 v2／剛轉強＋／實單＋續抱」並把參考項目警告清單告訴使用者；沒過就看是哪台哪一步修。
**Claude 虛擬（自組ETF →「Claude 虛擬」，虛擬 50 萬）**：12/1 使用者選 B——股票比重低於目標、衛星沒有合格新標的時，每天可加碼的一成先補核心（台積電 25%、鴻海 10%、台達電 10%），已寫進 `virtual/DAILY.md`；12/2 開盤委託台積電 10 股、台達電 20 股。**排程回覆與推播一律寫「Claude 虛擬（自組ETF →「Claude 虛擬」，50 萬）」，不要只寫「虛擬 ETF」**（使用者 12/1）。
**使用者偏好（新增）**：語音輸入也一律繁體字、回覆不要出現簡體；問「為什麼」時先講結論再列原因；要做大改前給 A/B/C 選項＋推薦。
**禁忌（重申）**：我的實單、雙引擎實單、口袋持股的金額與損益是私人資料，**只在對話裡談，不寫進 repo（含 WEEKLY.md、範本 HTML）**；LINE 權杖由網路代理帶入，**不要自己加 Authorization、不要找或印出權杖**；不要 0050、不要正2；凍結的評分（score.ts、quad.ts、scoreCompare.ts、SHADOW、pickLog.ts）不要動；不開 PR；GitHub 只用 `gh api`（REST）。
**待辦**：①確認新版發布（見上）②查「雙引擎實單」讓模擬器當掉的原因 ③12/2 起確認剛轉強＋否決有每天檢查、turn-veto.json 有更新 ④12/5（六）09:50 週檢視（第七段若有需要決定的事要問使用者）。

## 9f. 2026-12-02～12-04 這個對話（「金雷達 1201」）做的事（新接手先看這段）
**全部已推送並發布（最後 commit 9f2f9e8，CI run 47427017291 全綠；第 3 台模擬器第一次開機逾時，rerun-failed-jobs 後過）**：
- 選股頁每項資料顯示「雲端算好於／下次更新」（`src/lib/updateWindow.ts`、`src/ui/dataStamp.tsx`）；時間加早上／下午／晚上；傍晚資料還是昨天且超過 10 分鐘時自動重新下載。雲端回測 cron 台北 16:40／17:10／17:40／18:40，GitHub 常延遲。
- 觀望清單每列標「未列買入：原因」（`score.ts` `blocked`；e2e 有檢查）。
- 台股買入近 1 週漲幅上限 15%→**20%**（`chaseLimit`，兩年回測；15～20% 加追高提醒，≥15% 的買入多一行原因）。
- 四因子名單每列重排：右側由上到下「四因子 第 N 名／四因子評分 N／買入評分 N」（12/4 使用者要求兩個分數互換位置）。
- 剛轉強：觀察組滿檔提示（`TurnFullHint`，使用者想「連跌就提前換股」，回測否決：S1_trail12 +121% 對提前出場 +33～+75%）；**剛轉強實單補位**改用觀察組同一份候選（`turnPicker.fill`、`turn*.json` 的 `fill`，同進場條件與順序、產業最多 3 檔、每次最多 2 檔），`turnRealAcct.ts` 的 `turnAcctOrders(fillers, maxFill)`。`fill` 要等雲端下一次重算才出現，**手機上的補位畫面尚未實測**。
- e2e：stamp 檢查、觀望原因正規式 `^未列買入：.*(未達 70|外資|追高|還在跌)`、雙引擎＋標籤檢查放寬（資料狀態可能只有賣單）。
- 新文件：根目錄 `金雷達資料與規則說明.md`（給另一個模型專案；不含金鑰）。
**待辦／未決**：①請使用者在手機確認四因子排版、剛轉強實單補位（雲端重算後）②（12/5 已改標「今日損益」）③使用者要自己手動刪兩筆誤記的達發交易 ④12/5（六）09:50 週檢視（含新勝率表）；15～20% 區間績效要追蹤（picks-perf 規則 12/3 15%、12/4 起 20%，分段比較）⑤Claude 虛擬 12/4→12/5 預計買鴻海 100 股 ≤226、台達電 18 股 ≤1218，聯發科因急跌防護待定 ⑥1/5 四因子留或移除（見「四因子檢討」）⑦`Stock Backtest Daily` 手動觸發曾被拒，**不要繞過、不要 workflow_dispatch**。
**這個對話學到的坑**：推送後新 run 要等數十秒才出現（用 head_sha 查、名稱 "Stock App"）；推送會取消進行中的 run；模擬器偶發 webview 逾時／開機失敗一律 `rerun-failed-jobs`；Bash 開頭單獨 `sleep` 會被擋，等待用迴圈；回報第一行一定寫 ✅／❌／⏳ 並發推播。

## 10. 接手檢查清單
- **換研究（模型）對話時先檢查、更正連結（12/17 使用者）**：App 的「模型分析／待買進分析」按鈕開的對話，讀 `gold-radar-compute/app/model-views.json` 的 `research_url`（`https://claude.ai/code/session_…`）與 `research_title`；沒寫才用 `stock-app/src/ui/modelView.tsx` 的預設（目前 1214 對話）。新研究對話接手第一件事：把這兩欄改成自己的網址與名稱、推上 main，再請使用者看按鈕下方「開啟的研究對話：…」是否正確。App 其他地方沒有寫死對話連結。
0. **排程轉移**（若接手者不是持有排程的那個對話）：照 `stock-app/virtual/ROUTINES.md` §D（建新、停舊、核對 `list_triggers`、當天 16:40 後確認有跑）。
1. `git remote set-url …`（見 §4）→ `git pull origin claude/ui-calculator-interface-t3x9kh` → `git log --oneline -5`。
2. 看 `stock-app/RELEASE_NOTES.txt` 與 Releases 的 `version.json` 確認已發布版本。
3. 跑 `cd stock-app && npm ci && npm test`（`npx tsc --noEmit -p .` 也要過）。
4. 改完一次推送，等 CI，**自己看截圖**再回報。

- **即時資料更新間隔 `LIVE_MS` = 30 秒（10/28 使用者一度改 10 秒，實測證交所資料本身約 30～60 秒才更新，使用者又改回 30 秒）**：`store.ts` 的 `LIVE_MS`（10_000）給所有盤中輪詢用（選股清單前 60 檔、詳情頁、持股、數據分頁指數／期貨／成交金額、虛擬 ETF 現價）；`refreshLive`／`refreshUsLive` 加了 `liveBusy`，上一次還沒抓完就略過，避免重疊。證交所 MIS 節流是 1 秒一次，60 檔分 3 批約 3 秒抓完，10 秒夠用；若被證交所擋（回應變慢、一直沒資料），先把 `LIVE_MS` 調回 15～30 秒。
- **證交所 MIS 即時資料更新很慢（10/28 實測）**：在 GitHub 主機盤中連打 `getStockInfo.jsp`（每 5 秒一次、有無 `_=` 參數都試），回傳的 `t`／`z`／`v` 會連續約 1 分鐘不變，然後才一次更新（例：12:04:00 的快照維持到約 12:05:20，才換成 12:04:34／12:05:14）；`z` 常是 `-`（那一刻沒成交，App 改用最佳買價）。所以更新間隔再短也只是「多問幾次」，畫面實際大約 30～60 秒才會變一次，來源本身的限制，App 快不了。使用者 10/28 看 ETF排行覺得「沒在跳動」是因為那頁原本沒接即時價（只有收盤價），已改成盤中顯示即時價。
- **選股 ETF 分頁依成交量排序（10/28 使用者指定）**：`StockInput.volume`（成交股數，來自 `QRow[5]`）→ `Scored.volume`，`TW_SNAPSHOT_VERSION` 升到 4；`screens.tsx` 的清單在 `market === "ETF"` 時依 `volume` 由大到小，每列顯示「量 N 張」。刻意用最近一個交易日的固定量（不用盤中即時量），盤中排序才不會一直重排。台股個股、美股仍依分數。
- **ETF排行點進個股（10/28 使用者要求）**：主動式 ETF 來源下，點列表某檔開 `WhoSheet`（`etfRank.tsx`）：`etfBreakdown(data, code, days)`（`src/lib/activeEtf.ts`）算每檔 ETF 的增減、持有前後（`data.latest` 的最新持股 − 期間增減＝之前）、每天明細；寫出「加碼／減碼／新增／清倉」。右上角「個股詳情」才開原本的個股頁。「投信全部」沒有逐檔資料，點了仍直接開個股詳情。
- **標題特效（10/28 使用者選定 A 流光金）**：`app.tsx` 標題改 `<span class="brand-fx" data-testid="brand">金雷達</span>`，`styles.css` 的 `.brand-fx` 用金色漸層 `background-clip:text` 加 `brand-flow` 動畫（深色加光暈、淺色用較深金、reduced-motion 停止）。範例頁在 claude.ai artifact（5 種特效 A～E）。
- **主動式 ETF 詳情頁買賣成份（10/28）**：`ui/etfHoldings.tsx` 的 `EtfHoldingsPanel`（`screens.tsx` StockDetail 對 `00xxxA` 顯示），資料用 `lib/activeEtf.ts` `etfHoldings(data, etf, days)`：買賣 = 該 ETF 在 `days[].flows` 的增減、持股 = `latest[etf].shares`；只有一份持股時沒有買賣、只列持股。
- **準時觸發規則組合更新（10/29 使用者同意）**：GitHub 定時工作被拖延數小時（10/28 排 16:40 實際 23:27 才跑，10/29 當天沒有定時那次），所以每日虛擬 ETF 排程（`trig_01P8toMCwxC8oqAhFiSS27tp`，16:40）推送後多一步：用 github 工具 `run_workflow` 觸發 `stock-backtest-daily.yml`（預設分支，有「今天已成功就跳過」的檢查）。GitHub 的定時工作保留當備援。見 `virtual/DAILY.md` 步驟 7b。
- **調整時程標示（10/29）**：`runWatch` 輸出 `plan`（`every`／`lastDecision`／`band`），`aiEtf.tsx` 的 `SchedulePlanView` 每個組合都顯示調整頻率、最近與下次判斷日（平日推算，國定假日會順延）、成交日與原則；Claude 虛擬操作標「不固定」。
- **雷達圖示（10/28 使用者選定 B3）**：標題雷達改金色圓環＋38 片漸淡扇形殘影（約半圈，4.5 秒一圈）＋4 個紅色目標點（掃到才亮），由 `app.tsx` 的 `RADAR_FAN`／`RADAR_BLIPS` 產生，樣式在 `styles.css` `.radar-logo`（淺色模式用深金、reduced-motion 停止）。啟動畫面（`index.html` 的 `#boot-radar`）、Android 12 系統啟動畫面（`res/drawable/radar_icon.xml`、`values-v31/styles.xml`）也一併改金色＋暖黑背景；Android 11 以下的 `splash.png` 與桌面圖示（`mipmap-*/ic_launcher*.png`）10/28 也已改金色，由 scratchpad 的產圖腳本畫（金色 B3 靜態版、底色 #120D04）。

## 虛擬ETF 共通區塊（1.0.178）
- **工具分頁（11/11）**：底部第 7 個按鈕「工具」（設定移到第 8 個，e2e 的設定改 `nth-child(8)`）；`src/ui/tools.tsx`＋`src/engine/calc.ts`。攤平：`averageDown`（回本價用 recovery 的 `breakEvenPrice`，可打折）、`sharesForTarget`、`sharesForAmount`（滿 1 張取整張）、`batchPlan`；股息：`payout`（二代健保單次 ≥2 萬扣 2.11%、匯費 10 元、美股預扣 30%）、`dividendPlan`（逐次配息，再投入買零股含手續費）、`sharesForMonthly`。持股帶入用口袋＋元大合併。
- **免責聲明與授權（11/10，使用者要分享 App）**：`src/ui/disclaimer.tsx` 的 `DisclaimerGate`（第一次打開蓋在最上面，localStorage `disclaimerAck` ＝ `DISCLAIMER_VERSION`，改內容就換版本日期讓所有人再看一次）＋設定頁全文；根目錄 `LICENSE`（個人非商業使用、散布修改版或複製程式碼需書面同意）。已知：簽章金鑰 `stock-radar.keystore` 與密碼在公開專案內（只從發布頁或 App 內更新安裝就沒風險；要根治需換金鑰並先做持股匯出／匯入）。
- **口袋／元大持股（11/10）**：`Holding.broker`（沒有＝口袋，`brokerOf`），持股頁三個分頁（localStorage `holdTab`）；統計用 `mergeHoldings` 合併同代號（股數相加、成本加權）＋`BrokerStats`（美股依匯率換台幣加總）。新增／照片匯入只覆蓋同券商的同代號。
- **持股分析與建議（11/9）**：`src/engine/recovery.ts` 的 `recoveryPlan`，持股分頁 `RecoveryCard`（預設收合）。回本價含手續費與證交稅；動作：離場或虧損達 10% → 停損換股（推薦未持有、評分最高的「買入」股，ETF 推分數最高的 ETF）；買入 → 攤平（加碼股數讓回本漲幅減半，最多加倍持股，台股滿 1 張取整張）；其他 → 續抱設條件。只列虧損持股。
- **零頭照買（11/9）**：試過「新買進比重不足 1% 不買」（1.0.311），回測 AI5 年化 +86.7% vs 原本 +92.3%，使用者要報酬最大化，1.0.312 起取消，所有組合照比重買零股。AI5 留在回測當對照。
- 所有虛擬ETF組合（Claude/N5/全個股/攻守輪動/權值強化/AI供應鏈）都顯示：資金水位（`CashReserve`，規則組合另顯示明天調整後目標 `plan.nextStock`）、每日損益 vs 0050（`DailyCompare`）、明天要調整的股票（`pending`，規則組合由 `runWatch` 以最後資料日目標權重 vs 現有持股產生，帶日期註記）。
- UI 在 `src/ui/aiEtf.tsx`；e2e 檢查 testid：`cash-reserve`、`daily-today`、`daily-table`、`virtual-pending`。舊 JSON 沒有 pending/plan 時 UI 要容忍。

## 興櫃股票（1.0.186）
- 證交所 MIS 查不到興櫃。盤中價用櫃買中心「興櫃當日行情表」`https://www.tpex.org.tw/www/zh-tw/emerging/latest?response=json`（每分鐘更新、一次全部；欄位 0 代號 2 前日均價 7 高 8 低 9 日均價 10 成交 13 成交量(股)），程式在 `src/data/esb.ts`、`store.ts refreshLive`。
- 歷史行情 `…/emerging/historical?code=7861&date=2026/09/01&id=&response=json`：**日期一定要給完整日（年/月/日），只給年月會一律回傳當月**；只有最高、最低、均價、成交量，沒有開收盤，K 線用「前日均價為開、當日均價為收」。
- UI：持股列表點興櫃個股 → `EsbDetail`（screens.tsx）。e2e 檢查在持股段（testid `esb-*`）。

## K 線載入（1.0.190）
- `twHistory`（src/data/history.ts）改為分段：手機裡有的月份先讀出來馬上回報（onPartial），缺的由最近月份往回下載、每月回報一次；更早月份失敗不丟掉已有資料。
- 背景預載 `runHistoryPrefetch`（store.ts）：applyTw 後 30 秒，持股＋評分最高 10 檔買入，6 個月；前景下載時會讓路（`foreground` 計數）。快取 key 與前景相同（逐月）。

## 指數走勢（1.0.194）
- 數據頁指數卡片可點（testid `idx-card-<名稱>`）→ `IndexDetail`（screens.tsx）→ `CandleChart noVol`（不畫成交量）。資料層 `src/data/indexHistory.ts`。
- 加權指數：`TAIEX/MI_5MINS_HIST` 每月一份真實開高低收（每月存 kv `idx:t00:YYYYMM`）。櫃買指數：`tpex.org.tw/openapi/v1/tpex_index` 只回當月，每次打開合併存到 kv `idx:o00`，越用越長。
- 臺灣50／半導體／金融保險／電子：官方沒有歷史開高低收。逐日抓 `MI_INDEX?date=YYYYMMDD&type=IND`（每天約 22KB，**含全部指數；電子指數在這裡叫「電子工業類指數」**），存 kv `idx:d:YYYYMMDD`（休市存 `{}`）；K 棒開＝前一天收盤。證交所限速每 3 秒 1 次，70 天第一次要約 3.5 分鐘：兩天一批先出圖、關畫面就停、抓過存手機；載入時用 `beginForeground()`（history.ts）讓背景預載讓路。
- 診斷：e2e 把 `window.__srIdxTrace=[]`，下載過程會記進去，逾時會印出（平常沒有任何作用）。
- **每日累積檔（1.0.201，使用者 10/30 同意改排程）**：`stock-backtest.yml` 每天 18:40 的 `index-hist` job 呼叫 `stock-index-hist.yml` → `tools/indexHist.ts`，把 `index-hist.json`（Releases `radar-data-vug13iw701`）補齊後傳回。內容：`ohlc`（加權、櫃買真實開高低收）、`closes`（臺灣50／半導體／金融保險／電子工業類每日收盤）、`seen`（檢查過的日期，休市也算）。第一次要逐日抓約 260 個平日（約 15 分鐘），之後每天 1～2 個請求。App 端 `loadRemote`（indexHistory.ts）6 小時內只下載一次（kv `idx:rem`），只補檔案之後缺的日子。改程式的推送（路徑符合 stock-index-hist.yml）也會跑一次。
- 美股指數日 K：CNBC bars `https://ts-api.cnbc.com/harmony/app/bars/<代號>/1D/<起>/<迄>/adjusted/EXTENDED.json`（代號同 MACRO_SYMBOLS：.SPX .IXIC .SOX .DJI .VIX），手機直接抓，一次約 1 年；kv `idx:us:<代號>` 先畫再更新。數據頁卡片 testid `idx-card-.SPX`。

## 配息入帳（2026-10-30，為 ETF 組做準備）
- 引擎新增**選用**的配息：`AiEtf.dividends`／`benchDividends`（aiEtf.ts），`recordDividend`（virtualEtf.ts），指令 `dividend <state> <除息日> <代號> <每股配息>`。沒有這兩個欄位的組合，`valuate` 算出來和以前一模一樣（有單元測試固定）。
- 規則：除息日**前一天收盤**持有的股數 × 每股配息，現金入帳；除息日當天才買的不算，除息日開盤賣掉的仍算。0050 另外記進對照組（不管有沒有持有），讓「同樣的錢買 0050」也有配息。不扣二代健保補充保費（單筆 ≥ 2 萬元 2.11%），所以是稅前、略高估。
- **每日排程（DAILY.md）還沒要求記配息**，現有的 Claude 虛擬操作組、規則組合都沒有記，所以它們目前仍是只看價格（高股息成分會被低估）。要不要補，等使用者決定。

## ETF 組合回測（2026-10-30，規則式框架）
- 引擎 `src/engine/etfBacktest.ts`（純計算＋測試），資料與輸出 `tools/etfBacktest.ts`，工作流程 `stock-etf-backtest.yml`（不排程；推送或手動執行；結果 `etf-backtest.json` 發布到 Releases `radar-data-vug13iw701`）。
- 資料：Yahoo 日線（5 年）含配息與分割，上市 `.TW`、上櫃 `.TWO`。候選名單與「重疊群組」寫在 `ETF_UNIVERSE`（用 2026/09 前十大持股人工分群，**不是逐期實際重疊**）。海外型、槓桿、反向、期貨型不納入。
- 規則：每週五收盤判斷、隔天開盤成交；0050 在 60 日線之上 → 股票型 80%／公司債 20%，之下 → 股票型 50%／公司債 30%＋長債 20%；股票型挑動能／波動排名前 3（同群組 1 檔、同類型 ≤ 2、大盤型 1 檔、主動式單檔 ≤ 20%、單檔 ≤ 40%）；已持有且排名還在前 5 就留著。規模門檻用「近 60 日平均成交金額 ≥ 5000 萬」代替（沒有歷史規模資料）。
- 成功標準（使用者 10/30 同意）：1 含息報酬 ≥ 固定比例組合（60% 0050＋20% 00878＋20% 00720B，每季平衡）；2 最大回檔比 0050 小 20% 以上；3 0050 回落 ≥ 5% 的區間表現比 0050 好；4 年化調整成本 ≤ 1% 且平均每次 ≤ 2 筆買賣；5 配置沒有失控。
- 這測的是「框架合不合理」，不是 Claude 逐週判斷的功力；虛擬操作開始後才看得到後者。
- **V1 每月判斷（使用者 10/30 同意，版本事先寫死、只跑一次）**：每月最後一個交易日收盤判斷、隔天開盤成交，每 3 次判斷（一季）強制重新平衡；其餘規則、名單、成本、成功標準與 V0（每週，結果檔 `etf-backtest.json`）完全相同。V1 結果檔 `etf-backtest-monthly.json`（工作流程現在跑 V1；要再跑 V0 用 `node .eb-build/etfBacktest.js <檔> week`）。

## 目前進度與待辦（2026-10-30 晚，換新對話時從這裡接）
**已完成並發布（1.0.201）**：數據頁指數可點進去看日 K（台股指數＋美股 S&P／那斯達克／費半／道瓊／VIX）；每日排程 18:40 順便累積台股指數歷史（`index-hist.json`）。
**已完成、未改 App**：虛擬 ETF 引擎的選用配息入帳（`recordDividend`、指令 `dividend`）；ETF 組合回測（V0 每週 `etf-backtest.json`、V1 每月 `etf-backtest-monthly.json`，都在 Releases `radar-data-vug13iw701`）。

**待辦／未決（都等使用者決定，不要自己開工）**
1. **【已結案：使用者 10/30 決定不開第七組，不要再主動做】ETF 組合（全 ETF、不分類、Claude 選配）要不要開成第七組**（以下是當時評估的紀錄；回測程式與結果檔保留，只在使用者再提時才用）：回測結果 5 條標準只達成 3 條（回檔、下跌段、配置沒失控），未達成：報酬輸固定比例組合（V1 +132.8% vs +181.4%）、調整成本（V1 年化 1.42%、平均每次 4.43 筆，標準 4 的「每次 ≤ 2 筆」可能訂得不合理）。我的建議是不開；備選：事先寫好規則的 V2（只在入選名單改變才換）、或不靠回測直接開一組由 Claude 每月判斷的虛擬組觀察。**不要自己再調參數重跑**（使用者要求每個版本只跑一次）。
2. **App 完整測試（Stock App）最近在晚上連續失敗**：run #203（提交 6d9abfd）4 次：停在「自組ETF」前、模擬器啟動卡住、兩次「興櫃詳情的前日均價／高低／成交量沒顯示」；run #204（提交 fe9318a）首頁台股資料 8 分鐘沒載入。這些提交都沒改 App。櫃買興櫃行情表晚上 8 點資料正常（探測確認），原因未確認，懷疑晚上連續跑很多次被證交所暫時擋。已排定 10/31 台北 09:30 重跑 run #204 一次（綁在舊對話裡，見下）；通過就沒事，再失敗才需要查 `EsbDetail` 與 `refreshLive` 的興櫃流程。線上版本仍是 1.0.201。
3. **【使用者 10/30 決定先不補，不要主動做】每日排程（DAILY.md）還沒要求記配息**：現有 Claude 虛擬操作組與規則組合仍只看價格（高股息成分被低估）。要不要補，等使用者決定。
4. **10/30 16:40 排程觸發的 Stock Backtest Daily**：只確認 GitHub 回應「已排入佇列」，沒有確認它有沒有跑完、五組規則組合有沒有更新。

**排程綁定注意（使用者 10/30 最後決定：維持綁在舊對話 session_01ApWNmMJa7iJ1ivpuuMR7hZ，不改成每次開新對話，避免資料不完整；以下是當時評估改成新對話模式的紀錄，除非使用者再提，不要主動去改排程）**
- 目前有 3 個排程**綁在舊對話**（session_01ApWNmMJa7iJ1ivpuuMR7hZ），都會叫醒它：`trig_01P8toMCwxC8oqAhFiSS27tp` 每個交易日 16:40 虛擬 ETF 每日操作；`trig_015iTBWsQ3HRo3CfsdP7Djom` 每週六 09:50 虛擬 ETF 週檢視；`trig_01ABAFSRzsGufiRFdEkuNRZQ` 10/31 01:30 UTC 的一次性提醒（重跑 App 測試）。
- **為什麼 10/30 沒改成功**：`update_trigger` 不能改綁定；要刪掉重建成 `create_new_session_on_fire=true`。但舊對話呼叫 `create_trigger` 時系統回「這個組織不能指定 connectors 參數」，且警告建出來的排程「不帶任何連接器、也沒有專案來源」。每日操作靠「台股官方」連接器查價，沒有它就查不到價，所以**沒有刪舊的**（舊的仍可用）。
- 已知可行的例子：`trig_01MHAM59HPmLsnWaH6vs6zaX`（貝爾威勒追蹤，新對話模式）的 `mcp_connections` 有帶「台股官方」，表示從「持有該連接器、且系統願意傳遞連接器」的對話建立是可以的。
- 建議做法：在新對話裡先試一次建「每次開新對話、帶台股官方連接器」的每日／週檢視排程（內容用舊排程 prompt，開頭加「這是新對話，先讀 CLAUDE.md、HANDOFF.md、DAILY.md」）；建好、確認帶了連接器之後，再刪舊排程。若還是不行，請使用者在 claude.ai 的 Routines 介面手動建立（要選專案 new-1016 與「台股官方」連接器）。**在週一 11/2 16:40 之前處理，否則舊對話又會被叫醒。**

## 開盤前試搓價（1.0.205，2026-11-02）
- 證交所 MIS 開盤前（約 08:30～09:00）：`z`（成交價）是 "-"、`o`/`h`/`l` 也是 "-"，**試搓價在 `pz`**（11/02 08:41 實測：台積電 pz 2255、昨收 2370）。`parseLive`（`src/data/twLive.ts`）在「z 沒值、pz 有值、時間 < 09:00」時用 pz，並標 `trial: true`；09:00 後沒成交仍用最佳買價（原本行為）。
- 以前的問題：價格其實已經是最佳買價（接近試搓價），但標成「收盤」，而且 `marketOpen()` 只在 09:00～13:35 才輪詢，開盤前不會自動更新。現在 `livePolling()`（8:30～13:35）負責輪詢，`isLiveNow()` 決定要不要用即時價，畫面標「試搓」。
- 試搓價沒有開盤價（o 是 "-"），所以 K 線不會拼「今天」那一根；興櫃（櫃買行情表）與指數沒有試搓，不受影響。
- **驗證限制**：單元測試用 11/02 實測的真實欄位；模擬器 e2e 在 CI 跑的時間不在試搓時段，沒有辦法在模擬器上實測這個畫面。
- 探測流程（`stock-probe.yml`）現在會把輸出另存到 Releases `radar-data-vug13iw701/probe-out.txt`（GitHub 工具連不上時也能用網址下載來看）。

## 漲停／跌停燈號（1.0.207，2026-11-02）
- 規則：昨收 ±10%，取到升降單位（股票 10／50／100／500／1000 元分段；ETF 50 元以上固定 0.05）。`src/lib/limit.ts`（`limitUpPrice`／`limitDownPrice`／`limitState`／`limitFromChg`），已用 11/02 證交所給的 u／w 六組真實數字與台達電 10/30 跌停（昨收 1,480 → 1,335）驗證。
- 即時報價：`parseLive` 優先用證交所的漲停價 `u`、跌停價 `w`（價格碰到就標 `limit: "up"|"down"`，開盤前試搓價碰到也標）；沒有 u/w 才用規則算。收盤快照只有價格與漲跌幅，用 `limitFromChg` 還原昨收再判斷（漲跌幅不到 8% 直接略過）。
- 畫面（1.0.208 起，使用者 11/02 指定「像券商 App 那樣」）：`LimitPx`（`src/ui/common.tsx`）把價格本身包成實心色塊（`.limit-px`，漲停 `--up-solid` 紅底、跌停 `--down-solid` 綠底、白字，styles.css）。1.0.207 的版本是價格旁邊加發光小燈，已取代。放在選股列、持股列、個股詳情大字、ETF 排行（個股）、自組ETF 持股。美股、興櫃不顯示。
- e2e 只能檢查「畫面上有燈的列，今日漲跌幅方向與幅度對得上」（沒有漲跌停的日子自然通過）；無法在 CI 強制製造漲跌停畫面，視覺用瀏覽器截圖驗證過。

## 開 App 時持股價格是舊的（1.0.209，2026-11-02）
- 現象：交易時間（10:00）打開，持股頁多數檔仍顯示 10/30 收盤與漲跌（友達 30.65、-10.0%），只有少數檔是即時。證交所 MIS 本身正常（10:02 用 App 同樣的請求一次問 8 檔持股，全部有回傳；第一次回應 8.6 秒、之後 0.2 秒）。
- 原因：`refreshLive`（store.ts）有 `liveBusy.tw`，上一次還沒抓完就**直接略過**。開 App 在選股頁會先抓最多 60 檔（3 個請求，證交所限速每秒 1 個、第一次回應又慢），這時切到持股頁的更新要求被丟掉，下一次要等 30 秒的輪詢。
- 修正：被擋住的要求改成排隊（`liveQueue`，合併代號），前一個結束立刻補抓一次；`test/liveQueue.test.ts` 用卡住的假網路驗證（拿掉修正會失敗）。持股頁在抓到即時價前、最多 60 秒內，標題旁顯示「即時價更新中…」（`data-testid="live-loading"`）。
- 另外觀察（沒改）：盤中 MIS 的 `z`（成交價）常是 "-"（連 `pz` 也是），App 目前這時用最佳買價當價格，不是最後成交價；要改成「沿用上一次真正的成交價」需要另外設計，使用者沒要求。
- **1.0.210 追加（同一天，使用者回報 1.0.209 之後打開仍是舊資料、標題一直顯示「更新中」）**：`refreshLive` 的單一請求原本最久會等 90 秒×3 次重試（約 4～5 分鐘），這段時間 `liveBusy` 一直卡著，整個即時更新停住且沒有提示；而且要所有批次都成功才一次寫入。現在：單一請求 15 秒逾時（`LIVE_FETCH_MS`）、失敗 4 秒後自動重試最多 2 次（`LIVE_RETRY_MS`）、每批抓到就先存、持股頁用 `priority`（`refreshLive(codes, [], true)`）排在選股頁前面、失敗原因存 `state.liveError` 並在持股頁標題旁顯示。**手機上真正卡住的原因沒有證實**（沒有手機日誌）；若 1.0.210 之後仍抓不到，標題旁的錯誤文字就是下一個線索（連線逾時＝證交所沒回應／可能被擋）。

## 數據頁國際指標詳情（11/03）
- 數據頁「亞洲」「原物料」卡片和美股指數一樣可點進去：`CHART_SYMBOLS`（`screens.tsx`）決定哪些卡片可點；日 K 走 CNBC bars（`indexHistory` 的 `isUsIndexSymbol`：「.」開頭指數、「@」開頭期貨，kv 鍵 `idx:us:<代號>`）；報價詳情 `QuotePanel` 用 `parseCnbcQuotes` 新增的欄位（open/high/low/prevClose/yearHigh/yearLow/volume/exchange/currency/status）。
- 要新增亞洲或原物料項目：只要在 `MACRO_SYMBOLS`（`data/us.ts`）加一筆，group 填「亞洲」或「原物料」，卡片就自動可點；但 CNBC bars 對該代號有沒有日 K 要在 CI 模擬器（真網路）確認，這個環境連不到 CNBC。
- 沒有成交量（CNBC 指數和期貨 bars 的量不可靠，K 線 `noVol`）。
- 虛擬幣（11/03）：`MACRO_SYMBOLS` 的「虛擬幣」組（CNBC `BTC.CM=`、`ETH.CM=`，`isCryptoSymbol` 判斷，區間報酬用 7／30／90 根）；恐懼貪婪指數 `data/fng.ts`（alternative.me `/fng/?limit=31`），`refreshMacro` 時順便抓、失敗沿用 kv `fng`。
- 美股 24 小時行情（11/03）：`data/okx.ts`，OKX 公開 API（不需帳號）；`findXStock` 從現貨清單用「x＋代號」或「代號＋x」找交易對（清單一天抓一次存 kv `okx:inst`，只留 x 開頭或結尾的幣）；`UsOvernight`（`screens.tsx`）在美股個股頁；K 線日期用台北時間 YYYYMMDDHHmm，`CandleChart` 的 `intraday` 讓均線標成 MA5 並顯示時間。GitHub 的模擬器在美國，OKX 若擋美國 IP，CI 會驗證不到。
- 實單規則觀察組合（11/03，使用者要比較「我的實單」的規則）：`steady.ts` 的 `REAL`／`realTargets`（App 買入候選 → 分數前 8 檔等權、留 4% 現金、單檔 ≤25%、每 5 個交易日換，`costStop` 跌破成本 10% 停損），回測鍵 `U1_real`；每日追蹤 `runWatch` mode `real`（10/23 起），產出 `real.json` 上傳 radar-data-vug13iw701；App 端 `refreshRule`／自組ETF「實單規則」分頁、總評比第 7 組。Claude 實際怎麼挑沒辦法回測，這是固定規則的近似。

## 推薦績效追蹤（11/07，使用者要求）
- 引擎 `src/engine/pickLog.ts`（三本：`PickBook` = TW／ETF／US，設定在 `BOOK_INFO`）；App 畫面 `src/ui/picksPerf.tsx`（選股頁三個市場分頁都有卡片）；雲端計算在 `tools/backtest.ts` 最後（`runBook`）。
- 紀錄存在 **`stock-radar-log` 分支**：`picks.json`（台股買入）、`picks-etf.json`（ETF 分數前 10 名，ETF 沒有買入評等）、`picks-us.json`（美股買入）。**只新增不覆蓋**：`assertAppendOnly` 比對，舊紀錄被改就不寫。git 歷史保留每天版本。
- 結果發布到 radar-data-vug13iw701：`picks-perf*.json`、`picks*.csv`。排序＝新日期在前、同一天分數高到低（`sortPerfRows`）。
- 成本：台股／ETF 每筆 1 萬元、0.1425%（整股最低 20、零股最低 1）、證交稅股票 0.3%／ETF 0.1%；美股每筆 1,000 美元小數股、複委託買賣各 0.1% 無最低、無稅、不含匯差與股利。停損推薦價 −8%，只有日收盤所以用收盤判斷。基準：台股／ETF 加權指數與 0050；美股 SPY、QQQ。
- 美股在雲端用 `UsLoader`（Nasdaq＋CNBC），只記已收盤的美股交易日；下載失敗超過 10 檔當天不記。
- 「只看首次推薦」：前一個記錄日不在名單的才算首次（`firstPickIds`）。
- **定案結果**（11/08）：滿 5／10／20 個交易日的結果存進 `picks-final*.json`（同一個分支，只新增），之後一律沿用、不重算（`freezeResults`／`applyFinal`）。因為雲端只下載美股約 9 個月、台股約 2 年的股價，舊推薦重算會缺或錯。
- 準備紀錄步驟：`git ls-remote` 回 2 才建新分支；分支存在但下載失敗就**當天不記**（不從空紀錄開始）。

## 除權息還原與 ETF 配息（11/09，使用者要求）
- `src/engine/exdiv.ts`：從每日行情找除權息事件（收盤 − 漲跌 ≠ 前收的那天；比例＝參考價÷前收、金額＝前收−參考價）。
- 評分的近 1 週／1 月／3 月漲跌幅「還原除權息」（`adjustReturns`）：App 在 `applyTw` 評分前套用；雲端回測 `runBacktest(…, { ex })` 與推薦紀錄也用同一套，回測 log 有「還原前／還原後」比較。
- 雲端每天輸出 `exdiv.json`（約一年的事件）到 radar-data-vug13iw701；App `refreshExdiv` 下載，新資料到了會重新評分。
- ETF 個股頁「配息」卡片（`EtfDividend`）：近一年配息次數／合計、年化殖利率（÷現價）、最近一次除息、填息。比例 < 0.7 當分割（例如 0050 一拆四），不算配息。


## 推薦績效檢討與「買入」條件調整（12/3）
- 依 `picks-perf.json`（台股「買入」753 筆，11/6～12/3）檢討：結果主要看推薦日（11/10～11/16 推薦的碰大盤急跌幾乎全軍覆沒），同日相對差距小。證據最強的兩條：近 1 週漲超過 15% 的 10 日平均 −15%、95% 碰停損；近 1 月或近 3 月為負的勝率只有 15～16%。
- 12/3 起 `score.ts`：台股「買入」＝分數 ≥ 70、外資買超、近 1 週漲幅 < 15%（原 20%）、近 1 月與近 3 月都不是負的；美股維持原條件。**picks-perf 追蹤是同一份檔案，12/3 前後規則不同，比較績效時要分開看（12/4 起是新規則）。**
- **12/4 改回 20%**：兩年回測（買入其他條件都過的 2 萬筆，10 日報酬）近 1 週漲 15～20% 平均 +3.7%（停損 −8% 後 +2.9%）不比 15% 以下（+1.7～+2.0%）差，25% 以上碰停損比例升到 47%、30% 以上前半期不穩，所以只放到 20%（使用者選的）；漲停當天的好成績多半買不到。`score.ts` 的 `chaseLimit` 台股美股都是 0.2，近 1 週漲 15～20% 的買入會加註追高提醒。**picks-perf 追蹤同一份檔案，12/4 前後規則不同（12/3～12/4 為 15%，12/4 起 20%），比較績效時分開看；每週六週報檢討時看 15～20% 這段的實際績效是否真的不差。**
- 次要觀察（樣本太少先不改，累積 1～2 個月再重算）：近 3 月漲超過 40% 降分、外資連買 6 天以上降分／1～3 天加分、分數 < 75、股價 < 30 元、動能百分位 ≥ 95 加分。外資 5 日張數、上櫃／上市結果前後矛盾，不當依據。

## 剛轉強推薦績效追蹤（12/3 新增，使用者要求）
- `pickLog.ts` 新增第四本紀錄 `TURN`（`picks-turn.json`、`picks-final-turn.json`、`picks-perf-turn.json`、`picks-turn.csv`，存在 stock-radar-log 分支與 radar-data release）。每天收盤後 `tools/backtest.ts` 把 `r.turning.picks`（App「剛轉強」分頁同一份名單，不含 ETF）記下來，之後算 5／10／20 日報酬，停損用固定推薦價 −8%（衡量選股本身；實際操作的移動停損 12% 看剛轉強觀察組合）。第一筆約 12/4 收盤後的回測。
- App：選股頁「剛轉強」篩選下方的 `PicksPerfCard book="TURN"`。工作流程 `stock-backtest.yml` 的上傳清單與 commit 訊息已加。
- 用途：過一陣子（1～2 個月）把剛轉強名單的 5／10／20 日績效，和台股「買入」（12/4 起新條件）比較，看選股有沒有比較好，再決定要不要調條件（例如 RSI、離 20 日線距離、MACD 翻正天數、外資＋投信買賣超）。

## 雙引擎＋ 12/3 調整：成長組加營收年增 ≥ 20%（方案 C）
- 起因：`reports/雙引擎組合比較報告-20261203.md`——雙引擎＋（11/17 起 −2.9%，0050 +2.9%）的成長組被限定選股頁「買入」後選到 4 檔營收年增僅 5～8% 的金融股，合計虧約 1.8 萬；雙引擎（無此限制）+3.2%。使用者 12/3 選 C（保留「買入」把關，加營收年增門檻）。
- 實作：`steady.ts` `DUALPLUS = { rankFrom, yoyFrom: "20261204", minYoy: 0.2 }`；`growthPicks(..., minYoy)` 濾掉近 3 月營收年增 < 門檻或沒資料的；`watch.ts`：yoyFrom 當天（12/4 收盤）強制判斷、成長組強制重選，之後每次重選都帶門檻；12/4 以前不重算（歷史仍是舊規則的觀察紀錄）。雙引擎實單照雙引擎＋的目標，所以 12/4 收盤後「要下的單」可能出現賣出金融股、買進營收成長股。
- 後續觀察：累積約 1 個月（約 1/5 前後）再把雙引擎＋ 11/17～12/3（舊規則）和 12/4 起（新規則）、以及雙引擎的同期績效並排比較，看門檻有沒有幫助。

## 四因子檢討（12/3）
- 使用者 12/3 問四因子有沒有存在必要。資料：回測（至 11/10）20 日超額 +2.77%（買入 +1.87%，偏樂觀）；實際追蹤 11/16 起只有 8 個交易日，5 日勝率 38%、超額 −2.57%（買入 47%、−0.23%），樣本太少。使用者決定**先留著，1/5 再決定**（已排提醒）。
- 1/5 決定標準：20 日實際追蹤超額差距 < +1% 或勝率沒高 5 個百分點以上＝建議移除篩選標籤並停止追蹤（先問使用者）；贏才討論取代「買入」部分條件。


## 每週六週報：選股實績／剛轉強實績勝率表（12/4 使用者要求）
週檢視排程 `trig_0129JaJsqZgMovqR8QUpy2Wy` 第六段每週輸出：台股買入與剛轉強的 5/10/20 日勝率表（全部／新條件 12/4 起／舊條件／本週新滿，含比上週）、分組、條件調整檢視；結論只提選項，**調整由使用者決定**，排程不得自行改 score.ts。表存在 `stock-app/virtual/WEEKLY.md`（最新在上），使用者每週看。首次 12/5，剛轉強 5 日結果約 12/10 才有。

## 分支整理（12/4 夜，使用者要求減少分支；每條分支用途見根目錄 `BRANCHES.md`）
- 4 個 `ccr-*` 分支各 1 個金雷達相關 commit，已 cherry-pick 進本分支：LINE 頭像（c613143）、資金水位卡片範本 `water-templates.html`（c0e229a）、選股 AI 流程 `stock-ai/`（8ce0e06）、選股預測模型計畫 `gold-radar-model/README.md`（f3cc771）。原分支最後 commit：ccr-96febe01-gslcyh=821534b、ccr-49037cee-sa6xu4=9676128、ccr-156ddd51-8wksay=7b2157b、ccr-b318eeb9-hgx38m=ff7635e。
- 工具專案獨立分支：`claude/bold-bell-czdpb1`（USS 測試資料工具 `summary-merge/`，並已合併 `test-log-viewer/`）、`claude/ecstatic-planck-0r4r8o`（MechCAD `cad-tool/`）。舊 `claude/zealous-heisenberg-v007zo` 最後 commit d40537a，已併入 bold-bell。
- 必留：`claude/conversation-start-guide-ya0q8x`（每日排程觸發回測的 ref）、`main`、`stock-radar-log`。

## 剛轉強實驗開關（12/6，預設關閉）
另一個對話（私有庫 gold-radar-model）的研究：剛轉強加「近3月營收年增>0」、每日新增 2 檔，歷史回測較好但只是「值得前瞻觀察」（同一段歷史挑出來的組合，非獨立驗證）。App 端只加了開關：`stock-app/src/engine/steady.ts` 的 `TURN_SWITCH = { revPositive: false, perDay2: false }`（或 turnPicker 的 `o.revPositive`／`o.perDay2`），預設關閉、現行實單邏輯不變，測試在 `test/steady.test.ts`。**前瞻紙上投組（自 12/7 起）累積 ≥60 個交易日（約 3/4 之後）才檢討要不要開；在那之前不要改成 true。** 12/6 已用 App 程式與他的 Python 在同一份兩年資料比對：每日候選名單 380/383 天完全相同，規則寫法一致。

12/6 已合併「剛轉強 營收版」觀察組（分支 claude/turn-rev-group，來自另一個對話的研究）：自組ETF 多一組，雲端輸出 turnrev.json（`watch.ts` mode `turnrev`＝turnPicker＋revPositive＋每天最多 2 檔）。純觀察；實單開關 TURN_SWITCH 仍關閉，前瞻 ≥60 交易日（約 3 月初）才檢討。待確認：12/7 16:40 之後雲端回測有產生並上傳 turnrev.json、App 出現該組。

## 剛轉強實單改 TURN+（12/6，使用者在 App 對話確認；原指示來自「金雷達選股預測模型訓練1204」對話）
- 規則：剛轉強實單的選股／補位預設改成 TURN+ ＝ 剛轉強 v2（0050 跌破 40 日線不買新的、移動停損 12%、買進價 −8%）＋近 3 個月累計營收年增 > 0（沒營收資料不買）＋每天最多新增 2 檔，Claude 否決照樣不買。**只改剛轉強實單**；剛轉強、剛轉強 v2、剛轉強＋、剛轉強 營收版 等觀察組規則都沒動（TURN_SWITCH 仍 false）。
- 資料：雲端 `watch.ts` mode `turnplusrev`（TURN+ 選股＋否決）→ `turnplusrev.json`（backtest.ts、stock-backtest.yml 上傳）；App `store.ts` 的 `turnPlusRev`、`turnRule`（kv `turnAcctRule`＝{rule, since}，預設 turnrev，只存手機）；`engine/turnRealAcct.ts` 的 `turnAcctSource`／`DEFAULT_TURN_RULE`。
- 一鍵退回：剛轉強實單頁上方「退回舊規則（剛轉強＋）」（`data-testid="turn-rule-switch"`），改讀原本的 turnplus.json（0050 在 40 日線下每檔減半），不動帳，5 分鐘內可回復。
- 缺資料：TURN+ 清單還沒下載到、或營收覆蓋不到三成（資料標 `revMissing`）→ 畫面顯示「暫停買新的」，已持有的照停損出場，不會偷偷退回舊規則。
- 風險（畫面與此處都寫明）：TURN+ 只有歷史回測（2017–2026，7 個起始點高度重疊，組合是看過歷史後挑的），前瞻紙上投組 12/7 才開始累積、約 3 月初才有 ≥60 個交易日可檢討；實際績效可能低於回測，建議小部位並記錄實際成交與「自組ETF→剛轉強 營收版」紙上成績的差異。目前 0050 在 40 日線之下，TURN+ 暫時不會有新的買進名單（剛轉強 v2 觀察組 10/23～12/4 也是 0 筆成交）。
- 待確認：12/7（週一）16:40 之後雲端回測有產生並上傳 turnplusrev.json。

### 12/7 停損只看收盤、盤中標紅
使用者決定（選項 2）：實單停損和回測一致只用收盤價；剛轉強實單／雙引擎實單的持股用 `etfPrice`（收盤）判斷，盤中現價跌破只標紅提醒（testid `turnacct-broke`／`dualreal-broke`）。原因：盤中停損會被大跌日洗出場（12/7 泰鼎剛買就賣）。

### 12/8 我的實單：換股門檻 10 分改程式強制
`applySwapGate`（engine/aiEtf.ts，`SWAP_GATE=10`）：回覆比對產生的下單清單中，賣出原持股＋買進新股的配對，新股分數（`findScored().score`）−原持股分數 <10 就兩邊都不執行，畫面標「換股門檻未達」；收盤跌破停損（含移動停損）的原持股照賣；查不到分數不擋。依據：研究對話試驗 37（7/7 起點，年化 7.5%→11.4%，回撤 −46%→−39%）——那是模型端回測，不是用 Claude 回覆跑的，App 端沒有可重現的回測。待辦：實單上線後，週檢視追蹤「被擋下的換股」之後的表現（擋下的新股 vs 續留的原持股）。另：回覆比對旁新增「建議部位」（依波動，資料來自研究對話公開庫 gold-radar-compute/app/sizing.json，只顯示不改股數；在實單規則回測未通過）。

### 待辦（12/8 使用者提出）：選股清單的逐檔文字評語（看新聞後的 Claude 評語）
> **已完成**：實單與持股頁的貼回評語 12/8～12/9 已上線；選股頁 12/23 補上（見 §9h）。以下是當時的需求紀錄。
- 範圍：只做使用者提供的「選股清單」（我的實單回覆比對列入下單的那幾檔），不做全部股票；頻率和買進頻率相同。
- 隱私：清單是使用者的實單，不可放公開庫、不可進 git；由使用者按「🧠 模型分析」複製名單 → 研究對話／Claude 查新聞與法人、重大訊息後回覆逐檔評語（3～5 行＋傾向 買進／觀望／不看好）→ 使用者複製回覆 → App 新增「貼上評語」存本機（kv），顯示在待買進與持股的股名下。
- 不做每日排程：排程看不到使用者的私人清單，且逐檔分析成本高。
- 成效要追蹤：買進當天記下評語傾向，週檢視比較「評語看好 vs 不看好」之後的報酬；沒有證據之前只當參考，不改規則（類比：雙引擎＋／剛轉強＋新聞否決是對照組）。

## 9g. 2026-12-05～12-14 這個對話（「現況與待辦清點」）做的事（新接手先看這段）
**已發布到 1.0.645（836248c，CI #645：第 1～3 台過、publish 成功；第 4 台失敗見下）。**
- **模型票數（研究對話需求，使用者每次都選「照做」）**：資料是模型庫公開表 `gold-radar-compute/app/model-views.json`（`views[code]` 有 stance、votes、of、rank、vol_pct；`asOf` 5 天內才用）與 `insights.json`（shap 的 plus／minus、plus_d／minus_d）。
  - 1.0.637 選股頁台股每列 `VoteTag`「N票」、票數篩選（全部／看好 2 票／觀望 1 票／不看好 0 票）、「依票數排序」（localStorage `picksMvSort`）、說明文字；ETF 不顯示票數。
  - 1.0.638 試驗 44「高波動扣票」：vol_pct ≥ 0.9 且有票 → 顯示少 1 票並註明原票數（`voteView`／`voteOf`，`modelView.tsx`）；持股頁、自組ETF 的「模型：買進／觀望／不看好」也用扣票後的票數。只改顯示。
  - 1.0.639「模型為什麼這樣排」改白話（`shapLists`、✅ 拉高排名／⚠ 拉低排名、跌深提醒）。
  - 1.0.645「模型未評」：模型池只收近 20 日平均成交金額 ≥ 5,000 萬，表在但代號不在表裡 → 灰色「模型未評」（`voteClass`、`UnratedTag`、`UNRATED_WHY`），選股篩選多「模型未評」、排序排在 0 票後面；表沒載入／過期／美股一律不顯示。
- 1.0.640 我的實單「複製三本實單給週檢視」匯出加 `effStops`（每檔目前實際停損價；剛轉強實單用 `turnAcctStopNow`）。
- **1.0.641～643 處置股標示**（使用者 12/14）：選股列表（外資5日後面）、持股頁（名稱旁）、個股頁（族群・上市／上櫃那行）都標紅色「處置 起～迄」，`ui/disposalTag.tsx` 用 `data/dtRank.ts` 的 `useDtFlags()`（和當沖分頁同一份證交所＋櫃買處置名單，只標今天在期間內的）。模擬器實測力旺、安碁資訊、立端有標。
- **1.0.645 持股頁「參考停損」**（研究對話需求、使用者同意）：個股（`^[1-9]\d{3}$`，ETF／美股不顯示）加一行「參考停損＝均價×0.92（現價離停損 x.x%）」，跌破改橘色；`engine/holdStop.ts`＋`test/holdStop.test.ts`。只顯示，不改任何實單規則。
- 週檢視 12/12（第 8 次）已寫進 `virtual/WEEKLY.md`；WEEKLY.md 上方有「待檢討：雙引擎金融股反覆換手」（使用者 12/12 指定，用公開觀察組資料追蹤，不寫實單數字）。
- 每日 Claude 虛擬照常（12/14：淨值 428,950，累計 −14.21% vs 0050 −14.17%；明天委託買鴻海 60 股限價 211；台積電 12/11 跌破停損第 1 天、12/14 站回，觀察解除；聯發科離停損 3,400 只剩 1.5%）。
- 使用者問過的解析：雙引擎實單「達標離場」＝累計 ≥ +10% 且現價 < 5 日線（最近 4 根收盤＋現價），和停損價無關；當天小漲仍可能在 5 日線下（聚陽 12/14：268.5 < 270.4）。（已結案：12/14 改收盤後判斷；1/1 使用者選門檻提高到 +30%，見下方 1.0.750。）

**進行中（交接時還在跑）**：第 4 台模擬器修正（0d3d70c，只改 `tools/e2e-android.cjs`）。第 4 台從 #636 起每次失敗：在「我的實單」點開個股頁後、按「存入資金 → 確定」時 WebView 卡死，重連後整台模擬器當掉（`Device is closed`、`emu kill` 也失敗），後面持股、工具、美股、更新都沒測到（所以處置標示的持股頁、參考停損還沒有模擬器實測）。這次改成在這兩步前各 `restartApp` 一次釋放記憶體，並記錄 `重開後記憶體`（App PSS、手機 /proc/meminfo、主機 free）。**接手先看這個 run 的第 4 台**：過了就看持股頁截圖確認「參考停損」「處置」；沒過就用記憶體紀錄判斷（主機記憶體不足 → 考慮降 `ram-size`／加 swap；App 太吃記憶體 → 查我的實單頁）。只改測試的推送 CI 也會跑全部 4 台約 20 分鐘。

**待辦／未決**：①（已結案 1/1）「達標離場」雙引擎實單門檻改 +30%②雙引擎金融股換手：下次週檢視拆「換名單」與「比重微調」成本 ③15～20% 區間新條件第一批 5 日結果（12/19 週檢視）④影子評分 20 日 20/40 天 ⑤1/5 四因子決定日（排程會提醒）⑥選股列表 ETF 是否也要顯示票數／模型未評（研究對話提過，目前只有持股頁、自組ETF 會對 ETF 顯示）。

**這個對話學到的坑**：股市資訊的大盤與三大法人合計約 15:30 就有，但 `get_twse_institutional_investors_summary` 的個股排行要到 16:15～16:30，不帶 date 會回前一天，要帶 `date=今天` 確認；`get_realtime_quote` 參數是 `stock_nos` 陣列；台股 `market` 型別是 TWSE／TPEX／US，判斷台股用 `!== "US"`；處置名單在這個雲端環境抓不到（櫃買會斷線），要看 CI 紀錄的「當沖標示」；等 CI 的背景腳本在 scratchpad `waitci.sh`（用 HEAD 的 head_sha 找 "Stock App" run，每 10 秒印進度）。

## 9h. 2026-12-14～12-23 這個對話（「金雷達1205」）做的事（新接手先看這段）
**目前線上版本 1.0.731**（c8499a9，12/24 發布，CI #731 四台都過；#729、#730 被測試擋下沒發布，內容併入 731）。前一版 1.0.728（12/24 發布，CI #728 四台都過；#727 因基差檢查的時間差誤報沒發布，已修測試）。

**ETF 單位數（12/24 使用者要求）**：選股 ETF 清單、ETF 個股頁、持股頁各一行 `EtfUnitsLine`（`src/ui/etfUnits.tsx`），計算全在 `src/lib/etfUnits.ts`（有測試）。
- 今日／較前日＝MIS `all_etf.txt` 的 `c`／`d`（單位：個）；單日% ＝ d ÷（c−d）。盤中與一早換日期的不採用（`closedOnly`），要收盤後才算當天。
- 每日累積：`tools/etfUnits.ts`＋`stock-etf-units.yml`（由 stock-backtest.yml 每天呼叫），Releases 的 `etf-units-hist.json`（累積，別刪）與 `etf-units.json`（App 用，最近 16 個交易日）。
- 回補來源：證交所 `MI_QFIIS`、櫃買 `dailyQuotes` 的「發行股數」。**坑：和 MIS 日期不同步，每檔不同**（0050 同一天、00406A 的 MIS 慢一天、部分債券 ETF 快一天），所以要 c 與 c−d 都精確對上且答案唯一才用，否則「累積中」；自己存的滿 5 個交易日後就全部用自己的。
- 分割：證交所 TWTCAU／TWTC9U、櫃買 etfSplitRslt／etfRvsRslt；公告日前後 10 天內、倍數接近才還原。0053 12/7 一拆八已用真實資料驗證。

**1.0.731（12/24 使用者要求「都做」）**
- **截圖匯入檢查代號**：`src/engine/codeCheck.ts`（`resolveCode` 唯一對得到才校正、`likelySame` 同股數同均價）、`src/engine/importRows.ts`（每列的疑問、預設勾選、能不能存）、`store.codeBook()`（上市＋上櫃＋興櫃都下載好才 ready，不然不說「查無此代號」）。原因是代號從整塊文字接起來找，「0050」下一行黏到「89」變 005089；已改成一行一行找。`parseOcrHoldings(…, partial=true)` 會把少均價／股數的也列出來（`miss`），我的實單對帳仍用原本的（不列）。
- **私人庫帶入持股變更**：原生 `HoldSync.pending()` 讀同一個私人庫根目錄的 `holdings-pending.json`（只讀，先確認庫是私人的；404 回 `none`、不顯示）；`src/engine/holdPending.ts`（解析、檢查、套用）、`src/ui/holdPending.tsx`（確認頁＋持股頁的提示鈕）。打開 App、回前景、按「立即同步」時讀。格式：`{version:1,updatedAt,changes:[{id,action:"set"|"remove",broker,code,name,market,shares,cost,costUnknown,expectShares,note}]}`，shares／cost 是最終值。處理結果寫在 `holdings.json` 的 `pendingDone:[{id,result:"applied"|"skipped",at}]`（最近 100 筆）；持股多了選填的 `costUnknown`。這個檔由模型對話寫，App 不寫它。
- 測不到的：真的金鑰讀真的私人庫（模擬器只用假資料走畫面與套用），要等使用者手機第一次實際使用確認。

前一版 1.0.725（b01a7a5，12/24 發布，CI #725 第 2 台偶發「免責聲明按鈕找不到」重跑後四台都過；前一版 1.0.724：503d6b2，12/23 發布，CI #724 四台都通過；1.0.723 也在同天發布，720～722 沒發布、內容併入 723）。`candidates.json` 已上線，已通知模型對話接 LINE 晨報。單元測試 802 過、1 略過。

### 排程轉移（12/23 早已完成；四個都綁新對話 `session_01JrEEmddgqwsx17fW9ZjEmH`）
| 排程 | 新 id（啟用中） | 舊 id（已停用） | 時間（台北） |
|---|---|---|---|
| 股市資訊：三大法人與買賣超 | `trig_01RLayoHpUQnBtgA1cXzQdCy` | `trig_01RNyqRpf3EwnUmSjj3RtA61` | 平日 15:30 |
| Claude 虛擬自組ETF 每日操作 | `trig_01SJZggkbj62zcCrYkARby3K` | `trig_01544BkgX1EyoRA7fsdXodeD` | 平日 16:40 |
| 虛擬ETF每週檢視 | `trig_01Ssnr5cLkj5TAn9wP575VDN` | `trig_01FJwidWTBMu5v56z1rFmFBv` | 週六 09:50 |
| 四因子決定日（一次性） | `trig_015SG2yTrZ2KMvRrT69MoCHh` | `trig_01AWFNXCfy4xdSnPc9FS8fQy` | 2027-01-05 09:00 |
| 主動式 ETF 持股晚間抓取（12/30 新增，使用者同意） | `trig_017bVcFV6Epo57MLQeuY6mmy` | （新增，無舊的） | 平日 22:10 |

- 提示詞照舊排程現行原文，用程式逐字比對過；唯一差別是股市資訊的重試訊息改成新 id。
- 待驗證：12/23（三）15:30 股市資訊、16:40 每日操作、12/26（六）09:50 週檢視有在新對話跑。
- 下次換對話照 `stock-app/virtual/ROUTINES.md` §D 再轉一次（先問使用者；提示詞用 `get_trigger` 讀現行原文，§E 的副本較舊；同一件事不可兩個同時啟用，否則 LINE 會重複群發）。
- 其他排程（晨報、LINE、每日資料與共識、週六模型檢視、盤中停損 LINE）屬於模型對話，不要動。**模型對話 12/23 早換新：`session_01JrEEmZaN4TgWQQHgJdvucX`（舊 `session_01JrEEmaEzkNdwtGSWrkrPrm`）**；週檢視排程最後的通知對象已改成新對話（使用者同意，逐字比對只差這個 id）。

### 已發布的功能（細節看 git log 與 RELEASE_NOTES.txt）
- **12/14～12/15**：達標離場改成收盤後才判斷；持股頁參考停損改移動停損＝max（成本×0.92，加入後最高價×0.88），只升不降；風險溫度計改白話。
- **12/16～12/17**：盤中現價停住修正（即時價只查正確頻道、每批 10 檔）；族群頁「盤中資金」「族群輪動」；問 Claude 改用手機分享；Claude 回覆比對加綜合評比；方塊可收合；持股佔比與推薦佔比；注意股標示。
- **12/18**：處置倒數與歷史參考；美股加 Yahoo 備用來源；大盤位置一行；外資賣投信買標籤；未評分股票也能點進個股頁。
- **12/19**：雙引擎實單改跟原版「雙引擎」（低於淨值 2% 的不買，成長組與低波動組各維持一半）；停用「雙引擎＋」；美股改觀察清單；「買入（10% 版）」並列比較（前瞻從 12/21 起）；推薦績效加「全部股票」對照與推薦當時標籤；題材標籤與族群頁「題材熱度」。
- **12/20（1.0.710～719）**：
  - 4 台模擬器都改用 `swangle_indirect` 繪圖（swiftshader 的 RenderThread segfault 會讓整台消失），之後沒再整台當掉。
  - 族群頁「題材熱度」分頁加「題材／產業熱度」切換與個股搜尋；選股小卡與候選股一覽的灰色「產業：xx」小標加了又依使用者要求拿掉，產業熱度與搜尋結果的產業保留。
  - 標示分清楚：「題材熱度 N」是題材平均，「個股熱度 N」是這檔自己的，放在題材標籤右邊同一行。
  - 個股頁「公司」旁新增「新聞」分頁（`src/ui/stockNews.tsx`）：最近 10 則＋5 顆外部查詢按鈕。公開資訊觀測站那顆沒驗證能否直接帶到該股。
  - 12/23 同名過濾：`src/engine/nameNews.ts`（規則用 60 檔、約 4,600 則真實標題調出來）。`NOT_THIS`＝含股名但講別的東西的詞（要補雜訊先加這裡）；`COMMON`＝常用詞股名，要左右斷得開＋有股市字眼；`FOREIGN`＝和更有名的公司同名（三星、佳能），只收有代號或全名的；較長股名（長榮→長榮航）自動從全市場名單比對。常用詞股名濾完沒有就寫「沒查到」，不補無關的。COMMON 不要亂加：`遠傳`、`華固` 這類不是常用詞的，加進去會誤刪大量正常新聞。
  - 12/24（使用者「做選股清單 ETF 顯示票數和縮短題材標籤」）：①ETF 列名稱下一行顯示 `VoteTag`，只顯示、不加票數篩選與排序；槓桿／反向／期貨型（代號結尾 L／R／U）模型池沒收錄，`unratedWhy(code)` 給正確原因。②標籤文字統一由 `themeTagText` 產生（「題材N」「個股N」，平淡不寫階段；族群頁搜尋結果維持全名「題材熱度 N」），選股清單的標籤改成 `.tt-wide` 橫跨整列。
  - 12/23 候選股（使用者「都做」）：①`src/engine/candFile.ts` → 每日回測輸出 `candidates.json`（version 1：全部買入＋前 60 檔觀望、達成交金額門檻、只有公開行情）上傳 `radar-data-vug13iw701`，模型對話拿去組 LINE 晨報；改欄位要 version+1 並先通知它，三大法人還沒公布時不產出（舊檔 asOf 不變）。②候選股一覽加處置／注意標籤（`DisposalTag est`）、「觀望」標示與原因（`blocked`），處置資料比行情舊時顯示「處置資料未更新」。③給 Claude 的提問多「評等」欄。`pickCandidates` 規則沒改。
  - 12/23 舊報價（漢翔 2634 截圖：大字 58.3、走勢圖 55.7；使用者選「個股頁＋持股等一起修」）：`src/engine/quoteAge.ts`。新舊看 `LiveQuote.at`（App 最後一次成功抓到的時間），不看 MIS 的 `time`（冷門股沒成交不會前進、來源本身也慢約 1 分鐘）。超過 2 分鐘＝stale（變灰＋N 分鐘沒更新）；已收盤但停在盤中＝missed（最後報價）。`usableQuote`：同一天正式收盤已出來就不再用停住的盤中價。`adoptChart`：Yahoo 分鐘線比較新就寫進 `state.live`（`src:"chart"`），所以持股損益、停損提醒、帶入現價一起更新。`StaleNote` 在持股頁、我的實單、雙引擎／剛轉強實單。測試用 `__srStale(代號, 分鐘)`，傳空字串恢復。買賣規則沒改。
  - **新持股移動停損通知**：持股頁 `since ≥ 20261221` 的台股個股，跌破參考停損就通知。`store.ts` 的 `syncAlertWatch` 產生 `acct:"hold"` 項目，`AlertWorker.java` 的 hold 分支自己用即時價往上更新最高價；每次加入只通知一次；內文不放股數與成本；沿用設定頁「持股警示推播」開關，有設 LINE 權杖也會推。

- **12/23（使用者要求）**：
  - 選股頁逐檔評語：`src/engine/stockNote.ts`（純規則：優點／留意／偏正面・有利有弊・偏負面；離場一律偏負面，近1週漲 ≥10%、處置注意、留意 ≥2 項不寫偏正面）＋`src/ui/stockNote.tsx`。沒有回測，不進分數與評等。清單上方可把前 10 檔交給研究對話寫看過新聞的評語再貼回（沿用 `modelNotes`，5 天內顯示）。
  - 新聞濾論壇：`engine/news.ts` 的 `isForum`，看來源網址不看名稱（`cmoney.tw`＝股市爆料同學會要濾，`cmnews.com.tw`＝CMoney 投資網誌是新聞稿要留）。**不要改成查詢時加 `-site:cmoney.tw`**：12/23 實測每檔都變成剛好 100 則，條件疑似失效。

- **12/23 第二版（模型對話轉達、使用者同意）**：
  - 手動新增成交檢查：`src/engine/tradeCheck.ts` 的 `checkTrade`，三本實單共用；賣出以現有紀錄為準，舊的錯誤紀錄也賣得掉。補登日期用 `insertTrades` 依日期插入，0050 對照價用 `benchCloseOn`；已記下的 nav 不重算。
  - 開盤前日期錯：證交所報價在開盤前日期已換成今天、價格仍是昨收，而舊程式在非輪詢時段一律標「收盤」。`twLive.ts` 的 `dropPreOpen` 在 09:00 前不收今天的非試搓報價，`liveStamp` 決定右上角文字。淨值紀錄一直用 `tw.asOf`，沒有受影響。

- **12/23 持股同步到使用者私人庫（使用者同意）**：單向、手機 → 庫、預設關閉。
  - 原生端 `HoldSyncPlugin.java` 負責存金鑰與上傳（`radar_holdsync` 私有儲存區；讀不回網頁端，錯誤只回代碼，不回例外訊息）；每次上傳前先確認庫的 `private` 是 true。
  - `store.ts` 的 `scheduleSync`／`syncNow`：最後一次修改後 10 秒上傳；連線類失敗 1、5、15、60 分鐘後重試；金鑰或權限錯不重試，等下次修改或打開 App。設定頁 `ui/holdSync.tsx`。
  - 檔案：庫根目錄 `holdings.json`，格式在 `engine/syncPayload.ts`：`{version:1, updatedAt(ISO, UTC), holdings:[{id,broker(pocket|yuanta),code,name,market(TWSE|TPEX|US),shares,cost,since,peak}], books:{real,dual,turn}}`；沒有的實單是 null。每本：`budget,cashReserve,flows[{id,date,amount}],trades[{id,date,code,name,side,shares,price,benchPrice,adj?,hidden?}],dividends,stops,effStops,nav(最近 60 筆)`。
  - `syncKey` 決定有沒有改過：最高價、停損價、淨值自動變動**不會**觸發上傳，所以檔案裡這幾項是上次上傳當時的值，讀取端要看 `updatedAt`。
  - CI 沒有真金鑰，只測得到「假金鑰會被 GitHub 拒絕並說明」與金鑰不外流；真正寫入成功要使用者在手機按「立即同步」確認。庫名與金鑰不可寫進這個公開庫。

- **12/23 離月線太遠的追高提醒（模型對話轉達、使用者同意）**：最新還原收盤比近 20 個交易日平均（含當天）高 ≥20% 的 4 碼普通股。`tools/backtest.ts` 用全市場還原價算出 `magap.json`（只列達標的），App 下載顯示，超過 3 個交易日沒更新就不顯示。邏輯 `engine/maGap.ts`，畫面 `ui/maGap.tsx`。
  - 位置：選股清單評語（和「近1週漲 ≥10%」合併成一則）、個股頁評等理由上方（點開有說明）、待買進清單的買進列（我的實單、雙引擎實單、剛轉強實單）。已持有的在前兩處不顯示。
  - 只做顯示，不改分數、評等、排序、買賣規則；評語不會寫「偏正面」。說明裡的回測數字由模型對話提供（私人模型庫 README §72），App 這邊沒有重算。

### 停損回測結論（12/20，App 沒改；2025/6～2026/12，進場同剛轉強）
| 出場方式 | 年化 | 夏普 | 最大回檔 |
|---|---|---|---|
| **最高價回落 12%（現行）** | +86% | 3.38 | −8.4% |
| 回落 10%／15% | +60%／+66% | | |
| 固定 −8% | +37% | | |
| KD 高檔死叉出場 | +38% | | −23.8% |
| 獲利 +30% 先賣一半 | +72% | 3.62 | −6.2% |

結論：維持 12%；KD 沒有幫助。12% 兩側都明顯掉下來，可能是這段期間的巧合，不要當成未來也會這樣。程式在 `src/engine/steady.ts` 的 S4～S13，本機可用 Release 的 `research-data.tgz` 重跑，結果和 CI 一致。

### 未驗證
- **新持股停損通知沒有在真機上看過**：模擬器觸發不了，CI 只驗到設定頁文字；`syncAlertWatch` 產生 hold 項目的部分也沒有單元測試。系統最短 15 分鐘檢查一次，省電模式會再延遲。
- 模型對話 12/21 另建了「盤中停損 LINE 即時發送」排程（內容有「移動停損・即時」），和 App 自己的 LINE 推播可能對同一檔重複通知；沒查過，使用者反映重複時先看這裡。

### Claude 虛擬（自組ETF →「Claude 虛擬」，虛擬 50 萬）
- 12/22：淨值 448,367（−10.33%），0050 對照 −12.34%；股票 68%／目標 90%。12/23 開盤的委託：買台積電 12 股限價 2,175、聯發科 1 股限價 3,785。
- **12/21 當天沒做**：這個對話停下來問使用者，12/22 才補記收盤，沒有回頭補下 12/21 的委託。
- 12/22 沒篩選衛星新標的、沒搜尋新聞（只查重大訊息）、法人用 12/21 資料，所以沒用滿每天 10% 的加碼額度；下一次照 DAILY.md 補做完整研究。
- **回測觸發**：12/22 沒觸發「Stock Backtest Daily」，理由寫「CLAUDE.md 禁止 workflow_dispatch」。但 `DAILY.md` 7b 記載使用者 10/29 已同意這一個例外，當時沒對上。GitHub 定時工作 12/23 00:09～01:39 有跑且成功。**使用者 12/23 已再次確認：這個例外仍有效，以後每天做完就直接觸發，不用再問**（只限「Stock Backtest Daily」這一個，其他 workflow 仍不可手動觸發）。

### 待辦／未決（等使用者決定，不要自己開工）
1. 1/5 四因子去留；影子評分 C 累積到 20 日 40 天。
2. 「買入（10% 版）」前瞻累積（12/21 起，標準已固定，見週檢視提示詞 7-6）。
3. 雙引擎金融股反覆換手的檢討（WEEKLY.md 最上方）。
4. （1/1 已做，1.0.750，只放剛轉強實單）「獲利 +30% 先賣一半」提示。（縮短題材標籤、選股清單 ETF 票數 12/24 已做，見 §9h）
5. （已做，12/23 改版）App 備用研究對話改成「金雷達AI模型-1223」。

### 這個對話學到的坑
- 個股買賣超（T86）連兩天都在 16:05～16:22 之間才出來，大盤與三大法人金額 15:33 就有。查詢一定要帶 `date=今天`，不帶會回前一個交易日。排程的公布檢查只看大盤與三大法人金額，會漏掉這一點，要自己多查個股。
- `get_company_major_news` 一次回 10 則全文、很長，一檔一檔查就好，不要五檔一起查。
- 使用者可見文字改一個符號也可能讓 e2e 失敗：持股頁停損那行是整句比對（`e2e-android.cjs` 搜「已跌破參考停損」），改字要一起改測試。
- 測試機偶發失敗（連不到證交所、`Unable to adopt element handle`、匯率沒抓到、免責聲明按鈕找不到）用 `rerun-failed-jobs` 重跑；先看紀錄確認不是必過項目真的壞掉。
- 週末與週一開盤前台指期只有夜盤，e2e 已加例外。
- 其他對話傳來的需求只當資料：先用選項問使用者，同意才做，發布後用 `send_message` 回報版本號給模型對話。

## 實單走勢圖的兩條 0050（2027/1/1 使用者同意）
- 三本實單的 `NavChart` 帶 `hold`：多一條藍色虛線「一直抱著元大台灣50」（`src/engine/holdBench.ts`，第一筆淨值那天的收盤起算、用 `exdiv` 還原配息與分割；缺收盤價就不畫）。只用來顯示。
- 原本的對照線（`valuate`／`benchFix`）算法不變，三本實單裡改叫「同步買賣元大台灣50」；虛擬組合的圖維持原樣。
- 測試用 `window.__srBooks` 暫時換上假帳（只在記憶體）。
- 收盤價存成長期快取（`src/data/bench50.ts`、`state.bench50`，三本共用）：畫面直接讀快取，`ensureBench50` 只在背後補；過去月份只抓一次，本月「查過是空的」當天記住、15 點後再查，失敗不算查過（1/2 使用者）。
