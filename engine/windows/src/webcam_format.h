#pragma once

#include <vector>

struct WebcamFormat {
    int width = 0;
    int height = 0;
    int fps = 0;

    bool compressed = false;

    int sourceIndex = -1;
};

WebcamFormat chooseWebcamFormat(
    const std::vector<WebcamFormat>& available,
    int targetWidth,
    int targetHeight,
    int targetFps);
