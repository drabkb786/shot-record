#include "frame_slot_clock.h"

#include <algorithm>
#include <cstdint>
#include <cstdio>

namespace {

int failures = 0;

void expectEqual(const char* label, int64_t actual, int64_t expected) {
    if (actual == expected) {
        return;
    }
    std::printf("FAIL %s: expected %lld, got %lld\n", label, static_cast<long long>(expected),
                static_cast<long long>(actual));
    ++failures;
}

void expectTrue(const char* label, bool condition, int64_t detail) {
    if (condition) {
        return;
    }
    std::printf("FAIL %s (%lld)\n", label, static_cast<long long>(detail));
    ++failures;
}

constexpr int64_t kSecondHns = 10'000'000;
constexpr int64_t kMsHns = 10'000;

struct Take {
    int64_t samples = 0;
    int64_t lastSampleHns = -1;
    int64_t minIntervalHns = INT64_MAX;
    int64_t maxIntervalHns = 0;
    bool increasing = true;

    int64_t countClockEndHns = 0;
};

template <typename Work>
Take writeTake(int fps, int64_t durationHns, Work workHns, int dropEvery) {
    FrameSlotClock clock(fps);
    const int64_t periodHns = kSecondHns / fps;
    Take take;
    int64_t nowHns = 0;
    int64_t ticks = 0;
    while (nowHns < durationHns) {
        const int64_t tickStartHns = nowHns;
        nowHns += workHns(tickStartHns);
        ++ticks;
        if (dropEvery == 0 || ticks % dropEvery != 0) {
            const int64_t sampleHns = sampleTimeForTick(tickStartHns, take.lastSampleHns);
            if (take.lastSampleHns >= 0) {
                const int64_t interval = sampleHns - take.lastSampleHns;
                take.increasing = take.increasing && interval > 0;
                take.minIntervalHns = std::min(take.minIntervalHns, interval);
                take.maxIntervalHns = std::max(take.maxIntervalHns, interval);
            }
            take.lastSampleHns = sampleHns;
            ++take.samples;
        }
        clock.advance(tickStartHns);
        nowHns += std::clamp<int64_t>(clock.nextDueHns() - nowHns, 0, periodHns);
    }
    take.countClockEndHns = (take.samples - 1) * kSecondHns / fps;
    return take;
}

}

int main() {

    FrameSlotClock clock(60);
    expectEqual("first frame due at once", clock.nextDueHns(), 0);

    clock.advance(5'000'000);
    expectEqual("origin is the first frame", clock.nextDueHns(), 5'000'000 + 166'666);

    clock.advance(5'000'000 + 416'666);
    expectEqual("a late tick skips the missed slots", clock.nextDueHns(), 5'000'000 + 500'000);

    FrameSlotClock early(60);
    early.advance(0);
    early.advance(166'000);
    expectEqual("an early tick still advances one slot", early.nextDueHns(), 333'333);

    expectEqual("a sample carries its tick's time", sampleTimeForTick(500, 400), 500);
    expectEqual("the first sample carries its tick's time", sampleTimeForTick(0, -1), 0);
    expectEqual("a sample never repeats the last time", sampleTimeForTick(400, 400), 401);

    const int64_t tenMinutesHns = 600 * kSecondHns;
    auto load = [](int64_t tickStartHns) -> int64_t {
        if (tickStartHns >= 60 * kSecondHns && tickStartHns < 60 * kSecondHns + 5 * kMsHns) {
            return 300 * kMsHns;
        }
        if (tickStartHns >= 300 * kSecondHns && tickStartHns < 450 * kSecondHns) {
            return 25 * kMsHns;
        }
        return 5 * kMsHns;
    };
    const Take loaded = writeTake(60, tenMinutesHns, load, 97);
    expectTrue("sample times strictly increase", loaded.increasing, loaded.samples);
    expectTrue("the video ends on the recording clock",
               loaded.lastSampleHns > tenMinutesHns - 50 * kMsHns &&
                   loaded.lastSampleHns <= tenMinutesHns,
               loaded.lastSampleHns);
    expectTrue("the stall is a gap of its own length", loaded.maxIntervalHns >= 300 * kMsHns,
               loaded.maxIntervalHns);
    expectTrue("no burst of frames after a stall", loaded.minIntervalHns >= 5 * kMsHns,
               loaded.minIntervalHns);

    expectTrue("a frame count would have lost the overload",
               loaded.lastSampleHns - loaded.countClockEndHns > 30 * kSecondHns,
               loaded.lastSampleHns - loaded.countClockEndHns);

    const Take idle = writeTake(60, 3 * kSecondHns, [](int64_t) -> int64_t { return 50'000; }, 0);
    expectEqual("steady writer keeps the cadence", idle.samples, 180);

    {
        FrameSlotClock screen(60);
        FrameSlotClock webcam(30);
        int64_t nowHns = 0;
        int64_t lastScreenHns = -1;
        int64_t lastWebcamHns = -1;
        bool stalled = false;
        while (nowHns < 3 * kSecondHns) {
            const int64_t tickStartHns = nowHns;
            if (tickStartHns >= webcam.nextDueHns()) {
                lastWebcamHns = sampleTimeForTick(tickStartHns, lastWebcamHns);
                webcam.advance(tickStartHns);
            }
            nowHns += 50'000;
            if (!stalled) {
                nowHns += 3'000'000;
                stalled = true;
            }
            lastScreenHns = sampleTimeForTick(tickStartHns, lastScreenHns);
            screen.advance(tickStartHns);
            nowHns += std::clamp<int64_t>(screen.nextDueHns() - nowHns, 0, kSecondHns / 60);
        }
        const int64_t drift = lastScreenHns - lastWebcamHns;
        expectTrue("screen and webcam stay aligned after a first-tick stall",
                   drift > -kSecondHns / 30 && drift < kSecondHns / 30, drift);
    }

    FrameSlotClock hour(60);
    for (int64_t i = 0; i < 60 * 3600; ++i) {
        hour.advance(hour.nextDueHns());
    }
    expectEqual("no rounding drift over an hour", hour.nextDueHns(), 3600 * kSecondHns);

    if (failures == 0) {
        std::printf("frame_slot_clock_test: all assertions passed\n");
        return 0;
    }
    std::printf("frame_slot_clock_test: %d assertion(s) failed\n", failures);
    return 1;
}
