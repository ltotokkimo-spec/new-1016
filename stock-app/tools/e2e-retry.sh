#!/bin/bash
# 模擬器實測，自動重試（使用者 12/1 選「網路失敗自動重試」，之後又選 B＋C）：
# - 結束碼 75：連不到證交所或第一次下載逾時 → 清掉 App 資料、等 10 分鐘再從頭跑
# - 結束碼 76：模擬手機的畫面被關掉／整台當掉 → 模擬手機不在了就重新開機、清掉 App 資料；當在「雙引擎實單」就帶 E2E_SKIP_DUALREAL=1 略過那段再跑
# 最多跑 3 次。3 次都是 76（模擬手機一直當）→ 這台算沒過（12/1 晚使用者改成「一台過就先發布、沒過的之後單獨重跑」，
#   發布由另一台決定；原本 B 的「當掉不擋發布、這台算過」會讓發布說明誤寫兩台都通過，也沒辦法單獨重跑）。
# 其他失敗（必過項目沒過、程式錯誤）照常失敗。
apk="$1"
PKG=tw.ltotokkimo.stockradar
EMU_OPTS="-no-window -gpu ${E2E_GPU:-swangle_indirect} -no-snapshot -noaudio -no-boot-anim -timezone Asia/Taipei"
# 1/1：第 3 台測試全過，關模擬器時 crashpad_handler 沒結束，整台卡到 82 分鐘上限被判失敗 → 結束時先請它結束（不影響結束碼）
trap 'pkill -INT -f crashpad_handler 2>/dev/null || true' EXIT
REBOOTED=0
reboot_emulator() {
  REBOOTED=1
  echo "::warning::模擬手機已經不在了，重新開機"
  pkill -f "qemu-system" 2>/dev/null; sleep 3
  nohup "$ANDROID_HOME/emulator/emulator" -port 5554 -avd test $EMU_OPTS > /tmp/emulator2.log 2>&1 &
  timeout 120 adb wait-for-device || return 1
  local k
  for k in $(seq 1 150); do
    [ "$(adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = "1" ] && break; sleep 2
  done
  adb shell settings put global window_animation_scale 0; adb shell settings put global transition_animation_scale 0; adb shell settings put global animator_duration_scale 0
  adb shell input keyevent 82 > /dev/null 2>&1 || true
  sleep 10
}
rm -f e2e-crash-section.txt e2e-flaky.txt
for i in 1 2 3; do
  rm -f e2e-warnings.txt # 只留最後一次的警告
  # 12/2：上一次模擬手機整台沒了（adb: device not found）時，先開機再跑，不要直接 adb install 失敗
  if ! adb get-state > /dev/null 2>&1; then reboot_emulator || { echo "::error::模擬手機重新開機失敗"; echo "模擬手機當掉" > e2e-flaky.txt; exit 1; }; fi
  # 12/14：第 4 台整台模擬器消失時抓不到原因（手機已經不在，讀不到手機紀錄）→ 在主機上邊跑邊記：主機記憶體、模擬器程序用量、手機紀錄
  rm -f /tmp/e2e-mon.txt /tmp/e2e-logcat.txt
  ( while true; do echo "$(date +%T) 主機可用 $(free -m | awk '/Mem:/{print $7}') MB・模擬器 RSS $(ps -C qemu-system-x86_64 -o rss= 2>/dev/null | awk '{s+=$1} END{print int(s/1024)}') MB・CPU $(ps -C qemu-system-x86_64 -o %cpu= 2>/dev/null | head -1)"; sleep 15; done > /tmp/e2e-mon.txt 2>&1 ) &
  MON=$!
  ( adb logcat -c 2>/dev/null; adb logcat -v time 2>/dev/null > /tmp/e2e-logcat.txt ) &
  LCAT=$!
  node tools/e2e-android.cjs "$apk"
  rc=$?
  kill "$MON" "$LCAT" 2>/dev/null; pkill -f "adb logcat -v time" 2>/dev/null
  if [ "$rc" -ne 0 ]; then
    echo "===== 當機證據（第 $i 次）====="
    echo "--- 主機與模擬器記憶體（最後 12 筆，每 15 秒一筆）"; tail -12 /tmp/e2e-mon.txt
    echo "--- 系統砍程序紀錄"; sudo dmesg 2>/dev/null | grep -iE "oom|killed process|out of memory|qemu|segfault" | tail -15
    echo "--- 模擬器自己的訊息"; tail -20 /tmp/emulator2.log 2>/dev/null
    echo "--- 手機紀錄（當機、WebView、記憶體）"; grep -iE "fatal|crash|died|lowmemory|lmkd|kill|chromium.*(error|crash)|renderer|ANR|watchdog|tombstone|signal" /tmp/e2e-logcat.txt | tail -40
    echo "--- 手機紀錄最後 25 行"; tail -25 /tmp/e2e-logcat.txt
    echo "===== 當機證據結束 ====="
  fi
  # 12/2：剛重新開機的模擬手機第一次實測常因為系統還沒穩（免責聲明沒出現等）失敗，不是程式錯誤 → 當成當掉再重跑
  if [ "$rc" -ne 0 ] && [ "$rc" -ne 75 ] && [ "$rc" -ne 76 ] && [ "$REBOOTED" -eq 1 ]; then echo "::warning::剛重新開機的模擬手機實測失敗，當成模擬器問題重跑"; rc=76; fi
  REBOOTED=0
  # 12/2：模擬手機在測試中途整台消失，e2e 會因 adb 指令失敗以其他結束碼離開 → 手機不在了就當成當掉（76）
  if [ "$rc" -ne 0 ] && [ "$rc" -ne 75 ] && [ "$rc" -ne 76 ] && ! adb get-state > /dev/null 2>&1; then rc=76; fi
  echo "主機記憶體："; free -m || true
  if [ "$rc" -ne 75 ] && [ "$rc" -ne 76 ]; then exit "$rc"; fi
  if [ "$i" -eq 3 ]; then
    if [ "$rc" -eq 76 ]; then echo "::error::模擬手機連續 3 次當掉，這一台後面的項目沒測到；其他台過就先發布，這台之後單獨重跑"; echo "第${E2E_PART}台：模擬手機連續當掉，部分項目沒測到" >> e2e-warnings.txt; echo "模擬手機當掉" > e2e-flaky.txt; exit 1; fi
    echo "::error::連續 3 次連不到證交所（每次間隔 10 分鐘），先停止；稍後重跑即可"; echo "連不到證交所" > e2e-flaky.txt; exit 1
  fi
  if [ "$rc" -eq 75 ]; then
    echo "::warning::第 $i 次實測遇到網路問題（連不到證交所或下載逾時），10 分鐘後清掉 App 資料重跑"
    adb shell pm clear "$PKG" > /dev/null 2>&1 || true
    sleep 600
  else
    if [ "$(cat e2e-crash-section.txt 2>/dev/null)" = "dualreal" ]; then export E2E_SKIP_DUALREAL=1; echo "::warning::當在「雙引擎實單」，下次略過這段"; fi
    rm -f e2e-crash-section.txt
    if ! adb get-state > /dev/null 2>&1; then reboot_emulator || { echo "::error::模擬手機重新開機失敗"; exit 1; }; fi
    # 12/1：不清資料重跑時免責聲明已按過、上一次記的成交還在，檢查會對不上 → 一律清掉 App 資料從頭跑（多約 2 分鐘下載）
    echo "::warning::第 $i 次實測時模擬手機畫面被關掉，清掉 App 資料、20 秒後重跑"
    adb shell am force-stop "$PKG" > /dev/null 2>&1 || true
    adb shell pm clear "$PKG" > /dev/null 2>&1 || true
    sleep 20
  fi
done
