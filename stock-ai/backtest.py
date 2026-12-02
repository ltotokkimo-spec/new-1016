"""步驟 3：走步式（walk-forward）回測。

做法：像真的過日子一樣，一週一週往前走。每週收盤後，
  1. 只用「當時已經知道答案」的歷史資料訓練模型（嚴格排除還沒結算的樣本）
  2. 替隔天可買的股票打分，選前 N 檔，等權重
  3. 隔天開盤買、持有 5 個交易日後開盤賣，扣掉手續費、證交稅、滑價
並和三種對照組比較：全部股票平均（大盤替身）、單純動能規則、隨機選股。
如果 AI 贏不了「隨機選股」和「簡單規則」，就代表它沒有真本事。

用法：python backtest.py --topn 5
"""
import argparse

import numpy as np
import pandas as pd
from sklearn.ensemble import HistGradientBoostingRegressor

import features as F
from common import OUT, PROC

BUY_COST = 0.001425 + 0.001           # 買進手續費 0.1425%（未打折，保守）+ 滑價 0.1%
SELL_COST = 0.001425 + 0.003 + 0.001  # 賣出手續費 + 證交稅 0.3% + 滑價 0.1%
PPY = 252 / F.HOLD                    # 一年約幾個持有期


def make_model():
    return HistGradientBoostingRegressor(
        max_depth=3, learning_rate=0.05, max_iter=150,
        min_samples_leaf=100, l2_regularization=1.0, random_state=0,
    )


def metrics(r: pd.Series, bench: pd.Series | None = None) -> dict:
    r = r.dropna()
    eq = (1 + r).cumprod()
    out = {
        "期數": len(r),
        "年化報酬": eq.iloc[-1] ** (PPY / len(r)) - 1,
        "年化波動": r.std() * np.sqrt(PPY),
        "夏普值": r.mean() / r.std() * np.sqrt(PPY) if r.std() > 0 else np.nan,
        "最大回撤": (eq / eq.cummax() - 1).min(),
        "單期勝率": (r > 0).mean(),
    }
    if bench is not None:
        ex = (r - bench.reindex(r.index)).dropna()
        out["相對基準年化超額"] = ex.mean() * PPY
        out["超額t值"] = ex.mean() / (ex.std() / np.sqrt(len(ex))) if ex.std() > 0 else np.nan
    return out


def period_return(picks: list[str], prev: dict, fwd: pd.Series) -> tuple[float, dict]:
    """picks 等權重；成本只算『有變動的部位』。回傳 (淨報酬, 新部位)。"""
    w_new = {c: 1 / len(picks) for c in picks}
    buys = sum(max(w - prev.get(c, 0), 0) for c, w in w_new.items())
    sells = sum(max(w - w_new.get(c, 0), 0) for c, w in prev.items())
    gross = sum(w * fwd[c] for c, w in w_new.items())
    return gross - buys * BUY_COST - sells * SELL_COST, w_new


def run(prices: pd.DataFrame, topn=5, min_train_days=250, refit_every=12, minval=1e8, n_random=200, seed=0, buffer=1):
    df = F.add_cross_section_rank(F.build(prices))
    need = F.RANK_FEATURES + ["fwd_ret", "target", "entry_date", "exit_date"]
    df = df.dropna(subset=need).reset_index(drop=True)
    dates = np.sort(df["date"].unique())
    if len(dates) < min_train_days + 60:
        raise SystemExit(f"資料只有 {len(dates)} 天，不夠回測（至少需要約 {min_train_days + 60} 天）。請抓更長的歷史。")
    rebal = dates[min_train_days::F.HOLD]
    rng = np.random.default_rng(seed)

    res, ics = [], []
    state = {"model": None, "prev": {"ai": {}, "mom": {}}}
    rand_prev = [dict() for _ in range(n_random)]
    rand_ret = np.zeros((len(rebal), n_random))

    for k, d in enumerate(rebal):
        # 只用「結算日早於今天」的樣本訓練 -> 沒有偷看未來
        if k % refit_every == 0:
            train = df[df["exit_date"] < d]
            state["model"] = make_model().fit(train[F.RANK_FEATURES], train["target"])
        day = df[(df["date"] == d) & (~df["entry_locked_up"].astype(bool)) & (df["avg_value20"] >= minval)]
        if len(day) < topn + 2:
            continue
        day = day.set_index("code")
        fwd = day["fwd_ret"]
        pred = pd.Series(state["model"].predict(day[F.RANK_FEATURES]), index=day.index)
        ics.append(pred.corr(fwd, method="spearman"))

        # 緩衝帶：原本持有的股票只要還在前 topn*buffer 名就續抱，減少換股成本
        ranked = pred.sort_values(ascending=False).index.tolist()
        keep = [c for c in state["prev"]["ai"] if c in ranked[: topn * buffer]]
        ai_picks = keep + [c for c in ranked if c not in keep][: topn - len(keep)]
        mom_picks = day["ret_20"].nlargest(topn).index.tolist()
        r_ai, state["prev"]["ai"] = period_return(ai_picks, state["prev"]["ai"], fwd)
        r_mom, state["prev"]["mom"] = period_return(mom_picks, state["prev"]["mom"], fwd)
        for s in range(n_random):
            pk = rng.choice(day.index.to_numpy(), topn, replace=False).tolist()
            rand_ret[k, s], rand_prev[s] = period_return(pk, rand_prev[s], fwd)
        res.append({"date": pd.Timestamp(d), "AI模型": r_ai, "動能規則": r_mom,
                    "隨機選股(平均)": np.nan, "全部股票平均": fwd.mean(),
                    "_k": k, "picks": ",".join(ai_picks)})

    out = pd.DataFrame(res).set_index("date")
    out["隨機選股(平均)"] = rand_ret[out["_k"].to_numpy()].mean(axis=1)
    rand_annual = np.array([metrics(pd.Series(rand_ret[out["_k"].to_numpy(), s]))["年化報酬"] for s in range(n_random)])
    return out, np.array(ics), rand_annual


