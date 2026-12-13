set -eu
export PATH="$ANDROID_HOME/emulator:$ANDROID_HOME/platform-tools:$ANDROID_HOME/cmdline-tools/latest/bin:$PATH"
sudo apt-get update -qq
sudo apt-get install -y -qq ffmpeg acl
sudo setfacl -m u:"$(whoami)":rw /dev/kvm
image="system-images;android-33;default;x86_64"
sdkmanager --install "$image" "emulator" >/dev/null
echo no | avdmanager create avd -n NowayTest -k "$image" -d pixel_4 --force
adb start-server
emulator -avd NowayTest -no-window -no-audio -no-boot-anim -gpu swiftshader_indirect -no-snapshot -memory 3072 > "$RUNNER_TEMP/emulator.log" 2>&1 &
sleep 4
for attempt in $(seq 1 95); do
    if [ "$(adb -e shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = "1" ]; then break; fi
    if [ "$attempt" = 95 ]; then tail -30 "$RUNNER_TEMP/emulator.log"; exit 1; fi
    sleep 2
done
sleep 6
python3 -u platforms/android/test.py || { adb -e logcat -d -s AndroidRuntime:E MediaRecorder:E | tail -50; exit 1; }
adb -e emu kill
