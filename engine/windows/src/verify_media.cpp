#include <Windows.h>
#include <mfapi.h>
#include <mfidl.h>
#include <mfreadwrite.h>
#include <wrl/client.h>
#include <iostream>
#include "level_meter.h"

using Microsoft::WRL::ComPtr;

static int decode(const wchar_t* path, bool full) {
    ComPtr<IMFSourceReader> reader;
    if (FAILED(MFCreateSourceReaderFromURL(path, nullptr, &reader))) return 11;
    const DWORD stream = static_cast<DWORD>(MF_SOURCE_READER_FIRST_VIDEO_STREAM);
    ComPtr<IMFMediaType> native, type;
    GUID codec = {};
    UINT32 width = 0, height = 0;
    if (FAILED(reader->GetNativeMediaType(stream, 0, &native)) ||
        FAILED(native->GetGUID(MF_MT_SUBTYPE, &codec)) || codec != MFVideoFormat_H264 ||
        FAILED(MFGetAttributeSize(native.Get(), MF_MT_FRAME_SIZE, &width, &height)) ||
        width < 2 || height < 2) return 12;
    if (FAILED(reader->SetStreamSelection(static_cast<DWORD>(MF_SOURCE_READER_ALL_STREAMS), FALSE)) ||
        FAILED(reader->SetStreamSelection(stream, TRUE)) ||
        FAILED(MFCreateMediaType(&type)) ||
        FAILED(type->SetGUID(MF_MT_MAJOR_TYPE, MFMediaType_Video)) ||
        FAILED(type->SetGUID(MF_MT_SUBTYPE, MFVideoFormat_NV12)) ||
        FAILED(reader->SetCurrentMediaType(stream, nullptr, type.Get()))) return 13;

    int count = 0;
    LONGLONG first = 0, last = 0;
    while (full || count < 3) {
        ComPtr<IMFSample> sample;
        DWORD flags = 0;
        LONGLONG time = 0;
        if (FAILED(reader->ReadSample(stream, 0, nullptr, &flags, &time, &sample)) ||
            (flags & MF_SOURCE_READERF_ERROR)) return 14;
        if (sample) {
            DWORD length = 0;
            if (FAILED(sample->GetTotalLength(&length)) || length == 0) return 15;
            if (!count) first = time;
            last = time;
            ++count;
        }
        if (flags & MF_SOURCE_READERF_ENDOFSTREAM) break;
    }
    std::cout << "H264 " << width << "x" << height << " decoded=" << count
              << " span_ms=" << (last - first) / 10000 << std::endl;
    return count > 0 && (!full || (count >= 10 && last - first >= 5000000)) ? 0 : 16;
}

static int inspectAudio(const wchar_t* path, LevelMeter& meter, UINT32& rate, UINT32& channels, LONGLONG& start, LONGLONG& stop) {
    ComPtr<IMFSourceReader> reader;
    ComPtr<IMFMediaType> format, native;
    const DWORD stream = static_cast<DWORD>(MF_SOURCE_READER_FIRST_AUDIO_STREAM);
    if (FAILED(MFCreateSourceReaderFromURL(path, nullptr, &reader))) return -2;
    if (FAILED(reader->GetNativeMediaType(stream, 0, &native))) return -1;
    if (FAILED(reader->SetStreamSelection(static_cast<DWORD>(MF_SOURCE_READER_ALL_STREAMS), FALSE)) ||
        FAILED(reader->SetStreamSelection(stream, TRUE)) ||
        FAILED(MFCreateMediaType(&format)) ||
        FAILED(format->SetGUID(MF_MT_MAJOR_TYPE, MFMediaType_Audio)) ||
        FAILED(format->SetGUID(MF_MT_SUBTYPE, MFAudioFormat_PCM)) ||
        FAILED(format->SetUINT32(MF_MT_AUDIO_BITS_PER_SAMPLE, 16)) ||
        FAILED(reader->SetCurrentMediaType(stream, nullptr, format.Get()))) return -2;
    ComPtr<IMFMediaType> actual;
    UINT32 bits = 0;
    if (FAILED(reader->GetCurrentMediaType(stream, &actual)) ||
        FAILED(actual->GetUINT32(MF_MT_AUDIO_BITS_PER_SAMPLE, &bits)) || bits != 16 ||
        FAILED(actual->GetUINT32(MF_MT_AUDIO_SAMPLES_PER_SECOND, &rate)) || !rate ||
        FAILED(actual->GetUINT32(MF_MT_AUDIO_NUM_CHANNELS, &channels)) || !channels) return -2;

    bool samples = false;
    for (;;) {
        ComPtr<IMFSample> sample;
        DWORD flags = 0;
        LONGLONG t = 0;
        if (FAILED(reader->ReadSample(stream, 0, nullptr, &flags, &t, &sample)) ||
            (flags & (MF_SOURCE_READERF_ERROR | MF_SOURCE_READERF_CURRENTMEDIATYPECHANGED))) return -2;
        if (sample) {
            ComPtr<IMFMediaBuffer> buffer;
            BYTE* data = nullptr;
            DWORD length = 0;
            if (FAILED(sample->ConvertToContiguousBuffer(&buffer)) ||
                FAILED(buffer->Lock(&data, nullptr, &length))) return -2;
            if (!samples) start = t;
            stop = t + 10000000LL * length / (channels * 2LL * rate);
            meter.measure(data, length);
            samples = samples || length >= channels * 2;
            buffer->Unlock();
        }
        if (flags & MF_SOURCE_READERF_ENDOFSTREAM) break;
    }
    return samples ? meter.peak : -2;
}

int verifyMedia(const wchar_t* path, bool full) {
    if (FAILED(MFStartup(MF_VERSION))) return 10;
    const int result = decode(path, full);
    if (full && result == 0) {
        LevelMeter meter;
        UINT32 rate = 0, channels = 0;
        LONGLONG start = 0, stop = 0;
        int peak = inspectAudio(path, meter, rate, channels, start, stop);
        std::cout << "audio_peak=" << peak << " active_ms=" << meter.activeMs(rate, channels) << std::endl;
        if (peak >= 0) std::cout << "audio_start_ms=" << start/10000 << " audio_end_ms=" << stop/10000 << std::endl;
    }
    MFShutdown();
    return result;
}
