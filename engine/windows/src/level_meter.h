#pragma once

#include <cstdint>
#include <cstring>
#include <cstdlib>

struct LevelMeter {
    int peak = 0;
    uint64_t active = 0;

    void measure(const unsigned char* bytes, size_t length) {
        for (size_t i = 0; i + sizeof(int16_t) <= length; i += sizeof(int16_t)) {
            int16_t sample = 0;
            std::memcpy(&sample, bytes + i, sizeof(sample));
            const int amplitude = std::abs(static_cast<int>(sample));
            if (amplitude > peak) peak = amplitude;
            if (amplitude >= 104) ++active;
        }
    }

    uint64_t activeMs(uint32_t rate, uint32_t channels) const {
        return rate && channels ? active * 1000 / rate / channels : 0;
    }
};
