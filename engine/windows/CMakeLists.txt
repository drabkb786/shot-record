cmake_minimum_required(VERSION 3.20)

set(CMAKE_CXX_STANDARD_LIBRARIES
  "kernel32.lib user32.lib shell32.lib ole32.lib oleaut32.lib uuid.lib comdlg32.lib advapi32.lib"
  CACHE STRING "" FORCE)

project(NowayShotCapture LANGUAGES CXX)

set(CMAKE_MSVC_RUNTIME_LIBRARY "MultiThreaded$<$<CONFIG:Debug>:Debug>")

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)

add_executable(wgc-capture
  src/audio_sample_utils.cpp
  src/audio_sample_utils.h
  src/capture_session.h
  src/desktop_icon_cover.cpp
  src/desktop_icon_cover.h
  src/dpi_awareness.h
  src/frame_slot_clock.h
  src/realtime_scheduling.h
  src/frame_visibility.cpp
  src/frame_visibility.h
  src/dshow_webcam_capture.cpp
  src/dshow_webcam_capture.h
  src/dshow_webcam_format.h
  src/dxgi_duplication_session.cpp
  src/dxgi_duplication_session.h
  src/main.cpp
  src/verify_media.cpp
  src/edit.cpp
  src/effects.cpp
  src/remux.cpp
  src/capture_area.h
  src/mf_encoder.cpp
  src/mf_encoder.h
  src/monitor_utils.cpp
  src/monitor_utils.h
  src/wasapi_device_watcher.cpp
  src/wasapi_device_watcher.h
  src/wasapi_loopback_capture.cpp
  src/wasapi_loopback_capture.h
  src/wasapi_render_keepalive.cpp
  src/wasapi_render_keepalive.h
  src/webcam_capture.cpp
  src/webcam_format.cpp
  src/webcam_format.h
  src/webcam_capture.h
  src/webcam_preview.h
  src/webcam_preview_bitmap.h
  src/wgc_session.cpp
  src/wgc_session.h
)

target_compile_definitions(wgc-capture PRIVATE
  NOMINMAX
  WIN32_LEAN_AND_MEAN
  _WIN32_WINNT=0x0A00
)

target_compile_options(wgc-capture PRIVATE /EHsc /W4 /utf-8 /MP3)

target_link_libraries(wgc-capture PRIVATE
  avrt
  crypt32
  d3d11
  dxgi
  gdi32
  gdiplus
  mf
  mfplat
  mfreadwrite
  mfuuid
  runtimeobject
  windowsapp
  winmm
)

add_executable(webcam_format_test
  src/webcam_format.cpp
  src/webcam_format.h
  src/webcam_format_test.cpp
)

target_compile_definitions(webcam_format_test PRIVATE
  NOMINMAX
  WIN32_LEAN_AND_MEAN
  _WIN32_WINNT=0x0A00
)

target_compile_options(webcam_format_test PRIVATE /EHsc /W4 /utf-8)
target_link_libraries(webcam_format_test PRIVATE strmiids)

add_executable(frame_visibility_test
  src/frame_visibility.cpp
  src/frame_visibility.h
  src/frame_visibility_test.cpp
)

target_compile_definitions(frame_visibility_test PRIVATE
  NOMINMAX
  WIN32_LEAN_AND_MEAN
  _WIN32_WINNT=0x0A00
)

target_compile_options(frame_visibility_test PRIVATE /EHsc /W4 /utf-8)

add_executable(frame_slot_clock_test
  src/frame_slot_clock.h
  src/frame_slot_clock_test.cpp
)

target_compile_definitions(frame_slot_clock_test PRIVATE
  NOMINMAX
  WIN32_LEAN_AND_MEAN
  _WIN32_WINNT=0x0A00
)

target_compile_options(frame_slot_clock_test PRIVATE /EHsc /W4 /utf-8)

add_executable(webcam_preview_bitmap_test
  src/webcam_preview_bitmap.h
  src/webcam_preview_bitmap_test.cpp
)
target_compile_options(webcam_preview_bitmap_test PRIVATE /EHsc /W4 /utf-8)

set_target_properties(wgc-capture PROPERTIES OUTPUT_NAME "NowayShot.Capture")
add_executable(level_meter_test src/level_meter_test.cpp)
target_compile_options(level_meter_test PRIVATE /EHsc /W4 /utf-8)
enable_testing()
foreach(check IN ITEMS level_meter webcam_format frame_visibility frame_slot_clock webcam_preview_bitmap)
  add_test(NAME ${check} COMMAND ${check}_test)
endforeach()

add_executable(tone_test ../../tests/Windows/tone.cpp)
target_compile_definitions(tone_test PRIVATE NOMINMAX WIN32_LEAN_AND_MEAN _WIN32_WINNT=0x0A00)
target_compile_options(tone_test PRIVATE /EHsc /W4 /utf-8)
target_link_libraries(tone_test PRIVATE mf mfplat mfreadwrite mfuuid windowsapp)

add_executable(tracks_test ../../tests/Windows/tracks.cpp src/audio_sample_utils.cpp)
target_include_directories(tracks_test PRIVATE src)
target_compile_definitions(tracks_test PRIVATE NOMINMAX WIN32_LEAN_AND_MEAN _WIN32_WINNT=0x0A00)
target_compile_options(tracks_test PRIVATE /EHsc /W4 /utf-8)
target_link_libraries(tracks_test PRIVATE avrt gdi32 mfplat mfuuid)
add_test(NAME tracks COMMAND tracks_test)
