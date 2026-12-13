import runpy
import shutil
import subprocess
import sys
import tkinter as tk
from pathlib import Path

app = runpy.run_path("/usr/bin/noway-shot")
window = tk.Tk()
studio = app["Studio"](window)
studio.folder = Path(sys.argv[1])
studio.region = (0, 0, 320, 240)
window.after(500, studio.toggle)
window.after(3400, studio.toggle)
window.after(7200, studio.close)
window.mainloop()
assert studio.target.is_file()
app["verify"](studio.target)
shutil.copyfile(studio.target, studio.partial)
original = studio.partial.read_bytes()
result = app["recover"](studio.partial)
assert result.is_file() and studio.partial.read_bytes() == original
print("Recovered", result.name)
before = result.read_bytes()
try:
    app["publish"](studio.partial, result)
    raise AssertionError("Replaced a saved video")
except ValueError:
    assert result.read_bytes() == before
print("Existing file preserved")
empty = studio.folder / "Empty.partial.mp4"
empty.write_bytes(b"")
try:
    app["verify"](empty)
    raise AssertionError("Empty file accepted")
except (ValueError, subprocess.CalledProcessError):
    print("Empty file rejected")
