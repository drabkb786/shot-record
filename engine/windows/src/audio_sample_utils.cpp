#include "audio_sample_utils.h"
#include "realtime_scheduling.h"

#include <mfapi.h>

#include <algorithm>
#include <chrono>
#include <cmath>
#include <numeric>
#include <cstddef>
#include <cstring>
#include <limits>

namespace {

bool isFloatFormat(const AudioInputFormat& format) {
    return format.subtype == MFAudioFormat_Float && format.bitsPerSample == 32;
}

bool isPcmFormat(const AudioInputFormat& format, UINT32 bitsPerSample) {
    return format.subtype == MFAudioFormat_PCM && format.bitsPerSample == bitsPerSample;
}

template <typename T>
T clampTo(double value) {
    const double minValue = static_cast<double>(std::numeric_limits<T>::min());
    const double maxValue = static_cast<double>(std::numeric_limits<T>::max());
    return static_cast<T>(std::clamp(std::round(value), minValue, maxValue));
}

size_t bytesPerSample(const AudioInputFormat& format) {
    return format.bitsPerSample / 8;
}

double readSampleAsDouble(const BYTE* source, const AudioInputFormat& format, size_t frameIndex, UINT32 channelIndex) {
    if (!source || format.blockAlign == 0 || channelIndex >= format.channels) {
        return 0.0;
    }

    const size_t offset = frameIndex * format.blockAlign + channelIndex * bytesPerSample(format);
    if (isFloatFormat(format)) {
        return static_cast<double>(*reinterpret_cast<const float*>(source + offset));
    }
    if (isPcmFormat(format, 16)) {
        return static_cast<double>(*reinterpret_cast<const int16_t*>(source + offset)) / 32768.0;
    }
    if (isPcmFormat(format, 32)) {
        return static_cast<double>(*reinterpret_cast<const int32_t*>(source + offset)) / 2147483648.0;
    }
    return 0.0;
}

void writeSampleFromDouble(BYTE* destination, const AudioInputFormat& format, size_t frameIndex, UINT32 channelIndex, double value) {
    if (!destination || format.blockAlign == 0 || channelIndex >= format.channels) {
        return;
    }

    const double clamped = std::clamp(value, -1.0, 1.0);
    const size_t offset = frameIndex * format.blockAlign + channelIndex * bytesPerSample(format);
    if (isFloatFormat(format)) {
        *reinterpret_cast<float*>(destination + offset) = static_cast<float>(clamped);
        return;
    }
    if (isPcmFormat(format, 16)) {
        *reinterpret_cast<int16_t*>(destination + offset) = clampTo<int16_t>(clamped * 32767.0);
        return;
    }
    if (isPcmFormat(format, 32)) {
        *reinterpret_cast<int32_t*>(destination + offset) = clampTo<int32_t>(clamped * 2147483647.0);
    }
}

double readMappedChannel(const BYTE* source, const AudioInputFormat& format, size_t frameIndex, UINT32 targetChannel, UINT32 targetChannels) {
    if (format.channels == 0) {
        return 0.0;
    }
    if (format.channels == targetChannels && targetChannel < format.channels) {
        return readSampleAsDouble(source, format, frameIndex, targetChannel);
    }
    if (format.channels == 1) {
        return readSampleAsDouble(source, format, frameIndex, 0);
    }
    if (targetChannels == 1) {
        double sum = 0.0;
        for (UINT32 channel = 0; channel < format.channels; ++channel) {
            sum += readSampleAsDouble(source, format, frameIndex, channel);
        }
        return sum / static_cast<double>(format.channels);
    }
    return readSampleAsDouble(source, format, frameIndex, std::min(targetChannel, format.channels - 1));
}

UINT32 aacCompatibleSampleRate(UINT32 sampleRate) {
    constexpr UINT32 kAacSampleRates[] = {
        8000, 11025, 12000, 16000, 22050, 24000, 32000, 44100, 48000,
    };
    if (sampleRate == 0) {
        return 48000;
    }
    for (UINT32 rate : kAacSampleRates) {
        if (sampleRate == rate) {
            return rate;
        }
    }
    return 48000;
}

bool addChecked(uint64_t& out, uint64_t a, uint64_t b) {
    if (a > UINT64_MAX - b) {
        return false;
    }
    out = a + b;
    return true;
}

bool mulChecked(uint64_t& out, uint64_t a, uint64_t b) {
    if (a != 0 && b > UINT64_MAX / a) {
        return false;
    }
    out = a * b;
    return true;
}

bool interpolationQuota(uint64_t& out, uint64_t inputFrames, UINT32 sourceRate, UINT32 targetRate) {
    const uint64_t whole = inputFrames / sourceRate;
    const uint64_t rem = inputFrames % sourceRate;
    uint64_t wholeTargets = 0;
    if (!mulChecked(wholeTargets, whole, targetRate)) {
        return false;
    }
    uint64_t remTargets = 0;
    if (rem != 0) {
        uint64_t remTimesTarget = 0;
        if (!mulChecked(remTimesTarget, rem, targetRate)) {
            return false;
        }

        uint64_t twiceP = 0;
        uint64_t numer = 0;
        if (!addChecked(twiceP, remTimesTarget, remTimesTarget) ||
            !addChecked(numer, twiceP, sourceRate)) {
            return false;
        }
        remTargets = numer / (2 * static_cast<uint64_t>(sourceRate));
    }
    uint64_t quota = 0;
    if (!addChecked(quota, wholeTargets, remTargets)) {
        return false;
    }
    out = quota < 1 ? 1 : quota;
    return true;
}

bool interpolationEmittableCount(
    uint64_t& out,
    uint64_t inputFrames,
    uint64_t quota,
    UINT32 sourceRate,
    UINT32 targetRate) {
    if (sourceRate == targetRate) {
        out = quota;
        return true;
    }
    const uint64_t prior = inputFrames - 1;
    const uint64_t whole = prior / sourceRate;
    const uint64_t rem = prior % sourceRate;
    uint64_t wholeTargets = 0;
    if (!mulChecked(wholeTargets, whole, targetRate)) {
        return false;
    }
    uint64_t remCeil = 0;
    if (rem != 0) {
        uint64_t remTimesTarget = 0;
        uint64_t numer = 0;
        if (!mulChecked(remTimesTarget, rem, targetRate) ||
            !addChecked(numer, remTimesTarget, sourceRate - 1)) {
            return false;
        }
        remCeil = numer / sourceRate;
    }
    uint64_t emittable = 0;
    if (!addChecked(emittable, wholeTargets, remCeil)) {
        return false;
    }
    out = emittable < quota ? emittable : quota;
    return true;
}

}

