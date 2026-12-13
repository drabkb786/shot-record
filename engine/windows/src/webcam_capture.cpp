#include "webcam_capture.h"

#include "realtime_scheduling.h"
#include "webcam_format.h"

#include <mfapi.h>
#include <mferror.h>
#include <propvarutil.h>

#include <algorithm>
#include <chrono>
#include <cwctype>
#include <iostream>

namespace {

bool succeeded(HRESULT hr, const char* label) {
    if (SUCCEEDED(hr)) {
        return true;
    }

    std::cerr << "ERROR: " << label << " failed (hr=0x" << std::hex << hr << std::dec << ")"
              << std::endl;
    return false;
}

std::wstring readAllocatedString(IMFActivate* activate, REFGUID key) {
    WCHAR* value = nullptr;
    UINT32 length = 0;
    if (FAILED(activate->GetAllocatedString(key, &value, &length)) || !value) {
        return {};
    }

    std::wstring result(value, value + length);
    CoTaskMemFree(value);
    return result;
}

bool containsAsWords(const std::wstring& haystack, const std::wstring& needle) {
    if (haystack.empty() || needle.empty()) {
        return false;
    }
    size_t pos = haystack.find(needle);
    while (pos != std::wstring::npos) {
        const bool startsOnBoundary = pos == 0 || haystack[pos - 1] == L' ';
        const size_t after = pos + needle.size();
        const bool endsOnBoundary = after == haystack.size() || haystack[after] == L' ';
        if (startsOnBoundary && endsOnBoundary) {
            return true;
        }
        pos = haystack.find(needle, pos + 1);
    }
    return false;
}

bool containsInsensitive(const std::wstring& haystack, const std::wstring& needle) {
    return containsAsWords(haystack, needle) || containsAsWords(needle, haystack);
}

std::wstring normalizeDeviceName(const std::wstring& value) {
    std::wstring normalized;
    normalized.reserve(value.size());
    bool lastWasSpace = true;
    for (const wchar_t ch : value) {
        if (std::iswalnum(ch)) {
            normalized.push_back(static_cast<wchar_t>(std::towlower(ch)));
            lastWasSpace = false;
            continue;
        }
        if (!lastWasSpace) {
            normalized.push_back(L' ');
            lastWasSpace = true;
        }
    }
    while (!normalized.empty() && normalized.back() == L' ') {
        normalized.pop_back();
    }
    return normalized;
}

int deviceMatchScore(
    const std::wstring& candidateName,
    const std::wstring& candidateLink,
    const std::wstring& requestedName,
    const std::wstring& requestedId) {
    int score = 0;
    const auto normalizedName = normalizeDeviceName(candidateName);
    const auto normalizedLink = normalizeDeviceName(candidateLink);
    const auto normalizedRequestedName = normalizeDeviceName(requestedName);
    const auto normalizedRequestedId = normalizeDeviceName(requestedId);

    if (!normalizedRequestedName.empty()) {
        if (normalizedName == normalizedRequestedName) {
            score = std::max(score, 1000);
        }
        if (containsInsensitive(normalizedName, normalizedRequestedName)) {
            score = std::max(score, 900);
        }
        if (containsInsensitive(normalizedLink, normalizedRequestedName)) {
            score = std::max(score, 800);
        }
    }

    if (!normalizedRequestedId.empty()) {
        if (containsInsensitive(normalizedLink, normalizedRequestedId)) {
            score = std::max(score, 700);
        }
        if (containsInsensitive(normalizedName, normalizedRequestedId)) {
            score = std::max(score, 600);
        }
    }

    return score;
}

}

WebcamCapture::~WebcamCapture() {
    stop();
}

