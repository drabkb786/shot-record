#pragma once

#include "mf_encoder.h"
#include "level_meter.h"

#include <Windows.h>

#include <atomic>
#include <chrono>
#include <condition_variable>
#include <cstdint>
#include <functional>
#include <mutex>
#include <thread>
#include <vector>

bool sameAudioFormatForMixing(const AudioInputFormat& left, const AudioInputFormat& right);
AudioInputFormat makeAacCompatibleAudioFormat(const AudioInputFormat& source);
void copyAudioWithGain(
    const BYTE* source,
    DWORD byteCount,
    const AudioInputFormat& format,
    double gain,
    std::vector<BYTE>& destination);
void convertAudioWithGain(
    const BYTE* source,
    DWORD byteCount,
    const AudioInputFormat& sourceFormat,
    const AudioInputFormat& targetFormat,
    double gain,
    std::vector<BYTE>& destination);

class AudioDecimatorState {
public:
    void reset();
    size_t pendingFrames() const { return phase_; }

    void prepare(UINT32 factor, UINT32 channels);
    bool consume(const double* frame, double* out);

    bool prepareInterpolation(const AudioInputFormat& source, const AudioInputFormat& target);

    void beginIntegerDecimation();

    void appendInterpolationFrame(const double* mappedFrame, UINT32 channels);

    bool interpolationActive() const { return mode_ == Mode::kInterpolation; }
    bool interpolationFinalized() const { return interpolationFinalized_; }
    uint64_t interpolationInputFrames() const { return interpolationInputFrames_; }
    uint64_t interpolationEmittedFrames() const { return interpolationEmittedFrames_; }

    uint64_t interpolationTotalFrames() const { return interpolationTotalFrames_; }

    uint64_t interpolationEmittableFrames() const { return interpolationEmittableFrames_; }

    uint64_t interpolationPendingFrames() const {
        return interpolationTotalFrames_ >= interpolationEmittableFrames_
            ? interpolationTotalFrames_ - interpolationEmittableFrames_
            : 0;
    }
    size_t interpolationRetainedFrames() const;
    double interpolationRateRatio() const {
        return static_cast<double>(interpolationTargetRate_) /
            static_cast<double>(interpolationSourceRate_);
    }
    double interpolationRetainedSample(uint64_t absoluteFrame, UINT32 channel) const;
    void noteInterpolationEmitted(uint64_t throughFrameCount);
    void trimInterpolationHistory();
    void markInterpolationFinalized();

    void abandonInterpolation();

private:
    enum class Mode {
        kNone,
        kInteger,
        kInterpolation,
    };

    std::vector<double> taps_;
    std::vector<double> history_;
    size_t position_ = 0;
    size_t phase_ = 0;
    UINT32 factor_ = 0;
    UINT32 channels_ = 0;

    Mode mode_ = Mode::kNone;
    bool interpolationFinalized_ = false;

    bool interpolationOverflow_ = false;
    GUID interpolationSourceSubtype_{};
    GUID interpolationTargetSubtype_{};
    UINT32 interpolationSourceRate_ = 0;
    UINT32 interpolationTargetRate_ = 0;
    UINT32 interpolationSourceChannels_ = 0;
    UINT32 interpolationTargetChannels_ = 0;
    UINT32 interpolationSourceBits_ = 0;
    UINT32 interpolationTargetBits_ = 0;

    uint64_t interpolationInputFrames_ = 0;
    uint64_t interpolationEmittedFrames_ = 0;
    uint64_t interpolationTotalFrames_ = 0;
    uint64_t interpolationEmittableFrames_ = 0;

    uint64_t interpolationHistoryBase_ = 0;
    std::vector<double> interpolationRetained_;
};

void convertAudioWithGain(
    const BYTE* source,
    DWORD byteCount,
    const AudioInputFormat& sourceFormat,
    const AudioInputFormat& targetFormat,
    double gain,
    std::vector<BYTE>& destination,
    AudioDecimatorState& decimator);

void finalizeAudioConversion(
    const AudioInputFormat& targetFormat,
    double gain,
    std::vector<BYTE>& destination,
    AudioDecimatorState& decimator);

void mixAudioInPlace(
    std::vector<BYTE>& destination,
    const BYTE* source,
    DWORD byteCount,
    const AudioInputFormat& format,
    double sourceGain = 1.0);

class AudioMixer {
public:
    using OutputCallback = std::function<bool(const BYTE* data, DWORD byteCount, int64_t timestampHns, int64_t durationHns)>;

    AudioMixer(
        const AudioInputFormat& format,
        const AudioInputFormat& systemFormat,
        const AudioInputFormat& microphoneFormat,
        bool includeSystem,
        bool includeMicrophone,
        double microphoneGain,
        OutputCallback output);
    ~AudioMixer();

    AudioMixer(const AudioMixer&) = delete;
    AudioMixer& operator=(const AudioMixer&) = delete;

    bool start();
    void beginTimeline();
    void setPaused(bool paused);
    void stop();
    std::function<bool(const BYTE*, const BYTE*, DWORD)> tracks;
    void mute(bool mic, bool muted);
    LevelMeter systemLevel;
    LevelMeter microphoneLevel;
    void pushSystem(const BYTE* data, DWORD byteCount);
    void pushMicrophone(const BYTE* data, DWORD byteCount);

private:
    void append(
        std::vector<BYTE>& queue,
        bool& starved,
        const BYTE* data,
        DWORD byteCount,
        const AudioInputFormat& sourceFormat,
        double gain,
        AudioDecimatorState& decimator, LevelMeter& level);
    bool pop(std::vector<BYTE>& queue, bool& starved, std::vector<BYTE>& chunk, size_t byteCount);
    void resetSources();
    void mixLoop();

    AudioInputFormat format_{};
    AudioInputFormat systemFormat_{};
    AudioInputFormat microphoneFormat_{};
    bool micMuted_ = false, pcMuted_ = false;
    bool includeSystem_ = false;
    bool includeMicrophone_ = false;
    double microphoneGain_ = 1.0;
    OutputCallback output_;
    std::mutex mutex_;
    std::condition_variable cv_;
    std::vector<BYTE> systemQueue_;
    std::vector<BYTE> microphoneQueue_;
    AudioDecimatorState systemDecimator_;
    AudioDecimatorState microphoneDecimator_;

    bool systemStarved_ = false;
    bool microphoneStarved_ = false;
    std::vector<BYTE> gainBuffer_;
    std::thread thread_;
    std::atomic<bool> stopRequested_ = false;
    bool timelineStarted_ = false;
    bool paused_ = false;
    std::chrono::steady_clock::time_point pausedAt_{};

    bool pauseFlushed_ = true;

    std::chrono::steady_clock::time_point clockStart_{};
    bool clockAnchored_ = false;

    friend struct AudioMixerTestAccess;

    uint64_t mixedFrames_ = 0;
    uint64_t emittedFrames_ = 0;
};
