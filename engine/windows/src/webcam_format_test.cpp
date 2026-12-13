#include "webcam_format.h"
#include "dshow_webcam_format.h"

#include <cstdio>
#include <string>

namespace {

int failures = 0;

void expectFormat(const std::string& label, WebcamFormat actual, int width, int height, int fps) {
    if (actual.width == width && actual.height == height && actual.fps == fps) {
        return;
    }
    std::printf(
        "FAIL %s: expected %dx%d@%d, got %dx%d@%d\n",
        label.c_str(),
        width,
        height,
        fps,
        actual.width,
        actual.height,
        actual.fps);
    ++failures;
}

const std::vector<WebcamFormat> kBrio = {
    {640, 480, 30, false},   {640, 360, 30, false},  {1280, 720, 30, false},
    {1920, 1080, 30, false}, {1280, 720, 90, true},  {1920, 1080, 60, true},
    {2560, 1440, 30, true},  {3840, 2160, 30, true}, {160, 120, 30, false},
    {340, 340, 30, false},   {1600, 896, 30, false}, {1024, 576, 30, false},
};

const std::vector<WebcamFormat> kC920 = {
    {640, 480, 30, false},   {160, 90, 30, false},   {160, 120, 30, false},
    {176, 144, 30, false},   {320, 180, 30, false},  {320, 240, 30, false},
    {352, 288, 30, false},   {432, 240, 30, false},  {640, 360, 30, false},
    {800, 448, 30, false},   {800, 600, 24, false},  {864, 480, 24, false},
    {960, 720, 15, false},   {1024, 576, 15, false}, {1280, 720, 10, false},
    {1600, 896, 8, false},   {1920, 1080, 5, false}, {2304, 1296, 2, false},
    {2304, 1536, 2, false},  {640, 480, 30, true},   {1280, 720, 30, true},
    {1600, 896, 30, true},   {1920, 1080, 30, true},
};

const std::vector<WebcamFormat> kStreamCam = {
    {640, 480, 30, false},   {848, 480, 30, false},   {960, 540, 15, false},
    {1280, 720, 10, false},  {1600, 896, 8, false},   {1920, 1080, 5, false},
    {640, 480, 30, false},   {640, 480, 30, true},    {848, 480, 30, false},
    {848, 480, 30, true},    {960, 540, 30, false},   {960, 540, 30, true},
    {1280, 720, 30, false},  {1280, 720, 30, true},   {1600, 896, 30, false},
    {1600, 896, 30, true},   {1920, 1080, 30, false}, {1920, 1080, 30, true},
};

void expectCompressed(const std::string& label, WebcamFormat actual, bool compressed) {
    if (actual.compressed == compressed) {
        return;
    }
    std::printf("FAIL %s: expected a%s mode\n", label.c_str(), compressed ? " compressed" : "n uncompressed");
    ++failures;
}

}

