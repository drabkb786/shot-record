#include "frame_visibility.h"

#include <cstdio>
#include <string>
#include <vector>

namespace {

int failures = 0;

void expectVisible(const std::string& label, bool actual, bool expected) {
    if (actual == expected) {
        return;
    }
    std::printf("FAIL %s: expected %s, got %s\n", label.c_str(), expected ? "visible" : "blank",
                actual ? "visible" : "blank");
    ++failures;
}

std::vector<std::uint8_t> nv12(int width, int height, std::uint8_t luma) {
    std::vector<std::uint8_t> frame(static_cast<size_t>(width) * height * 3 / 2, 128);
    std::fill(frame.begin(), frame.begin() + static_cast<size_t>(width) * height, luma);
    return frame;
}

std::vector<std::uint8_t> bgra(int width, int height, std::uint8_t value) {
    return std::vector<std::uint8_t>(static_cast<size_t>(width) * height * 4, value);
}

}

int main() {

    expectVisible("studio-range black is blank", hasVisibleNv12Content(nv12(640, 480, 16)), false);
    expectVisible("true zero is blank", hasVisibleNv12Content(nv12(640, 480, 0)), false);

    expectVisible("near-black is blank", hasVisibleNv12Content(nv12(640, 480, 20)), false);
    expectVisible("mid grey is visible", hasVisibleNv12Content(nv12(640, 480, 128)), true);
    expectVisible("studio white is visible", hasVisibleNv12Content(nv12(640, 480, 235)), true);

    expectVisible("bgra black is blank", hasVisibleBgraContent(bgra(640, 480, 0)), false);
    expectVisible("bgra grey is visible", hasVisibleBgraContent(bgra(640, 480, 128)), true);

    expectVisible("empty nv12", hasVisibleNv12Content({}), false);
    expectVisible("empty bgra", hasVisibleBgraContent({}), false);
    expectVisible("runt nv12", hasVisibleNv12Content({16, 16, 16}), false);

    const std::vector<std::uint8_t> blackNv12 = nv12(320, 240, 16);
    expectVisible("dispatch nv12", hasVisibleWebcamContent(blackNv12, true), false);
    expectVisible("dispatch bgra", hasVisibleWebcamContent(bgra(320, 240, 200), false), true);

    if (failures == 0) {
        std::printf("frame_visibility_test: all assertions passed\n");
        return 0;
    }
    std::printf("frame_visibility_test: %d assertion(s) failed\n", failures);
    return 1;
}
