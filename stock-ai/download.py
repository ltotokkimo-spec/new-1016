"""步驟 1：從證交所下載日 K 與除權息資料，存成原始 JSON（可中斷、可續傳）。

用法（在你自己的電腦，需要能連網）：
    python download.py --start 2023-01
    python download.py --start 2023-01 --codes 2330,2317     # 只抓指定股票

注意：
- 證交所會擋太快的請求，所以每次請求間隔 3 秒。50 檔 x 36 個月約需 1.5 小時，
  可以睡前開著跑；中斷後再執行會自動跳過已下載的月份。
- 本程式的網址格式依證交所公開介面撰寫，尚未在真實網路驗證過；
  第一次執行若出現錯誤，請把錯誤訊息貼給 Claude。
"""
import argparse
import json
import time
from datetime import date

import requests

from common import RAW, load_universe

UA = {"User-Agent": "Mozilla/5.0 (research script)"}
STOCK_DAY = "https://www.twse.com.tw/exchangeReport/STOCK_DAY"
EXRIGHT = "https://www.twse.com.tw/exchangeReport/TWT49U"
SLEEP = 3.0


def month_range(start: str, end: str):
    y, m = map(int, start.split("-"))
    ey, em = map(int, end.split("-"))
    while (y, m) <= (ey, em):
        yield y, m
        m += 1
        if m == 13:
            y, m = y + 1, 1


def get_json(url: str, params: dict, retries: int = 4):
    for i in range(retries):
        try:
            r = requests.get(url, params=params, headers=UA, timeout=30)
            r.raise_for_status()
            return r.json()
        except Exception as e:  # 網路錯誤、被擋、回傳不是 JSON
            wait = SLEEP * (i + 2)
            print(f"  ! 失敗 ({e})，{wait:.0f} 秒後重試 {i + 1}/{retries}")
            time.sleep(wait)
    return None


def download_prices(codes, start, end):
    today = date.today()
    for code in codes:
        for y, m in month_range(start, end):
            path = RAW / code / f"{y}{m:02d}.json"
            is_current = (y, m) == (today.year, today.month)
            if path.exists() and not is_current:
                continue
            data = get_json(STOCK_DAY, {"response": "json", "date": f"{y}{m:02d}01", "stockNo": code})
            time.sleep(SLEEP)
            if data is None:
                print(f"[{code} {y}-{m:02d}] 放棄，下次執行會再試")
                continue
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
            print(f"[{code} {y}-{m:02d}] {data.get('stat')} {len(data.get('data', []))} 筆")


def download_exright(start, end):
    """除權息計算結果表：用來還原股價。一年一檔。"""
    sy, ey = int(start[:4]), int(end[:4])
    today = date.today()
    for y in range(sy, ey + 1):
        path = RAW / "_exright" / f"{y}.json"
        if path.exists() and y != today.year:
            continue
        data = get_json(EXRIGHT, {"response": "json", "strDate": f"{y}0101", "endDate": f"{y}1231"})
        time.sleep(SLEEP)
        if data is None:
            continue
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
        print(f"[除權息 {y}] {data.get('stat')} {len(data.get('data', []))} 筆")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--start", default="2023-01", help="起始月份 YYYY-MM")
    ap.add_argument("--end", default=date.today().strftime("%Y-%m"))
    ap.add_argument("--codes", default="", help="逗號分隔；留空=universe.csv 全部")
    a = ap.parse_args()
    codes = [c for c in a.codes.split(",") if c] or load_universe()
    download_exright(a.start, a.end)
    download_prices(codes, a.start, a.end)
    print("完成。下一步：python clean.py")
