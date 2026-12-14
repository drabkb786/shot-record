# Noway Shot Studio media tools

The installer includes FFmpeg and ffprobe 8.1.4 from FFmpeg, built with x264 and zlib. These are standalone command-line programs. Noway Shot Studio runs them in separate processes. The FFmpeg binaries in this distribution use GPL version 2 terms. See GPL-2.0.txt, FFmpeg-license.md, x264-license.txt and zlib-license.txt for license texts and credits.

Download the corresponding source archive **NowayShot-Media-Source.tar.gz** next to the installer on [GitHub Releases](https://github.com/drabkb786/shot-record/releases). It contains the unmodified source trees and the build script.

| Source | Revision |
| --- | --- |
| [FFmpeg](https://github.com/FFmpeg/FFmpeg) | b591b1fc0f69af869a2462963b96ef8aeeb456b6 |
| [x264](https://github.com/mirror/x264) | c24e06c2e184345ceb33eb20a15d1024d9fd3497 |
| [zlib](https://github.com/madler/zlib) | da607da739fa6047df13e66a2af6b8bec7c2a498 |

## Rebuild on Ubuntu 24.04

Extract the archive in a directory without spaces. From the directory that contains build.sh run

```sh
sudo apt-get install build-essential gcc-mingw-w64-x86-64 nasm pkg-config
bash build.sh
```

The executables and notices appear in the out directory. A developer may replace both executables inside Studio's media folder with compatible local builds.
