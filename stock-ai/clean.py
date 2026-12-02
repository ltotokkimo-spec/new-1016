"""步驟 2：把原始 JSON 清理成一張乾淨的表（prices.csv）。

做的事：
1. 解析證交所日 K（民國年、千分位逗號、停牌的 '--'）。
2. 用除權息資料還原股價（避免把除息誤判成下跌）。
3. 標記「一字鎖死」（漲停/跌停鎖住）：這種日子買不到/賣不掉，回測不能假裝成交。
4. 剔除真正壞掉的資料（高<低、價格<=0 等）。
"""
import json

import numpy as np
import pandas as pd

from common import PROC, RAW, roc_to_date, to_num

LIMIT = 0.095  # 台股漲跌幅 10%，取整後約 9.5% 以上視為觸及


def parse_stock_day(payload: dict, code: str) -> pd.DataFrame:
    if payload.get("stat") != "OK" or not payload.get("data"):
        return pd.DataFrame()
    f = payload["fields"]
    idx = {name: i for i, name in enumerate(f)}
    rows = []
    for r in payload["data"]:
        rows.append({
            "date": roc_to_date(r[idx["日期"]]),
            "code": code,
            "volume": to_num(r[idx["成交股數"]]),
            "value": to_num(r[idx["成交金額"]]),
            "open": to_num(r[idx["開盤價"]]),
            "high": to_num(r[idx["最高價"]]),
            "low": to_num(r[idx["最低價"]]),
            "close": to_num(r[idx["收盤價"]]),
        })
    return pd.DataFrame(rows)


def load_exright() -> pd.DataFrame:
    """回傳欄位：date, code, factor（= 參考價 / 除權息前收盤價）。依欄位名稱找欄位，容忍格式微調。"""
    out = []
    for p in sorted((RAW / "_exright").glob("*.json")):
        payload = json.loads(p.read_text(encoding="utf-8"))
        if payload.get("stat") != "OK" or not payload.get("data"):
            continue
        f = payload["fields"]
        def col(*keys):
            for i, n in enumerate(f):
                if all(k in n for k in keys):
                    return i
            raise KeyError(f"除權息表找不到欄位 {keys}，實際欄位：{f}")
        i_date, i_code = col("日期"), col("代號")
        i_before, i_ref = col("前收盤價"), col("參考價")
        for r in payload["data"]:
            before, ref = to_num(r[i_before]), to_num(r[i_ref])
            if before > 0 and ref > 0:
                d = r[i_date]
                # 日期可能是 '115年06月11日' 或 '115/06/11'
                d = d.replace("年", "/").replace("月", "/").replace("日", "")
                out.append({"date": roc_to_date(d), "code": str(r[i_code]).strip(), "factor": ref / before})
    return pd.DataFrame(out, columns=["date", "code", "factor"])


def adjust_prices(df: pd.DataFrame, ex: pd.DataFrame) -> pd.DataFrame:
    """除權息日之前的價格全部乘上因子（往前回溯調整），成交量不動。"""
    df = df.sort_values(["code", "date"]).copy()
    df["raw_close"] = df["close"]
    df["adj"] = 1.0
    if len(ex):
        for code, g in ex.groupby("code"):
            m = df["code"] == code
            for _, e in g.iterrows():
                df.loc[m & (df["date"] < e["date"]), "adj"] *= e["factor"]
    for c in ["open", "high", "low", "close"]:
        df[c] = df[c] * df["adj"]
    return df.drop(columns="adj")


def flag_rows(df: pd.DataFrame) -> pd.DataFrame:
    df = df.sort_values(["code", "date"]).copy()
    g = df.groupby("code")
    prev_raw = g["raw_close"].shift(1)
    raw_ret = df["raw_close"] / prev_raw - 1  # 用原始價算漲跌幅，不受還原影響
    flat = (df["open"] == df["high"]) & (df["high"] == df["low"]) & (df["low"] == df["close"])
    df["locked_up"] = flat & (raw_ret >= LIMIT)      # 一字漲停：買不到
    df["locked_down"] = flat & (raw_ret <= -LIMIT)   # 一字跌停：賣不掉
    bad = (
        df[["open", "high", "low", "close"]].isna().any(axis=1)
        | (df[["open", "high", "low", "close"]] <= 0).any(axis=1)
        | (df["high"] < df["low"] - 1e-9)
        | (df["volume"] <= 0)
    )
    df["bad"] = bad
    return df


def main():
    frames = []
    for code_dir in sorted(p for p in RAW.iterdir() if p.is_dir() and not p.name.startswith("_")):
        for p in sorted(code_dir.glob("*.json")):
            d = parse_stock_day(json.loads(p.read_text(encoding="utf-8")), code_dir.name)
            if len(d):
                frames.append(d)
    if not frames:
        raise SystemExit("data/raw 裡沒有資料，請先執行 download.py（或 synthetic.py 產生測試資料）")
    df = pd.concat(frames, ignore_index=True).drop_duplicates(["code", "date"])
    ex = load_exright() if (RAW / "_exright").exists() else pd.DataFrame(columns=["date", "code", "factor"])
    df = adjust_prices(df, ex)
    df = flag_rows(df)

    n_bad, n_up, n_down = int(df["bad"].sum()), int(df["locked_up"].sum()), int(df["locked_down"].sum())
    print(f"共 {len(df):,} 筆、{df['code'].nunique()} 檔、{df['date'].min().date()} ~ {df['date'].max().date()}")
    print(f"除權息事件 {len(ex)} 筆；壞資料 {n_bad} 筆（剔除）；一字漲停 {n_up}、一字跌停 {n_down}（保留但標記）")
    df = df[~df["bad"]].drop(columns="bad")
    PROC.mkdir(parents=True, exist_ok=True)
    df.to_csv(PROC / "prices.csv", index=False)
    print(f"已存 {PROC / 'prices.csv'}。下一步：python backtest.py")


if __name__ == "__main__":
    main()
