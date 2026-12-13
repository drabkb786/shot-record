import os
import shutil
import subprocess
import time
from concurrent.futures import ThreadPoolExecutor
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


def verify(path):
    sample = subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-xerror", "-protocol_whitelist", "file",
                             "-f", "mov", "-i", str(path), "-map", "0:v:0", "-frames:v", "1",
                             "-vf", "scale=2:2", "-pix_fmt", "rgb24", "-f", "rawvideo", "pipe:1"],
                            check=True, capture_output=True, timeout=15)
    if len(sample.stdout) != 12:
        raise ValueError("No complete video frame was decoded. The unfinished file was kept.")


def publish(partial, final):
    verify(partial)
    try:
        os.link(partial, final)
    except FileExistsError:
        raise ValueError("A video with that name already exists.")
    except OSError:
        with final.open("xb") as destination:
            try:
                with partial.open("rb") as source:
                    shutil.copyfileobj(source, destination)
                destination.flush()
                os.fsync(destination.fileno())
            except BaseException:
                final.unlink(missing_ok=True)
                raise
    partial.unlink()


def recover(source):
    if not source.name.lower().endswith(".partial.mp4"):
        raise ValueError("Choose an unfinished .partial.mp4 recording.")
    dest = source.with_name(source.name[:-12] + " (recovered).mp4")
    temporary = source.with_name(".rebuild-" + uuid4().hex + ".mp4")
    try:
        subprocess.run(["ffmpeg", "-nostdin", "-n", "-v", "error", "-fflags", "+discardcorrupt", "-protocol_whitelist", "file", "-f", "mov",
                        "-i", str(source), "-map", "0:v:0", "-map", "0:a?", "-c", "copy", str(temporary)],
                       check=True, capture_output=True, timeout=300)
        subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-xerror", "-protocol_whitelist", "file",
                        "-f", "mov", "-i", str(temporary), "-map", "0:v:0", "-map", "0:a?",
                        "-f", "null", "-"], check=True, stdout=subprocess.DEVNULL,
                       stderr=subprocess.DEVNULL, timeout=max(300, temporary.stat().st_size // 100000))
        publish(temporary, dest)
        return dest
    finally:
        temporary.unlink(missing_ok=True)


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
        self.finishing = None
        self.worker = ThreadPoolExecutor(max_workers=1)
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
        row = tk.Frame(root, bg="#f3f4fb")
        row.pack(pady=12)
        ttk.Button(row, text="Open folder", command=self.open_folder).pack(side="left", padx=4)
        restore = ttk.Button(row, text="Recover video", command=self.restore)
        restore.pack(side="left", padx=4)
        self.settings.append(restore)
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

    def restore(self):
        path = filedialog.askopenfilename(parent=self.root, initialdir=str(self.folder),
                                          filetypes=[("Unfinished recording", "*.partial.mp4")])
        if not path:
            return
        self.status.set("Recovering…")
        for control in self.settings + [self.rate, self.button]:
            control.configure(state="disabled")
        self.finishing = self.worker.submit(recover, Path(path))

    def toggle(self):
        if self.session:
            if self.stopping:
                return
            self.stopping = time.monotonic()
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
            self.space_check = self.started
            self.stopping = None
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
            now = time.monotonic()
            if self.stopping and now-self.stopping > 30:
                self.session.kill()
            elif not self.stopping and now-self.space_check > 4:
                self.space_check = now
                try:
                    if shutil.disk_usage(self.folder).free < 200 * 1024 ** 2:
                        self.toggle()
                except OSError:
                    self.toggle()
            if self.session.poll() is not None:
                success = self.session.returncode == 0 and self.partial.exists()
                self.session.stdin.close()
                self.session.stderr.close()
                self.session = None
                self.button.configure(state="disabled")
                if success:
                    self.status.set("Checking video…")
                    self.finishing = self.worker.submit(publish, self.partial, self.target)
                else:
                    self.finish(self.errors.decode(errors="replace") or "Could not record the selected screen.")
                    if self.closing:
                        return
        if self.finishing and self.finishing.done():
            future, self.finishing = self.finishing, None
            try:
                result = future.result()
                if result:
                    self.folder = result.parent
                    self.update_label()
                self.finish(None, "Recovered a copy" if result else "Saved")
            except (OSError, ValueError, subprocess.SubprocessError) as exc:
                self.finish("Could not finish the video. The source was kept. " + str(exc))
            if self.closing:
                return
        self.root.after(200, self.tick)

    def finish(self, error, text=""):
        self.status.set("Video check failed" if error else text)
        if error:
            messagebox.showerror("Noway Shot", error)
        if self.closing:
            self.root.destroy()
            return
        for control in self.settings:
            control.configure(state="normal")
        self.rate.configure(state="readonly")
        self.button.configure(state="normal", text="Start recording")

    def close(self):
        if self.finishing:
            self.closing = True
        elif self.session:
            self.closing = True
            self.toggle()
        else:
            self.root.destroy()


if __name__ == "__main__":
    window = tk.Tk()
    studio = Studio(window)
    window.mainloop()
