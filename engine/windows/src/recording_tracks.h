#pragma once
#include "mf_encoder.h"
#include <cstdint>
#include <cstring>
#include <string>

class RecordingTrack {
    HANDLE file_ = INVALID_HANDLE_VALUE;
    uint64_t length_ = 0, saved_ = 0;
    AudioInputFormat format_{};

    bool write(const void* data, DWORD bytes) {
        DWORD n = 0;
        return WriteFile(file_, data, bytes, &n, nullptr) && n == bytes;
    }

    bool checkpoint() {
        LARGE_INTEGER offset{};
        if (!SetFilePointerEx(file_, offset, nullptr, FILE_BEGIN)) return false;
        BYTE h[80]{};
        auto word = [&](size_t i, uint16_t n) { std::memcpy(h + i, &n, 2); };
        auto number = [&](size_t i, uint32_t n) { std::memcpy(h + i, &n, 4); };
        auto wide = [&](size_t i, uint64_t n) { std::memcpy(h + i, &n, 8); };
        const bool large = length_ + 72 >= UINT32_MAX;
        std::memcpy(h, large ? "RF64" : "RIFF", 4);
        number(4, large ? UINT32_MAX : static_cast<uint32_t>(length_ + 72));
        std::memcpy(h + 8, large ? "WAVEds64" : "WAVEJUNK", 8);
        number(16, 28);
        if (large) {
            wide(20, length_ + 72);
            wide(28, length_);
            wide(36, length_ / format_.blockAlign);
        }
        std::memcpy(h + 48, "fmt ", 4);
        number(52, 16);
        word(56, 1);
        word(58, static_cast<uint16_t>(format_.channels));
        number(60, format_.sampleRate);
        number(64, format_.avgBytesPerSec);
        word(68, static_cast<uint16_t>(format_.blockAlign));
        word(70, 16);
        std::memcpy(h + 72, "data", 4);
        number(76, large ? UINT32_MAX : static_cast<uint32_t>(length_));
        if (!write(h, sizeof(h))) return false;
        saved_ = length_;
        offset.QuadPart = length_ + sizeof(h);
        return SetFilePointerEx(file_, offset, nullptr, FILE_BEGIN) != FALSE;
    }

public:
    RecordingTrack() = default;
    RecordingTrack(const RecordingTrack&) = delete;
    RecordingTrack& operator=(const RecordingTrack&) = delete;
    ~RecordingTrack() { finish(); }

    bool open(const std::wstring& path, const AudioInputFormat& format) {
        if (format.bitsPerSample != 16 || !format.sampleRate || format.blockAlign != format.channels * 2) return false;
        format_ = format;
        file_ = CreateFileW(path.c_str(), GENERIC_WRITE, FILE_SHARE_READ, nullptr, CREATE_NEW, FILE_ATTRIBUTE_NORMAL, nullptr);
        return file_ != INVALID_HANDLE_VALUE && checkpoint();
    }

    bool append(const BYTE* data, DWORD n) {
        if (file_ == INVALID_HANDLE_VALUE) return true;
        if (n % format_.blockAlign || !write(data, n)) return false;
        length_ += n;
        return length_ - saved_ < format_.avgBytesPerSec || checkpoint();
    }

    bool finish() {
        if (file_ == INVALID_HANDLE_VALUE) return true;
        bool ok = checkpoint();
        CloseHandle(file_);
        file_ = INVALID_HANDLE_VALUE;
        return ok;
    }
};
