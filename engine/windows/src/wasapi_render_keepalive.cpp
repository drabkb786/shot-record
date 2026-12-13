#include "wasapi_render_keepalive.h"

#include <chrono>
#include <cmath>
#include <cstring>
#include <iostream>
#include <ksmedia.h>

namespace {

constexpr REFERENCE_TIME BufferDurationHns = 10'000'000;

constexpr double ToneAmplitude = 0.003;
constexpr double ToneFrequencyHz = 19000.0;

bool isFloatFormat(const WAVEFORMATEX* format) {
    if (format->wFormatTag == WAVE_FORMAT_IEEE_FLOAT) {
        return true;
    }
    if (format->wFormatTag == WAVE_FORMAT_EXTENSIBLE &&
        format->cbSize >= sizeof(WAVEFORMATEXTENSIBLE) - sizeof(WAVEFORMATEX)) {
        const auto* extensible = reinterpret_cast<const WAVEFORMATEXTENSIBLE*>(format);
        return extensible->SubFormat == KSDATAFORMAT_SUBTYPE_IEEE_FLOAT;
    }
    return false;
}

constexpr double TwoPi = 2.0 * 3.14159265358979323846;

constexpr double MinSampleRateForTone = ToneFrequencyHz / 0.9 * 2.0;

double writeToneFrames(BYTE* data, UINT32 frameCount, const WAVEFORMATEX* format, double phase) {

    std::memset(data, 0, static_cast<size_t>(frameCount) * format->nBlockAlign);

    const double phaseStep = TwoPi * ToneFrequencyHz / format->nSamplesPerSec;
    const bool isFloat = isFloatFormat(format);
    const UINT16 bitsPerSample = format->wBitsPerSample;

    for (UINT32 frame = 0; frame < frameCount; ++frame) {
        const double sampleValue = std::sin(phase) * ToneAmplitude;
        phase += phaseStep;
        if (phase >= TwoPi) {

            phase -= TwoPi;
        }

        for (UINT16 channel = 0; channel < format->nChannels; ++channel) {
            BYTE* sampleData = data + frame * format->nBlockAlign + channel * (bitsPerSample / 8);
            if (isFloat && bitsPerSample == 32) {
                const float value = static_cast<float>(sampleValue);
                std::memcpy(sampleData, &value, sizeof(value));
            } else if (bitsPerSample == 16) {
                const int16_t value = static_cast<int16_t>(sampleValue * 32767.0);
                std::memcpy(sampleData, &value, sizeof(value));
            } else if (bitsPerSample == 32) {

                const int32_t value = static_cast<int32_t>(sampleValue * 2147483647.0);
                std::memcpy(sampleData, &value, sizeof(value));
            }

        }
    }

    return phase;
}

}

WasapiRenderKeepAlive::~WasapiRenderKeepAlive() {
    stop();
    if (mixFormat_) {
        CoTaskMemFree(mixFormat_);
        mixFormat_ = nullptr;
    }
}

bool WasapiRenderKeepAlive::start() {
    Microsoft::WRL::ComPtr<IMMDeviceEnumerator> deviceEnumerator;
    HRESULT hr = CoCreateInstance(
        __uuidof(MMDeviceEnumerator), nullptr, CLSCTX_ALL, IID_PPV_ARGS(&deviceEnumerator));
    if (FAILED(hr)) {
        return false;
    }

    Microsoft::WRL::ComPtr<IMMDevice> device;
    hr = deviceEnumerator->GetDefaultAudioEndpoint(eRender, eConsole, &device);
    if (FAILED(hr)) {

        return false;
    }

    hr = device->Activate(__uuidof(IAudioClient), CLSCTX_ALL, nullptr, &audioClient_);
    if (FAILED(hr)) {
        return false;
    }

    hr = audioClient_->GetMixFormat(&mixFormat_);
    if (FAILED(hr) || !mixFormat_) {
        return false;
    }

    if (mixFormat_->nSamplesPerSec < MinSampleRateForTone) {

        return false;
    }

    hr = audioClient_->Initialize(AUDCLNT_SHAREMODE_SHARED, 0, BufferDurationHns, 0, mixFormat_, nullptr);
    if (FAILED(hr)) {
        return false;
    }

    hr = audioClient_->GetBufferSize(&bufferFrameCount_);
    if (FAILED(hr)) {
        return false;
    }

    hr = audioClient_->GetService(IID_PPV_ARGS(&renderClient_));
    if (FAILED(hr)) {
        return false;
    }

    BYTE* data = nullptr;
    hr = renderClient_->GetBuffer(bufferFrameCount_, &data);
    if (FAILED(hr)) {
        return false;
    }
    tonePhase_ = writeToneFrames(data, bufferFrameCount_, mixFormat_, tonePhase_);
    renderClient_->ReleaseBuffer(bufferFrameCount_, 0);

    stopRequested_ = false;
    hr = audioClient_->Start();
    if (FAILED(hr)) {
        return false;
    }

    thread_ = std::thread([this] {

        const HRESULT comInit = CoInitializeEx(nullptr, COINIT_MULTITHREADED);
        renderLoop();
        if (SUCCEEDED(comInit)) {
            CoUninitialize();
        }
    });
    return true;
}

void WasapiRenderKeepAlive::stop() {
    stopRequested_ = true;
    if (thread_.joinable()) {
        thread_.join();
    }
    if (audioClient_) {
        audioClient_->Stop();
    }
    renderClient_.Reset();
    audioClient_.Reset();
}

void WasapiRenderKeepAlive::renderLoop() {
    while (!stopRequested_) {
        UINT32 paddingFrames = 0;
        if (FAILED(audioClient_->GetCurrentPadding(&paddingFrames))) {
            break;
        }

        const UINT32 framesAvailable = bufferFrameCount_ - paddingFrames;
        if (framesAvailable > 0) {
            BYTE* data = nullptr;
            if (SUCCEEDED(renderClient_->GetBuffer(framesAvailable, &data))) {
                tonePhase_ = writeToneFrames(data, framesAvailable, mixFormat_, tonePhase_);
                renderClient_->ReleaseBuffer(framesAvailable, 0);
            }
        }

        std::this_thread::sleep_for(std::chrono::milliseconds(20));
    }
}
