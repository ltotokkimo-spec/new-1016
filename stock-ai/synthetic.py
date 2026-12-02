"""產生「假」股價資料（格式與證交所相同），用來測試整條流程，以及檢查回測有沒有洩漏。

    STOCK_AI_DATA=data_synth python synthetic.py --mode noise    # 完全隨機：模型不該賺錢
    STOCK_AI_DATA=data_synth python synthetic.py --mode signal   # 刻意埋入動能訊號：模型應該抓得到

重點用途：「noise 模式下回測卻賺大錢」= 你的回測有 bug（多半是偷看未來）。
"""
import argparse
import json

import numpy as np
import pandas as pd

from common import RAW, load_universe

FIELDS = ["日期", "成交股數", "成交金額", "開盤價", "最高價", "最低價", "收盤價", "漲跌價差", "成交筆數", "註記"]


def fmt(x, d=2):
    return f"{x:,.{d}f}"


def main(mode: str, seed: int, years: float):
    rng = np.random.default_rng(seed)
    codes = load_universe()
    days = pd.bdate_range("2023-01-02", periods=int(252 * years))
    n, T = len(codes), len(days)
    mkt = rng.normal(0.0003, 0.010, T)
    phi = 0.12 if mode == "signal" else 0.0     # 個股特有漲跌的「慣性」
    idio = np.zeros((T, n))
    eps = rng.normal(0, 0.014, (T, n))
    for t in range(1, T):
        idio[t] = phi * idio[t - 1] + eps[t]
    ret = mkt[:, None] + idio
    ret = np.clip(ret, -0.095, 0.095)
    close = 100 * rng.uniform(0.5, 10, n) * np.exp(np.cumsum(ret, axis=0))
    open_ = np.vstack([close[0], close[:-1]]) * (1 + rng.normal(0, 0.003, (T, n)))
    high = np.maximum(open_, close) * (1 + np.abs(rng.normal(0, 0.004, (T, n))))
    low = np.minimum(open_, close) * (1 - np.abs(rng.normal(0, 0.004, (T, n))))
    vol = rng.lognormal(16, 0.4, (T, n))

    # 埋 3 個一字漲停日，測試清理程式能否辨識
    for k in range(3):
        t, j = int(rng.integers(100, T - 20)), int(rng.integers(0, n))
        prev = close[t - 1, j]
        p = round(prev * 1.098, 2)
        close[t, j] = open_[t, j] = high[t, j] = low[t, j] = p
        close[t + 1:, j] *= p / (prev * np.exp(ret[t, j]))  # 之後價格接續
        vol[t, j] *= 0.2

    for j, code in enumerate(codes):
        df = pd.DataFrame({"d": days, "o": open_[:, j], "h": high[:, j], "l": low[:, j], "c": close[:, j], "v": vol[:, j]})
        df["ym"] = df["d"].dt.strftime("%Y%m")
        for ym, g in df.groupby("ym"):
            rows = []
            for _, r in g.iterrows():
                roc = f"{r.d.year - 1911}/{r.d.month:02d}/{r.d.day:02d}"
                rows.append([roc, fmt(r.v, 0), fmt(r.v * r.c, 0), fmt(r.o), fmt(r.h), fmt(r.l), fmt(r.c), "0.00", "1,000", ""])
            p = RAW / code / f"{ym}.json"
            p.parent.mkdir(parents=True, exist_ok=True)
            p.write_text(json.dumps({"stat": "OK", "fields": FIELDS, "data": rows}, ensure_ascii=False), encoding="utf-8")
    print(f"已產生 {n} 檔 x {T} 天的假資料（mode={mode}）於 {RAW}")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--mode", choices=["noise", "signal"], default="noise")
    ap.add_argument("--seed", type=int, default=0)
    ap.add_argument("--years", type=float, default=3.0)
    a = ap.parse_args()
    main(a.mode, a.seed, a.years)
