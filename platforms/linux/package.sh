set -eu
dest=build/linux
mkdir -p "$dest/DEBIAN" "$dest/usr/share/applications" "$dest/usr/bin" "$dest/usr/share/icons/hicolor/scalable/apps"
cat > "$dest/DEBIAN/control" <<'EOF'
Package: noway-shot
Version: 0.5.0
Architecture: all
Maintainer: Noway Shot <noreply@users.noreply.github.com>
Depends: python3 (>= 3.9), python3-tk, ffmpeg, xdg-utils
Section: video
Priority: optional
Description: Noway Shot screen and area recorder for X11
EOF
cat > "$dest/usr/share/applications/noway-shot.desktop" <<'EOF'
[Desktop Entry]
Name=Noway Shot
Type=Application
Exec=/usr/bin/noway-shot
Icon=noway-shot
Terminal=false
Categories=AudioVideo;Recorder;
EOF
cat > "$dest/usr/share/icons/hicolor/scalable/apps/noway-shot.svg" <<'EOF'
<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128">
<rect x="4" y="4" width="120" height="120" fill="#171c35" rx="30"/>
<path d="M48 27H27V48M80 27H101V48M27 80V101H48M80 101H101V80" stroke="white" stroke-width="7" fill="none" stroke-linejoin="round"/>
<circle cx="64" cy="64" r="21" fill="#ff6066"/>
</svg>
EOF
printf '%s\n' '#!/usr/bin/python3' > "$dest/usr/bin/noway-shot"
cat platforms/linux/noway.py >> "$dest/usr/bin/noway-shot"
chmod 755 "$dest/usr/bin/noway-shot"
mkdir -p build/exports
dpkg-deb --root-owner-group --build "$dest" build/exports/NowayShot-Linux.deb