constexpr int64_t HnsPerSecond = 10'000'000;

bool sameAudioFormatForMixing(const AudioInputFormat& left, const AudioInputFormat& right) {
    return left.subtype == right.subtype &&
           left.sampleRate == right.sampleRate &&
           left.channels == right.channels &&
           left.bitsPerSample == right.bitsPerSample &&
           left.blockAlign == right.blockAlign &&
           left.avgBytesPerSec == right.avgBytesPerSec;
}

AudioInputFormat makeAacCompatibleAudioFormat(const AudioInputFormat& source) {
    AudioInputFormat format{};
    format.subtype = MFAudioFormat_PCM;
    format.sampleRate = aacCompatibleSampleRate(source.sampleRate);
    format.channels = 2;
    format.bitsPerSample = 16;
    format.blockAlign = format.channels * (format.bitsPerSample / 8);
    format.avgBytesPerSec = format.sampleRate * format.blockAlign;
    return format;
}

namespace {

constexpr double kPi = 3.14159265358979323846;

double besselI0(double x) {
    double sum = 1.0;
    double term = 1.0;
    for (int k = 1; k < 128; k += 1) {
        term *= (x * x / 4.0) / (static_cast<double>(k) * k);
        sum += term;
        if (term < sum * 1e-17) {
            break;
        }
    }
    return sum;
}

constexpr size_t kTapsPerDecimationStep = 80;
constexpr double kCutoffFractionOfSourceRate = 11.0 / 24.0;
constexpr double kKaiserBeta = 8.6;

}

void AudioDecimatorState::reset() {
    std::fill(history_.begin(), history_.end(), 0.0);
    position_ = 0;
    phase_ = 0;

    mode_ = Mode::kNone;
    interpolationFinalized_ = false;
    interpolationOverflow_ = false;
    interpolationSourceSubtype_ = {};
    interpolationTargetSubtype_ = {};
    interpolationSourceRate_ = 0;
    interpolationTargetRate_ = 0;
    interpolationSourceChannels_ = 0;
    interpolationTargetChannels_ = 0;
    interpolationSourceBits_ = 0;
    interpolationTargetBits_ = 0;
    interpolationInputFrames_ = 0;
    interpolationEmittedFrames_ = 0;
    interpolationTotalFrames_ = 0;
    interpolationEmittableFrames_ = 0;
    interpolationHistoryBase_ = 0;
    interpolationRetained_.clear();
    interpolationRetained_.shrink_to_fit();
}

void AudioDecimatorState::abandonInterpolation() {

    if (mode_ != Mode::kInterpolation) {
        return;
    }
    mode_ = Mode::kNone;
    interpolationFinalized_ = false;
    interpolationOverflow_ = false;
    interpolationSourceSubtype_ = {};
    interpolationTargetSubtype_ = {};
    interpolationSourceRate_ = 0;
    interpolationTargetRate_ = 0;
    interpolationSourceChannels_ = 0;
    interpolationTargetChannels_ = 0;
    interpolationSourceBits_ = 0;
    interpolationTargetBits_ = 0;
    interpolationInputFrames_ = 0;
    interpolationEmittedFrames_ = 0;
    interpolationTotalFrames_ = 0;
    interpolationEmittableFrames_ = 0;
    interpolationHistoryBase_ = 0;
    interpolationRetained_.clear();
    interpolationRetained_.shrink_to_fit();
}