def report(out: pd.DataFrame, ics: np.ndarray, rand_annual: np.ndarray, topn: int) -> str:
    bench = out["全部股票平均"]
    rows = {c: metrics(out[c], bench) for c in ["AI模型", "動能規則", "隨機選股(平均)", "全部股票平均"]}
    tab = pd.DataFrame(rows).T
    tab.loc["隨機選股(平均)", "超額t值"] = np.nan  # 200 組平均後波動被壓低，t 值沒有意義
    ic_t = ics.mean() / (ics.std() / np.sqrt(len(ics)))
    ai_ann = rows["AI模型"]["年化報酬"]
    beat_rand = (rand_annual < ai_ann).mean()
    ai_t = rows["AI模型"]["超額t值"]

    fmt = {c: "{:.1%}".format for c in ["年化報酬", "年化波動", "最大回撤", "單期勝率", "相對基準年化超額"]}
    fmt.update({"夏普值": "{:.2f}".format, "超額t值": "{:.2f}".format, "期數": "{:.0f}".format})
    shown = tab.copy()
    for c, f in fmt.items():
        if c in shown:
            shown[c] = shown[c].map(lambda v, f=f: f(v) if pd.notna(v) else "—")

    checks = [
        ("IC 平均 > 0.02 且 t > 2（預測分數與實際報酬有穩定正相關）", ics.mean() > 0.02 and ic_t > 2),
        ("AI 淨超額報酬的 t 值 > 2（超額不是運氣）", bool(ai_t > 2)),
        ("AI 年化報酬勝過 90% 以上的隨機選股", beat_rand >= 0.90),
        ("AI 年化報酬高於簡單動能規則", ai_ann > rows["動能規則"]["年化報酬"]),
    ]
    lines = [
        f"# 回測報告（每 {F.HOLD} 個交易日調整、選前 {topn} 檔、等權重、已扣成本）", "",
        f"期間：{out.index.min().date()} ~ {out.index.max().date()}，共 {len(out)} 期（每期 {F.HOLD} 個交易日）", "",
        shown.to_markdown(), "",
        f"- 預測力 IC：平均 {ics.mean():.3f}，t 值 {ic_t:.2f}（>0.02 且 t>2 才算有點東西）",
        f"- AI 勝過 {beat_rand:.0%} 的隨機選股組合（200 次模擬）", "",
        "## 通過檢查了嗎？（全部通過才有資格進入紙上交易，仍不代表保證賺錢）",
    ]
    lines += [f"- [{'x' if ok else ' '}] {txt}" for txt, ok in checks]
    lines += ["", "## 這份回測仍然偏樂觀的原因（請務必記得）",
              "- 倖存者偏差：用『現在』的成分股回頭測，這些股票本來就是過去表現好才在名單內。",
              "- 假設一定買得到、賣得掉；跌停鎖死賣不出、盤中大單衝擊都沒算（漲停鎖死買不到有排除）。",
              "- 測試期間若只有 2～3 年，可能只經歷一種行情。結果的不確定性很大，看 t 值，不要只看年化報酬。"]
    return "\n".join(lines)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--topn", type=int, default=5)
    ap.add_argument("--minval", type=float, default=1e8, help="近 20 日平均成交金額下限（元）")
    ap.add_argument("--hold", type=int, default=5, help="持有交易日數（越長，換手與成本越低）")
    ap.add_argument("--buffer", type=int, default=1, help="緩衝帶倍數：原持股在前 topn*buffer 名內就續抱（1=不緩衝）")
    a = ap.parse_args()
    F.HOLD = a.hold
    PPY = 252 / F.HOLD
    prices = pd.read_csv(PROC / "prices.csv", parse_dates=["date"], dtype={"code": str})
    out, ics, rand_annual = run(prices, topn=a.topn, minval=a.minval, buffer=a.buffer)
    text = report(out, ics, rand_annual, a.topn)
    OUT.mkdir(parents=True, exist_ok=True)
    out.drop(columns="_k").to_csv(OUT / "backtest_periods.csv")
    (OUT / "backtest_report.md").write_text(text, encoding="utf-8")
    print(text)