int main() {

    const GUID broadcastArgb = {0x773C9AC0, 0x3274, 0x11D0,
                               {0xB7, 0x24, 0x00, 0xAA, 0x00, 0x6C, 0x1A, 0x01}};
    if (!isBgraDshowSubtype(broadcastArgb)) {
        std::printf("FAIL NVIDIA Broadcast ARGB32 must be read without a conversion graph\n");
        ++failures;
    }
    if (!isBgraDshowSubtype(MEDIASUBTYPE_RGB32) || isBgraDshowSubtype(MEDIASUBTYPE_RGB24) ||
        isBgraDshowSubtype(MEDIASUBTYPE_NV12) || isBgraDshowSubtype(MEDIASUBTYPE_YUY2)) {
        std::printf("FAIL BGRA classification must retain RGB32 and distinguish other pixel layouts\n");
        ++failures;
    }

    expectFormat("brio targets 1080p", chooseWebcamFormat(kBrio, 1920, 1080, 30), 1920, 1080, 30);

    for (const int height : {1440, 2160}) {
        const std::string label = "brio on " + std::to_string(height) + "p";
        const WebcamFormat chosen = chooseWebcamFormat(kBrio, height * 16 / 9, height, 30);
        expectFormat(label + " stays at 1080p30", chosen, 1920, 1080, 30);
        expectCompressed(label, chosen, false);
    }

    for (const int height : {1080, 1440, 2160}) {
        const std::string label = "c920 on " + std::to_string(height) + "p";
        const WebcamFormat chosen = chooseWebcamFormat(kC920, height * 16 / 9, height, 30);
        expectFormat(label + " takes MJPEG 1080p30", chosen, 1920, 1080, 30);
        expectCompressed(label, chosen, true);
    }

    for (const int height : {1080, 1440, 2160}) {
        const std::string label = "streamcam on " + std::to_string(height) + "p";
        const WebcamFormat chosen = chooseWebcamFormat(kStreamCam, height * 16 / 9, height, 30);
        expectFormat(label + " keeps NV12 1080p30", chosen, 1920, 1080, 30);
        expectCompressed(label, chosen, false);
    }

    expectCompressed(
        "uncompressed breaks a tie",
        chooseWebcamFormat({{1920, 1080, 30, true}, {1920, 1080, 30, false}}, 1920, 1080, 30),
        false);

    expectFormat(
        "a 1080p60 MJPEG mode is too costly to decode",
        chooseWebcamFormat({{1920, 1080, 60, true}, {1280, 720, 30, false}}, 1920, 1080, 30),
        1280,
        720,
        30);

    expectFormat(
        "compressed-only camera is still driven",
        chooseWebcamFormat({{1920, 1080, 30, true}, {1280, 720, 30, true}}, 1920, 1080, 30),
        1920,
        1080,
        30);

    expectFormat(
        "a camera with only costly compressed modes is still driven",
        chooseWebcamFormat({{3840, 2160, 30, true}}, 1920, 1080, 30),
        3840,
        2160,
        30);

    expectFormat(
        "4K MJPEG loses to a cheap mode",
        chooseWebcamFormat({{3840, 2160, 30, true}, {640, 480, 30, false}}, 3840, 2160, 30),
        640,
        480,
        30);

    expectFormat(
        "prefers the frame rate we encode at",
        chooseWebcamFormat({{1920, 1080, 60}, {1920, 1080, 30}}, 1920, 1080, 30),
        1920,
        1080,
        30);

    expectFormat(
        "falls back to the highest rate offered",
        chooseWebcamFormat({{1920, 1080, 15}, {1920, 1080, 24}}, 1920, 1080, 30),
        1920,
        1080,
        24);

    expectFormat(
        "720p camera stays 720p",
        chooseWebcamFormat({{1280, 720, 30}, {640, 480, 30}}, 1920, 1080, 30),
        1280,
        720,
        30);

    expectFormat(
        "rejects an oversized dimension even when pixel count fits",
        chooseWebcamFormat({{2560, 800, 30}, {1280, 720, 30}}, 1920, 1080, 30),
        1280,
        720,
        30);

    expectFormat(
        "oversized-only camera takes the smallest mode",
        chooseWebcamFormat({{3840, 2160, 30}, {2560, 1440, 30}}, 1920, 1080, 30),
        2560,
        1440,
        30);

    const WebcamFormat exactMode = chooseWebcamFormat(
        {{1920, 1080, 5, false, 7}, {1920, 1080, 30, false, 42}}, 1920, 1080, 30);
    expectFormat("keeps the chosen raw capability", exactMode, 1920, 1080, 30);
    if (exactMode.sourceIndex != 42) {
        ++failures;
        std::printf("FAIL chose capability %d rather than 42\n", exactMode.sourceIndex);
    }

    expectFormat("empty list returns the target", chooseWebcamFormat({}, 1920, 1080, 30), 1920, 1080, 30);

    expectFormat(
        "ignores degenerate entries",
        chooseWebcamFormat({{0, 0, 30}, {-1920, 1080, 30}, {1280, 720, 30}}, 1920, 1080, 30),
        1280,
        720,
        30);

    if (failures == 0) {
        std::printf("webcam_format_test: all assertions passed\n");
        return 0;
    }
    std::printf("webcam_format_test: %d assertion(s) failed\n", failures);
    return 1;
}