void AudioDecimatorState::prepare(UINT32 factor, UINT32 channels) {
    if (factor_ == factor && channels_ == channels && !taps_.empty()) {
        return;
    }
    factor_ = factor;
    channels_ = channels;

    const size_t tapCount = kTapsPerDecimationStep * factor + 1;
    const double cutoff = kCutoffFractionOfSourceRate / static_cast<double>(factor);
    const double middle = static_cast<double>(tapCount - 1) / 2.0;
    const double norm = besselI0(kKaiserBeta);
    taps_.assign(tapCount, 0.0);
    for (size_t k = 0; k < tapCount; k += 1) {
        const double offset = static_cast<double>(k) - middle;
        const double sinc = std::abs(offset) < 1e-12
            ? 2.0 * cutoff
            : std::sin(2.0 * kPi * cutoff * offset) / (kPi * offset);
        const double ratio = offset / middle;
        taps_[k] =
            sinc * besselI0(kKaiserBeta * std::sqrt(std::max(0.0, 1.0 - ratio * ratio))) / norm;
    }

    const double dc = std::accumulate(taps_.begin(), taps_.end(), 0.0);
    if (dc != 0.0) {
        for (double& tap : taps_) {
            tap /= dc;
        }
    }
    history_.assign(tapCount * channels, 0.0);
    position_ = 0;
    phase_ = 0;
}

bool AudioDecimatorState::consume(const double* frame, double* out) {
    if (taps_.empty() || channels_ == 0) {
        return false;
    }
    for (UINT32 channel = 0; channel < channels_; channel += 1) {
        history_[position_ * channels_ + channel] = frame[channel];
    }
    bool produced = false;
    phase_ += 1;
    if (phase_ == factor_) {
        phase_ = 0;
        produced = true;
        const size_t tapCount = taps_.size();
        for (UINT32 channel = 0; channel < channels_; channel += 1) {
            double sum = 0.0;
            size_t read = position_;
            for (size_t k = 0; k < tapCount; k += 1) {
                sum += taps_[k] * history_[read * channels_ + channel];
                read = read != 0 ? read - 1 : tapCount - 1;
            }
            out[channel] = sum;
        }
    }
    position_ = (position_ + 1 == taps_.size()) ? 0 : position_ + 1;
    return produced;
}

bool AudioDecimatorState::prepareInterpolation(
    const AudioInputFormat& source,
    const AudioInputFormat& target) {
    if (interpolationFinalized_ || interpolationOverflow_) {

        return false;
    }
    if (mode_ == Mode::kInterpolation &&
        source.sampleRate == interpolationSourceRate_ &&
        target.sampleRate == interpolationTargetRate_ &&
        source.channels == interpolationSourceChannels_ &&
        target.channels == interpolationTargetChannels_ &&
        source.bitsPerSample == interpolationSourceBits_ &&
        target.bitsPerSample == interpolationTargetBits_ &&
        IsEqualGUID(source.subtype, interpolationSourceSubtype_) &&
        IsEqualGUID(target.subtype, interpolationTargetSubtype_)) {
        return true;
    }
    if (mode_ == Mode::kInteger) {

        std::fill(history_.begin(), history_.end(), 0.0);
        position_ = 0;
        phase_ = 0;
    }
    mode_ = Mode::kInterpolation;
    interpolationSourceSubtype_ = source.subtype;
    interpolationTargetSubtype_ = target.subtype;
    interpolationSourceRate_ = source.sampleRate;
    interpolationTargetRate_ = target.sampleRate;
    interpolationSourceChannels_ = source.channels;
    interpolationTargetChannels_ = target.channels;
    interpolationSourceBits_ = source.bitsPerSample;
    interpolationTargetBits_ = target.bitsPerSample;
    interpolationInputFrames_ = 0;
    interpolationEmittedFrames_ = 0;
    interpolationTotalFrames_ = 0;
    interpolationEmittableFrames_ = 0;
    interpolationHistoryBase_ = 0;
    interpolationRetained_.clear();
    return true;
}

void AudioDecimatorState::beginIntegerDecimation() {
    if (mode_ == Mode::kInteger) {
        return;
    }
    if (mode_ == Mode::kInterpolation) {

        std::fill(history_.begin(), history_.end(), 0.0);
        position_ = 0;
        phase_ = 0;
        interpolationFinalized_ = false;
        interpolationOverflow_ = false;
        interpolationInputFrames_ = 0;
        interpolationEmittedFrames_ = 0;
        interpolationTotalFrames_ = 0;
        interpolationEmittableFrames_ = 0;
        interpolationHistoryBase_ = 0;
        interpolationRetained_.clear();
        interpolationRetained_.shrink_to_fit();
    }
    mode_ = Mode::kInteger;
}

