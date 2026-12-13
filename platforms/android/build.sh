set -eu
src=platforms/android
out=build/android
tools="$ANDROID_HOME/build-tools/35.0.0"
jar="$ANDROID_HOME/platforms/android-35/android.jar"
if [ ! -f "$jar" ] || [ ! -f "$tools/d8" ]; then
    "$ANDROID_HOME/cmdline-tools/latest/bin/sdkmanager" "platforms;android-35" "build-tools;35.0.0"
fi
mkdir -p "$out/classes" "$out/dex" "$out/src" build/exports
"$tools/aapt2" compile --dir "$src/res" -o "$out/res.zip"
"$tools/aapt2" link -I "$jar" --manifest "$src/AndroidManifest.xml" --java "$out/src" -o "$out/base.apk" "$out/res.zip"
javac --release 8 -cp "$jar" -d "$out/classes" "$src"/*.java "$out/src/my/noway/shot/R.java"
"$tools/d8" --lib "$jar" --min-api 28 --output "$out/dex" "$out/classes/my/noway/shot/"*.class
(cd "$out/dex"; zip -q ../base.apk classes.dex)
"$tools/zipalign" -f 4 "$out/base.apk" "$out/aligned.apk"
key=$(mktemp -d "$RUNNER_TEMP/noway.XXXXXXXX")/preview.jks
trap 'rm -f "$key"; rmdir "$(dirname "$key")"' EXIT
export KEY_PASS=$(openssl rand -hex 24)
keytool -genkeypair -keystore "$key" -storepass:env KEY_PASS -keypass:env KEY_PASS -alias preview -keyalg RSA -keysize 3072 -validity 10000 -dname "CN=Noway Shot Preview"
"$tools/apksigner" sign --ks "$key" --ks-pass env:KEY_PASS --out build/exports/NowayShot-Android.apk "$out/aligned.apk"
"$tools/apksigner" verify --verbose build/exports/NowayShot-Android.apk
"$tools/aapt" dump badging build/exports/NowayShot-Android.apk | head -20
rm -f build/exports/NowayShot-Android.apk.idsig
