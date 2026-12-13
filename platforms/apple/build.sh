set -eu
cd platforms/apple
mkdir -p generated dist
xcodegen generate
if [ "$1" = mac ]; then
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
    zip -qr "dist/NowayShot-Xcode.zip" ios broadcast mac generated NowayShot.xcodeproj project.yml build.sh
fi