void AudioDecimatorState::appendInterpolationFrame(const double* mappedFrame, UINT32 channels) {
    interpolationRetained_.insert(interpolationRetained_.end(), mappedFrame, mappedFrame + channels);
    interpolationInputFrames_ += 1;
    uint64_t quota = 0;
    if (!interpolationQuota(quota, interpolationInputFrames_, interpolationSourceRate_, interpolationTargetRate_)) {
        interpolationOverflow_ = true;
        return;
    }
    interpolationTotalFrames_ = quota;
    uint64_t emittable = 0;
    if (!interpolationEmittableCount(
            emittable, interpolationInputFrames_, quota, interpolationSourceRate_,
            interpolationTargetRate_)) {
        interpolationOverflow_ = true;
        return;
    }
    interpolationEmittableFrames_ = emittable;
}

size_t AudioDecimatorState::interpolationRetainedFrames() const {
    const UINT32 channels = interpolationTargetChannels_ == 0 ? 1 : interpolationTargetChannels_;
    return interpolationRetained_.size() / channels;
}

double AudioDecimatorState::interpolationRetainedSample(uint64_t absoluteFrame, UINT32 channel) const {
    if (absoluteFrame < interpolationHistoryBase_ || channel >= interpolationTargetChannels_) {
        return 0.0;
    }
    const uint64_t offset =
        (absoluteFrame - interpolationHistoryBase_) * interpolationTargetChannels_ + channel;
    if (offset >= interpolationRetained_.size()) {
        return 0.0;
    }
    return interpolationRetained_[static_cast<size_t>(offset)];
}

void AudioDecimatorState::noteInterpolationEmitted(uint64_t throughFrameCount) {
    if (throughFrameCount > interpolationEmittedFrames_) {
        interpolationEmittedFrames_ = throughFrameCount;
    }
}

void AudioDecimatorState::trimInterpolationHistory() {
    if (mode_ != Mode::kInterpolation || interpolationInputFrames_ == 0) {
        return;
    }

    const uint64_t next = interpolationEmittedFrames_;
    const uint64_t last = interpolationInputFrames_ - 1;
    uint64_t floorPos = 0;
    {

        const uint64_t whole = next / interpolationTargetRate_;
        const uint64_t rem = next % interpolationTargetRate_;
        uint64_t wholeTimesSource = 0;
        uint64_t remTimesSource = 0;
        if (!mulChecked(wholeTimesSource, whole, interpolationSourceRate_) ||
            !mulChecked(remTimesSource, rem, interpolationSourceRate_)) {
            return;
        }
        floorPos = wholeTimesSource + remTimesSource / interpolationTargetRate_;
    }
    if (floorPos > last) {
        floorPos = last;
    }
    const uint64_t keepFrom = floorPos > 0 ? floorPos - 1 : 0;
    if (keepFrom <= interpolationHistoryBase_) {
        return;
    }
    const uint64_t drop = keepFrom - interpolationHistoryBase_;
    const UINT32 channels = interpolationTargetChannels_;
    interpolationRetained_.erase(
        interpolationRetained_.begin(),
        interpolationRetained_.begin() + static_cast<std::ptrdiff_t>(drop * channels));
    interpolationHistoryBase_ = keepFrom;
}

void AudioDecimatorState::markInterpolationFinalized() {
    interpolationFinalized_ = true;
    interpolationRetained_.clear();
    interpolationRetained_.shrink_to_fit();
}

void copyAudioWithGain(
    const BYTE* source,
    DWORD byteCount,
    const AudioInputFormat& format,
    double gain,
    std::vector<BYTE>& destination) {
    destination.resize(byteCount);
    if (!source || byteCount == 0) {
        std::fill(destination.begin(), destination.end(), static_cast<BYTE>(0));
        return;
    }

    if (std::abs(gain - 1.0) < 0.0001) {
        std::memcpy(destination.data(), source, byteCount);
        return;
    }

    if (isFloatFormat(format)) {
        const auto* input = reinterpret_cast<const float*>(source);
        auto* output = reinterpret_cast<float*>(destination.data());
        const size_t sampleCount = byteCount / sizeof(float);
        for (size_t index = 0; index < sampleCount; index += 1) {
            output[index] = static_cast<float>(std::clamp(input[index] * gain, -1.0, 1.0));
        }
        return;
    }

    if (isPcmFormat(format, 16)) {
        const auto* input = reinterpret_cast<const int16_t*>(source);
        auto* output = reinterpret_cast<int16_t*>(destination.data());
        const size_t sampleCount = byteCount / sizeof(int16_t);
        for (size_t index = 0; index < sampleCount; index += 1) {
            output[index] = clampTo<int16_t>(static_cast<double>(input[index]) * gain);
        }
        return;
    }

    if (isPcmFormat(format, 32)) {
        const auto* input = reinterpret_cast<const int32_t*>(source);
        auto* output = reinterpret_cast<int32_t*>(destination.data());
        const size_t sampleCount = byteCount / sizeof(int32_t);
        for (size_t index = 0; index < sampleCount; index += 1) {
            output[index] = clampTo<int32_t>(static_cast<double>(input[index]) * gain);
        }
        return;
    }

    std::memcpy(destination.data(), source, byteCount);
}

