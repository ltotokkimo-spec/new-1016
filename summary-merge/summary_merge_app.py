# -*- coding: utf-8 -*-
"""
USS測試資料工具（主程式）：分頁切換
  1. Cal2_Testing：operator_log.csv 即時檢視（兩組來源）
  2. Roll Testing：Summary*.xlsx 合併、篩選、統計、匯出

更新方式：下載新版 exe 取代舊檔。
命令列（不開視窗，只合併 Summary）：TestDataTool.exe <來源目錄> [-o 輸出.xlsx]
"""
import json
import os
import queue
import shutil
import sys

import merge_core
from version import VERSION

APP_TITLE = "USS測試資料工具"
APPDATA_DIR = os.path.join(os.environ.get("APPDATA") or os.path.expanduser("~"), "SummaryMerge")
CONFIG_PATH = os.path.join(APPDATA_DIR, "settings.json")


def exe_dir():
    if getattr(sys, "frozen", False):
        return os.path.dirname(sys.executable)
    return os.path.dirname(os.path.abspath(__file__))


def remove_old_online_update():
    """舊版線上更新下載的程式碼（%APPDATA%\\SummaryMerge\\app）已不再使用，刪掉避免混淆。"""
    for d in ("app", "app.new", "app.old"):
        shutil.rmtree(os.path.join(APPDATA_DIR, d), ignore_errors=True)


def load_config():
    try:
        with open(CONFIG_PATH, encoding="utf-8") as f:
            return json.load(f)
    except Exception:  # noqa: BLE001
        return {}


class Shell:
    def __init__(self, root):
        import tkinter as tk
        from tkinter import ttk
        from tab_csv import CsvTab
        from tab_summary import SummaryTab

        self.tk, self.ttk = tk, ttk
        self.root = root
        self.cfg = load_config()
        self.q = queue.Queue()
        self.app_dir = exe_dir()

        root.title(f"{APP_TITLE} v{VERSION}")
        root.geometry(self.cfg.get("geometry", "1500x800"))
        root.minsize(1000, 600)
        if self.cfg.get("maximized"):
            try:
                root.state("zoomed")
            except tk.TclError:
                pass
        try:
            ttk.Style().theme_use("vista" if sys.platform.startswith("win") else "clam")
        except tk.TclError:
            pass
        style = ttk.Style()
        style.configure("Treeview", rowheight=22)
        style.configure("Treeview.Heading", font=("", 9, "bold"))
        style.configure("TNotebook.Tab", padding=(14, 4), font=("", 10, "bold"))

        self.nb = ttk.Notebook(root)
        self.nb.pack(fill="both", expand=True)
        self.tabs = []
        for cls in (CsvTab, SummaryTab):
            t = cls(self, self.nb)
            self.nb.add(t.frame, text=f"  {t.TAB_TITLE}  ")
            self.tabs.append(t)
        self.nb.select(min(self.cfg.get("tab", 0), len(self.tabs) - 1))
        self.nb.bind("<<NotebookTabChanged>>", lambda _e: self._on_tab())
        self._build_menu()

        root.protocol("WM_DELETE_WINDOW", self.on_close)
        root.after(50, self._poll)
        for t in self.tabs:
            root.after(300, lambda t=t: t.reload(force=True, scroll="top"))
            self._schedule(t)
        for k in ("auto_check_update", "update_source"):     # 舊版線上更新的設定
            self.cfg.pop(k, None)

    # ---------- 基礎
    def post(self, fn):
        """背景執行緒把要在 UI 執行的動作丟進來。"""
        self.q.put(fn)

    def _poll(self):
        try:
            while True:
                self.q.get_nowait()()
        except queue.Empty:
            pass
        self.root.after(80, self._poll)

    def _schedule(self, tab):
        def run():
            tab.tick()
            self.root.after(tab.interval() * 1000, run)
        self.root.after(tab.interval() * 1000, run)

    def current(self):
        return self.tabs[self.nb.index(self.nb.select())]

    def _on_tab(self):
        for t in self.tabs:
            t.close_date_popup()
        self.cfg["tab"] = self.nb.index(self.nb.select())

    def on_click_outside(self, popup, button, close):
        def handler(e):
            w = str(e.widget)
            if popup.winfo_exists() and (w.startswith(str(popup)) or e.widget is button):
                return
            close()
            self.root.unbind("<Button-1>", bid)
        bid = self.root.bind("<Button-1>", handler, add="+")

    def save(self):
        try:
            os.makedirs(os.path.dirname(CONFIG_PATH), exist_ok=True)
            with open(CONFIG_PATH, "w", encoding="utf-8") as f:
                json.dump(self.cfg, f, ensure_ascii=False, indent=1)
        except Exception:  # noqa: BLE001
            pass

    def on_close(self):
        try:
            z = self.root.state() == "zoomed"
        except Exception:  # noqa: BLE001
            z = False
        self.cfg["maximized"] = z
        if not z:
            self.cfg["geometry"] = self.root.geometry()
        for t in self.tabs:
            t.remember_widths()
            t.save_extra()
        self.save()
        self.root.destroy()

    def show_text(self, title, text):
        w = self.tk.Toplevel(self.root)
        w.title(title)
        w.geometry("720x420")
        t = self.tk.Text(w, wrap="word")
        t.pack(fill="both", expand=True)
        t.insert("end", text)

    # ---------- 選單
    def _build_menu(self):
        tk = self.tk
        m = tk.Menu(self.root)
        f = tk.Menu(m, tearoff=0)
        f.add_command(label="重新載入（目前分頁）", command=lambda: self.current().reload(force=True))
        f.add_command(label="匯出 Excel（目前分頁）…", command=lambda: self.current().export())
        f.add_separator()
        f.add_command(label="結束", command=self.on_close)
        m.add_cascade(label="檔案", menu=f)
        h = tk.Menu(m, tearoff=0)
        h.add_command(label="關於", command=self.about)
        m.add_cascade(label="說明", menu=h)
        self.root.config(menu=m)

    def about(self):
        from tkinter import messagebox
        messagebox.showinfo(APP_TITLE, f"{APP_TITLE}\n版本 v{VERSION}\n\n設定檔：{CONFIG_PATH}")


# ---------------------------------------------------------------- 進入點
def cli(argv):
    import argparse
    ap = argparse.ArgumentParser(description="合併來源目錄下所有 Summary*.xlsx")
    ap.add_argument("source", help="來源目錄")
    ap.add_argument("-o", "--output", help="輸出檔路徑（預設放在來源目錄）")
    args = ap.parse_args(argv)
    try:
        merge_core.run(args.source, output=args.output)
    except Exception as e:  # noqa: BLE001
        print(f"錯誤：{e}")
        return 1
    return 0


def main():
    if len(sys.argv) > 1:
        return cli(sys.argv[1:])
    import tkinter as tk
    remove_old_online_update()
    root = tk.Tk()
    Shell(root)
    root.mainloop()
    return 0


if __name__ == "__main__":
    sys.exit(main())
