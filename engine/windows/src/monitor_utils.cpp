#include "monitor_utils.h"

#include <iostream>
#include <vector>

namespace {

struct MonitorCandidate {
    HMONITOR monitor = nullptr;
    RECT rect{};
};

std::vector<MonitorCandidate> enumerateMonitors() {
    std::vector<MonitorCandidate> monitors;
    EnumDisplayMonitors(
        nullptr,
        nullptr,
        [](HMONITOR monitor, HDC, LPRECT rect, LPARAM userData) -> BOOL {
            auto* result = reinterpret_cast<std::vector<MonitorCandidate>*>(userData);
            result->push_back({monitor, *rect});
            return TRUE;
        },
        reinterpret_cast<LPARAM>(&monitors));
    return monitors;
}

constexpr int64_t kBoundsTolerancePx = 8;

bool rectMatchesBounds(const RECT& rect, const MonitorBounds& bounds) {

    const auto close = [](int64_t a, int64_t b) { return (a > b ? a - b : b - a) <= kBoundsTolerancePx; };
    return close(rect.left, bounds.x) &&
           close(rect.top, bounds.y) &&
           close(rect.right - rect.left, bounds.width) &&
           close(rect.bottom - rect.top, bounds.height);
}

}

HMONITOR findMonitorForCapture(int64_t displayId, const MonitorBounds* bounds) {
    const auto monitors = enumerateMonitors();
    if (monitors.empty()) {
        return nullptr;
    }

    if (bounds && bounds->width > 0 && bounds->height > 0) {
        for (const auto& candidate : monitors) {
            if (rectMatchesBounds(candidate.rect, *bounds)) {
                return candidate.monitor;
            }
        }

        std::cerr << "ERROR: No monitor matches the requested bounds "
                  << bounds->x << "," << bounds->y << " " << bounds->width << "x" << bounds->height
                  << "; enumerated:";
        for (const auto& candidate : monitors) {
            std::cerr << " " << candidate.rect.left << "," << candidate.rect.top << " "
                      << (candidate.rect.right - candidate.rect.left) << "x"
                      << (candidate.rect.bottom - candidate.rect.top);
        }
        std::cerr << std::endl;
        return nullptr;
    }

    for (const auto& candidate : monitors) {
        if (reinterpret_cast<int64_t>(candidate.monitor) == displayId) {
            return candidate.monitor;
        }
    }

    return nullptr;
}