bool WebcamCapture::initialize(
    const std::wstring& deviceId,
    const std::wstring& deviceName,
    const std::wstring& directShowClsid,
    int requestedWidth,
    int requestedHeight,
    int requestedFps,
    bool preferNv12) {
    fps_ = std::clamp(requestedFps > 0 ? requestedFps : 30, 1, 60);
    usingDirectShow_ = false;
    selectedMatchScore_ = 0;
    if (!succeeded(MFStartup(MF_VERSION), "MFStartup(webcam)")) {
        if (directShowCapture_.initialize(deviceId, deviceName, directShowClsid, requestedWidth, requestedHeight, fps_)) {
            usingDirectShow_ = true;
            return true;
        }
        return false;
    }
    mfStarted_ = true;
    if (!selectDevice(deviceId, deviceName)) {
        if (mfStarted_) {
            MFShutdown();
            mfStarted_ = false;
        }
        if (directShowCapture_.initialize(deviceId, deviceName, directShowClsid, requestedWidth, requestedHeight, fps_)) {
            usingDirectShow_ = true;
            return true;
        }
        return false;
    }

    if ((!deviceId.empty() || !deviceName.empty()) && selectedMatchScore_ <= 0) {
        if (mediaSource_) {
            mediaSource_->Shutdown();
        }
        sourceReader_.Reset();
        mediaSource_.Reset();
        if (mfStarted_) {
            MFShutdown();
            mfStarted_ = false;
        }
        if (directShowCapture_.initialize(deviceId, deviceName, directShowClsid, requestedWidth, requestedHeight, fps_)) {
            usingDirectShow_ = true;
            return true;
        }
        std::cerr << "ERROR: Requested webcam device was not found by native Windows webcam providers"
                  << std::endl;
        return false;
    }

    return configureReader(requestedWidth, requestedHeight, fps_, preferNv12);
}

bool WebcamCapture::selectDevice(const std::wstring& deviceId, const std::wstring& deviceName) {
    Microsoft::WRL::ComPtr<IMFAttributes> attributes;
    if (!succeeded(MFCreateAttributes(&attributes, 1), "MFCreateAttributes(webcam enumeration)")) {
        return false;
    }
    if (!succeeded(attributes->SetGUID(
            MF_DEVSOURCE_ATTRIBUTE_SOURCE_TYPE,
            MF_DEVSOURCE_ATTRIBUTE_SOURCE_TYPE_VIDCAP_GUID),
            "SetGUID(webcam source type)")) {
        return false;
    }

    IMFActivate** devices = nullptr;
    UINT32 deviceCount = 0;
    HRESULT hr = MFEnumDeviceSources(attributes.Get(), &devices, &deviceCount);
    if (!succeeded(hr, "MFEnumDeviceSources") || deviceCount == 0) {
        if (devices) {
            CoTaskMemFree(devices);
        }
        std::cerr << "ERROR: No native Windows webcam devices were found" << std::endl;
        return false;
    }

    UINT32 selectedIndex = 0;
    int bestScore = 0;
    for (UINT32 index = 0; index < deviceCount; index += 1) {
        const std::wstring name = readAllocatedString(devices[index], MF_DEVSOURCE_ATTRIBUTE_FRIENDLY_NAME);
        const std::wstring symbolicLink = readAllocatedString(devices[index], MF_DEVSOURCE_ATTRIBUTE_SOURCE_TYPE_VIDCAP_SYMBOLIC_LINK);
        const int score = deviceMatchScore(name, symbolicLink, deviceName, deviceId);
        std::wcerr << L"INFO: Native webcam candidate [" << index << L"] name=\"" << name << L"\" score=" << score << std::endl;
        if (score > bestScore) {
            selectedIndex = index;
            bestScore = score;
        }
    }

    if ((!deviceId.empty() || !deviceName.empty()) && bestScore <= 0) {
        std::cerr << "WARNING: Requested webcam device was not found by Media Foundation; trying DirectShow"
                  << std::endl;
    }

    selectedMatchScore_ = bestScore;
    selectedDeviceName_ = readAllocatedString(devices[selectedIndex], MF_DEVSOURCE_ATTRIBUTE_FRIENDLY_NAME);
    hr = devices[selectedIndex]->ActivateObject(IID_PPV_ARGS(&mediaSource_));

    for (UINT32 index = 0; index < deviceCount; index += 1) {
        devices[index]->Release();
    }
    CoTaskMemFree(devices);

    return succeeded(hr, "ActivateObject(webcam)");
}

