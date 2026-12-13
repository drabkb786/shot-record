#include "webcam_format.h"

#include <algorithm>

namespace {

bool isUsable(const WebcamFormat& format) {
    return format.width > 0 && format.height > 0;
}

bool fitsTarget(const WebcamFormat& format, int targetWidth, int targetHeight) {
    return format.width <= targetWidth && format.height <= targetHeight;
}

long long pixels(const WebcamFormat& format) {
    return static_cast<long long>(format.width) * static_cast<long long>(format.height);
}

int usefulFps(const WebcamFormat& format, int targetFps) {
    return std::min(format.fps, targetFps);
}

constexpr long long kMaxDecodedPixelsPerSecond = 1920LL * 1080LL * 30LL;

bool decodable(const WebcamFormat& format, int targetFps) {
    const int fps = format.fps > 0 ? format.fps : targetFps;
    return !format.compressed || pixels(format) * fps <= kMaxDecodedPixelsPerSecond;
}

bool betterFps(int candidate, int best, int targetFps) {
    const bool candidateReaches = candidate >= targetFps;
    const bool bestReaches = best >= targetFps;
    if (candidateReaches != bestReaches) {
        return candidateReaches;
    }
    return candidateReaches ? candidate < best : candidate > best;
}

}

WebcamFormat chooseWebcamFormat(
    const std::vector<WebcamFormat>& available,
    int targetWidth,
    int targetHeight,
    int targetFps) {
    const WebcamFormat target{targetWidth, targetHeight, targetFps, false};

    const bool anyDecodable = std::any_of(available.begin(), available.end(), [&](const WebcamFormat& format) {
        return isUsable(format) && decodable(format, targetFps);
    });

    const auto eligible = [&](const WebcamFormat& format) {
        return isUsable(format) && (!anyDecodable || decodable(format, targetFps));
    };

    const bool anyFits = std::any_of(available.begin(), available.end(), [&](const WebcamFormat& format) {
        return eligible(format) && fitsTarget(format, targetWidth, targetHeight);
    });

    const WebcamFormat* best = nullptr;
    for (const WebcamFormat& format : available) {
        if (!eligible(format)) {
            continue;
        }

        if (anyFits != fitsTarget(format, targetWidth, targetHeight)) {
            continue;
        }
        if (best == nullptr) {
            best = &format;
            continue;
        }

        if (usefulFps(format, targetFps) != usefulFps(*best, targetFps)) {
            if (usefulFps(format, targetFps) > usefulFps(*best, targetFps)) {
                best = &format;
            }
            continue;
        }
        if (pixels(format) != pixels(*best)) {
            const bool wins = anyFits ? pixels(format) > pixels(*best) : pixels(format) < pixels(*best);
            if (wins) {
                best = &format;
            }
            continue;
        }

        if (format.compressed != best->compressed) {
            if (!format.compressed) {
                best = &format;
            }
            continue;
        }
        if (betterFps(format.fps, best->fps, targetFps)) {
            best = &format;
        }
    }

    return best ? *best : target;
}
