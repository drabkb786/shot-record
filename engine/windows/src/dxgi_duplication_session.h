#pragma once

#include <Windows.h>
#include <d3d11.h>
#include <dxgi1_2.h>
#include <wrl/client.h>

#include <cstdint>
#include <functional>

class DxgiDuplicationSession {
public:
    using FrameCallback = std::function<void(ID3D11Texture2D*, int64_t)>;

    DxgiDuplicationSession() = default;
    ~DxgiDuplicationSession();

    DxgiDuplicationSession(const DxgiDuplicationSession&) = delete;
    DxgiDuplicationSession& operator=(const DxgiDuplicationSession&) = delete;

    bool initialize(HMONITOR monitor, int fps, bool captureCursor);

    bool initialize(HWND window, int fps, bool captureCursor, bool includeSecondaryWindows = false);

    bool start();

    bool tryGetNextFrame(ID3D11Texture2D** outTexture, int64_t* outTimestampHns);

    void setFrameCallback(FrameCallback callback);
    bool quiesceLegacyCallback(int drainTimeoutMs = 5000);
    void stop();

    int captureWidth() const { return width_; }
    int captureHeight() const { return height_; }
    ID3D11Device* device() const { return d3dDevice_.Get(); }
    ID3D11DeviceContext* context() const { return d3dContext_.Get(); }

private:
    bool findOutput(HMONITOR monitor);
    bool createD3DDevice();
    bool createDuplication();
    bool ensureCopyTexture();
    bool reacquire();

    void drawCursor();

    int64_t ticksToHns(LONGLONG ticks) const;

    Microsoft::WRL::ComPtr<ID3D11Device> d3dDevice_;
    Microsoft::WRL::ComPtr<ID3D11DeviceContext> d3dContext_;
    Microsoft::WRL::ComPtr<IDXGIAdapter1> adapter_;
    Microsoft::WRL::ComPtr<IDXGIOutput1> output_;
    Microsoft::WRL::ComPtr<IDXGIOutputDuplication> duplication_;
    Microsoft::WRL::ComPtr<ID3D11Texture2D> copyTexture_;

    HMONITOR monitor_ = nullptr;
    LARGE_INTEGER qpcFrequency_{};
    int width_ = 0;
    int height_ = 0;
    int fps_ = 60;
    bool captureCursor_ = false;
    bool started_ = false;
    RECT desktopRect_{};
    bool warnedReacquireFailed_ = false;
    ULONGLONG lastReacquireAttemptMs_ = 0;
};