void convertAudioWithGain(
    const BYTE* source,
    DWORD byteCount,
    const AudioInputFormat& sourceFormat,
    const AudioInputFormat& targetFormat,
    double gain,
    std::vector<BYTE>& destination) {
    AudioDecimatorState discardedDecimator;
    convertAudioWithGain(
        source, byteCount, sourceFormat, targetFormat, gain, destination, discardedDecimator);

    finalizeAudioConversion(targetFormat, gain, destination, discardedDecimator);
}

void convertAudioWithGain(
    const BYTE* source,
    DWORD byteCount,
    const AudioInputFormat& sourceFormat,
    const AudioInputFormat& targetFormat,
    double gain,
    std::vector<BYTE>& destination,
    AudioDecimatorState& decimator) {
    if (!source || byteCount == 0 || sourceFormat.blockAlign == 0 || targetFormat.blockAlign == 0 ||
        sourceFormat.sampleRate == 0 || targetFormat.sampleRate == 0 || sourceFormat.channels == 0 ||
        targetFormat.channels == 0) {
        destination.clear();
        return;
    }

    if (sameAudioFormatForMixing(sourceFormat, targetFormat)) {

        decimator.reset();
        copyAudioWithGain(source, byteCount, targetFormat, gain, destination);
        return;
    }

    const size_t packetFrames = byteCount / sourceFormat.blockAlign;
    if (packetFrames == 0) {
        destination.clear();
        return;
    }

    if (sourceFormat.sampleRate > targetFormat.sampleRate &&
        sourceFormat.sampleRate % targetFormat.sampleRate == 0) {
        const UINT32 factor = sourceFormat.sampleRate / targetFormat.sampleRate;

        decimator.beginIntegerDecimation();
        decimator.prepare(factor, targetFormat.channels);
        const size_t maxTargetFrames = (packetFrames + decimator.pendingFrames()) / factor;
        destination.assign(maxTargetFrames * targetFormat.blockAlign, 0);
        std::vector<double> frame(targetFormat.channels, 0.0);
        std::vector<double> filtered(targetFormat.channels, 0.0);
        size_t targetFrame = 0;
        for (size_t sourceFrame = 0; sourceFrame < packetFrames; ++sourceFrame) {
            for (UINT32 channel = 0; channel < targetFormat.channels; ++channel) {
                frame[channel] = readMappedChannel(
                    source, sourceFormat, sourceFrame, channel, targetFormat.channels);
            }
            if (!decimator.consume(frame.data(), filtered.data())) {
                continue;
            }
            for (UINT32 channel = 0; channel < targetFormat.channels; ++channel) {
                writeSampleFromDouble(
                    destination.data(),
                    targetFormat,
                    targetFrame,
                    channel,
                    filtered[channel] * gain);
            }
            targetFrame += 1;
        }
        destination.resize(targetFrame * targetFormat.blockAlign);
        return;
    }

    if (!decimator.prepareInterpolation(sourceFormat, targetFormat)) {

        destination.clear();
        return;
    }
    const UINT32 targetChannels = targetFormat.channels;
    const double rateRatio = static_cast<double>(targetFormat.sampleRate) /
        static_cast<double>(sourceFormat.sampleRate);
    std::vector<double> mapped(targetChannels, 0.0);
    for (size_t sourceFrame = 0; sourceFrame < packetFrames; ++sourceFrame) {
        for (UINT32 channel = 0; channel < targetChannels; ++channel) {
            mapped[channel] = readMappedChannel(
                source, sourceFormat, sourceFrame, channel, targetChannels);
        }
        decimator.appendInterpolationFrame(mapped.data(), targetChannels);
    }
    const uint64_t emittedBefore = decimator.interpolationEmittedFrames();
    const uint64_t emittableNow = decimator.interpolationEmittableFrames();
    if (emittableNow < emittedBefore ||
        emittableNow - emittedBefore > static_cast<uint64_t>(SIZE_MAX) / targetFormat.blockAlign) {
        destination.clear();
        return;
    }
    const size_t newFrames = static_cast<size_t>(emittableNow - emittedBefore);
    destination.assign(newFrames * targetFormat.blockAlign, 0);

    const size_t lastSourceFrame = static_cast<size_t>(decimator.interpolationInputFrames() - 1);
    for (uint64_t targetFrame = emittedBefore; targetFrame < emittableNow; ++targetFrame) {
        const double sourcePosition = static_cast<double>(targetFrame) / rateRatio;
        const size_t sourceFrame = std::min(lastSourceFrame, static_cast<size_t>(sourcePosition));
        const size_t nextFrame = std::min(lastSourceFrame, sourceFrame + 1);
        const double frac = sourcePosition - static_cast<double>(sourceFrame);
        for (UINT32 channel = 0; channel < targetChannels; ++channel) {
            const double a = decimator.interpolationRetainedSample(sourceFrame, channel);
            const double b = decimator.interpolationRetainedSample(nextFrame, channel);
            writeSampleFromDouble(
                destination.data(),
                targetFormat,
                static_cast<size_t>(targetFrame - emittedBefore),
                channel,
                (a + (b - a) * frac) * gain);
        }
    }
    decimator.noteInterpolationEmitted(emittableNow);
    decimator.trimInterpolationHistory();
}

