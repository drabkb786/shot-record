import os
import shutil
import subprocess
import sys
import time
import tkinter as tk
from datetime import datetime
from pathlib import Path
from tkinter import filedialog, messagebox, ttk
from uuid import uuid4


def arguments(target, region, fps, audio, cursor):
    x, y, width, height = region
    if width < 16 or height < 16 or min(x, y) < 0:
        raise ValueError("Select an area of at least 16 × 16 pixels.")
    command = ["ffmpeg", "-hide_banner", "-loglevel", "error", "-n",
               "-thread_queue_size", "256", "-f", "x11grab", "-framerate", str(fps),
               "-draw_mouse", str(int(cursor)), "-video_size", f"{width & ~1}x{height & ~1}",
               "-i", f"{os.environ['DISPLAY']}+{x},{y}"]
    if audio:
        command += ["-thread_queue_size", "512", "-f", "pulse", "-i", "default",
                    "-c:a", "aac", "-b:a", "160k"]
    return command + ["-c:v", "libx264", "-preset", "ultrafast", "-crf", "21",
                      "-pix_fmt", "yuv420p", "-g", str(fps * 2),
                      "-movflags", "+frag_keyframe+empty_moov+default_base_moof", str(target)]


class Studio:
    def __init__(self, root):
        self.root = root
        root.title("Noway Shot")
        root.resizable(False, False)
        root.configure(bg="#f3f4fb")
        self.screen = (0, 0, root.winfo_screenwidth(), root.winfo_screenheight())
        self.region = self.screen
        self.folder = Path.home() / "Videos" / "Noway Shot"
        self.session = None
        self.closing = False
        self.status = tk.StringVar(value="Ready")
        self.clock = tk.StringVar(value="00:00:00")
        self.fps = tk.IntVar(value=30)
        self.mic = tk.BooleanVar()
        self.cursor = tk.BooleanVar(value=True)
        self.label = tk.StringVar()
        self.settings = []
        tk.Label(root, text="Noway Shot", fg="#1c2137", bg="#f3f4fb",
                 font=("Sans", 18, "bold")).pack(anchor="w", padx=22, pady=14)
        header = tk.Frame(root, bg="#171c35")
        header.pack(fill="x", padx=22)
        tk.Label(header, textvariable=self.status, fg="#91efdc", bg="#171c35",
                 font=("Sans", 11)).pack(pady=(16, 0))
        tk.Label(header, textvariable=self.clock, fg="white", bg="#171c35",
                 font=("Monospace", 29, "bold")).pack(pady=(5, 17))
        row = tk.Frame(root, bg="#f3f4fb")
        row.pack(fill="x", padx=22, pady=12)
        for label, fn in [("Full screen", self.full), ("Choose area", self.select), ("Save to…", self.choose)]:
            button = ttk.Button(row, text=label, command=fn)
            button.pack(side="left", padx=3, expand=True, fill="x")
            self.settings.append(button)
        tk.Label(root, textvariable=self.label, bg="#f3f4fb", fg="#4c5370",
                 wraplength=415, justify="left").pack(anchor="w", padx=24)
        row = tk.Frame(root, bg="#f3f4fb")
        row.pack(fill="x", padx=22, pady=15)
        for label, variable in [("Microphone", self.mic), ("Show cursor", self.cursor)]:
            box = tk.Checkbutton(row, text=label, variable=variable, bg="#f3f4fb")
            box.pack(side="left", padx=4)
            self.settings.append(box)
        self.rate = ttk.Combobox(row, values=(15, 30, 60), width=4, textvariable=self.fps, state="readonly")
        self.rate.pack(side="right")
        tk.Label(row, text="FPS ", bg="#f3f4fb").pack(side="right")
        self.button = tk.Button(root, text="Start recording", command=self.toggle, bg="#d93550",
                                fg="white", relief="flat", font=("Sans", 12, "bold"), pady=10, width=36)
        self.button.pack(fill="x", padx=22)
        ttk.Button(root, text="Open folder", command=self.open_folder).pack(pady=12)
        root.protocol("WM_DELETE_WINDOW", self.close)
        self.update_label()
        self.tick()

    def update_label(self):
        x, y, w, h = self.region
        self.label.set(f"{w & ~1} × {h & ~1} px   ·   {self.folder}")

    def full(self):
        self.region = self.screen
        self.update_label()

    def choose(self):
        path = filedialog.askdirectory(parent=self.root, initialdir=str(self.folder))
        if path:
            self.folder = Path(path)
            self.update_label()

    def open_folder(self):
        try:
            self.folder.mkdir(parents=True, exist_ok=True)
            subprocess.Popen(["xdg-open", str(self.folder)])
        except OSError as exc:
            messagebox.showerror("Folder", str(exc))

    def select(self):
        self.root.withdraw()
        overlay = tk.Toplevel(self.root)
        overlay.overrideredirect(True)
        overlay.geometry(f"{self.screen[2]}x{self.screen[3]}+0+0")
        overlay.attributes("-alpha", .42, "-topmost", True)
        canvas = tk.Canvas(overlay, bg="#121833", cursor="crosshair", highlightthickness=0)
        canvas.pack(expand=True, fill="both")
        box = canvas.create_rectangle(0, 0, 0, 0, outline="white", width=3, fill="#7277ff")
        start = []

        def dismiss(event=None):
            overlay.destroy()
            self.root.deiconify()

        def move(event):
            if start:
                canvas.coords(box, *start, event.x, event.y)

        def done(event):
            if not start:
                return
            x, y = start
            x1, x2 = sorted((x, min(max(0, event.x), self.screen[2])))
            y1, y2 = sorted((y, min(max(0, event.y), self.screen[3])))
            if x2 - x1 >= 16 and y2 - y1 >= 16:
                self.region = (x1, y1, x2 - x1, y2 - y1)
                self.update_label()
            dismiss()

        canvas.bind("<ButtonPress-1>", lambda e: start.extend((e.x, e.y)))
        canvas.bind("<B1-Motion>", move)
        canvas.bind("<ButtonRelease-1>", done)
        overlay.bind("<Escape>", dismiss)
        overlay.bind("<Button-3>", dismiss)
        overlay.focus_force()

    def toggle(self):
        if self.session:
            self.status.set("Saving…")
            self.button.configure(state="disabled")
            try:
                self.session.stdin.write(b"q\n")
                self.session.stdin.flush()
            except OSError:
                pass
            return
        if os.environ.get("XDG_SESSION_TYPE") == "wayland" or not os.getenv("DISPLAY"):
            messagebox.showwarning("X11 required", "Sign in to an X11 desktop session for this build.")
            return
        try:
            self.folder.mkdir(parents=True, exist_ok=True)
            if shutil.disk_usage(self.folder).free < 200 * 1024 ** 2:
                raise ValueError("Less than 200 MiB of free space.")
            name = datetime.now().strftime("Noway Shot %Y-%m-%d %H-%M-%S ") + uuid4().hex[:8]
            self.target = self.folder / (name + ".mp4")
            self.partial = self.folder / (name + ".partial.mp4")
            command = arguments(self.partial, self.region, self.fps.get(), self.mic.get(), self.cursor.get())
            self.session = subprocess.Popen(command, stdin=subprocess.PIPE, stderr=subprocess.PIPE,
                                            stdout=subprocess.DEVNULL)
            os.set_blocking(self.session.stderr.fileno(), False)
            self.errors = b""
            self.started = time.monotonic()
            for control in self.settings + [self.rate]:
                control.configure(state="disabled")
            self.button.configure(text="Stop and save")
            self.status.set("Recording")
        except (OSError, ValueError) as exc:
            messagebox.showerror("Recording", str(exc))

    def tick(self):
        if self.session:
            self.errors = (self.errors + (self.session.stderr.read() or b""))[-2000:]
            elapsed = int(time.monotonic() - self.started)
            self.clock.set(f"{elapsed // 3600:02}:{elapsed // 60 % 60:02}:{elapsed % 60:02}")
            if self.session.poll() is not None:
                success = self.session.returncode == 0 and self.partial.exists()
                self.session = None
                try:
                    if not success:
                        raise ValueError(self.errors.decode(errors="replace") or "Could not capture the selected screen.")
                    subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-xerror", "-i", str(self.partial),
                                    "-map", "0:v:0", "-frames:v", "1", "-f", "null", "-"], check=True, timeout=12)
                    if self.target.exists():
                        raise ValueError("The destination already exists.")
                    self.partial.rename(self.target)
                    self.status.set("Saved")
                except (OSError, ValueError, subprocess.SubprocessError) as exc:
                    self.status.set("Recording failed")
                    messagebox.showerror("Noway Shot", str(exc))
                if self.closing:
                    self.root.destroy()
                    return
                for control in self.settings:
                    control.configure(state="normal")
                self.rate.configure(state="readonly")
                self.button.configure(state="normal", text="Start recording")
        self.root.after(200, self.tick)

    def close(self):
        if self.session:
            self.closing = True
            self.toggle()
        else:
            self.root.destroy()


if __name__ == "__main__":
    window = tk.Tk()
    studio = Studio(window)
    if "--test" in sys.argv:
        studio.folder = Path(sys.argv[2])
        studio.region = (0, 0, 320, 240)
        window.after(500, studio.toggle)
        window.after(3400, studio.toggle)
        window.after(6700, studio.close)
    window.mainloop()
