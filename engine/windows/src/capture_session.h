#pragma once

#include "dxgi_duplication_session.h"
#include "wgc_session.h"

#include <cctype>
#include <cstdlib>
#include <cstring>
#include <iostream>
#include <string>
#include <utility>

class CaptureSession {
public:
    using FrameCallback = WgcSession::FrameCallback;

    static std::string requestedBackend() {
        char raw[16]{};
        const DWORD length = GetEnvironmentVariableA("OPENSCREEN_CAPTURE_BACKEND", raw, sizeof(raw));
        if (!length || length >= sizeof(raw)) return {};
        std::string value(raw, length);
        for (char& c : value) {
            c = static_cast<char>(std::tolower(static_cast<unsigned char>(c)));
        }
        return value;
    }

    bool initialize(HMONITOR monitor, int fps, bool captureCursor) {
        const std::string requested = requestedBackend();
        if (requested == "dxgi") {
            return startDxgi(monitor, fps, captureCursor, "requested");
        }
        if (wgc_.initialize(monitor, fps, captureCursor)) {
            return adoptWgc();
        }
        wgcUnavailable_ = true;
        if (requested == "wgc") {
            return false;
        }
        wgc_.stop();
        return startDxgi(monitor, fps, captureCursor, "wgc-unavailable");
    }

    bool initialize(HWND window, int fps, bool captureCursor, bool includeSecondaryWindows = false) {

        if (wgc_.initialize(window, fps, captureCursor, includeSecondaryWindows)) {
            return adoptWgc();
        }
        wgcUnavailable_ = true;
        return false;
    }

    bool start() {
        switch (backend_) {
            case Backend::Wgc:
                return wgc_.start();
            case Backend::Dxgi:
                return dxgi_.start();
            default:
                return false;
        }
    }

    bool tryGetNextFrame(ID3D11Texture2D** outTexture, int64_t* outTimestampHns) {
        switch (backend_) {
            case Backend::Wgc:
                return wgc_.tryGetNextFrame(outTexture, outTimestampHns);
            case Backend::Dxgi:
                return dxgi_.tryGetNextFrame(outTexture, outTimestampHns);
            default:
                return false;
        }
    }

    void releaseFrame() {
        if (backend_ == Backend::Wgc) {
            wgc_.releaseFrame();
        }
    }

    void setFrameCallback(FrameCallback callback) {
        if (backend_ == Backend::Wgc) {
            wgc_.setFrameCallback(std::move(callback));
        }
    }

    bool quiesceLegacyCallback(int drainTimeoutMs = 5000) {
        if (backend_ == Backend::Wgc) {
            return wgc_.quiesceLegacyCallback(drainTimeoutMs);
        }
        return true;
    }

    void stop() {
        wgc_.stop();
        dxgi_.stop();
        backend_ = Backend::None;
    }

    int captureWidth() const {
        return backend_ == Backend::Dxgi ? dxgi_.captureWidth() : wgc_.captureWidth();
    }

    int captureHeight() const {
        return backend_ == Backend::Dxgi ? dxgi_.captureHeight() : wgc_.captureHeight();
    }

    ID3D11Device* device() const {
        return backend_ == Backend::Dxgi ? dxgi_.device() : wgc_.device();
    }

    ID3D11DeviceContext* context() const {
        return backend_ == Backend::Dxgi ? dxgi_.context() : wgc_.context();
    }

    bool sourceEnded() const { return backend_ == Backend::Wgc && wgc_.sourceEnded(); }

    bool usingDxgi() const { return backend_ == Backend::Dxgi; }
    bool wgcUnavailable() const { return wgcUnavailable_; }

    const char* backendName() const {
        switch (backend_) {
            case Backend::Wgc:
                return "wgc";
            case Backend::Dxgi:
                return "dxgi-duplication";
            default:
                return "none";
        }
    }

private:
    enum class Backend { None, Wgc, Dxgi };

    bool adoptWgc() {
        backend_ = Backend::Wgc;
        std::cout << "{\"event\":\"capture-backend\",\"backend\":\"wgc\"}" << std::endl;
        return true;
    }

    bool startDxgi(HMONITOR monitor, int fps, bool captureCursor, const char* reason) {
        if (!dxgi_.initialize(monitor, fps, captureCursor)) {
            return false;
        }
        backend_ = Backend::Dxgi;

        std::cout << "{\"event\":\"capture-backend\",\"backend\":\"dxgi-duplication\",\"reason\":\""
                  << reason << "\"}" << std::endl;
        return true;
    }

    Backend backend_ = Backend::None;
    WgcSession wgc_;
    DxgiDuplicationSession dxgi_;
    bool wgcUnavailable_ = false;
};