namespace {

bool isCompressedVideoSubtype(const GUID& subtype) {
    static const GUID* const kUncompressed[] = {
        &MFVideoFormat_NV12,
        &MFVideoFormat_YUY2,
        &MFVideoFormat_RGB32,
        &MFVideoFormat_RGB24,
        &MFVideoFormat_ARGB32,
        &MFVideoFormat_UYVY,
        &MFVideoFormat_YV12,
        &MFVideoFormat_I420,
        &MFVideoFormat_IYUV,
    };
    for (const GUID* candidate : kUncompressed) {
        if (subtype == *candidate) {
            return false;
        }
    }
    return true;
}

std::vector<WebcamFormat> readNativeFormats(IMFSourceReader* reader) {
    std::vector<WebcamFormat> formats;
    for (DWORD index = 0;; ++index) {
        Microsoft::WRL::ComPtr<IMFMediaType> nativeType;
        const HRESULT hr =
            reader->GetNativeMediaType(static_cast<DWORD>(MF_SOURCE_READER_FIRST_VIDEO_STREAM), index, &nativeType);
        if (hr == MF_E_NO_MORE_TYPES || FAILED(hr)) {
            break;
        }

        UINT32 width = 0;
        UINT32 height = 0;
        if (FAILED(MFGetAttributeSize(nativeType.Get(), MF_MT_FRAME_SIZE, &width, &height))) {
            continue;
        }

        UINT32 numerator = 0;
        UINT32 denominator = 0;
        int fps = 0;
        if (SUCCEEDED(MFGetAttributeRatio(nativeType.Get(), MF_MT_FRAME_RATE, &numerator, &denominator)) &&
            denominator > 0) {
            fps = static_cast<int>((numerator + denominator / 2) / denominator);
        }

        GUID subtype{};
        const bool compressed = SUCCEEDED(nativeType->GetGUID(MF_MT_SUBTYPE, &subtype))
                                    ? isCompressedVideoSubtype(subtype)
                                    : true;

        formats.push_back(
            WebcamFormat{static_cast<int>(width), static_cast<int>(height), fps, compressed});
    }
    return formats;
}

void selectNativeFormat(IMFSourceReader* reader, const WebcamFormat& wanted) {
    for (DWORD index = 0;; ++index) {
        Microsoft::WRL::ComPtr<IMFMediaType> nativeType;
        const HRESULT hr =
            reader->GetNativeMediaType(static_cast<DWORD>(MF_SOURCE_READER_FIRST_VIDEO_STREAM), index, &nativeType);
        if (hr == MF_E_NO_MORE_TYPES || FAILED(hr)) {
            return;
        }

        UINT32 width = 0;
        UINT32 height = 0;
        if (FAILED(MFGetAttributeSize(nativeType.Get(), MF_MT_FRAME_SIZE, &width, &height))) {
            continue;
        }
        if (static_cast<int>(width) != wanted.width || static_cast<int>(height) != wanted.height) {
            continue;
        }

        GUID subtype{};
        if (FAILED(nativeType->GetGUID(MF_MT_SUBTYPE, &subtype)) ||
            isCompressedVideoSubtype(subtype) != wanted.compressed) {
            continue;
        }

        UINT32 numerator = 0;
        UINT32 denominator = 0;
        if (wanted.fps > 0 &&
            SUCCEEDED(MFGetAttributeRatio(nativeType.Get(), MF_MT_FRAME_RATE, &numerator, &denominator)) &&
            denominator > 0) {
            const int fps = static_cast<int>((numerator + denominator / 2) / denominator);
            if (fps != wanted.fps) {
                continue;
            }
        }

        if (SUCCEEDED(reader->SetCurrentMediaType(static_cast<DWORD>(MF_SOURCE_READER_FIRST_VIDEO_STREAM), nullptr, nativeType.Get()))) {
            return;
        }
    }
}

}

