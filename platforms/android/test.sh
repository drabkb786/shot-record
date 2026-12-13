set -eu
export PATH="$ANDROID_HOME/emulator:$ANDROID_HOME/platform-tools:$ANDROID_HOME/cmdline-tools/latest/bin:$PATH"
sudo apt-get update -qq
sudo apt-get install -y -qq ffmpeg acl
sudo setfacl -m u:"$(whoami)":rw /dev/kvm
export ANDROID_USER_HOME="$HOME/.android"
export ANDROID_EMULATOR_HOME="$ANDROID_USER_HOME"
export ANDROID_AVD_HOME="$ANDROID_USER_HOME/avd"
mkdir -p "$ANDROID_AVD_HOME"
image="system-images;android-33;default;x86_64"
sdkmanager --install "$image" "emulator" >/dev/null
echo no | avdmanager create avd -n NowayTest -k "$image" -d pixel_4 --force --path "$ANDROID_AVD_HOME/NowayTest.avd"
test -f "$ANDROID_AVD_HOME/NowayTest.avd/config.ini"
printf 'avd.ini.encoding=UTF-8\npath=%s\ntarget=android-33\n' "$ANDROID_AVD_HOME/NowayTest.avd" > "$ANDROID_AVD_HOME/NowayTest.ini"
emulator -list-avds | grep 'NowayTest'
adb start-server
emulator -avd NowayTest -no-window -no-audio -no-boot-anim -gpu swiftshader -no-snapshot -memory 3072 > "$RUNNER_TEMP/emulator.log" 2>&1 &
pid=$!
sleep 4
for attempt in $(seq 1 95); do
    if ! kill -0 "$pid" 2>/dev/null; then tail -35 "$RUNNER_TEMP/emulator.log"; exit 1; fi
    if [ "$(adb -e shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = "1" ]; then break; fi
    if [ "$attempt" = 95 ]; then tail -30 "$RUNNER_TEMP/emulator.log"; exit 1; fi
    sleep 2
done
sleep 6
python3 -u platforms/android/test.py || { adb -e logcat -d -s AndroidRuntime:E MediaRecorder:E | tail -50; exit 1; }
adb -e emu kill
