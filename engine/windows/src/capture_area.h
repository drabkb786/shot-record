#pragma once
#include "capture_session.h"
#include "webcam_preview_bitmap.h"
#include <wincrypt.h>
#include <chrono>
#include <thread>
#include <iostream>

struct CaptureArea {
    bool enabled;
    int left;
    int top;
    int width;
    int height;

    bool fits(int w, int h) const {
        return !enabled || (left >= 0 && top >= 0 && width >= 16 && height >= 16 &&
            width % 2 == 0 && height % 2 == 0 && width <= w && height <= h &&
            left <= w - width && top <= h - height);
    }

    bool copy(CaptureSession& session, ID3D11Texture2D* source,
              Microsoft::WRL::ComPtr<ID3D11Texture2D>& target, bool preview) const {
        D3D11_TEXTURE2D_DESC desc{};
        source->GetDesc(&desc);
        if (enabled && (desc.Width != static_cast<UINT>(session.captureWidth()) ||
                        desc.Height != static_cast<UINT>(session.captureHeight()) ||
                        !fits(desc.Width, desc.Height))) return false;
        if (enabled) {
            desc.Width = width;
            desc.Height = height;
        }
        desc.BindFlags = 0;
        desc.CPUAccessFlags = preview ? D3D11_CPU_ACCESS_READ : 0;
        desc.MiscFlags = 0;
        desc.Usage = preview ? D3D11_USAGE_STAGING : D3D11_USAGE_DEFAULT;
        if (!target) {
            if (FAILED(session.device()->CreateTexture2D(&desc, nullptr, &target))) return false;
        } else {
            D3D11_TEXTURE2D_DESC actual{};
            target->GetDesc(&actual);
            if (desc.Width != actual.Width || desc.Height != actual.Height || desc.Format != actual.Format) return false;
        }
        if (enabled) {
            D3D11_BOX rect{UINT(left), UINT(top), 0, UINT(left + width), UINT(top + height), 1};
            session.context()->CopySubresourceRegion(target.Get(), 0, 0, 0, 0, source, 0, &rect);
        } else {
            session.context()->CopyResource(target.Get(), source);
        }
        return true;
    }

    int preview(CaptureSession& session) const {
        if (!session.start()) return 31;
        Microsoft::WRL::ComPtr<ID3D11Texture2D> staging;
        const HANDLE input = GetStdHandle(STD_INPUT_HANDLE);
        const auto deadline = std::chrono::steady_clock::now() + std::chrono::seconds(10);
        for (;;) {
            DWORD bytes = 0;
            if (GetFileType(input) == FILE_TYPE_PIPE && !PeekNamedPipe(input, nullptr, 0, nullptr, &bytes, nullptr)) return 0;
            ID3D11Texture2D* frame = nullptr;
            int64_t timestamp = 0;
            if (!session.tryGetNextFrame(&frame, &timestamp)) {
                if (session.sourceEnded()) return 38;
                if (!staging && std::chrono::steady_clock::now() > deadline) return 32;
                std::this_thread::sleep_for(std::chrono::milliseconds(35));
                continue;
            }
            const bool copied = copy(session, frame, staging, true);
            session.releaseFrame();
            if (!copied) return 33;
            D3D11_TEXTURE2D_DESC desc{};
            staging->GetDesc(&desc);
            if (desc.Format != DXGI_FORMAT_B8G8R8A8_UNORM) return 34;
            D3D11_MAPPED_SUBRESOURCE view{};
            if (FAILED(session.context()->Map(staging.Get(), 0, D3D11_MAP_READ, 0, &view))) return 35;
            const size_t stride = size_t(desc.Width) * 4;
            std::vector<BYTE> pixels(stride * desc.Height);
            for (UINT y = 0; y < desc.Height; ++y)
                std::memcpy(pixels.data() + y * stride, static_cast<const BYTE*>(view.pData) + y * view.RowPitch, stride);
            session.context()->Unmap(staging.Get(), 0);
            const auto bmp = webcamPreviewBitmap(pixels, desc.Width, desc.Height, false, 480);
            constexpr DWORD flags = CRYPT_STRING_BASE64 | CRYPT_STRING_NOCRLF;
            DWORD size = 0;
            if (bmp.empty() || !CryptBinaryToStringA(bmp.data(), DWORD(bmp.size()), flags, nullptr, &size)) return 36;
            std::string data(size, '\0');
            if (!CryptBinaryToStringA(bmp.data(), DWORD(bmp.size()), flags, data.data(), &size)) return 37;
            std::cout << "preview " << data.c_str() << std::endl;
            if (!std::cout) return 0;
            std::this_thread::sleep_for(std::chrono::milliseconds(190));
        }
    }
};