bool WebcamCapture::configureReader(
    int requestedWidth,
    int requestedHeight,
    int requestedFps,
    bool preferNv12) {
    Microsoft::WRL::ComPtr<IMFAttributes> attributes;
    if (!succeeded(MFCreateAttributes(&attributes, 3), "MFCreateAttributes(webcam reader)")) {
        return false;
    }
    attributes->SetUINT32(MF_SOURCE_READER_ENABLE_VIDEO_PROCESSING, TRUE);
    attributes->SetUINT32(MF_READWRITE_DISABLE_CONVERTERS, FALSE);

    attributes->SetUINT32(MF_LOW_LATENCY, TRUE);

    if (!succeeded(MFCreateSourceReaderFromMediaSource(mediaSource_.Get(), attributes.Get(), &sourceReader_),
                   "MFCreateSourceReaderFromMediaSource(webcam)")) {
        return false;
    }

    const WebcamFormat chosen = chooseWebcamFormat(
        readNativeFormats(sourceReader_.Get()),
        requestedWidth > 0 ? requestedWidth : 1920,
        requestedHeight > 0 ? requestedHeight : 1080,
        std::max(1, requestedFps));
    std::cerr << "INFO: Native webcam format " << chosen.width << "x" << chosen.height << "@"
              << chosen.fps << (chosen.compressed ? " (compressed)" : " (uncompressed)") << std::endl;
    selectNativeFormat(sourceReader_.Get(), chosen);

    const auto requestOutput = [&](const GUID& subtype) {
        for (const bool sized : {true, false}) {
            Microsoft::WRL::ComPtr<IMFMediaType> outputType;
            if (FAILED(MFCreateMediaType(&outputType))) {
                return false;
            }
            outputType->SetGUID(MF_MT_MAJOR_TYPE, MFMediaType_Video);
            outputType->SetGUID(MF_MT_SUBTYPE, subtype);
            if (sized) {
                MFSetAttributeSize(
                    outputType.Get(),
                    MF_MT_FRAME_SIZE,
                    static_cast<UINT32>(chosen.width),
                    static_cast<UINT32>(chosen.height));

                MFSetAttributeRatio(
                    outputType.Get(),
                    MF_MT_FRAME_RATE,
                    static_cast<UINT32>(chosen.fps > 0 ? chosen.fps : std::max(1, requestedFps)),
                    1);
            }
            if (SUCCEEDED(sourceReader_->SetCurrentMediaType(
                    static_cast<DWORD>(MF_SOURCE_READER_FIRST_VIDEO_STREAM), nullptr, outputType.Get()))) {
                return true;
            }
            if (sized) {
                std::cerr << "WARNING: Webcam rejected "
                          << (subtype == MFVideoFormat_NV12 ? "NV12" : "RGB32") << " at " << chosen.width
                          << "x" << chosen.height << "; trying the device default size" << std::endl;
            }
        }
        return false;
    };

    deliversNv12_ = preferNv12 && requestOutput(MFVideoFormat_NV12);
    if (preferNv12 && !deliversNv12_) {
        std::cerr << "WARNING: Webcam cannot deliver NV12; capturing RGB32 instead" << std::endl;
    }
    if (!deliversNv12_ && !requestOutput(MFVideoFormat_RGB32)) {
        std::cerr << "ERROR: Webcam accepted neither NV12 nor RGB32 output" << std::endl;
        return false;
    }
    sourceReader_->SetStreamSelection(static_cast<DWORD>(MF_SOURCE_READER_ALL_STREAMS), FALSE);
    sourceReader_->SetStreamSelection(static_cast<DWORD>(MF_SOURCE_READER_FIRST_VIDEO_STREAM), TRUE);

    Microsoft::WRL::ComPtr<IMFMediaType> currentType;
    if (!succeeded(sourceReader_->GetCurrentMediaType(static_cast<DWORD>(MF_SOURCE_READER_FIRST_VIDEO_STREAM), &currentType),
                   "GetCurrentMediaType(webcam)")) {
        return false;
    }

    UINT32 width = 0;
    UINT32 height = 0;
    if (FAILED(MFGetAttributeSize(currentType.Get(), MF_MT_FRAME_SIZE, &width, &height)) || width == 0 || height == 0) {
        width = static_cast<UINT32>(requestedWidth > 0 ? requestedWidth : 1280);
        height = static_cast<UINT32>(requestedHeight > 0 ? requestedHeight : 720);
    }
    width_ = static_cast<int>(width);
    height_ = static_cast<int>(height);
    return true;
}

bool WebcamCapture::start() {
    if (usingDirectShow_) {
        return directShowCapture_.start();
    }
    if (!sourceReader_ || thread_.joinable()) {
        return false;
    }

    stopRequested_ = false;
    thread_ = std::thread(&WebcamCapture::captureLoop, this);
    return true;
}

void WebcamCapture::stop() {
    directShowCapture_.stop();
    stopRequested_ = true;
    if (thread_.joinable()) {
        thread_.join();
    }
    if (mediaSource_) {
        mediaSource_->Shutdown();
    }
    sourceReader_.Reset();
    mediaSource_.Reset();
    if (mfStarted_) {
        MFShutdown();
        mfStarted_ = false;
    }
}