void finalizeAudioConversion(
    const AudioInputFormat& targetFormat,
    double gain,
    std::vector<BYTE>& destination,
    AudioDecimatorState& decimator) {

    if (!decimator.interpolationActive() || decimator.interpolationFinalized()) {
        return;
    }
    const uint64_t inputFrames = decimator.interpolationInputFrames();
    const uint64_t totalFrames = decimator.interpolationTotalFrames();
    const uint64_t emittedFrames = decimator.interpolationEmittedFrames();
    if (inputFrames == 0 || totalFrames <= emittedFrames) {

        decimator.markInterpolationFinalized();
        return;
    }
    if (targetFormat.blockAlign == 0 || targetFormat.channels == 0 ||
        totalFrames - emittedFrames > static_cast<uint64_t>(SIZE_MAX) / targetFormat.blockAlign) {
        decimator.markInterpolationFinalized();
        return;
    }
    const size_t tailFrames = static_cast<size_t>(totalFrames - emittedFrames);
    const size_t tailBytes = tailFrames * targetFormat.blockAlign;
    const size_t existingBytes = destination.size();
    const size_t existingFrames = existingBytes / targetFormat.blockAlign;
    destination.resize(existingBytes + tailBytes, 0);

    const size_t lastSourceFrame = static_cast<size_t>(inputFrames - 1);
    const double rateRatio = decimator.interpolationRateRatio();
    for (uint64_t targetFrame = emittedFrames; targetFrame < totalFrames; ++targetFrame) {
        const double sourcePosition = static_cast<double>(targetFrame) / rateRatio;
        const size_t sourceFrame = std::min(lastSourceFrame, static_cast<size_t>(sourcePosition));
        const size_t nextFrame = std::min(lastSourceFrame, sourceFrame + 1);
        const double frac = sourcePosition - static_cast<double>(sourceFrame);
        for (UINT32 channel = 0; channel < targetFormat.channels; ++channel) {
            const double a = decimator.interpolationRetainedSample(sourceFrame, channel);
            const double b = decimator.interpolationRetainedSample(nextFrame, channel);
            writeSampleFromDouble(
                destination.data(),
                targetFormat,
                existingFrames + static_cast<size_t>(targetFrame - emittedFrames),
                channel,
                (a + (b - a) * frac) * gain);
        }
    }
    decimator.noteInterpolationEmitted(totalFrames);
    decimator.markInterpolationFinalized();
}

void mixAudioInPlace(
    std::vector<BYTE>& destination,
    const BYTE* source,
    DWORD byteCount,
    const AudioInputFormat& format,
    double sourceGain) {
    if (!source || byteCount == 0 || destination.empty()) {
        return;
    }

    const size_t mixByteCount = std::min(destination.size(), static_cast<size_t>(byteCount));

    if (isFloatFormat(format)) {
        auto* output = reinterpret_cast<float*>(destination.data());
        const auto* input = reinterpret_cast<const float*>(source);
        const size_t sampleCount = mixByteCount / sizeof(float);
        for (size_t index = 0; index < sampleCount; index += 1) {
            output[index] = static_cast<float>(
                std::clamp(static_cast<double>(output[index]) + static_cast<double>(input[index]) * sourceGain, -1.0, 1.0));
        }
        return;
    }

    if (isPcmFormat(format, 16)) {
        auto* output = reinterpret_cast<int16_t*>(destination.data());
        const auto* input = reinterpret_cast<const int16_t*>(source);
        const size_t sampleCount = mixByteCount / sizeof(int16_t);
        for (size_t index = 0; index < sampleCount; index += 1) {
            output[index] = clampTo<int16_t>(
                static_cast<double>(output[index]) + static_cast<double>(input[index]) * sourceGain);
        }
        return;
    }

    if (isPcmFormat(format, 32)) {
        auto* output = reinterpret_cast<int32_t*>(destination.data());
        const auto* input = reinterpret_cast<const int32_t*>(source);
        const size_t sampleCount = mixByteCount / sizeof(int32_t);
        for (size_t index = 0; index < sampleCount; index += 1) {
            output[index] = clampTo<int32_t>(
                static_cast<double>(output[index]) + static_cast<double>(input[index]) * sourceGain);
        }
    }
}

namespace {

constexpr uint32_t MixerCushionMs = 100;

}

