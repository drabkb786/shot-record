#pragma once

#include <algorithm>
#include <cstdint>

class FrameSlotClock {
public:
    explicit FrameSlotClock(int fps) : fps_(std::max(1, fps)) {}

    void advance(int64_t tickHns) {
        if (originHns_ < 0) {
            originHns_ = tickHns;
        }
        const int64_t slot = std::max<int64_t>(0, tickHns - originHns_) * fps_ / 10'000'000;
        slots_ = std::max(slots_ + 1, slot + 1);
    }

    int64_t nextDueHns() const {
        return originHns_ < 0 ? 0 : originHns_ + slots_ * 10'000'000 / fps_;
    }

private:
    int fps_;
    int64_t originHns_ = -1;
    int64_t slots_ = 0;
};

inline int64_t sampleTimeForTick(int64_t tickHns, int64_t lastSampleHns) {
    return lastSampleHns >= 0 && tickHns <= lastSampleHns ? lastSampleHns + 1 : tickHns;
}
