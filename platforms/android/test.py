import re
import subprocess
import time
import xml.etree.ElementTree as ET
from pathlib import Path


def adb(*args):
    return subprocess.check_output(["adb", "-e", *args], timeout=35)


def press(labels, screenshot=None):
    for _ in range(9):
        try:
            adb("shell", "uiautomator", "dump", "/sdcard/ui.xml")
            view = ET.fromstring(adb("exec-out", "cat", "/sdcard/ui.xml"))
            texts = [node.get("text", "") for node in view.iter("node")]
            for node in view.iter("node"):
                label = node.get("text", "").lower()
                if label in labels:
                    left, top, right, bottom = map(int, re.findall(r"\d+", node.get("bounds")))
                    if screenshot:
                        if node.get("package") != "my.noway.shot" or "Start recording" not in texts:
                            continue
                        Path(screenshot).write_bytes(adb("exec-out", "screencap", "-p"))
                    print("Selected", label)
                    adb("shell", "input", "tap", str((left+right)//2), str((top+bottom)//2))
                    time.sleep(1.2)
                    return
        except (ET.ParseError, subprocess.CalledProcessError):
            pass
        time.sleep(1)
    raise RuntimeError(f"Missing {labels}. Last view {locals().get('texts')}")


adb("shell", "input", "keyevent", "82")
adb("shell", "wm", "size", "720x1280")
adb("shell", "wm", "density", "320")
adb("install", "build/exports/NowayShot-Android.apk")
print(adb("shell", "am", "start", "-W", "-n", "my.noway.shot/.Home").decode())
press(["microphone"], "build/exports/Android.png")
press(["start recording"])
press(["allow"])
press(["while using the app", "only this time", "allow"])
press(["start now", "start recording"])
time.sleep(4)
press(["pause"])
press(["resume"])
time.sleep(3)
press(["stop and save"])
time.sleep(2)
files = adb("shell", "ls", "-1", "/sdcard/Movies/Noway\\ Shot").decode().splitlines()
clip = next(line for line in files if line.endswith(".mp4"))
adb("pull", "/sdcard/Movies/Noway Shot/" + clip, "build/emulator.mp4")
subprocess.run(["ffmpeg", "-v", "error", "-xerror", "-i", "build/emulator.mp4", "-f", "null", "-"], check=True)
info = subprocess.check_output(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=codec_name,width,height,duration",
                                "-of", "csv=p=0", "build/emulator.mp4"]).decode().strip()
print("Android recording", info)
assert info.startswith("h264,") and float(info.split(",")[-1]) > 1

audio = subprocess.check_output(["ffprobe", "-v", "error", "-select_streams", "a:0", "-show_entries", "stream=codec_name,duration", "-of", "csv=p=0", "build/emulator.mp4"]).decode().strip()
assert audio.startswith("aac,") and abs(float(audio.split(",")[-1])-float(info.split(",")[-1])) < 1.5
print("Android microphone stream", audio)
adb("install", "-r", "build/exports/NowayShot-Android.apk")
assert clip in adb("shell", "ls", "-1", "/sdcard/Movies/Noway\\ Shot").decode()
print("Reinstall preserved video")
