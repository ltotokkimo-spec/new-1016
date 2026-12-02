"""步驟 4：產生「最新一天」的選股名單與風控建議。

用全部已結算的歷史訓練，替最新交易日收盤後的股票打分。
輸出 output/picks_日期.md。這是「候選名單」，不是下單指令。

風控（用真錢的底線，寫死在這裡）：
- 單檔最多 10% 資金；一次最多持有 N 檔
- 停損：買進價下跌 7% 或 2 倍 ATR（取較近者）就出場
- 隔天一字漲停的買不到，已排除；流動性不足的排除
"""
import argparse

import pandas as pd

import features as F
from backtest import make_model
from common import OUT, PROC

MAX_WEIGHT = 0.10
STOP_PCT = 0.07


def main(topn: int, minval: float):
    prices = pd.read_csv(PROC / "prices.csv", parse_dates=["date"], dtype={"code": str})
    df = F.add_cross_section_rank(F.build(prices))
    latest = df["date"].max()
    train = df.dropna(subset=F.RANK_FEATURES + ["target"])
    train = train[train["exit_date"] < latest]
    model = make_model().fit(train[F.RANK_FEATURES], train["target"])

    today = df[(df["date"] == latest)].dropna(subset=F.RANK_FEATURES)
    today = today[(today["avg_value20"] >= minval) & (~today["locked_up"])]
    today = today.assign(score=model.predict(today[F.RANK_FEATURES])).nlargest(topn, "score")

    w = min(MAX_WEIGHT, 1 / topn)
    lines = [f"# 選股候選名單（資料截至 {latest.date()} 收盤）", "",
             f"訓練樣本 {len(train):,} 筆。以下為模型分數最高的 {topn} 檔，**僅供研究，不是下單指令**。", "",
             "| 代號 | 模型分數 | 收盤(還原) | 單檔上限資金 | 停損參考價 |", "|---|---|---|---|---|"]
    for _, r in today.iterrows():
        stop = r["close"] * (1 - min(STOP_PCT, 2 * r["atr_pct"]))
        lines.append(f"| {r['code']} | {r['score']:.3f} | {r['close']:.2f} | {w:.0%} | {stop:.2f} |")
    lines += ["", "提醒：停損參考價以還原收盤價估算，下單請用實際盤面價格。",
              "回測沒通過檢查、或還沒紙上交易 1～2 個月之前，請不要用真錢跟單。"]
    OUT.mkdir(parents=True, exist_ok=True)
    p = OUT / f"picks_{latest.strftime('%Y%m%d')}.md"
    p.write_text("\n".join(lines), encoding="utf-8")
    print("\n".join(lines))
    print(f"\n已存 {p}")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--topn", type=int, default=5)
    ap.add_argument("--minval", type=float, default=1e8)
    ap.add_argument("--hold", type=int, default=5)
    a = ap.parse_args()
    F.HOLD = a.hold
    main(a.topn, a.minval)
