# 分支說明（GitHub 分支頁沒有備註欄，所以記在這裡；2026-12-04 整理）

| 分支 | 用途 | 會不會被程式／排程用到 |
|---|---|---|
| `claude/ui-calculator-interface-t3x9kh` | **金雷達 App 主線**（`stock-app/`、虛擬 ETF、排程報表、`stock-ai/`、`gold-radar-model/`）。所有金雷達開發都在這 | 是：每日／每週排程推送到這裡 |
| `claude/conversation-start-guide-ya0q8x` | **每日回測的預設分支**（`stock-backtest-daily.yml` 的觸發 `ref`）；12/29 起也放主動式 ETF 晚間補抓的定時檔 `stock-active-etf-evening.yml`（21:43、22:37） | 是：不能刪、不能改名 |
| `main` | 倉庫預設分支，內容較舊（計算機、小畫家等早期專案） | 是：部分工作流程會跑 |
| `stock-radar-log` | **推薦紀錄資料分支**（每天由回測寫入，不是程式碼） | 是：CI 自動寫入 |
| `claude/bold-bell-czdpb1` | **工具專案**：USS 測試資料工具 `summary-merge/`、TestLogViewer `test-log-viewer/` | 否（獨立專案） |
| `claude/ecstatic-planck-0r4r8o` | **工具專案**：MechCAD `cad-tool/` | 否（獨立專案） |
| `claude/brave-cerf-38pkha` | 2026-12-04「現況與待辦清點」對話的工作分支，內容＝金雷達主線的副本 | 否，對話結束後可刪（推送它會跑一次完整 CI，之後別再往這推） |
| `ccr-96febe01-gslcyh`、`ccr-49037cee-sa6xu4`、`ccr-156ddd51-8wksay`、`ccr-b318eeb9-hgx38m`、`claude/zealous-heisenberg-v007zo` | **已併入別的分支，可刪**（內容分別在主線的 LINE 頭像、資金水位卡片範本、`stock-ai/`、`gold-radar-model/`，以及 bold-bell 的 `test-log-viewer/`）。最後 commit 編號在 `HANDOFF.md`「分支整理」 | 否 |

規則：新工作先看這張表，能放進上面某一條就不要開新分支；開了新分支要在這裡加一列說明。
使用者 12/4 決定：舊分支先不動，避免誤刪；之後新增或調整分支一律在這裡補上用途。