AudioMixer::AudioMixer(
    const AudioInputFormat& format,
    const AudioInputFormat& systemFormat,
    const AudioInputFormat& microphoneFormat,
    bool includeSystem,
    bool includeMicrophone,
    double microphoneGain,
    OutputCallback output)
    : format_(format),
      systemFormat_(systemFormat),
      microphoneFormat_(microphoneFormat),
      includeSystem_(includeSystem),
      includeMicrophone_(includeMicrophone),
      microphoneGain_(microphoneGain),
      output_(std::move(output)) {}

AudioMixer::~AudioMixer() {
    stop();
}

bool AudioMixer::start() {
    if (!output_ || format_.sampleRate == 0 || format_.blockAlign == 0) {
        return false;
    }

    stopRequested_ = false;
    emittedFrames_ = 0;
    timelineStarted_ = false;
    paused_ = false;
    systemDecimator_.reset();
    microphoneDecimator_.reset();
    thread_ = std::thread([this] {
        const MmcssThread mmcss(L"Pro Audio");
        mixLoop();
    });
    return true;
}

void AudioMixer::resetSources() {
    systemQueue_.clear();
    microphoneQueue_.clear();
    systemDecimator_.reset();
    microphoneDecimator_.reset();
    systemStarved_ = false;
    microphoneStarved_ = false;
}

void AudioMixer::beginTimeline() {
    {
        std::scoped_lock lock(mutex_);
        resetSources();
        emittedFrames_ = 0;
        mixedFrames_ = 0;
        timelineStarted_ = true;

        clockStart_ = std::chrono::steady_clock::now();
        clockAnchored_ = true;
    }
    cv_.notify_all();
}

void AudioMixer::setPaused(bool paused) {
    {
        std::unique_lock lock(mutex_);
        if (paused && !paused_) {

            pausedAt_ = std::chrono::steady_clock::now();
            pauseFlushed_ = !timelineStarted_;
        } else if (!paused && paused_) {

            cv_.wait(lock, [this] { return pauseFlushed_ || stopRequested_.load(); });
            resetSources();

            clockStart_ = std::chrono::steady_clock::now() -
                std::chrono::duration_cast<std::chrono::steady_clock::duration>(std::chrono::duration<double>(
                    static_cast<double>(emittedFrames_) / format_.sampleRate));
            clockAnchored_ = true;
        }
        paused_ = paused;
    }
    cv_.notify_all();
}

void AudioMixer::stop() {
    stopRequested_ = true;
    cv_.notify_all();
    if (thread_.joinable()) {
        thread_.join();
    }
}

void AudioMixer::mute(bool mic, bool muted) {
    std::scoped_lock lock(mutex_);
    if (mic) {
        micMuted_ = muted;
        microphoneQueue_.clear();
        microphoneDecimator_.reset();
    } else {
        pcMuted_ = muted;
        systemQueue_.clear();
        systemDecimator_.reset();
    }
}

void AudioMixer::pushSystem(const BYTE* data, DWORD byteCount) {
    if (!includeSystem_ || stopRequested_) {
        return;
    }

    {
        std::scoped_lock lock(mutex_);
        if (paused_ || pcMuted_) {
            return;
        }
        append(systemQueue_, systemStarved_, data, byteCount, systemFormat_, 1.0, systemDecimator_, systemLevel);
    }
    cv_.notify_all();
}

void AudioMixer::pushMicrophone(const BYTE* data, DWORD byteCount) {
    if (!includeMicrophone_ || stopRequested_) {
        return;
    }

    {
        std::scoped_lock lock(mutex_);
        if (paused_ || micMuted_) {
            return;
        }

        append(
            microphoneQueue_, microphoneStarved_, data, byteCount, microphoneFormat_, 1.0,
            microphoneDecimator_, microphoneLevel);
    }
    cv_.notify_all();
}

void AudioMixer::append(
    std::vector<BYTE>& queue,
    bool& starved,
    const BYTE* data,
    DWORD byteCount,
    const AudioInputFormat& sourceFormat,
    double gain,
    AudioDecimatorState& decimator, LevelMeter& level) {
    if (!data || byteCount == 0) {
        return;
    }

    if (starved) {
        decimator.abandonInterpolation();
    }

    convertAudioWithGain(data, byteCount, sourceFormat, format_, gain, gainBuffer_, decimator);
    if (timelineStarted_ && format_.bitsPerSample == 16) level.measure(gainBuffer_.data(), gainBuffer_.size());

    if (starved) {
        uint64_t lagFrames = 0;
        if (clockAnchored_) {
            const double elapsed =
                std::chrono::duration<double>(std::chrono::steady_clock::now() - clockStart_).count();
            const auto nowFrames = static_cast<uint64_t>(std::max(0.0, elapsed) * format_.sampleRate);
            lagFrames = nowFrames > mixedFrames_ ? nowFrames - mixedFrames_ : 0;
        }
        queue.assign(static_cast<size_t>(lagFrames) * format_.blockAlign, 0);
        starved = false;
    }
    queue.insert(queue.end(), gainBuffer_.begin(), gainBuffer_.end());
}

