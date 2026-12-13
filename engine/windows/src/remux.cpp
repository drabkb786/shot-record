#include <Windows.h>
#include <mfapi.h>
#include <mfidl.h>
#include <mfreadwrite.h>
#include <mferror.h>
#include <wrl/client.h>
#include <iostream>
#include <map>
#include <set>

using Microsoft::WRL::ComPtr;

static HRESULT repackage(const wchar_t* input, const wchar_t* output) {
    ComPtr<IMFSourceReader> reader;
    ComPtr<IMFSinkWriter> writer;
    HRESULT hr = MFCreateSourceReaderFromURL(input, nullptr, &reader);
    if (FAILED(hr)) return hr;
    hr = reader->SetStreamSelection(static_cast<DWORD>(MF_SOURCE_READER_ALL_STREAMS), FALSE);
    if (FAILED(hr)) return hr;
    hr = MFCreateSinkWriterFromURL(output, nullptr, nullptr, &writer);
    if (FAILED(hr)) return hr;
    std::map<DWORD, DWORD> mapping;
    std::set<DWORD> finished;
    bool hasVideo = false;
    for (DWORD i = 0; i < 16; ++i) {
        ComPtr<IMFMediaType> type;
        hr = reader->GetNativeMediaType(i, 0, &type);
        if (hr == MF_E_INVALIDSTREAMNUMBER) break;
        if (FAILED(hr)) return hr;
        GUID major{}, codec{};
        if (FAILED(type->GetGUID(MF_MT_MAJOR_TYPE, &major))) return E_FAIL;
        if (major != MFMediaType_Video && major != MFMediaType_Audio) continue;
        if (FAILED(type->GetGUID(MF_MT_SUBTYPE, &codec))) return E_FAIL;
        if (major == MFMediaType_Video && codec == MFVideoFormat_H264) hasVideo = true;
        else if (major != MFMediaType_Audio || codec != MFAudioFormat_AAC) return MF_E_INVALIDMEDIATYPE;
        DWORD destination = 0;
        hr = writer->AddStream(type.Get(), &destination);
        if (FAILED(hr)) return hr;
        hr = reader->SetStreamSelection(i, TRUE);
        if (FAILED(hr)) return hr;
        mapping.emplace(i, destination);
    }
    if (!hasVideo) return MF_E_INVALIDMEDIATYPE;
    hr = writer->BeginWriting();
    if (FAILED(hr)) return hr;
    while (finished.size() < mapping.size()) {
        DWORD source = 0, flags = 0;
        LONGLONG time = 0;
        ComPtr<IMFSample> sample;
        hr = reader->ReadSample(static_cast<DWORD>(MF_SOURCE_READER_ANY_STREAM), 0, &source, &flags, &time, &sample);
        if (FAILED(hr)) return hr;
        auto it = mapping.find(source);
        if ((flags & MF_SOURCE_READERF_ERROR) || it == mapping.end()) return E_FAIL;
        if (sample) {
            hr = writer->WriteSample(it->second, sample.Get());
            if (FAILED(hr)) return hr;
        }
        if (flags & MF_SOURCE_READERF_ENDOFSTREAM) {
            finished.insert(source);
            hr = reader->SetStreamSelection(source, FALSE);
            if (FAILED(hr) && finished.size() < mapping.size()) return hr;
        }
    }
    return writer->Finalize();
}

int remuxRecording(const wchar_t* input, const wchar_t* output) {
    if (FAILED(MFStartup(MF_VERSION))) return 40;
    const auto result = repackage(input, output);
    MFShutdown();
    if (FAILED(result)) {
        std::cerr << "Cannot rebuild the MP4 index (0x" << std::hex << result << ")" << std::endl;
        return 41;
    }
    return 0;
}
