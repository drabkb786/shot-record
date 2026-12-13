import json
import os
import runpy
import subprocess
import tempfile
import time
from pathlib import Path


def measure(app, folder, fps):
    source = folder / f"Sample {fps}.partial.mp4"
    args = app["arguments"](source, (0, 0, 1920, 1080), fps, True, False)
    command = ["ffmpeg", "-v", "error", "-nostdin", "-f", "lavfi", "-i", f"testsrc2=size=1920x1080:rate={fps}",
               "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000", "-t", "10"]
    start = time.monotonic()
    subprocess.run(command + args[args.index("-c:a"):], check=True, timeout=180)
    encoded = time.monotonic()
    app["verify"](source)
    checked = time.monotonic()
    recovered = app["recover"](source)
    done = time.monotonic()
    result = subprocess.check_output(["ffprobe", "-v", "error", "-count_frames", "-show_entries",
                                      "stream=codec_name,nb_read_frames,width,height,duration",
                                      "-of", "json", str(recovered)], timeout=180)
    streams = json.loads(result)["streams"]
    video, audio = streams
    if (video["codec_name"], video["width"], video["height"], int(video["nb_read_frames"])) != (
            "h264", 1920, 1080, fps * 10):
        raise RuntimeError(video)
    if audio["codec_name"] != "aac" or any(abs(float(stream["duration"]) - 10) >= 0.1 for stream in streams):
        raise RuntimeError(streams)
    print(f"1080p {fps} fps, {fps * 10} video frames and AAC, encode {encoded - start:.2f} s, "
          f"verify {checked - encoded:.2f} s, recover {done - checked:.2f} s")


if __name__ == "__main__":
    os.environ.setdefault("DISPLAY", ":0")
    studio = runpy.run_path(str(Path(__file__).resolve().parents[1] / "platforms/linux/noway.py"))
    with tempfile.TemporaryDirectory() as root:
        for rate in (30, 60):
            measure(studio, Path(root), rate)
