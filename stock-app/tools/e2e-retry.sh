#!/bin/bash
# 模擬器實測，網路問題自動重試（使用者 12/1 選「網路失敗自動重試」）：
# e2e-android.cjs 判斷為連不到證交所或第一次下載逾時會以結束碼 75 結束，這裡清掉 App 資料、等 10 分鐘再從頭跑，最多 3 次。
# 其他失敗（程式錯誤、檢查沒過）照常直接失敗，不重試。
apk="$1"
PKG=tw.ltotokkimo.stockradar
for i in 1 2 3; do
  node tools/e2e-android.cjs "$apk"
  rc=$?
  if [ "$rc" -ne 75 ]; then exit "$rc"; fi
  if [ "$i" -eq 3 ]; then echo "::error::連續 3 次連不到證交所（每次間隔 10 分鐘），先停止；稍後重跑即可"; exit 1; fi
  echo "::warning::第 $i 次實測遇到網路問題（連不到證交所或下載逾時），10 分鐘後清掉 App 資料重跑"
  adb shell pm clear "$PKG" > /dev/null 2>&1 || true
  sleep 600
done
