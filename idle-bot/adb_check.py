"""放置修仙自動化：第一步 ADB 驗證工具（含簡易視覺化面板）。

功能：
- 偵測手機（USB，或輸入 IP:埠 用 Wi-Fi 連線）
- 顯示手機型號、Android 版本、解析度、目前前景 App 套件名稱
- 擷取手機畫面並顯示在視窗中
- 在畫面上點一下 → 送出點擊到手機，畫上紅圈標記並記錄
- 儲存原始截圖（不裁切、不縮小）到 screenshots 資料夾

這一版只有「人點 → 手機點」，沒有任何自動點擊。
"""
import datetime as dt
import io
import os
import shutil
import subprocess
import sys
import tkinter as tk
from tkinter import messagebox

from PIL import Image, ImageTk

APP_DIR = os.path.dirname(sys.executable if getattr(sys, "frozen", False) else os.path.abspath(__file__))
SHOT_DIR = os.path.join(APP_DIR, "screenshots")
LOG_DIR = os.path.join(APP_DIR, "logs")
NO_WINDOW = 0x08000000 if os.name == "nt" else 0  # Windows 上不跳出黑色命令列視窗


def find_adb():
    exe = "adb.exe" if os.name == "nt" else "adb"
    local = os.path.join(APP_DIR, "platform-tools", exe)
    if os.path.isfile(local):
        return local
    return shutil.which("adb")


class Adb:
    def __init__(self, path):
        self.path = path
        self.serial = None

    def run(self, *args, binary=False, timeout=20):
        cmd = [self.path]
        if self.serial:
            cmd += ["-s", self.serial]
        cmd += list(args)
        r = subprocess.run(cmd, capture_output=True, timeout=timeout, creationflags=NO_WINDOW)
        if r.returncode != 0:
            raise RuntimeError((r.stderr or r.stdout).decode("utf-8", "replace").strip() or f"adb 失敗：{args}")
        return r.stdout if binary else r.stdout.decode("utf-8", "replace")

    def devices(self):
        out = Adb(self.path).run("devices")
        found = []
        for line in out.splitlines()[1:]:
            parts = line.split()
            if len(parts) >= 2:
                found.append((parts[0], parts[1]))
        return found

    def connect(self, addr):
        return Adb(self.path).run("connect", addr)

    def prop(self, name):
        return self.run("shell", "getprop", name).strip()

    def info(self):
        size = self.run("shell", "wm", "size").strip()
        density = self.run("shell", "wm", "density").strip()
        return {
            "型號": f"{self.prop('ro.product.manufacturer')} {self.prop('ro.product.model')}",
            "Android 版本": self.prop("ro.build.version.release"),
            "解析度": size.replace("Physical size:", "實體").replace("Override size:", "覆寫"),
            "DPI": density.replace("Physical density:", "實體").replace("Override density:", "覆寫"),
            "前景 App": self.foreground(),
        }

    def foreground(self):
        try:
            out = self.run("shell", "dumpsys", "window")
        except RuntimeError:
            return "（讀不到）"
        for line in out.splitlines():
            if "mCurrentFocus" in line or "mFocusedApp" in line:
                for token in line.replace("}", " ").split():
                    if "/" in token and "." in token:
                        return token.split("/")[0]
        return "（讀不到）"

    def screencap(self):
        data = self.run("exec-out", "screencap", "-p", binary=True)
        return data, Image.open(io.BytesIO(data))

    def tap(self, x, y):
        self.run("shell", "input", "tap", str(int(x)), str(int(y)))
        return True


