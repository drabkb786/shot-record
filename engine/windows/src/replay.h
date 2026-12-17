#pragma once
#include "mf_encoder.h"
#include <algorithm>
#include <atomic>
#include <deque>
#include <iostream>
#include <memory>
#include <thread>

class Replay {
    using Bytes = std::vector<BYTE>;
    struct Block {
        int64_t t;
        std::shared_ptr<Bytes> bytes;
    };
    using History = std::deque<Block>;
    std::mutex gate;
    History frames, sound;
    int w, h, srcW, srcH;
    const int64_t span;
    static constexpr int rate = 12;
    static constexpr int64_t unit = 10'000'000;
    int64_t next = 0;
    AudioInputFormat format;
    std::wstring prefix;
    std::thread worker;
    std::atomic<bool> writing{false};
    unsigned index = 0;

    void add(History& q, Block b, size_t limit) {
        while (!q.empty() && (q.size() >= limit || b.t - q.front().t >= span)) q.pop_front();
        q.push_back(std::move(b));
    }

    bool encode(const History& video, const History& audio, const std::wstring& path) {
        MFEncoder writer;
        MFEncoderOptions options;
        options.preferSoftwareEncoder = true;
        if (!writer.initialize(path, w, h, rate, 1800000, nullptr, nullptr,
                               audio.empty() ? nullptr : &format, options)) return false;
        const auto origin = video.front().t;
        auto it = audio.begin();
        while (it != audio.end() && it->t < origin) ++it;
        for (auto& frame : video) {
            Microsoft::WRL::ComPtr<IMFSample> sample;
            if (!writer.captureNv12Sample({frame.bytes->data(), w, h}, frame.t - origin, sample) ||
                !writer.submitVideoSample(sample.Get())) return false;
            while (it != audio.end() && it->t < frame.t + unit / rate) {
                auto n = static_cast<DWORD>(it->bytes->size());
                if (!writer.writeAudio(it->bytes->data(), n, it->t - origin,
                                       n * unit / format.avgBytesPerSec)) return false;
                ++it;
            }
        }
        return writer.finalize();
    }

public:
    Replay(int seconds, int width, int height, AudioInputFormat audio, std::wstring base)
        : srcW(width), srcH(height), span(std::clamp(seconds, 0, 30) * unit), format(audio), prefix(std::move(base)) {
        const double scale = std::min({1., 640. / std::max(width, height), 360. / std::min(width, height)});
        w = std::max(2, static_cast<int>(width * scale) & ~1);
        h = std::max(2, static_cast<int>(height * scale) & ~1);
    }

    void audio(const BYTE* data, DWORD n, int64_t t) {
        if (!span) return;
        auto chunk = std::make_shared<Bytes>(data, data + n);
        std::scoped_lock lock(gate);
        add(sound, {t, std::move(chunk)}, 3001);
    }

    void video(IMFSample* sample, int64_t t) {
        if (!span || t < next) return;
        next = ((t * rate / unit + 1) * unit + rate - 1) / rate;
        auto chunk = std::make_shared<Bytes>(w * h * 3 / 2);
        Microsoft::WRL::ComPtr<IMFMediaBuffer> buffer;
        BYTE* src = nullptr;
        DWORD n = 0;
        if (FAILED(sample->GetBufferByIndex(0, &buffer)) || FAILED(buffer->Lock(&src, nullptr, &n))) return;
        if (n < static_cast<DWORD>(srcW * srcH * 3 / 2)) { buffer->Unlock(); return; }
        auto dst = chunk->data();
        for (int y = 0; y < h; ++y) {
            auto row = src + (y * srcH / h) * srcW;
            for (int x = 0; x < w; ++x) *dst++ = row[x * srcW / w];
        }
        for (int y = 0; y < h / 2; ++y) {
            auto row = src + srcW * srcH + (y * srcH / h) * srcW;
            for (int x = 0; x < w; x += 2) {
                int k = (x * srcW / w) & ~1;
                *dst++ = row[k];
                *dst++ = row[k + 1];
            }
        }
        buffer->Unlock();
        std::scoped_lock lock(gate);
        add(frames, {t, std::move(chunk)}, static_cast<size_t>(span / unit * rate));
    }

    void save() {
        if (!span) return;
        if (writing.exchange(true)) {
            std::cout << "{\"event\":\"replay-busy\"}\n" << std::flush;
            return;
        }
        if (worker.joinable()) worker.join();
        History video, audio;
        {
            std::scoped_lock lock(gate);
            video = frames;
            audio = sound;
        }
        const std::wstring name = prefix + L" Replay " + std::to_wstring(++index);
        worker = std::thread([this, name, video = std::move(video), audio = std::move(audio)] {
            const HRESULT com = CoInitializeEx(nullptr, COINIT_MULTITHREADED);
            bool ok = false;
            try {
                const auto tmp = name + L".partial.mp4";
                ok = video.size() >= 3 && GetFileAttributesW(tmp.c_str()) == INVALID_FILE_ATTRIBUTES &&
                    encode(video, audio, tmp) && MoveFileW(tmp.c_str(), (name + L".mp4").c_str());
            } catch (...) {}
            if (SUCCEEDED(com)) CoUninitialize();
            writing = false;
            std::cout << (ok ? "{\"event\":\"replay-saved\"}\n" : "{\"event\":\"replay-failed\"}\n") << std::flush;
        });
    }

    void finish() { if (worker.joinable()) worker.join(); }
    ~Replay() { finish(); }
};
