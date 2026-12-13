#pragma once

#include <Windows.h>
#include <audioclient.h>
#include <mmdeviceapi.h>
#include <wrl/client.h>

#include <atomic>
#include <thread>

class WasapiRenderKeepAlive {
public:
    WasapiRenderKeepAlive() = default;
    ~WasapiRenderKeepAlive();

    WasapiRenderKeepAlive(const WasapiRenderKeepAlive&) = delete;
    WasapiRenderKeepAlive& operator=(const WasapiRenderKeepAlive&) = delete;

    bool start();
    void stop();

private:
    void renderLoop();

    Microsoft::WRL::ComPtr<IAudioClient> audioClient_;
    Microsoft::WRL::ComPtr<IAudioRenderClient> renderClient_;
    WAVEFORMATEX* mixFormat_ = nullptr;
    UINT32 bufferFrameCount_ = 0;
    std::thread thread_;
    std::atomic<bool> stopRequested_ = false;

    double tonePhase_ = 0.0;
};