class App:
    MAX_H = 760  # 視窗中顯示的畫面高度上限（只影響顯示，存檔一律原尺寸）

    def __init__(self, root):
        self.root = root
        root.title("放置修仙自動化 - ADB 驗證")
        self.adb = None
        self.raw_png = None
        self.img = None
        self.scale = 1.0
        self.markers = []
        os.makedirs(LOG_DIR, exist_ok=True)
        self.logfile = open(os.path.join(LOG_DIR, dt.datetime.now().strftime("%Y%m%d_%H%M%S") + ".log"), "a", encoding="utf-8")

        bar = tk.Frame(root)
        bar.pack(fill="x", padx=6, pady=4)
        tk.Button(bar, text="偵測手機", command=self.detect).pack(side="left")
        tk.Label(bar, text="  Wi-Fi IP:埠").pack(side="left")
        self.addr = tk.Entry(bar, width=20)
        self.addr.pack(side="left")
        tk.Button(bar, text="連線", command=self.wifi_connect).pack(side="left")
        tk.Button(bar, text="重新截圖", command=self.refresh).pack(side="left", padx=(12, 0))
        tk.Button(bar, text="儲存原始截圖", command=self.save_shot).pack(side="left")
        self.auto = tk.BooleanVar(value=False)
        tk.Checkbutton(bar, text="每 2 秒自動更新畫面", variable=self.auto, command=self.loop).pack(side="left", padx=8)
        self.tap_on = tk.BooleanVar(value=False)
        tk.Checkbutton(bar, text="允許點擊送到手機", variable=self.tap_on, fg="red").pack(side="left")

        body = tk.Frame(root)
        body.pack(fill="both", expand=True)
        self.canvas = tk.Canvas(body, width=360, height=self.MAX_H, bg="#222")
        self.canvas.pack(side="left", padx=6, pady=6)
        self.canvas.bind("<Button-1>", self.on_click)
        right = tk.Frame(body)
        right.pack(side="left", fill="both", expand=True, padx=6, pady=6)
        tk.Label(right, text="裝置資訊").pack(anchor="w")
        self.info_box = tk.Text(right, height=7, width=60)
        self.info_box.pack(fill="x")
        tk.Label(right, text="操作紀錄").pack(anchor="w", pady=(8, 0))
        self.log_box = tk.Text(right, height=30, width=60)
        self.log_box.pack(fill="both", expand=True)

        path = find_adb()
        if not path:
            self.log("找不到 adb。請確認 platform-tools 資料夾和本程式放在一起。")
        else:
            self.adb = Adb(path)
            self.log(f"adb：{path}")
            self.detect()

    # ---- 工具 ----
    def log(self, msg):
        line = f"[{dt.datetime.now():%H:%M:%S}] {msg}"
        self.log_box.insert("end", line + "\n")
        self.log_box.see("end")
        self.logfile.write(line + "\n")
        self.logfile.flush()

    def guard(self, fn, *a):
        if not self.adb:
            self.log("adb 未就緒")
            return None
        try:
            return fn(*a)
        except Exception as e:  # noqa: BLE001
            self.log(f"錯誤：{e}")
            return None

    # ---- 動作 ----
    def detect(self):
        devs = self.guard(self.adb.devices) if self.adb else None
        if devs is None:
            return
        if not devs:
            self.log("沒有偵測到手機。請確認：USB 線已接、開發人員選項中的 USB 偵錯已開，並在手機上按「允許」。")
            return
        for serial, state in devs:
            self.log(f"裝置 {serial}：{state}")
        ok = [s for s, st in devs if st == "device"]
        if not ok:
            if any(st == "unauthorized" for _, st in devs):
                self.log("手機尚未授權：請看手機畫面，勾選「一律允許」後按允許，再按一次「偵測手機」。")
            return
        self.adb.serial = ok[0]
        info = self.guard(self.adb.info)
        if info:
            self.info_box.delete("1.0", "end")
            self.info_box.insert("end", f"序號：{self.adb.serial}\n")
            for k, v in info.items():
                self.info_box.insert("end", f"{k}：{v}\n")
            self.log(f"已連上 {info['型號']}，Android {info['Android 版本']}")
        self.refresh()

    def wifi_connect(self):
        addr = self.addr.get().strip()
        if not addr:
            self.log("請先輸入手機的 IP:埠（例如 192.168.1.23:5555）")
            return
        out = self.guard(self.adb.connect, addr)
        if out is not None:
            self.log(out.strip())
            self.detect()

    def refresh(self):
        if not self.adb or not self.adb.serial:
            return
        res = self.guard(self.adb.screencap)
        if not res:
            return
        self.raw_png, self.img = res
        w, h = self.img.size
        self.scale = min(1.0, self.MAX_H / h)
        shown = self.img.resize((int(w * self.scale), int(h * self.scale)))
        self.tkimg = ImageTk.PhotoImage(shown)
        self.canvas.config(width=shown.width, height=shown.height)
        self.canvas.delete("all")
        self.canvas.create_image(0, 0, image=self.tkimg, anchor="nw")
        self.redraw_markers()

    def loop(self):
        if self.auto.get():
            self.refresh()
            self.root.after(2000, self.loop)

    def save_shot(self):
        if not self.raw_png:
            self.log("還沒有截圖")
            return
        os.makedirs(SHOT_DIR, exist_ok=True)
        name = os.path.join(SHOT_DIR, dt.datetime.now().strftime("%Y%m%d_%H%M%S") + ".png")
        with open(name, "wb") as f:
            f.write(self.raw_png)
        self.log(f"已存原始截圖 {self.img.size[0]}x{self.img.size[1]}：{name}")

    def on_click(self, ev):
        if not self.img:
            return
        x, y = round(ev.x / self.scale), round(ev.y / self.scale)
        if not self.tap_on.get():
            self.log(f"（未送出）座標 ({x}, {y}) — 要真的點手機請先勾「允許點擊送到手機」")
            return
        if not messagebox.askyesno("確認點擊", f"要在手機上點 ({x}, {y}) 嗎？\n請確認不是儲值或購買按鈕。"):
            return
        if not self.guard(self.adb.tap, x, y):
            return
        self.log(f"已點擊 ({x}, {y})")
        self.markers = (self.markers + [(x, y)])[-5:]
        self.redraw_markers()
        self.root.after(800, self.refresh)

    def redraw_markers(self):
        self.canvas.delete("marker")
        for i, (x, y) in enumerate(self.markers):
            cx, cy, r = x * self.scale, y * self.scale, 12
            color = "red" if i == len(self.markers) - 1 else "orange"
            self.canvas.create_oval(cx - r, cy - r, cx + r, cy + r, outline=color, width=3, tags="marker")


def main():
    root = tk.Tk()
    App(root)
    root.mainloop()


if __name__ == "__main__":
    main()
