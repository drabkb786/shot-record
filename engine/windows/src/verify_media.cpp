#include <Windows.h>
#include <mfapi.h>
#include <mfidl.h>
#include <mfreadwrite.h>
#include <wrl/client.h>
#include <iostream>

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

int verifyMedia(const wchar_t* path, bool full) {
    if (FAILED(MFStartup(MF_VERSION))) return 10;
    const int result = decode(path, full);
    MFShutdown();
    return result;
}