void WebcamCapture::captureLoop() {
    const MmcssThread mmcss(L"Capture");
    CoInitializeEx(nullptr, COINIT_MULTITHREADED);
    const auto loopStartedAt = std::chrono::steady_clock::now();

    while (!stopRequested_) {
        DWORD streamIndex = 0;
        DWORD flags = 0;
        LONGLONG timestamp = 0;
        Microsoft::WRL::ComPtr<IMFSample> sample;
        const auto readStartedAt = std::chrono::steady_clock::now();
        HRESULT hr = sourceReader_->ReadSample(
            static_cast<DWORD>(MF_SOURCE_READER_FIRST_VIDEO_STREAM),
            0,
            &streamIndex,
            &flags,
            &timestamp,
            &sample);
        readSampleUs_ += static_cast<uint64_t>(
            std::chrono::duration_cast<std::chrono::microseconds>(
                std::chrono::steady_clock::now() - readStartedAt)
                .count());
        (void)streamIndex;
        (void)timestamp;

        if (FAILED(hr)) {

            readFailures_ += 1;
            lastReadFailure_ = hr;
            std::this_thread::sleep_for(std::chrono::milliseconds(20));
            continue;
        }
        if ((flags & MF_SOURCE_READERF_ENDOFSTREAM) != 0) {
            sawEndOfStream_ = true;
            break;
        }
        if (!sample) {

            emptySamples_ += 1;
            continue;
        }

        Microsoft::WRL::ComPtr<IMFMediaBuffer> buffer;
        if (FAILED(sample->ConvertToContiguousBuffer(&buffer)) || !buffer) {
            bufferFailures_ += 1;
            continue;
        }

        BYTE* data = nullptr;
        DWORD maxLength = 0;
        DWORD currentLength = 0;
        if (FAILED(buffer->Lock(&data, &maxLength, &currentLength)) || !data) {
            bufferFailures_ += 1;
            continue;
        }

        const int pixels = std::max(0, width_) * std::max(0, height_);
        const DWORD expectedLength =
            static_cast<DWORD>(deliversNv12_ ? pixels * 3 / 2 : pixels * 4);
        if (currentLength >= expectedLength && expectedLength > 0) {
            if (framesDelivered_ == 0) {
                const auto waitedMs = std::chrono::duration_cast<std::chrono::milliseconds>(
                                          std::chrono::steady_clock::now() - loopStartedAt)
                                          .count();
                std::cerr << "INFO: First webcam frame after " << waitedMs << "ms" << std::endl;
            }
            framesDelivered_ += 1;
            const auto storeStartedAt = std::chrono::steady_clock::now();
            {
                std::scoped_lock lock(frameMutex_);
                latestFrame_.assign(data, data + expectedLength);
                latestFrameSequence_ += 1;
            }
            storeUs_ += static_cast<uint64_t>(
                std::chrono::duration_cast<std::chrono::microseconds>(
                    std::chrono::steady_clock::now() - storeStartedAt)
                    .count());
        } else if (shortBuffers_++, !reportedShortBuffer_) {

            reportedShortBuffer_ = true;
            std::cerr << "WARNING: Webcam frame is " << currentLength << " bytes, expected "
                      << expectedLength << " for " << width_ << "x" << height_ << " "
                      << (deliversNv12_ ? "NV12" : "RGB32") << "; dropping frames" << std::endl;
        }

        buffer->Unlock();
    }

    std::cerr << "INFO: Webcam capture loop ended: delivered=" << framesDelivered_
              << " emptySamples=" << emptySamples_ << " shortBuffers=" << shortBuffers_
              << " bufferFailures=" << bufferFailures_ << " readFailures=" << readFailures_
              << " lastReadHr=0x" << std::hex << lastReadFailure_ << std::dec
              << " endOfStream=" << (sawEndOfStream_ ? "yes" : "no")
              << " readSampleMs=" << (readSampleUs_ / 1000) << " storeMs=" << (storeUs_ / 1000)
              << std::endl;

    CoUninitialize();
}

bool WebcamCapture::copyLatestFrame(WebcamFrameSnapshot& destination, uint64_t lastSeenSequence) {
    if (usingDirectShow_) {
        return directShowCapture_.copyLatestFrame(destination, lastSeenSequence);
    }
    std::scoped_lock lock(frameMutex_);
    return snapshotWebcamFrame(
        latestFrame_, width_, height_, latestFrameSequence_, lastSeenSequence, destination);
}

bool WebcamCapture::deliversNv12() const {
    return !usingDirectShow_ && deliversNv12_;
}

int WebcamCapture::width() const {
    if (usingDirectShow_) {
        return directShowCapture_.width();
    }
    return width_;
}

int WebcamCapture::height() const {
    if (usingDirectShow_) {
        return directShowCapture_.height();
    }
    return height_;
}

int WebcamCapture::fps() const {
    if (usingDirectShow_) {
        return directShowCapture_.fps();
    }
    return fps_;
}

const std::wstring& WebcamCapture::selectedDeviceName() const {
    if (usingDirectShow_) {
        return directShowCapture_.selectedDeviceName();
    }
    return selectedDeviceName_;
}