bool AudioMixer::pop(
    std::vector<BYTE>& queue, bool& starved, std::vector<BYTE>& chunk, size_t byteCount) {
    chunk.assign(byteCount, 0);
    if (queue.size() < byteCount) {
        starved = true;
    }
    if (queue.empty()) {
        return false;
    }

    const size_t copiedBytes = std::min(byteCount, queue.size());
    std::memcpy(chunk.data(), queue.data(), copiedBytes);
    queue.erase(queue.begin(), queue.begin() + static_cast<std::ptrdiff_t>(copiedBytes));
    return copiedBytes > 0;
}

void AudioMixer::mixLoop() {
    const uint32_t chunkFrames = std::max<uint32_t>(1, format_.sampleRate / 100);
    const size_t chunkBytes = static_cast<size_t>(chunkFrames) * format_.blockAlign;
    const uint64_t cushionFrames = static_cast<uint64_t>(format_.sampleRate) * MixerCushionMs / 1000;
    std::vector<BYTE> mixedChunk;
    std::vector<BYTE> sourceChunk, pcChunk;

    std::chrono::steady_clock::time_point clockStart;

    const auto framesToDuration = [&](uint64_t frames) {
        return std::chrono::duration_cast<std::chrono::steady_clock::duration>(
            std::chrono::duration<double>(static_cast<double>(frames) / format_.sampleRate));
    };
    const auto framesAt = [&](std::chrono::steady_clock::time_point time) {
        const double elapsed = std::chrono::duration<double>(time - clockStart).count();
        return static_cast<uint64_t>(std::max(0.0, elapsed) * format_.sampleRate);
    };

    const auto emitUntil = [&](uint64_t targetFrames) {
        while (emittedFrames_ + chunkFrames <= targetFrames) {
            {
                std::scoped_lock lock(mutex_);
                mixedChunk.assign(chunkBytes, 0);
                if (includeSystem_) {
                    pop(systemQueue_, systemStarved_, pcChunk, chunkBytes);
                    mixAudioInPlace(mixedChunk, pcChunk.data(), static_cast<DWORD>(pcChunk.size()), format_);
                }
                if (includeMicrophone_) {
                    pop(microphoneQueue_, microphoneStarved_, sourceChunk, chunkBytes);
                    mixAudioInPlace(
                        mixedChunk, sourceChunk.data(), static_cast<DWORD>(sourceChunk.size()), format_,
                        microphoneGain_);
                }
                mixedFrames_ = emittedFrames_ + chunkFrames;
            }

            const int64_t timestampHns =
                static_cast<int64_t>((emittedFrames_ * HnsPerSecond) / format_.sampleRate);
            const int64_t durationHns =
                static_cast<int64_t>((static_cast<uint64_t>(chunkFrames) * HnsPerSecond) / format_.sampleRate);
            if (tracks && !tracks(sourceChunk.data(), pcChunk.data(), static_cast<DWORD>(chunkBytes))) {
                stopRequested_ = true;
                return false;
            }
            if (!output_(mixedChunk.data(), static_cast<DWORD>(mixedChunk.size()), timestampHns, durationHns)) {
                stopRequested_ = true;
                return false;
            }
            emittedFrames_ += chunkFrames;
        }
        return true;
    };

    while (true) {
        bool stopping = false;
        bool running = false;
        bool flush = false;
        std::chrono::steady_clock::time_point pausedAt;
        {
            std::unique_lock lock(mutex_);
            cv_.wait_for(lock, std::chrono::milliseconds(20), [&] {
                return stopRequested_.load() || (timelineStarted_ && !paused_);
            });
            stopping = stopRequested_;
            running = timelineStarted_ && !paused_;
            pausedAt = pausedAt_;
            clockStart = clockStart_;
            if (stopping || !running) {
                flush = clockAnchored_;
                clockAnchored_ = false;
            }
        }

        if (stopping || !running) {

            const bool written =
                !flush || emitUntil(framesAt(running ? std::chrono::steady_clock::now() : pausedAt));
            {
                std::scoped_lock lock(mutex_);
                pauseFlushed_ = true;
            }
            cv_.notify_all();
            if (!written || stopping) {
                break;
            }
            continue;
        }

        const uint64_t realFrames = framesAt(std::chrono::steady_clock::now());
        if (!emitUntil(realFrames > cushionFrames ? realFrames - cushionFrames : 0)) {
            break;
        }

        std::unique_lock lock(mutex_);
        cv_.wait_until(
            lock, clockStart + framesToDuration(emittedFrames_ + chunkFrames + cushionFrames),
            [&] { return stopRequested_.load() || paused_; });
    }

    {
        std::scoped_lock lock(mutex_);
        pauseFlushed_ = true;
    }
    cv_.notify_all();
}
