"""共用小工具：路徑、民國年轉換、數字解析、股票清單。"""
import os
from pathlib import Path
import pandas as pd

ROOT = Path(__file__).parent
# 預設用 data/；測試時可設環境變數 STOCK_AI_DATA 指到別的資料夾，避免模擬資料混進真實資料
DATA = Path(os.environ.get("STOCK_AI_DATA", ROOT / "data"))
RAW = DATA / "raw"          # 原始下載檔（證交所回傳的 JSON）
PROC = DATA / "processed"   # 清理後的表格
OUT = Path(os.environ.get("STOCK_AI_OUT", ROOT / "output"))  # 回測報告、選股結果


def roc_to_date(s: str) -> pd.Timestamp:
    """'115/11/02' -> Timestamp('2026-11-02')（民國年 + 1911 = 西元年）"""
    y, m, d = s.strip().split("/")
    return pd.Timestamp(int(y) + 1911, int(m), int(d))


def to_num(x) -> float:
    """'2,330.00' -> 2330.0；'--'、空字串 -> NaN"""
    x = str(x).replace(",", "").strip()
    if x in ("", "--", "-", "X0.00"):
        return float("nan")
    try:
        return float(x)
    except ValueError:
        return float("nan")


def load_universe() -> list[str]:
    """讀 universe.csv 的股票代號清單。"""
    df = pd.read_csv(ROOT / "universe.csv", dtype=str, comment="#")
    return df["code"].str.strip().tolist()
