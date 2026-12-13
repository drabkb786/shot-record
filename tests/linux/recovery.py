import os
import runpy
import subprocess
import tempfile
import time
from pathlib import Path


def check_recovery():
    app = runpy.run_path(str(Path(__file__).resolve().parents[2] / "platforms/linux/noway.py"))
    with tempfile.TemporaryDirectory() as folder:
        source = Path(folder) / "Interrupted.partial.mp4"
        options = app["arguments"](source, (0, 0, 320, 240), 30, True, False)
        command = ["ffmpeg", "-nostdin", "-loglevel", "error", "-re", "-f", "lavfi",
                   "-i", "testsrc2=size=320x240:rate=30", "-f", "lavfi",
                   "-i", "sine=frequency=440:sample_rate=48000", "-flush_packets", "1"]
        with subprocess.Popen(command + options[options.index("-c:a"):]) as process:
            try:
                deadline = time.monotonic() + 20
                while time.monotonic() < deadline:
                    if process.poll() is not None:
                        raise RuntimeError("Encoder stopped unexpectedly")
                    if source.exists() and source.read_bytes().count(b"moof") >= 2:
                        break
                    time.sleep(0.1)
                else:
                    raise TimeoutError("No complete fragments")
            finally:
                process.kill()
                process.wait()
        recording = source.read_bytes()
        for percent in (100, 83, 92, 99):
            clip = source.with_name(f"Clip {percent}.partial.mp4")
            original = recording[:len(recording) * percent // 100]
            clip.write_bytes(original)
            recovered = app["recover"](clip)
            if clip.read_bytes() != original:
                raise AssertionError("The interrupted capture changed")
            subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-xerror", "-i", str(recovered),
                            "-map", "0:v:0", "-map", "0:a:0", "-f", "null", "-"], check=True)
            codecs = subprocess.check_output(["ffprobe", "-v", "error", "-show_entries", "stream=codec_name",
                                              "-of", "csv=p=0", str(recovered)], text=True).splitlines()
            if sorted(codecs) != ["aac", "h264"]:
                raise AssertionError(codecs)
            print(f"Full decode of H.264 and AAC from {percent}% of interrupted capture, original preserved")


if __name__ == "__main__":
    os.environ.setdefault("DISPLAY", ":0")
    check_recovery()
