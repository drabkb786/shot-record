set -eu
cd platforms/apple
mkdir -p generated dist
xcodegen generate
if [ "$1" = mac ]; then
    xcrun swiftc shared/ClipStore.swift test/main.swift -o generated/check
    generated/check
    rm generated/check
    xcodebuild -project NowayShot.xcodeproj -scheme NowayMac -configuration Release -derivedDataPath build -destination "generic/platform=macOS" ARCHS="arm64 x86_64" ONLY_ACTIVE_ARCH=NO CODE_SIGNING_ALLOWED=NO build
    path="build/Build/Products/Release/Noway Shot.app"
    codesign --force --sign - "$path"
    codesign --verify --strict "$path"
    lipo -info "$path/Contents/MacOS/Noway Shot"
    ditto -c -k --keepParent "$path" "dist/NowayShot-macOS.zip"
else
    xcodebuild -project NowayShot.xcodeproj -scheme NowayMobile -configuration Release -derivedDataPath build -destination "generic/platform=iOS" CODE_SIGNING_ALLOWED=NO build
    path=build/Build/Products/Release-iphoneos/NowayMobile.app
    test -f "$path/PlugIns/NowayBroadcast.appex/NowayBroadcast"
    plutil -lint "$path/PlugIns/NowayBroadcast.appex/Info.plist"
    ditto -c -k --keepParent "$path" "dist/NowayShot-iOS-unsigned.zip"
    zip -qr "dist/NowayShot-Xcode.zip" ios broadcast mac shared test generated NowayShot.xcodeproj project.yml build.sh
fi
if [ "$1" = mac ]; then
    open -n "$path"
    sleep 4
    pgrep -f 'Noway Shot.app/Contents/MacOS/Noway Shot' | head -1 | grep .
else
    xcodebuild -quiet -project NowayShot.xcodeproj -scheme NowayMobile -configuration Release -derivedDataPath build -destination "generic/platform=iOS Simulator" CODE_SIGNING_ALLOWED=NO build
    device=$(xcrun simctl list -j devices available | python3 -c 'import json,sys; print(next(d["udid"] for models in json.load(sys.stdin)["devices"].values() for d in models if "iPhone" in d["name"]))')
    xcrun simctl boot "$device"
    xcrun simctl bootstatus "$device" -b
    xcrun simctl install "$device" build/Build/Products/Release-iphonesimulator/NowayMobile.app
    xcrun simctl launch "$device" my.noway.shot
    sleep 5
    xcrun simctl io "$device" screenshot dist/iPhone.png
    xcrun simctl shutdown "$device"
fi
