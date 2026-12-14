set -euo pipefail
dest="$PWD/out"
prefix="$PWD/prefix"
cross=x86_64-w64-mingw32-
mkdir -p "$dest" "$prefix/include" "$prefix/lib"
jobs=$(nproc)
make -C zlib -f win32/Makefile.gcc PREFIX="$cross" -j"$jobs" libz.a
cp zlib/libz.a "$prefix/lib"
cp zlib/{zconf,zlib}.h "$prefix/include"
(
cd x264
./configure --prefix="$prefix" --host=x86_64-w64-mingw32 --cross-prefix="$cross" --enable-static --disable-cli --disable-opencl
make -j"$jobs"
make install
)
export PKG_CONFIG_LIBDIR="$prefix/lib/pkgconfig"
(
cd ffmpeg
./configure --target-os=mingw32 --arch=x86_64 --cross-prefix="$cross" --pkg-config=pkg-config --pkg-config-flags=--static --extra-cflags="-I$prefix/include" --extra-ldflags="-L$prefix/lib -static" --disable-shared --enable-static --disable-doc --disable-debug --disable-autodetect --disable-network --disable-ffplay --enable-gpl --enable-libx264 --enable-zlib --disable-everything --enable-ffmpeg --enable-ffprobe --enable-avfilter --enable-swscale --enable-swresample --enable-filters --enable-indev=lavfi --enable-protocol=file,pipe,fd --enable-demuxer=mov,matroska,avi,asf,mpegts,mpegvideo,mpegps,ogg,mp3,flac,wav,aac,ac3,image2,image2pipe,image_png_pipe,image_jpeg_pipe,image_webp_pipe,image_bmp_pipe,gif,apng,flv,h264,hevc --enable-decoder=h264,hevc,vp9,vp8,av1,prores,mpeg1video,mpeg2video,mpeg4,wmv3,wmv2,vc1,theora,flv,h263,aac,aac_fixed,alac,ac3,eac3,flac,mp3,mp3float,mp2,mp2float,opus,vorbis,pcm_s16le,pcm_s16be,pcm_s24le,pcm_s32le,pcm_f32le,pcm_f64le,pcm_u8,wmav1,wmav2,mjpeg,png,webp,gif,bmp,apng,rawvideo,wrapped_avframe --enable-muxer=mp4,mov,wav,null,image2,image2pipe,gif,rawvideo,adts,pcm_s16le --enable-encoder=libx264,aac,pcm_s16le,png,mjpeg,gif,rawvideo,wrapped_avframe --enable-parsers --enable-bsfs
make -j"$jobs" ffmpeg.exe ffprobe.exe
cp ffmpeg.exe ffprobe.exe "$dest/"
)
"${cross}strip" "$dest"/*.exe
cp ffmpeg/COPYING.GPLv2 "$dest/GPL-2.0.txt"
cp ffmpeg/LICENSE.md "$dest/FFmpeg-license.md"
cp x264/COPYING "$dest/x264-license.txt"
cp zlib/LICENSE "$dest/zlib-license.txt"
cp README.md "$dest/MEDIA-NOTICES.md"
cd "$dest"
sha256sum *.exe > media.sha256
