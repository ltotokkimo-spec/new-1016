"""特徵（模型的「眼睛」）與預測目標（模型要猜的「答案」）。

鐵則：特徵只能用「當天收盤後已知」的資訊；答案是「之後」才發生的事。
兩者在時間上絕不能重疊，否則就是資料洩漏（回測漂亮、實戰虧損的頭號原因）。

交易時序（每個 t 日）：
  t 日收盤後算特徵 → t+1 開盤買進 → t+1+HOLD 開盤賣出
"""
import numpy as np
import pandas as pd

HOLD = 5  # 持有 5 個交易日（約一週）

FEATURES = [
    "ret_1", "ret_5", "ret_10", "ret_20", "ret_60",
    "ma5_gap", "ma20_gap", "ma60_gap",
    "rsi14", "atr_pct", "vol20", "volume_ratio",
    "dist_high20", "gap_open", "range_pct", "rel_ret_5", "rel_ret_20",
]


def _rsi(close: pd.Series, n: int = 14) -> pd.Series:
    d = close.diff()
    up = d.clip(lower=0).ewm(alpha=1 / n, adjust=False).mean()
    dn = (-d.clip(upper=0)).ewm(alpha=1 / n, adjust=False).mean()
    return 100 - 100 / (1 + up / dn.replace(0, np.nan))


def _one_stock(g: pd.DataFrame) -> pd.DataFrame:
    g = g.sort_values("date").copy()
    c, h, l, o, v = g["close"], g["high"], g["low"], g["open"], g["volume"]
    r = c.pct_change()
    for n in (1, 5, 10, 20, 60):
        g[f"ret_{n}"] = c.pct_change(n)
    for n in (5, 20, 60):
        g[f"ma{n}_gap"] = c / c.rolling(n).mean() - 1
    g["rsi14"] = _rsi(c)
    tr = pd.concat([h - l, (h - c.shift()).abs(), (l - c.shift()).abs()], axis=1).max(axis=1)
    g["atr_pct"] = tr.rolling(14).mean() / c
    g["vol20"] = r.rolling(20).std()
    g["volume_ratio"] = v / v.rolling(20).mean()
    g["dist_high20"] = c / h.rolling(20).max() - 1
    g["gap_open"] = o / c.shift() - 1
    g["range_pct"] = (h - l) / c
    g["avg_value20"] = g["value"].rolling(20).mean()  # 流動性（20 日平均成交金額）
    # 答案：t+1 開盤買、t+1+HOLD 開盤賣的報酬（用還原價）
    g["entry_open"] = o.shift(-1)
    g["exit_open"] = o.shift(-(1 + HOLD))
    g["fwd_ret"] = g["exit_open"] / g["entry_open"] - 1
    g["entry_date"] = g["date"].shift(-1)
    g["exit_date"] = g["date"].shift(-(1 + HOLD))
    g["entry_locked_up"] = g["locked_up"].shift(-1)  # 隔天一字漲停 = 買不到
    return g


def build(prices: pd.DataFrame) -> pd.DataFrame:
    df = pd.concat([_one_stock(g) for _, g in prices.groupby("code")], ignore_index=True)
    # 相對大盤（用清單內股票的中位數當大盤替身）
    for n in (5, 20):
        df[f"rel_ret_{n}"] = df[f"ret_{n}"] - df.groupby("date")[f"ret_{n}"].transform("median")
    return df


def add_cross_section_rank(df: pd.DataFrame) -> pd.DataFrame:
    """每天把每個特徵換成 0~1 的名次。模型比較的是『今天誰比較強』，而不是絕對數值，更穩健。"""
    df = df.copy()
    for f in FEATURES:
        df[f"{f}_r"] = df.groupby("date")[f].rank(pct=True)
    # 目標：未來報酬在當天的名次（0~1）
    df["target"] = df.groupby("date")["fwd_ret"].rank(pct=True)
    return df


RANK_FEATURES = [f"{f}_r" for f in FEATURES]
