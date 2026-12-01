#!/bin/bash
# 模擬器實測，自動重試（使用者 12/1 選「網路失敗自動重試」）：
# - 結束碼 75：連不到證交所或第一次下載逾時 → 清掉 App 資料、等 10 分鐘再從頭跑
# - 結束碼 76：模擬器的 WebView 被系統關掉（記憶體不足）→ 不清資料、等 20 秒馬上重跑
# 最多跑 3 次；其他失敗（程式錯誤、檢查沒過）照常直接失敗，不重試。
apk="$1"
PKG=tw.ltotokkimo.stockradar
for i in 1 2 3; do
  node tools/e2e-android.cjs "$apk"
  rc=$?
  echo "主機記憶體："; free -m || true
  if ! adb get-state > /dev/null 2>&1; then echo "::error::模擬器已經不在了（adb 找不到裝置），可能是主機記憶體不足"; dmesg 2>/dev/null | tail -20 || true; exit 1; fi
  if [ "$rc" -ne 75 ] && [ "$rc" -ne 76 ]; then exit "$rc"; fi
  if [ "$i" -eq 3 ]; then echo "::error::連續 3 次實測中斷（結束碼 $rc），先停止；稍後重跑即可"; exit 1; fi
  if [ "$rc" -eq 75 ]; then
    echo "::warning::第 $i 次實測遇到網路問題（連不到證交所或下載逾時），10 分鐘後清掉 App 資料重跑"
    adb shell pm clear "$PKG" > /dev/null 2>&1 || true
    sleep 600
  else
    echo "::warning::第 $i 次實測時模擬器的 WebView 被關掉，20 秒後重跑（不清資料）"
    adb shell am force-stop "$PKG" > /dev/null 2>&1 || true
    sleep 20
  fi
done
