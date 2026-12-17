#include "mf_encoder.h"
#include "presenter.h"

#include "audio_sample_utils.h"

#include <codecapi.h>
#include <d3d10.h>
#include <dxgi1_2.h>
#include <icodecapi.h>
#include <mfapi.h>
#include <mferror.h>
#include <propvarutil.h>

#if defined(_M_X64) || defined(_M_IX86)
#define OPENSCREEN_NV12_SSE2 1
#include <emmintrin.h>
#endif

#include <algorithm>
#include <chrono>
#include <cmath>
#include <cstring>
#include <future>
#include <iostream>
#include <memory>
#include <thread>

namespace {

bool succeeded(HRESULT hr, const char* label) {
    if (SUCCEEDED(hr)) {
        return true;
    }

    std::cerr << "ERROR: " << label << " failed (hr=0x" << std::hex << hr << std::dec << ")"
              << std::endl;
    return false;
}

UINT32 countRegisteredMfts(
    const GUID& category,
    const GUID& mediaType,
    const GUID& outputSubtype) {
    MFT_REGISTER_TYPE_INFO inputType{};
    inputType.guidMajorType = mediaType;
    inputType.guidSubtype = GUID_NULL;

    MFT_REGISTER_TYPE_INFO outputType{};
    outputType.guidMajorType = mediaType;
    outputType.guidSubtype = outputSubtype;

    IMFActivate** activates = nullptr;
    UINT32 count = 0;
    HRESULT hr = MFTEnumEx(
        category,
        MFT_ENUM_FLAG_ALL,
        &inputType,
        &outputType,
        &activates,
        &count);
    if (FAILED(hr)) {

        std::cerr << "ERROR: MFTEnumEx failed (hr=0x" << std::hex << hr
                  << std::dec << ")" << std::endl;
        return 0;
    }
    if (activates != nullptr) {
        for (UINT32 i = 0; i < count; i += 1) {
            if (activates[i] != nullptr) {
                activates[i]->Release();
            }
        }
        CoTaskMemFree(activates);
    }
    return count;
}

UINT32 countRegisteredH264VideoEncoders() {
    return countRegisteredMfts(
        MFT_CATEGORY_VIDEO_ENCODER, MFMediaType_Video, MFVideoFormat_H264);
}

UINT32 countRegisteredAacAudioEncoders() {
    return countRegisteredMfts(
        MFT_CATEGORY_AUDIO_ENCODER, MFMediaType_Audio, MFAudioFormat_AAC);
}

void logMissingH264EncoderError() {
    std::cerr
        << "ERROR: No H.264 video encoder MFT is registered on this system."
        << std::endl;
    std::cerr
        << "  Windows could not find any Media Foundation Transform that "
        << "outputs MFVideoFormat_H264." << std::endl;
    std::cerr
        << "  MP4 recording requires an H.264 encoder. Without one, "
        << "MFCreateSinkWriterFromURL fails (hr=0x80070003)."
        << std::endl;
    std::cerr
        << "  Try the following fixes in order:" << std::endl;
    std::cerr
        << "    1. Install the Media Feature Pack via Optional Features "
        << "(Settings > Apps > Optional features > Add > Media Feature Pack), "
        << "or run: Dism /online /add-capability /capabilityname:Media.MediaFeaturePack~~~~0.0.1.0"
        << std::endl;
    std::cerr
        << "    2. Update your GPU drivers so the hardware H.264 encoder MFT "
        << "(AMD AMF, NVIDIA NVENC, Intel Quick Sync) re-registers itself."
        << std::endl;
    std::cerr
        << "    3. Inspect the registered transforms under"
        << " HKLM:\\SOFTWARE\\Microsoft\\Windows Media Foundation\\Transforms"
        << " and HKLM:\\SOFTWARE\\Classes\\MediaFoundation\\Transforms."
        << std::endl;
    std::cerr
        << "    4. Reboot after driver or Media Feature Pack changes; "
        << "MFT registration is cached at boot."
        << std::endl;
}

enum class SinkWriterCreateStage {
    SoftwareEncoderRegistration,
    CreateAttributes,
    DisableHardwareTransforms,
    EnableHardwareTransforms,
    CreateFile,
    CreateFragmentedMediaSink,
    CreateSinkWriter,
};

constexpr UINT64 kFragmentDurationHns = 10'000'000ULL;

constexpr auto kHardwareFinalizeStallMs = std::chrono::milliseconds(5000);

HRESULT ensureSoftwareH264EncoderRegisteredForProcess() {
    static std::mutex registrationMutex;
    static bool attempted = false;
    static HRESULT result = E_FAIL;

    std::scoped_lock lock(registrationMutex);
    if (attempted) {
        return result;
    }
    attempted = true;

    MFT_REGISTER_TYPE_INFO inputType{};
    inputType.guidMajorType = MFMediaType_Video;
    inputType.guidSubtype = GUID_NULL;

    MFT_REGISTER_TYPE_INFO outputType{};
    outputType.guidMajorType = MFMediaType_Video;
    outputType.guidSubtype = MFVideoFormat_H264;

    result = MFTRegisterLocalByCLSID(
        CLSID_MSH264EncoderMFT,
        MFT_CATEGORY_VIDEO_ENCODER,
        L"Microsoft H.264 Encoder MFT (software)",
        MFT_ENUM_FLAG_SYNCMFT | MFT_ENUM_FLAG_ASYNCMFT,
        1,
        &inputType,
        1,
        &outputType);
    if (FAILED(result)) {
        std::cerr << "ERROR: MFTRegisterLocalByCLSID(CLSID_MSH264EncoderMFT) failed (hr=0x"
                  << std::hex << result << std::dec << ")" << std::endl;
    } else {
        std::cerr
            << "INFO: Registered the Microsoft software H.264 MFT locally for this helper process."
            << std::endl;
    }
    return result;
}

HRESULT createSinkWriter(
    const std::wstring& outputPath,
    bool fragmented,
    IMFMediaType* videoOutputType,
    IMFMediaType* audioOutputType,
    bool forceSoftwareEncoder,
    IMFDXGIDeviceManager* dxgiDeviceManager,
    bool injectDefaultSinkWriterFailureOnce,
    bool& injectedDefaultSinkWriterFailure,
    Microsoft::WRL::ComPtr<IMFByteStream>& byteStream,
    Microsoft::WRL::ComPtr<IMFMediaSink>& mediaSink,
    Microsoft::WRL::ComPtr<IMFSinkWriter>& sinkWriter,
    SinkWriterCreateStage& failedStage) {

    failedStage = SinkWriterCreateStage::CreateSinkWriter;

    Microsoft::WRL::ComPtr<IMFAttributes> attributes;
    if (forceSoftwareEncoder) {

        const HRESULT registerHr = ensureSoftwareH264EncoderRegisteredForProcess();
        if (FAILED(registerHr)) {
            failedStage = SinkWriterCreateStage::SoftwareEncoderRegistration;
            return registerHr;
        }

        HRESULT hr = MFCreateAttributes(&attributes, 1);
        if (FAILED(hr)) {
            std::cerr << "ERROR: MFCreateAttributes(sink writer) failed (hr=0x"
                      << std::hex << hr << std::dec << ")" << std::endl;
            failedStage = SinkWriterCreateStage::CreateAttributes;
            return hr;
        }
        hr = attributes->SetUINT32(MF_READWRITE_ENABLE_HARDWARE_TRANSFORMS, FALSE);
        if (FAILED(hr)) {
            std::cerr << "ERROR: Set MF_READWRITE_ENABLE_HARDWARE_TRANSFORMS failed (hr=0x"
                      << std::hex << hr << std::dec << ")" << std::endl;
            failedStage = SinkWriterCreateStage::DisableHardwareTransforms;
            return hr;
        }
    } else {

        HRESULT hr = MFCreateAttributes(&attributes, dxgiDeviceManager != nullptr ? 3 : 1);
        if (FAILED(hr)) {
            std::cerr << "ERROR: MFCreateAttributes(sink writer) failed (hr=0x"
                      << std::hex << hr << std::dec << ")" << std::endl;
            failedStage = SinkWriterCreateStage::CreateAttributes;
            return hr;
        }
        hr = attributes->SetUINT32(MF_READWRITE_ENABLE_HARDWARE_TRANSFORMS, TRUE);
        if (FAILED(hr)) {
            std::cerr << "ERROR: Set MF_READWRITE_ENABLE_HARDWARE_TRANSFORMS(TRUE) failed (hr=0x"
                      << std::hex << hr << std::dec << ")" << std::endl;
            failedStage = SinkWriterCreateStage::EnableHardwareTransforms;
            return hr;
        }
        if (dxgiDeviceManager != nullptr) {
            hr = attributes->SetUnknown(MF_SINK_WRITER_D3D_MANAGER, dxgiDeviceManager);
            if (FAILED(hr)) {
                std::cerr << "ERROR: Set MF_SINK_WRITER_D3D_MANAGER failed (hr=0x"
                          << std::hex << hr << std::dec << ")" << std::endl;
                failedStage = SinkWriterCreateStage::EnableHardwareTransforms;
                return hr;
            }
        }
    }

    failedStage = SinkWriterCreateStage::CreateSinkWriter;

    if (
        !forceSoftwareEncoder &&
        injectDefaultSinkWriterFailureOnce &&
        !injectedDefaultSinkWriterFailure) {
        injectedDefaultSinkWriterFailure = true;
        std::cerr
            << "TEST-ONLY: Injected default sink-writer creation failure "
            << "(hr=0x80070003); injection consumed exactly once."
            << std::endl;
        return HRESULT_FROM_WIN32(ERROR_PATH_NOT_FOUND);
    }

    if (!fragmented) {
        const HRESULT sinkWriterHr = MFCreateSinkWriterFromURL(
            outputPath.c_str(), nullptr, attributes.Get(), &sinkWriter);
        if (SUCCEEDED(sinkWriterHr) && forceSoftwareEncoder) {
            std::cerr << "INFO: Created the real software H.264 sink writer successfully."
                      << std::endl;
        }
        return sinkWriterHr;
    }

    failedStage = SinkWriterCreateStage::CreateFile;
    HRESULT hr = MFCreateFile(
        MF_ACCESSMODE_WRITE,
        MF_OPENMODE_DELETE_IF_EXIST,
        MF_FILEFLAGS_NONE,
        outputPath.c_str(),
        &byteStream);
    if (FAILED(hr)) {
        std::cerr << "ERROR: MFCreateFile(recording output) failed (hr=0x"
                  << std::hex << hr << std::dec << ")" << std::endl;
        return hr;
    }

    failedStage = SinkWriterCreateStage::CreateFragmentedMediaSink;
    hr = MFCreateFMPEG4MediaSink(byteStream.Get(), videoOutputType, audioOutputType, &mediaSink);
    if (FAILED(hr)) {
        std::cerr << "ERROR: MFCreateFMPEG4MediaSink failed (hr=0x"
                  << std::hex << hr << std::dec << "); the recording falls back to a "
                  << "plain MP4, which is unreadable if the helper is killed." << std::endl;
        return hr;
    }

    Microsoft::WRL::ComPtr<IMFAttributes> sinkAttributes;
    if (
        FAILED(mediaSink.As(&sinkAttributes)) ||
        FAILED(sinkAttributes->SetUINT64(MF_MPEG4SINK_MIN_FRAGMENT_DURATION, kFragmentDurationHns))) {
        std::cerr << "WARNING: Could not set the fragmented MP4 fragment duration; "
                  << "the sink's own interval applies." << std::endl;
    }

    failedStage = SinkWriterCreateStage::CreateSinkWriter;
    const HRESULT sinkWriterHr = MFCreateSinkWriterFromMediaSink(
        mediaSink.Get(), attributes.Get(), &sinkWriter);
    if (SUCCEEDED(sinkWriterHr) && forceSoftwareEncoder) {
        std::cerr << "INFO: Created the real software H.264 sink writer successfully."
                  << std::endl;
    }
    return sinkWriterHr;
}

bool resolveStreamSinkIndex(IMFMediaSink* mediaSink, const GUID& majorType, DWORD& streamIndex) {
    const char* const label = (majorType == MFMediaType_Video) ? "video" : "audio";
    DWORD streamSinkCount = 0;
    if (!succeeded(mediaSink->GetStreamSinkCount(&streamSinkCount), "GetStreamSinkCount")) {
        return false;
    }

    for (DWORD index = 0; index < streamSinkCount; index += 1) {
        Microsoft::WRL::ComPtr<IMFStreamSink> streamSink;
        if (FAILED(mediaSink->GetStreamSinkByIndex(index, &streamSink))) {
            continue;
        }
        Microsoft::WRL::ComPtr<IMFMediaTypeHandler> typeHandler;
        if (FAILED(streamSink->GetMediaTypeHandler(&typeHandler))) {
            continue;
        }
        GUID streamMajorType{};
        if (FAILED(typeHandler->GetMajorType(&streamMajorType)) || streamMajorType != majorType) {
            continue;
        }
        DWORD identifier = 0;
        streamSink->GetIdentifier(&identifier);
        std::cerr << "INFO: Fragmented MP4 sink carries " << label << " on stream index "
                  << index << " (identifier " << identifier << ")." << std::endl;
        streamIndex = index;
        return true;
    }

    std::cerr << "ERROR: The fragmented MP4 sink exposes no " << label << " stream sink ("
              << streamSinkCount << " stream sinks)." << std::endl;
    return false;
}

const char* detectVideoEncoderRuntime(IMFSinkWriter* sinkWriter, DWORD videoStreamIndex) {
    Microsoft::WRL::ComPtr<IMFSinkWriterEx> sinkWriterEx;
    if (FAILED(sinkWriter->QueryInterface(IID_PPV_ARGS(&sinkWriterEx)))) {
        return kVideoEncoderRuntimeUnknown;
    }

    for (DWORD mftIndex = 0;; mftIndex += 1) {
        GUID category{};
        Microsoft::WRL::ComPtr<IMFTransform> transform;
        const HRESULT hr =
            sinkWriterEx->GetTransformForStream(videoStreamIndex, mftIndex, &category, &transform);
        if (hr == MF_E_INVALIDINDEX) {

            return kVideoEncoderRuntimeUnknown;
        }
        if (FAILED(hr)) {
            return kVideoEncoderRuntimeUnknown;
        }
        if (category != MFT_CATEGORY_VIDEO_ENCODER) {

            continue;
        }

        Microsoft::WRL::ComPtr<IMFAttributes> transformAttributes;
        if (FAILED(transform->GetAttributes(&transformAttributes))) {
            return kVideoEncoderRuntimeUnknown;
        }
        UINT32 hardwareUrlLength = 0;
        const HRESULT hardwareUrlHr =
            transformAttributes->GetStringLength(MFT_ENUM_HARDWARE_URL_Attribute, &hardwareUrlLength);
        if (SUCCEEDED(hardwareUrlHr)) {
            return kVideoEncoderRuntimeHardware;
        }
        if (hardwareUrlHr == MF_E_ATTRIBUTENOTFOUND) {
            return kVideoEncoderRuntimeSoftware;
        }
        return kVideoEncoderRuntimeUnknown;
    }
}

void logSinkWriterCreateFailure(
    HRESULT sinkWriterHr,
    const char* createCall,
    const AudioInputFormat* audioFormat) {
    const UINT32 h264EncoderCount = countRegisteredH264VideoEncoders();
    const UINT32 aacEncoderCount = (audioFormat != nullptr)
        ? countRegisteredAacAudioEncoders()
        : 0;
    std::cerr << "ERROR: " << createCall << " failed (hr=0x"
              << std::hex << sinkWriterHr << std::dec << ")" << std::endl;
    std::cerr << "  Registered H.264 video encoder MFTs: " << h264EncoderCount
              << std::endl;
    if (audioFormat != nullptr) {
        std::cerr << "  Registered AAC audio encoder MFTs: " << aacEncoderCount
                  << std::endl;
    }
    if (h264EncoderCount == 0) {
        logMissingH264EncoderError();
    } else {
        std::cerr
            << "  An H.264 encoder MFT is registered but the sink writer "
            << "still failed. Possible causes: invalid output path or "
            << "permissions, no MP4 mux configured, or GPU driver "
            << "incompatibility with this Media Foundation build."
            << std::endl;
    }
}

void setFrameSize(IMFMediaType* type, UINT32 width, UINT32 height) {
    MFSetAttributeSize(type, MF_MT_FRAME_SIZE, width, height);
}

void setFrameRate(IMFMediaType* type, UINT32 fps) {
    MFSetAttributeRatio(type, MF_MT_FRAME_RATE, fps, 1);
}

void setPixelAspectRatio(IMFMediaType* type) {
    MFSetAttributeRatio(type, MF_MT_PIXEL_ASPECT_RATIO, 1, 1);
}

void setAudioFormat(IMFMediaType* type, UINT32 channels, UINT32 sampleRate, UINT32 bitsPerSample) {
    type->SetUINT32(MF_MT_AUDIO_NUM_CHANNELS, channels);
    type->SetUINT32(MF_MT_AUDIO_SAMPLES_PER_SECOND, sampleRate);
    type->SetUINT32(MF_MT_AUDIO_BITS_PER_SAMPLE, bitsPerSample);
}

bool buildAacOutputType(
    const AudioInputFormat& audioFormat,
    bool skipAacRateSnap,
    Microsoft::WRL::ComPtr<IMFMediaType>& outputType) {
    if (audioFormat.sampleRate == 0 || audioFormat.channels == 0 || audioFormat.blockAlign == 0) {
        std::cerr << "ERROR: Invalid audio input format" << std::endl;
        return false;
    }

    const AudioInputFormat encoderFormat =
        skipAacRateSnap ? audioFormat : makeAacCompatibleAudioFormat(audioFormat);
    const UINT32 aacBytesPerSecond = 24'000;

    if (!succeeded(MFCreateMediaType(&outputType), "MFCreateMediaType(audio output)")) {
        return false;
    }
    outputType->SetGUID(MF_MT_MAJOR_TYPE, MFMediaType_Audio);
    outputType->SetGUID(MF_MT_SUBTYPE, MFAudioFormat_AAC);
    setAudioFormat(outputType.Get(), encoderFormat.channels, encoderFormat.sampleRate, 16);
    outputType->SetUINT32(MF_MT_AUDIO_AVG_BYTES_PER_SECOND, aacBytesPerSecond);
    outputType->SetUINT32(MF_MT_AAC_PAYLOAD_TYPE, 0);
    return true;
}

void compositeWebcam(BYTE* destination, int width, int height, const BgraFrameView& webcamFrame, int corner, int background) {
    if (!webcamFrame.data || webcamFrame.width <= 0 || webcamFrame.height <= 0 || width <= 0 || height <= 0) {
        return;
    }

    const int margin = std::min(std::min(width,height) / 8, std::max(8, std::min(width, height) / 50));
    const int maxOverlayWidth = std::max(2, width / 4);
    int overlayWidth = maxOverlayWidth;
    int overlayHeight = static_cast<int>(
        (static_cast<int64_t>(overlayWidth) * webcamFrame.height) / std::max(1, webcamFrame.width));
    const int maxOverlayHeight = std::max(2, height / 3);
    if (overlayHeight > maxOverlayHeight) {
        overlayHeight = maxOverlayHeight;
        overlayWidth = static_cast<int>(
            (static_cast<int64_t>(overlayHeight) * webcamFrame.width) / std::max(1, webcamFrame.height));
    }

    overlayWidth = std::max(2, std::min(overlayWidth, width - margin * 2));
    overlayHeight = std::max(2, std::min(overlayHeight, height - margin * 2));
    const int originX = (corner & 1) ? margin : std::max(0, width - overlayWidth - margin);
    const int originY = (corner & 2) ? margin : std::max(0, height - overlayHeight - margin);

    for (int y = 0; y < overlayHeight; y += 1) {
        const int sourceY = static_cast<int>((static_cast<int64_t>(y) * webcamFrame.height) / overlayHeight);
        BYTE* destinationRow = destination + ((originY + y) * width + originX) * 4;
        for (int x = 0; x < overlayWidth; x += 1) {
            const int sourceX = static_cast<int>((static_cast<int64_t>(x) * webcamFrame.width) / overlayWidth);
            const BYTE* source = webcamFrame.data + (sourceY * webcamFrame.width + sourceX) * 4;
            BYTE* target = destinationRow + x * 4;
            if (background && source[1] > 70 && source[1] > std::max(source[0],source[2]) + 35) {
                if (background == 2) {
                    target[0] = static_cast<BYTE>(110 + 90 * x / overlayWidth);
                    target[1] = static_cast<BYTE>(36 + 60 * y / overlayHeight);
                    target[2] = 56;
                }
                continue;
            }
            target[0] = source[0];
            target[1] = source[1];
            target[2] = source[2];
            target[3] = 255;
        }
    }
}

struct StageGuard {
    std::atomic<const char*>& stage;
    ~StageGuard() {
        stage = "idle";
    }
};

}

void convertBgraToNv12Bt709(const BYTE* bgra, int stride, int width, int height, BYTE* nv12) {
    BYTE* luma = nv12;
    BYTE* chroma = nv12 + static_cast<size_t>(width) * height;

#ifdef OPENSCREEN_NV12_SSE2
    const __m128i zero = _mm_setzero_si128();
    const __m128i lumaCoefficients = _mm_setr_epi16(2032, 20127, 5983, 0, 2032, 20127, 5983, 0);
    const __m128i lumaRounding = _mm_set1_epi32(16384);
    const __m128i lumaOffset = _mm_set1_epi32(16);
    const auto lumaOfTwo = [&](__m128i pixels) {

        const __m128i products = _mm_madd_epi16(pixels, lumaCoefficients);
        return _mm_add_epi32(products, _mm_shuffle_epi32(products, _MM_SHUFFLE(2, 3, 0, 1)));
    };
#endif
    for (int y = 0; y < height; y += 1) {
        const BYTE* row = bgra + static_cast<size_t>(y) * stride;
        BYTE* out = luma + static_cast<size_t>(y) * width;
        int x = 0;
#ifdef OPENSCREEN_NV12_SSE2
        for (; x + 4 <= width; x += 4) {
            const __m128i pixels = _mm_loadu_si128(reinterpret_cast<const __m128i*>(row + x * 4));
            const __m128i first = lumaOfTwo(_mm_unpacklo_epi8(pixels, zero));
            const __m128i second = lumaOfTwo(_mm_unpackhi_epi8(pixels, zero));
            __m128i sums = _mm_castps_si128(_mm_shuffle_ps(
                _mm_castsi128_ps(first), _mm_castsi128_ps(second), _MM_SHUFFLE(2, 0, 2, 0)));
            sums = _mm_add_epi32(_mm_srai_epi32(_mm_add_epi32(sums, lumaRounding), 15), lumaOffset);
            const __m128i bytes = _mm_packus_epi16(_mm_packs_epi32(sums, zero), zero);
            const int packed = _mm_cvtsi128_si32(bytes);
            std::memcpy(out + x, &packed, 4);
        }
#endif
        for (; x < width; x += 1) {
            const int b = row[x * 4];
            const int g = row[x * 4 + 1];
            const int r = row[x * 4 + 2];
            out[x] = static_cast<BYTE>(((5983 * r + 20127 * g + 2032 * b + 16384) >> 15) + 16);
        }
    }

#ifdef OPENSCREEN_NV12_SSE2
    const __m128i cbCoefficients = _mm_setr_epi16(28784, -22189, -6596, 0, 28784, -22189, -6596, 0);
    const __m128i crCoefficients = _mm_setr_epi16(-2642, -26142, 28784, 0, -2642, -26142, 28784, 0);
    const __m128i chromaRounding = _mm_set1_epi32(131072);
    const __m128i chromaOffset = _mm_set1_epi32(128);
    const auto chromaOfTwo = [&](__m128i blocks, __m128i coefficients) {
        const __m128i products = _mm_madd_epi16(blocks, coefficients);
        const __m128i sums = _mm_add_epi32(products, _mm_shuffle_epi32(products, _MM_SHUFFLE(2, 3, 0, 1)));
        return _mm_shuffle_epi32(sums, _MM_SHUFFLE(2, 0, 2, 0));
    };
#endif
    for (int y = 0; y < height; y += 2) {
        const BYTE* top = bgra + static_cast<size_t>(y) * stride;
        const BYTE* bottom = y + 1 < height ? top + stride : top;
        BYTE* out = chroma + static_cast<size_t>(y / 2) * width;
        int x = 0;
#ifdef OPENSCREEN_NV12_SSE2
        for (; x + 4 <= width; x += 4) {
            const __m128i upper = _mm_loadu_si128(reinterpret_cast<const __m128i*>(top + x * 4));
            const __m128i lower = _mm_loadu_si128(reinterpret_cast<const __m128i*>(bottom + x * 4));

            const __m128i left = _mm_add_epi16(_mm_unpacklo_epi8(upper, zero), _mm_unpacklo_epi8(lower, zero));
            const __m128i right = _mm_add_epi16(_mm_unpackhi_epi8(upper, zero), _mm_unpackhi_epi8(lower, zero));
            const __m128i blocks = _mm_unpacklo_epi64(
                _mm_add_epi16(left, _mm_srli_si128(left, 8)), _mm_add_epi16(right, _mm_srli_si128(right, 8)));
            __m128i values = _mm_unpacklo_epi32(
                chromaOfTwo(blocks, cbCoefficients), chromaOfTwo(blocks, crCoefficients));
            values = _mm_add_epi32(_mm_srai_epi32(_mm_add_epi32(values, chromaRounding), 18), chromaOffset);
            const int packed = _mm_cvtsi128_si32(_mm_packus_epi16(_mm_packs_epi32(values, zero), zero));
            std::memcpy(out + x, &packed, 4);
        }
#endif
        for (; x < width; x += 2) {
            const int right = (x + 1 < width ? x + 1 : x) * 4;
            const int left = x * 4;
            const int b = top[left] + top[right] + bottom[left] + bottom[right];
            const int g = top[left + 1] + top[right + 1] + bottom[left + 1] + bottom[right + 1];
            const int r = top[left + 2] + top[right + 2] + bottom[left + 2] + bottom[right + 2];

            out[x] = static_cast<BYTE>(((-6596 * r - 22189 * g + 28784 * b + 131072) >> 18) + 128);
            out[x + 1] = static_cast<BYTE>(((28784 * r - 26142 * g - 2642 * b + 131072) >> 18) + 128);
        }
    }
}

FrameSize fitH264FrameSize(int width, int height, int fps) {
    constexpr int64_t kMaxFrameMacroblocks = 36'864;
    constexpr int64_t kMaxMacroblocksPerSecond = 2'073'600;
    constexpr int kMaxSideMacroblocks = 543;
    constexpr int kMaxHardwareSide = 4096;
    const auto macroblocks = [](int pixels) { return (pixels + 15) / 16; };
    const auto frameMacroblocks = [&](int w, int h) {
        return static_cast<int64_t>(macroblocks(w)) * macroblocks(h);
    };

    const auto evenRound = [](double value) { return std::max(2, static_cast<int>(std::lround(value / 2)) * 2); };

    width = (std::max(2, width) / 2) * 2;
    height = (std::max(2, height) / 2) * 2;

    if (width <= kMaxHardwareSide && height <= kMaxHardwareSide &&
        frameMacroblocks(width, height) * fps <= kMaxMacroblocksPerSecond &&
        frameMacroblocks(width, height) <= kMaxFrameMacroblocks &&
        macroblocks(width) <= kMaxSideMacroblocks && macroblocks(height) <= kMaxSideMacroblocks) {
        return {width, height};
    }

    const int64_t maxMacroblocks =
        std::min(kMaxFrameMacroblocks, kMaxMacroblocksPerSecond / std::max(1, fps));
    double scale = std::min(
        {static_cast<double>(kMaxHardwareSide) / width,
         static_cast<double>(kMaxHardwareSide) / height,
         std::sqrt(static_cast<double>(maxMacroblocks) * 256.0 / (static_cast<double>(width) * height))});

    for (;; scale *= 0.999) {
        const int scaledWidth = evenRound(width * scale);
        const int scaledHeight = evenRound(height * scale);
        if (frameMacroblocks(scaledWidth, scaledHeight) <= maxMacroblocks) {
            return {scaledWidth, scaledHeight};
        }
    }
}

MFEncoder::~MFEncoder() {
    finalize();
}

const char* MFEncoder::videoEncoderSelection() const {
    return videoEncoderSelection_;
}

const char* MFEncoder::videoEncoderRuntime() const {
    return videoEncoderRuntime_;
}

const char* MFEncoder::containerFormat() const {
    return containerFormat_;
}

void MFEncoder::releaseSinkWriter() {
    sinkWriter_.Reset();
    if (mediaSink_) {
        mediaSink_->Shutdown();
        mediaSink_.Reset();
    }
    if (byteStream_) {
        byteStream_->Close();
        byteStream_.Reset();
    }
}

bool MFEncoder::usesDxgiInput() const {
    return useDxgiInput_;
}

const char* MFEncoder::encodeStage() const {
    return encodeStage_.load();
}

const char* MFEncoder::audioStage() const {
    return audioStage_.load();
}

int64_t MFEncoder::nextSampleTime(int64_t timestampHns, int64_t sampleDuration) {

    std::scoped_lock lock(timestampMutex_);
    if (firstTimestampHns_ < 0) {
        firstTimestampHns_ = timestampHns;
    }
    int64_t sampleTime = timestampHns - firstTimestampHns_;
    if (sampleTime <= lastTimestampHns_) {
        sampleTime = lastTimestampHns_ + sampleDuration;
    }
    lastTimestampHns_ = sampleTime;
    return sampleTime;
}

bool MFEncoder::initialize(
    const std::wstring& outputPath,
    int width,
    int height,
    int fps,
    int bitrate,
    ID3D11Device* device,
    ID3D11DeviceContext* context,
    const AudioInputFormat* audioFormat,
    MFEncoderOptions options) {
    presenter_ = options.presenter;
    background_ = options.keyBackground;
    cameraCorner_ = options.cameraCorner;
    width_ = (std::max(2, width) / 2) * 2;
    height_ = (std::max(2, height) / 2) * 2;
    const bool scaled = options.sourceWidth > 0 && options.sourceHeight > 0 &&
        (options.sourceWidth != width_ || options.sourceHeight != height_);
    sourceWidth_ = scaled ? options.sourceWidth : width_;
    sourceHeight_ = scaled ? options.sourceHeight : height_;
    fps_ = std::max(1, fps);
    device_ = device;
    context_ = context;
    captureDevice_ = device;
    captureContext_ = context;

    useDxgiInput_ = options.useDxgiInput && !options.injectDefaultSinkWriterFailureOnce && !scaled;
    videoEncoderSelection_ = kVideoEncoderSelectionDefault;
    videoEncoderRuntime_ = kVideoEncoderRuntimeUnknown;

    if (!succeeded(MFStartup(MF_VERSION), "MFStartup")) {
        return false;
    }

    if (scaled && !initializeScaler()) {
        std::cerr << "ERROR: Could not scale the " << sourceWidth_ << "x" << sourceHeight_
                  << " capture to " << width_ << "x" << height_ << " for H.264" << std::endl;
        return false;
    }

    if (useDxgiInput_ && !initializeDxgiPipeline()) {
        std::cerr << "WARNING: The GPU DXGI encode path is unavailable on this machine; "
                  << "using the CPU readback path." << std::endl;
        releaseDxgiPipeline();
        useDxgiInput_ = false;
    }

    Microsoft::WRL::ComPtr<IMFMediaType> outputType;
    if (!succeeded(MFCreateMediaType(&outputType), "MFCreateMediaType(output)")) {
        return false;
    }
    outputType->SetGUID(MF_MT_MAJOR_TYPE, MFMediaType_Video);
    outputType->SetGUID(MF_MT_SUBTYPE, MFVideoFormat_H264);
    outputType->SetUINT32(MF_MT_AVG_BITRATE, static_cast<UINT32>(std::max(1, bitrate)));
    outputType->SetUINT32(MF_MT_INTERLACE_MODE, MFVideoInterlace_Progressive);
    setFrameSize(outputType.Get(), static_cast<UINT32>(width_), static_cast<UINT32>(height_));
    setFrameRate(outputType.Get(), static_cast<UINT32>(fps_));
    setPixelAspectRatio(outputType.Get());

    outputType->SetUINT32(MF_MT_MPEG2_PROFILE, eAVEncH264VProfile_High);

    outputType->SetUINT32(MF_MT_VIDEO_NOMINAL_RANGE, MFNominalRange_16_235);
    outputType->SetUINT32(MF_MT_YUV_MATRIX, MFVideoTransferMatrix_BT709);
    outputType->SetUINT32(MF_MT_VIDEO_PRIMARIES, MFVideoPrimaries_BT709);
    outputType->SetUINT32(MF_MT_TRANSFER_FUNCTION, MFVideoTransFunc_709);

    Microsoft::WRL::ComPtr<IMFMediaType> inputType;
    if (!succeeded(MFCreateMediaType(&inputType), "MFCreateMediaType(input)")) {
        return false;
    }

    auto configureVideoInputType = [&](bool dxgi) {

        inputType->SetGUID(MF_MT_MAJOR_TYPE, MFMediaType_Video);
        inputType->SetGUID(MF_MT_SUBTYPE, MFVideoFormat_NV12);
        inputType->SetUINT32(MF_MT_INTERLACE_MODE, MFVideoInterlace_Progressive);
        if (!dxgi) {

            inputType->SetUINT32(MF_MT_DEFAULT_STRIDE, static_cast<UINT32>(width_));

            inputType->SetUINT32(MF_MT_VIDEO_NOMINAL_RANGE, MFNominalRange_16_235);
            inputType->SetUINT32(MF_MT_YUV_MATRIX, MFVideoTransferMatrix_BT709);
            setFrameSize(inputType.Get(), static_cast<UINT32>(width_), static_cast<UINT32>(height_));
            setFrameRate(inputType.Get(), static_cast<UINT32>(fps_));
            setPixelAspectRatio(inputType.Get());
            return;
        }
        inputType->DeleteItem(MF_MT_DEFAULT_STRIDE);

        inputType->SetUINT32(MF_MT_VIDEO_NOMINAL_RANGE, MFNominalRange_16_235);
        inputType->SetUINT32(MF_MT_YUV_MATRIX, MFVideoTransferMatrix_BT709);
        setFrameSize(inputType.Get(), static_cast<UINT32>(width_), static_cast<UINT32>(height_));
        setFrameRate(inputType.Get(), static_cast<UINT32>(fps_));
        setPixelAspectRatio(inputType.Get());
    };

    configureVideoInputType(useDxgiInput_);
    if (useDxgiInput_ && !initializeSampleAllocator(inputType.Get())) {
        std::cerr << "WARNING: The DXGI sample allocator is unavailable on this machine; "
                  << "using the CPU readback path." << std::endl;
        releaseDxgiPipeline();
        useDxgiInput_ = false;
        configureVideoInputType(false);
    }

    bool injectedDefaultSinkWriterFailure = false;

    auto resetSinkWriterAttempt = [&]() {
        releaseSinkWriter();
        videoStreamIndex_ = 0;
        audioStreamIndex_ = 0;
        hasAudioStream_ = false;
        videoEncoderSelection_ = kVideoEncoderSelectionDefault;
        videoEncoderRuntime_ = kVideoEncoderRuntimeUnknown;
        containerFormat_ = kContainerFormatMp4;
    };

    auto configureSinkWriterAttempt = [&, audioFormat](
        bool forceSoftwareEncoder,
        const char* selection,
        bool logCreateFailure,
        bool fragmented) {
        resetSinkWriterAttempt();

        Microsoft::WRL::ComPtr<IMFMediaType> audioOutputType;
        if (audioFormat && !buildAacOutputType(*audioFormat, options.skipAacRateSnap, audioOutputType)) {
            return false;
        }

        SinkWriterCreateStage failedStage = SinkWriterCreateStage::CreateSinkWriter;
        const HRESULT sinkWriterHr = createSinkWriter(
            outputPath,
            fragmented,
            outputType.Get(),
            audioOutputType.Get(),
            forceSoftwareEncoder,
            forceSoftwareEncoder ? nullptr : dxgiDeviceManager_.Get(),
            options.injectDefaultSinkWriterFailureOnce,
            injectedDefaultSinkWriterFailure,
            byteStream_,
            mediaSink_,
            sinkWriter_,
            failedStage);
        if (FAILED(sinkWriterHr)) {

            if (failedStage == SinkWriterCreateStage::CreateSinkWriter) {
                if (logCreateFailure) {
                    logSinkWriterCreateFailure(
                        sinkWriterHr,
                        fragmented ? "MFCreateSinkWriterFromMediaSink" : "MFCreateSinkWriterFromURL",
                        audioFormat);
                } else {
                    std::cerr << "WARNING: Sink-writer creation failed (hr=0x"
                              << std::hex << sinkWriterHr << std::dec << ")" << std::endl;
                }
            }
            return false;
        }

        if (fragmented) {

            if (!resolveStreamSinkIndex(mediaSink_.Get(), MFMediaType_Video, videoStreamIndex_)) {
                return false;
            }
            if (audioOutputType &&
                !resolveStreamSinkIndex(mediaSink_.Get(), MFMediaType_Audio, audioStreamIndex_)) {
                return false;
            }
        } else {
            if (!succeeded(
                    sinkWriter_->AddStream(outputType.Get(), &videoStreamIndex_),
                    "AddStream")) {
                return false;
            }
            if (audioOutputType &&
                !succeeded(
                    sinkWriter_->AddStream(audioOutputType.Get(), &audioStreamIndex_),
                    "AddStream(audio)")) {
                return false;
            }
        }

        if (audioFormat && !configureAudioStream(*audioFormat, options)) {
            return false;
        }

        Microsoft::WRL::ComPtr<IMFAttributes> encodingParameters;
        if (SUCCEEDED(MFCreateAttributes(&encodingParameters, 2))) {
            encodingParameters->SetUINT32(CODECAPI_AVEncMPVDefaultBPictureCount, 0);
            encodingParameters->SetUINT32(CODECAPI_AVEncMPVGOPSize, static_cast<UINT32>(fps_));
        }
        if (!succeeded(
                sinkWriter_->SetInputMediaType(videoStreamIndex_, inputType.Get(), encodingParameters.Get()),
                "SetInputMediaType")) {
            return false;
        }
        if (!forceSoftwareEncoder) {
            applyHardwareRateControl(std::max(1, bitrate));
        }
        if (!succeeded(sinkWriter_->BeginWriting(), "BeginWriting")) {
            return false;
        }

        videoEncoderSelection_ = selection;
        videoEncoderRuntime_ = detectVideoEncoderRuntime(sinkWriter_.Get(), videoStreamIndex_);
        containerFormat_ = fragmented ? kContainerFormatFragmentedMp4 : kContainerFormatMp4;
        return true;
    };

    auto configureUnfragmentedFallback = [&](bool forceSoftwareEncoder, const char* selection) {
        std::cerr
            << "WARNING: Fragmented MP4 setup failed; retrying with the plain MP4 container. "
            << "The recording will be unreadable if the helper has to be killed."
            << std::endl;
        return configureSinkWriterAttempt(forceSoftwareEncoder, selection, true, false);
    };

    if (options.preferSoftwareEncoder) {
        if (configureSinkWriterAttempt(
                true,
                kVideoEncoderSelectionSoftwarePreferred,
                false,
                true)) {
            return true;
        }
        return configureUnfragmentedFallback(true, kVideoEncoderSelectionSoftwarePreferred);
    }

    if (configureSinkWriterAttempt(false, kVideoEncoderSelectionDefault, false, true)) {
        return true;
    }

    if (useDxgiInput_) {

        std::cerr
            << "WARNING: Hardware DXGI H.264 encoder setup failed; "
            << "retrying on the CPU readback path."
            << std::endl;
        releaseDxgiPipeline();
        useDxgiInput_ = false;
        configureVideoInputType(false);
        if (configureSinkWriterAttempt(false, kVideoEncoderSelectionDefault, false, true)) {
            return true;
        }
    }

    std::cerr
        << "WARNING: Default Media Foundation H.264 encoder setup failed; "
        << "retrying with the Microsoft software H.264 encoder."
        << std::endl;
    if (configureSinkWriterAttempt(true, kVideoEncoderSelectionSoftwareFallback, false, true)) {
        return true;
    }
    return configureUnfragmentedFallback(true, kVideoEncoderSelectionSoftwareFallback);
}

HRESULT probeAacPcmRate(UINT32 sampleRate) {
    wchar_t dir[MAX_PATH]{};
    GetTempPathW(MAX_PATH, dir);
    const std::wstring path = std::wstring(dir) + L"openscreen-wgc-aac-rate-probe-" +
        std::to_wstring(GetCurrentProcessId()) + L".mp4";
    DeleteFileW(path.c_str());

    Microsoft::WRL::ComPtr<IMFSinkWriter> writer;
    HRESULT hr = MFCreateSinkWriterFromURL(path.c_str(), nullptr, nullptr, &writer);
    if (FAILED(hr)) {
        DeleteFileW(path.c_str());
        return hr;
    }

    Microsoft::WRL::ComPtr<IMFMediaType> outputType;
    hr = MFCreateMediaType(&outputType);
    if (FAILED(hr)) {
        DeleteFileW(path.c_str());
        return hr;
    }
    outputType->SetGUID(MF_MT_MAJOR_TYPE, MFMediaType_Audio);
    outputType->SetGUID(MF_MT_SUBTYPE, MFAudioFormat_AAC);
    setAudioFormat(outputType.Get(), 2, sampleRate, 16);
    outputType->SetUINT32(MF_MT_AUDIO_AVG_BYTES_PER_SECOND, 24'000);
    outputType->SetUINT32(MF_MT_AAC_PAYLOAD_TYPE, 0);

    DWORD streamIndex = 0;
    hr = writer->AddStream(outputType.Get(), &streamIndex);
    if (FAILED(hr)) {
        writer.Reset();
        DeleteFileW(path.c_str());
        return hr;
    }

    Microsoft::WRL::ComPtr<IMFMediaType> inputType;
    hr = MFCreateMediaType(&inputType);
    if (FAILED(hr)) {
        writer.Reset();
        DeleteFileW(path.c_str());
        return hr;
    }
    inputType->SetGUID(MF_MT_MAJOR_TYPE, MFMediaType_Audio);
    inputType->SetGUID(MF_MT_SUBTYPE, MFAudioFormat_PCM);
    setAudioFormat(inputType.Get(), 2, sampleRate, 16);
    inputType->SetUINT32(MF_MT_AUDIO_BLOCK_ALIGNMENT, 4);
    inputType->SetUINT32(MF_MT_AUDIO_AVG_BYTES_PER_SECOND, sampleRate * 4);
    inputType->SetUINT32(MF_MT_ALL_SAMPLES_INDEPENDENT, TRUE);
    hr = writer->SetInputMediaType(streamIndex, inputType.Get(), nullptr);
    writer.Reset();
    DeleteFileW(path.c_str());
    return hr;
}

bool MFEncoder::configureAudioStream(const AudioInputFormat& audioFormat, const MFEncoderOptions& options) {
    if (!sinkWriter_) {
        return false;
    }

    const AudioInputFormat encoderFormat =
        options.skipAacRateSnap ? audioFormat : makeAacCompatibleAudioFormat(audioFormat);

    if (options.injectAacRateProbe) {
        const HRESULT probeHr = probeAacPcmRate(encoderFormat.sampleRate);
        std::cerr << "TEST-ONLY: AAC rate probe sampleRate=" << encoderFormat.sampleRate
                  << " hr=0x" << std::hex << probeHr << std::dec << std::endl;
        if (!succeeded(probeHr, "SetInputMediaType(audio)")) {
            return false;
        }
    }

    Microsoft::WRL::ComPtr<IMFMediaType> inputType;
    if (!succeeded(MFCreateMediaType(&inputType), "MFCreateMediaType(audio input)")) {
        return false;
    }
    inputType->SetGUID(MF_MT_MAJOR_TYPE, MFMediaType_Audio);
    inputType->SetGUID(MF_MT_SUBTYPE, encoderFormat.subtype);
    setAudioFormat(inputType.Get(), encoderFormat.channels, encoderFormat.sampleRate, encoderFormat.bitsPerSample);
    inputType->SetUINT32(MF_MT_AUDIO_BLOCK_ALIGNMENT, encoderFormat.blockAlign);
    inputType->SetUINT32(MF_MT_AUDIO_AVG_BYTES_PER_SECOND, encoderFormat.avgBytesPerSec);
    inputType->SetUINT32(MF_MT_ALL_SAMPLES_INDEPENDENT, TRUE);

    if (!succeeded(sinkWriter_->SetInputMediaType(audioStreamIndex_, inputType.Get(), nullptr),
                   "SetInputMediaType(audio)")) {
        return false;
    }

    hasAudioStream_ = true;
    return true;
}

bool MFEncoder::ensureStagingTexture(ID3D11Texture2D* texture) {
    if (stagingTexture_) {
        return true;
    }

    D3D11_TEXTURE2D_DESC desc{};
    texture->GetDesc(&desc);
    desc.Width = static_cast<UINT>(width_);
    desc.Height = static_cast<UINT>(height_);
    desc.MipLevels = 1;
    desc.ArraySize = 1;
    desc.Format = DXGI_FORMAT_B8G8R8A8_UNORM;
    desc.SampleDesc.Count = 1;
    desc.SampleDesc.Quality = 0;
    desc.Usage = D3D11_USAGE_STAGING;
    desc.BindFlags = 0;
    desc.CPUAccessFlags = D3D11_CPU_ACCESS_READ;
    desc.MiscFlags = 0;

    return succeeded(device_->CreateTexture2D(&desc, nullptr, &stagingTexture_),
                     "CreateTexture2D(staging)");
}

bool MFEncoder::copyFrameToBuffer(
    ID3D11Texture2D* texture,
    BYTE* destination,
    DWORD destinationSize,
    const BgraFrameView* webcamFrame) {
    if (!ensureStagingTexture(texture)) {
        return false;
    }

    if (scaleOutputView_) {
        if (!scaleFrame(texture)) {
            return false;
        }
        texture = scaleOutputTexture_.Get();
    }
    context_->CopyResource(stagingTexture_.Get(), texture);

    D3D11_MAPPED_SUBRESOURCE mapped{};
    if (!succeeded(context_->Map(stagingTexture_.Get(), 0, D3D11_MAP_READ, 0, &mapped), "Map")) {
        return false;
    }

    const DWORD rowBytes = static_cast<DWORD>(width_ * 4);
    if (destinationSize < static_cast<DWORD>(width_ * height_ * 3 / 2)) {
        context_->Unmap(stagingTexture_.Get(), 0);
        std::cerr << "ERROR: Media Foundation buffer is too small" << std::endl;
        return false;
    }

    auto* source = static_cast<const BYTE*>(mapped.pData);
    if (webcamFrame || presenter_) {

        bgraScratch_.resize(static_cast<size_t>(rowBytes) * height_);
        for (int y = 0; y < height_; y += 1) {
            std::memcpy(bgraScratch_.data() + rowBytes * y, source + mapped.RowPitch * y, rowBytes);
        }
        if (presenter_) presenter_->draw(bgraScratch_.data(), width_, height_);
        if (webcamFrame) compositeWebcam(bgraScratch_.data(), width_, height_, *webcamFrame, cameraCorner_, background_);
        convertBgraToNv12Bt709(bgraScratch_.data(), static_cast<int>(rowBytes), width_, height_, destination);
    } else {
        convertBgraToNv12Bt709(source, static_cast<int>(mapped.RowPitch), width_, height_, destination);
    }

    context_->Unmap(stagingTexture_.Get(), 0);
    return true;
}

bool MFEncoder::copyBgraFrameToBuffer(const BgraFrameView& frame, BYTE* destination, DWORD destinationSize) {
    if (!frame.data || frame.width <= 0 || frame.height <= 0) {
        return false;
    }

    const DWORD rowBytes = static_cast<DWORD>(width_ * 4);
    if (destinationSize < static_cast<DWORD>(width_ * height_ * 3 / 2)) {
        std::cerr << "ERROR: Media Foundation webcam buffer is too small" << std::endl;
        return false;
    }

    if (frame.width == width_ && frame.height == height_) {

        convertBgraToNv12Bt709(frame.data, static_cast<int>(rowBytes), width_, height_, destination);
        return true;
    }

    bgraScratch_.resize(static_cast<size_t>(rowBytes) * height_);
    for (int y = 0; y < height_; y += 1) {
        const int sourceY = static_cast<int>((static_cast<int64_t>(y) * frame.height) / height_);
        BYTE* destinationRow = bgraScratch_.data() + rowBytes * y;
        for (int x = 0; x < width_; x += 1) {
            const int sourceX = static_cast<int>((static_cast<int64_t>(x) * frame.width) / width_);
            const BYTE* source = frame.data + (sourceY * frame.width + sourceX) * 4;
            BYTE* target = destinationRow + x * 4;
            target[0] = source[0];
            target[1] = source[1];
            target[2] = source[2];
            target[3] = 255;
        }
    }
    convertBgraToNv12Bt709(bgraScratch_.data(), static_cast<int>(rowBytes), width_, height_, destination);
    return true;
}

bool MFEncoder::initializeScaler() {
    if (!succeeded(device_.As(&videoDevice_), "Query ID3D11VideoDevice(scale)") ||
        !succeeded(context_.As(&videoContext_), "Query ID3D11VideoContext(scale)")) {
        return false;
    }

    D3D11_VIDEO_PROCESSOR_CONTENT_DESC contentDesc{};
    contentDesc.InputFrameFormat = D3D11_VIDEO_FRAME_FORMAT_PROGRESSIVE;
    contentDesc.InputFrameRate = {static_cast<UINT>(fps_), 1};
    contentDesc.InputWidth = static_cast<UINT>(sourceWidth_);
    contentDesc.InputHeight = static_cast<UINT>(sourceHeight_);
    contentDesc.OutputFrameRate = {static_cast<UINT>(fps_), 1};
    contentDesc.OutputWidth = static_cast<UINT>(width_);
    contentDesc.OutputHeight = static_cast<UINT>(height_);
    contentDesc.Usage = D3D11_VIDEO_USAGE_PLAYBACK_NORMAL;
    if (!succeeded(
            videoDevice_->CreateVideoProcessorEnumerator(&contentDesc, &videoProcessorEnumerator_),
            "CreateVideoProcessorEnumerator(scale)")) {
        return false;
    }
    UINT bgraSupport = 0;
    if (!succeeded(
            videoProcessorEnumerator_->CheckVideoProcessorFormat(DXGI_FORMAT_B8G8R8A8_UNORM, &bgraSupport),
            "CheckVideoProcessorFormat(BGRA)")) {
        return false;
    }
    const UINT inputAndOutput =
        D3D11_VIDEO_PROCESSOR_FORMAT_SUPPORT_INPUT | D3D11_VIDEO_PROCESSOR_FORMAT_SUPPORT_OUTPUT;
    if ((bgraSupport & inputAndOutput) != inputAndOutput) {
        std::cerr << "ERROR: D3D11 video processor does not scale BGRA" << std::endl;
        return false;
    }
    if (!succeeded(
            videoDevice_->CreateVideoProcessor(videoProcessorEnumerator_.Get(), 0, &videoProcessor_),
            "CreateVideoProcessor(scale)")) {
        return false;
    }

    const RECT sourceRect{0, 0, sourceWidth_, sourceHeight_};
    const RECT targetRect{0, 0, width_, height_};
    videoContext_->VideoProcessorSetOutputTargetRect(videoProcessor_.Get(), TRUE, &targetRect);
    videoContext_->VideoProcessorSetStreamFrameFormat(
        videoProcessor_.Get(),
        0,
        D3D11_VIDEO_FRAME_FORMAT_PROGRESSIVE);
    videoContext_->VideoProcessorSetStreamSourceRect(videoProcessor_.Get(), 0, TRUE, &sourceRect);
    videoContext_->VideoProcessorSetStreamDestRect(videoProcessor_.Get(), 0, TRUE, &targetRect);

    D3D11_VIDEO_PROCESSOR_COLOR_SPACE colorSpace{};
    colorSpace.RGB_Range = 0;
    colorSpace.Nominal_Range = D3D11_VIDEO_PROCESSOR_NOMINAL_RANGE_0_255;
    videoContext_->VideoProcessorSetStreamColorSpace(videoProcessor_.Get(), 0, &colorSpace);
    videoContext_->VideoProcessorSetOutputColorSpace(videoProcessor_.Get(), &colorSpace);
    videoContext_->VideoProcessorSetStreamAutoProcessingMode(videoProcessor_.Get(), 0, FALSE);

    D3D11_TEXTURE2D_DESC desc{};
    desc.Width = static_cast<UINT>(sourceWidth_);
    desc.Height = static_cast<UINT>(sourceHeight_);
    desc.MipLevels = 1;
    desc.ArraySize = 1;
    desc.Format = DXGI_FORMAT_B8G8R8A8_UNORM;
    desc.SampleDesc.Count = 1;
    desc.Usage = D3D11_USAGE_DEFAULT;
    desc.BindFlags = D3D11_BIND_SHADER_RESOURCE | D3D11_BIND_RENDER_TARGET;
    if (!succeeded(device_->CreateTexture2D(&desc, nullptr, &scaleInputTexture_), "CreateTexture2D(scale input)")) {
        return false;
    }
    desc.Width = static_cast<UINT>(width_);
    desc.Height = static_cast<UINT>(height_);
    if (!succeeded(device_->CreateTexture2D(&desc, nullptr, &scaleOutputTexture_), "CreateTexture2D(scale output)")) {
        return false;
    }

    D3D11_VIDEO_PROCESSOR_INPUT_VIEW_DESC inputViewDesc{};
    inputViewDesc.ViewDimension = D3D11_VPIV_DIMENSION_TEXTURE2D;
    D3D11_VIDEO_PROCESSOR_OUTPUT_VIEW_DESC outputViewDesc{};
    outputViewDesc.ViewDimension = D3D11_VPOV_DIMENSION_TEXTURE2D;
    return succeeded(
               videoDevice_->CreateVideoProcessorInputView(
                   scaleInputTexture_.Get(),
                   videoProcessorEnumerator_.Get(),
                   &inputViewDesc,
                   &scaleInputView_),
               "CreateVideoProcessorInputView(scale)") &&
        succeeded(
               videoDevice_->CreateVideoProcessorOutputView(
                   scaleOutputTexture_.Get(),
                   videoProcessorEnumerator_.Get(),
                   &outputViewDesc,
                   &scaleOutputView_),
               "CreateVideoProcessorOutputView(scale)");
}

bool MFEncoder::scaleFrame(ID3D11Texture2D* texture) {
    D3D11_TEXTURE2D_DESC desc{};
    texture->GetDesc(&desc);
    if (desc.Width != static_cast<UINT>(sourceWidth_) || desc.Height != static_cast<UINT>(sourceHeight_)) {
        std::cerr << "ERROR: Captured frame is " << desc.Width << "x" << desc.Height << ", expected "
                  << sourceWidth_ << "x" << sourceHeight_ << std::endl;
        return false;
    }
    context_->CopyResource(scaleInputTexture_.Get(), texture);
    D3D11_VIDEO_PROCESSOR_STREAM stream{};
    stream.Enable = TRUE;
    stream.pInputSurface = scaleInputView_.Get();
    return succeeded(
        videoContext_->VideoProcessorBlt(videoProcessor_.Get(), scaleOutputView_.Get(), 0, 1, &stream),
        "VideoProcessorBlt(scale)");
}

bool MFEncoder::initializeDxgiPipeline() {
    return initializeDxgiEncodingDevice() &&
        succeeded(
            MFCreateDXGIDeviceManager(&dxgiResetToken_, &dxgiDeviceManager_),
            "MFCreateDXGIDeviceManager") &&
        succeeded(
            dxgiDeviceManager_->ResetDevice(device_.Get(), dxgiResetToken_),
            "IMFDXGIDeviceManager::ResetDevice") &&
        initializeVideoProcessor() &&
        initializeBridgeTexture();
}

bool MFEncoder::initializeBridgeTexture() {
    D3D11_TEXTURE2D_DESC bridgeDesc{};
    bridgeDesc.Width = static_cast<UINT>(width_);
    bridgeDesc.Height = static_cast<UINT>(height_);
    bridgeDesc.MipLevels = 1;
    bridgeDesc.ArraySize = 1;
    bridgeDesc.Format = DXGI_FORMAT_B8G8R8A8_UNORM;
    bridgeDesc.SampleDesc.Count = 1;
    bridgeDesc.SampleDesc.Quality = 0;
    bridgeDesc.BindFlags = D3D11_BIND_SHADER_RESOURCE | D3D11_BIND_RENDER_TARGET;
    bridgeDesc.CPUAccessFlags = 0;
    bridgeDesc.Usage = D3D11_USAGE_DEFAULT;
    bridgeDesc.MiscFlags = D3D11_RESOURCE_MISC_SHARED_KEYEDMUTEX;
    if (!succeeded(
            captureDevice_->CreateTexture2D(&bridgeDesc, nullptr, &captureBridgeTexture_),
            "CreateTexture2D(capture bridge)")) {
        return false;
    }
    if (!succeeded(captureBridgeTexture_.As(&captureBridgeMutex_), "Query capture bridge mutex")) {
        return false;
    }

    Microsoft::WRL::ComPtr<IDXGIResource> bridgeResource;
    if (!succeeded(captureBridgeTexture_.As(&bridgeResource), "Query capture bridge resource")) {
        return false;
    }
    HANDLE sharedHandle = nullptr;
    if (!succeeded(bridgeResource->GetSharedHandle(&sharedHandle), "Get capture bridge handle")) {
        return false;
    }
    if (!succeeded(
            device_->OpenSharedResource(
                sharedHandle,
                __uuidof(ID3D11Texture2D),
                reinterpret_cast<void**>(encoderBridgeTexture_.GetAddressOf())),
            "Open encoder bridge texture")) {
        return false;
    }
    if (!succeeded(encoderBridgeTexture_.As(&encoderBridgeMutex_), "Query encoder bridge mutex")) {
        return false;
    }

    D3D11_VIDEO_PROCESSOR_INPUT_VIEW_DESC inputViewDesc{};
    inputViewDesc.FourCC = 0;
    inputViewDesc.ViewDimension = D3D11_VPIV_DIMENSION_TEXTURE2D;
    inputViewDesc.Texture2D.MipSlice = 0;
    inputViewDesc.Texture2D.ArraySlice = 0;
    return succeeded(
        videoDevice_->CreateVideoProcessorInputView(
            encoderBridgeTexture_.Get(),
            videoProcessorEnumerator_.Get(),
            &inputViewDesc,
            &bridgeInputView_),
        "CreateVideoProcessorInputView");
}

void MFEncoder::releaseDxgiPipeline() {
    bridgeInputView_.Reset();
    encoderBridgeMutex_.Reset();
    encoderBridgeTexture_.Reset();
    captureBridgeMutex_.Reset();
    captureBridgeTexture_.Reset();
    videoProcessor_.Reset();
    videoProcessorEnumerator_.Reset();
    videoContext_.Reset();
    videoDevice_.Reset();
    videoSampleAllocator_.Reset();
    dxgiDeviceManager_.Reset();
    dxgiResetToken_ = 0;

    device_ = captureDevice_;
    context_ = captureContext_;
}

bool MFEncoder::initializeDxgiEncodingDevice() {
    Microsoft::WRL::ComPtr<IDXGIDevice> captureDxgiDevice;
    if (!succeeded(captureDevice_.As(&captureDxgiDevice), "Query capture IDXGIDevice")) {
        return false;
    }
    Microsoft::WRL::ComPtr<IDXGIAdapter> adapter;
    if (!succeeded(captureDxgiDevice->GetAdapter(&adapter), "Get capture DXGI adapter")) {
        return false;
    }

    const UINT flags = D3D11_CREATE_DEVICE_BGRA_SUPPORT | D3D11_CREATE_DEVICE_VIDEO_SUPPORT;
    D3D_FEATURE_LEVEL featureLevels[] = {
        D3D_FEATURE_LEVEL_11_1,
        D3D_FEATURE_LEVEL_11_0,
        D3D_FEATURE_LEVEL_10_1,
        D3D_FEATURE_LEVEL_10_0,
    };
    D3D_FEATURE_LEVEL featureLevel{};
    if (!succeeded(
            D3D11CreateDevice(
                adapter.Get(),
                D3D_DRIVER_TYPE_UNKNOWN,
                nullptr,
                flags,
                featureLevels,
                ARRAYSIZE(featureLevels),
                D3D11_SDK_VERSION,
                &device_,
                &featureLevel,
                &context_),
            "D3D11CreateDevice(encoder)")) {
        return false;
    }

    Microsoft::WRL::ComPtr<ID3D10Multithread> multithread;
    if (!succeeded(context_.As(&multithread), "Query encoder ID3D10Multithread")) {
        return false;
    }
    multithread->SetMultithreadProtected(TRUE);
    return true;
}

bool MFEncoder::initializeVideoProcessor() {
    if (!succeeded(device_.As(&videoDevice_), "Query ID3D11VideoDevice")) {
        return false;
    }
    if (!succeeded(context_.As(&videoContext_), "Query ID3D11VideoContext")) {
        return false;
    }

    D3D11_VIDEO_PROCESSOR_CONTENT_DESC contentDesc{};
    contentDesc.InputFrameFormat = D3D11_VIDEO_FRAME_FORMAT_PROGRESSIVE;
    contentDesc.InputFrameRate = {static_cast<UINT>(fps_), 1};
    contentDesc.InputWidth = static_cast<UINT>(width_);
    contentDesc.InputHeight = static_cast<UINT>(height_);
    contentDesc.OutputFrameRate = {static_cast<UINT>(fps_), 1};
    contentDesc.OutputWidth = static_cast<UINT>(width_);
    contentDesc.OutputHeight = static_cast<UINT>(height_);
    contentDesc.Usage = D3D11_VIDEO_USAGE_PLAYBACK_NORMAL;

    if (!succeeded(
            videoDevice_->CreateVideoProcessorEnumerator(
                &contentDesc,
                &videoProcessorEnumerator_),
            "CreateVideoProcessorEnumerator")) {
        return false;
    }

    UINT nv12Support = 0;
    if (!succeeded(
            videoProcessorEnumerator_->CheckVideoProcessorFormat(
                DXGI_FORMAT_NV12,
                &nv12Support),
            "CheckVideoProcessorFormat(NV12)")) {
        return false;
    }
    if ((nv12Support & D3D11_VIDEO_PROCESSOR_FORMAT_SUPPORT_OUTPUT) == 0) {
        std::cerr << "ERROR: D3D11 video processor does not support NV12 output" << std::endl;
        return false;
    }

    if (!succeeded(
            videoDevice_->CreateVideoProcessor(
                videoProcessorEnumerator_.Get(),
                0,
                &videoProcessor_),
            "CreateVideoProcessor")) {
        return false;
    }

    const RECT frameRect{0, 0, width_, height_};
    videoContext_->VideoProcessorSetOutputTargetRect(videoProcessor_.Get(), TRUE, &frameRect);
    videoContext_->VideoProcessorSetStreamFrameFormat(
        videoProcessor_.Get(),
        0,
        D3D11_VIDEO_FRAME_FORMAT_PROGRESSIVE);
    videoContext_->VideoProcessorSetStreamSourceRect(videoProcessor_.Get(), 0, TRUE, &frameRect);
    videoContext_->VideoProcessorSetStreamDestRect(videoProcessor_.Get(), 0, TRUE, &frameRect);

    D3D11_VIDEO_PROCESSOR_COLOR_SPACE inputColorSpace{};
    inputColorSpace.RGB_Range = 0;
    inputColorSpace.Nominal_Range = D3D11_VIDEO_PROCESSOR_NOMINAL_RANGE_0_255;
    videoContext_->VideoProcessorSetStreamColorSpace(videoProcessor_.Get(), 0, &inputColorSpace);

    D3D11_VIDEO_PROCESSOR_COLOR_SPACE outputColorSpace{};
    outputColorSpace.YCbCr_Matrix = 1;
    outputColorSpace.Nominal_Range = D3D11_VIDEO_PROCESSOR_NOMINAL_RANGE_16_235;
    videoContext_->VideoProcessorSetOutputColorSpace(videoProcessor_.Get(), &outputColorSpace);
    return true;
}

void MFEncoder::applyHardwareRateControl(int bitrate) {

    Microsoft::WRL::ComPtr<ICodecAPI> codecApi;
    if (FAILED(sinkWriter_->GetServiceForStream(
            videoStreamIndex_,
            GUID_NULL,
            IID_PPV_ARGS(&codecApi)))) {
        std::cerr << "WARNING: The hardware H.264 encoder exposes no ICodecAPI; "
                  << "its default bitrate applies." << std::endl;
        return;
    }

    VARIANT value{};
    value.vt = VT_UI4;
    value.ulVal = eAVEncCommonRateControlMode_UnconstrainedVBR;
    if (FAILED(codecApi->SetValue(&CODECAPI_AVEncCommonRateControlMode, &value))) {
        std::cerr << "WARNING: Could not select VBR on the hardware H.264 encoder" << std::endl;
    }

    value.ulVal = static_cast<ULONG>(bitrate);
    if (FAILED(codecApi->SetValue(&CODECAPI_AVEncCommonMeanBitRate, &value))) {
        std::cerr << "WARNING: Could not set the hardware H.264 encoder bitrate" << std::endl;
    }
}

bool MFEncoder::initializeSampleAllocator(IMFMediaType* inputType) {
    if (!succeeded(
            MFCreateVideoSampleAllocatorEx(
                __uuidof(IMFVideoSampleAllocatorEx),
                reinterpret_cast<void**>(videoSampleAllocator_.GetAddressOf())),
            "MFCreateVideoSampleAllocatorEx")) {
        return false;
    }
    if (!succeeded(
            videoSampleAllocator_->SetDirectXManager(dxgiDeviceManager_.Get()),
            "IMFVideoSampleAllocator::SetDirectXManager")) {
        return false;
    }
    Microsoft::WRL::ComPtr<IMFAttributes> allocatorAttributes;
    if (!succeeded(MFCreateAttributes(&allocatorAttributes, 2), "MFCreateAttributes(allocator)")) {
        return false;
    }
    allocatorAttributes->SetUINT32(MF_SA_D3D11_USAGE, D3D11_USAGE_DEFAULT);
    allocatorAttributes->SetUINT32(
        MF_SA_D3D11_BINDFLAGS,
        D3D11_BIND_RENDER_TARGET | D3D11_BIND_SHADER_RESOURCE);
    return succeeded(
        videoSampleAllocator_->InitializeSampleAllocatorEx(4, 30, allocatorAttributes.Get(), inputType),
        "IMFVideoSampleAllocatorEx::InitializeSampleAllocatorEx");
}

MFEncoder::Nv12ConvertResult MFEncoder::convertBgraTextureToNv12(
    ID3D11Texture2D* texture,
    ID3D11Texture2D* outputTexture) {

    const DWORD acquireTimeoutMs = static_cast<DWORD>(std::max(50, 4000 / fps_));
    const StageGuard stageGuard{encodeStage_};

    encodeStage_ = "bridge-acquire-capture";
    const HRESULT captureAcquireHr = captureBridgeMutex_->AcquireSync(0, acquireTimeoutMs);
    if (captureAcquireHr == static_cast<HRESULT>(WAIT_TIMEOUT)) {
        return Nv12ConvertResult::Contended;
    }
    if (!succeeded(captureAcquireHr, "Acquire capture bridge")) {
        return Nv12ConvertResult::Failed;
    }
    encodeStage_ = "bridge-copy";
    captureContext_->CopyResource(captureBridgeTexture_.Get(), texture);
    encodeStage_ = "bridge-release-capture";
    if (!succeeded(captureBridgeMutex_->ReleaseSync(1), "Release capture bridge")) {
        return Nv12ConvertResult::Failed;
    }
    encodeStage_ = "bridge-acquire-encoder";

    const HRESULT encoderAcquireHr = encoderBridgeMutex_->AcquireSync(1, acquireTimeoutMs);
    if (encoderAcquireHr == static_cast<HRESULT>(WAIT_TIMEOUT)) {
        std::cerr << "ERROR: Acquire encoder bridge timed out" << std::endl;
        return Nv12ConvertResult::Failed;
    }
    if (!succeeded(encoderAcquireHr, "Acquire encoder bridge")) {
        return Nv12ConvertResult::Failed;
    }
    const auto releaseEncoderBridge = [&]() {
        return succeeded(encoderBridgeMutex_->ReleaseSync(0), "Release encoder bridge");
    };

    D3D11_VIDEO_PROCESSOR_OUTPUT_VIEW_DESC outputViewDesc{};
    outputViewDesc.ViewDimension = D3D11_VPOV_DIMENSION_TEXTURE2D;
    outputViewDesc.Texture2D.MipSlice = 0;

    Microsoft::WRL::ComPtr<ID3D11VideoProcessorOutputView> outputView;
    encodeStage_ = "output-view";
    if (!succeeded(
            videoDevice_->CreateVideoProcessorOutputView(
                outputTexture,
                videoProcessorEnumerator_.Get(),
                &outputViewDesc,
                &outputView),
            "CreateVideoProcessorOutputView")) {
        releaseEncoderBridge();
        return Nv12ConvertResult::Failed;
    }

    D3D11_VIDEO_PROCESSOR_STREAM stream{};
    stream.Enable = TRUE;
    stream.OutputIndex = 0;
    stream.InputFrameOrField = 0;
    stream.PastFrames = 0;
    stream.FutureFrames = 0;
    stream.pInputSurface = bridgeInputView_.Get();

    encodeStage_ = "video-processor-blt";
    const bool converted = succeeded(
        videoContext_->VideoProcessorBlt(
            videoProcessor_.Get(),
            outputView.Get(),
            0,
            1,
            &stream),
        "VideoProcessorBlt");
    encodeStage_ = "bridge-release-encoder";
    const bool released = releaseEncoderBridge();
    return converted && released ? Nv12ConvertResult::Ok : Nv12ConvertResult::Failed;
}

bool MFEncoder::captureDxgiSample(
    ID3D11Texture2D* texture,
    int64_t timestampHns,
    Microsoft::WRL::ComPtr<IMFSample>& outSample) {
    outSample.Reset();
    if (!texture) {
        return false;
    }

    D3D11_TEXTURE2D_DESC desc{};
    texture->GetDesc(&desc);
    if (desc.Width != static_cast<UINT>(width_) ||
        desc.Height != static_cast<UINT>(height_) ||
        desc.Format != DXGI_FORMAT_B8G8R8A8_UNORM) {
        std::cerr << "ERROR: Unexpected WGC DXGI texture format or dimensions" << std::endl;
        return false;
    }

    const StageGuard stageGuard{encodeStage_};

    Microsoft::WRL::ComPtr<IMFSample> sample;
    encodeStage_ = "allocate-sample";
    if (!succeeded(videoSampleAllocator_->AllocateSample(&sample), "Allocate DXGI video sample")) {
        return false;
    }

    Microsoft::WRL::ComPtr<IMFMediaBuffer> buffer;
    if (!succeeded(sample->GetBufferByIndex(0, &buffer), "Get DXGI video buffer")) {
        return false;
    }

    Microsoft::WRL::ComPtr<IMFDXGIBuffer> dxgiBuffer;
    if (!succeeded(buffer.As(&dxgiBuffer), "Query IMFDXGIBuffer")) {
        return false;
    }
    Microsoft::WRL::ComPtr<ID3D11Texture2D> nv12Texture;
    if (!succeeded(
            dxgiBuffer->GetResource(
                __uuidof(ID3D11Texture2D),
                reinterpret_cast<void**>(nv12Texture.GetAddressOf())),
            "IMFDXGIBuffer::GetResource")) {
        return false;
    }
    switch (convertBgraTextureToNv12(texture, nv12Texture.Get())) {
        case Nv12ConvertResult::Ok:
            break;
        case Nv12ConvertResult::Contended:

            return true;
        case Nv12ConvertResult::Failed:
            return false;
    }

    const int64_t sampleDuration = 10'000'000LL / fps_;
    const int64_t sampleTime = nextSampleTime(timestampHns, sampleDuration);

    DWORD maximumLength = 0;
    if (!succeeded(buffer->GetMaxLength(&maximumLength), "IMFMediaBuffer::GetMaxLength(DXGI)")) {
        return false;
    }
    if (!succeeded(
            buffer->SetCurrentLength(maximumLength),
            "IMFMediaBuffer::SetCurrentLength(DXGI)")) {
        return false;
    }

    sample->SetSampleTime(sampleTime);
    sample->SetSampleDuration(sampleDuration);
    outSample = sample;
    return true;
}

bool MFEncoder::captureVideoSample(
    ID3D11Texture2D* texture,
    int64_t timestampHns,
    const BgraFrameView* webcamFrame,
    Microsoft::WRL::ComPtr<IMFSample>& outSample) {
    outSample.Reset();

    const int64_t sampleDuration = 10'000'000LL / fps_;
    const int64_t sampleTime = nextSampleTime(timestampHns, sampleDuration);

    Microsoft::WRL::ComPtr<IMFMediaBuffer> buffer;
    const DWORD frameBytes = static_cast<DWORD>(width_ * height_ * 3 / 2);
    if (!succeeded(MFCreateMemoryBuffer(frameBytes, &buffer), "MFCreateMemoryBuffer")) {
        return false;
    }

    BYTE* data = nullptr;
    DWORD maxLength = 0;
    DWORD currentLength = 0;
    if (!succeeded(buffer->Lock(&data, &maxLength, &currentLength), "IMFMediaBuffer::Lock")) {
        return false;
    }

    const bool copied = copyFrameToBuffer(texture, data, maxLength, webcamFrame);
    buffer->Unlock();
    if (!copied) {
        return false;
    }
    buffer->SetCurrentLength(frameBytes);

    Microsoft::WRL::ComPtr<IMFSample> sample;
    if (!succeeded(MFCreateSample(&sample), "MFCreateSample")) {
        return false;
    }
    sample->AddBuffer(buffer.Get());
    sample->SetSampleTime(sampleTime);
    sample->SetSampleDuration(sampleDuration);

    lastVideoBuffer_ = buffer;
    outSample = sample;
    return true;
}

bool MFEncoder::repeatLastVideoSample(int64_t timestampHns, Microsoft::WRL::ComPtr<IMFSample>& outSample) {
    outSample.Reset();
    if (!lastVideoBuffer_) {
        return false;
    }
    const int64_t sampleDuration = 10'000'000LL / fps_;
    Microsoft::WRL::ComPtr<IMFSample> sample;
    if (!succeeded(MFCreateSample(&sample), "MFCreateSample(repeat)")) {
        return false;
    }

    sample->AddBuffer(lastVideoBuffer_.Get());
    sample->SetSampleTime(nextSampleTime(timestampHns, sampleDuration));
    sample->SetSampleDuration(sampleDuration);
    outSample = sample;
    return true;
}

bool MFEncoder::captureNv12Sample(
    const Nv12FrameView& frame,
    int64_t timestampHns,
    Microsoft::WRL::ComPtr<IMFSample>& outSample) {
    outSample.Reset();

    if (!frame.data || frame.width != width_ || frame.height != height_) {

        std::cerr << "ERROR: NV12 webcam frame does not match the encoder's size" << std::endl;
        return false;
    }

    const int64_t sampleDuration = 10'000'000LL / fps_;
    const int64_t sampleTime = nextSampleTime(timestampHns, sampleDuration);
    const DWORD frameBytes = static_cast<DWORD>(width_ * height_ * 3 / 2);

    Microsoft::WRL::ComPtr<IMFMediaBuffer> buffer;
    if (!succeeded(MFCreateMemoryBuffer(frameBytes, &buffer), "MFCreateMemoryBuffer(webcam NV12)")) {
        return false;
    }

    BYTE* data = nullptr;
    DWORD maxLength = 0;
    DWORD currentLength = 0;
    if (!succeeded(buffer->Lock(&data, &maxLength, &currentLength), "IMFMediaBuffer::Lock(webcam NV12)")) {
        return false;
    }
    if (maxLength < frameBytes) {
        buffer->Unlock();
        std::cerr << "ERROR: Media Foundation webcam NV12 buffer is too small" << std::endl;
        return false;
    }
    std::memcpy(data, frame.data, frameBytes);
    buffer->Unlock();
    buffer->SetCurrentLength(frameBytes);

    Microsoft::WRL::ComPtr<IMFSample> sample;
    if (!succeeded(MFCreateSample(&sample), "MFCreateSample(webcam NV12)")) {
        return false;
    }
    sample->AddBuffer(buffer.Get());
    sample->SetSampleTime(sampleTime);
    sample->SetSampleDuration(sampleDuration);

    outSample = sample;
    return true;
}

bool MFEncoder::captureBgraSample(
    const BgraFrameView& frame,
    int64_t timestampHns,
    Microsoft::WRL::ComPtr<IMFSample>& outSample) {
    outSample.Reset();

    const int64_t sampleDuration = 10'000'000LL / fps_;
    const int64_t sampleTime = nextSampleTime(timestampHns, sampleDuration);

    Microsoft::WRL::ComPtr<IMFMediaBuffer> buffer;
    const DWORD frameBytes = static_cast<DWORD>(width_ * height_ * 3 / 2);
    if (!succeeded(MFCreateMemoryBuffer(frameBytes, &buffer), "MFCreateMemoryBuffer(webcam)")) {
        return false;
    }

    BYTE* data = nullptr;
    DWORD maxLength = 0;
    DWORD currentLength = 0;
    if (!succeeded(buffer->Lock(&data, &maxLength, &currentLength), "IMFMediaBuffer::Lock(webcam)")) {
        return false;
    }

    const bool copied = copyBgraFrameToBuffer(frame, data, maxLength);
    buffer->Unlock();
    if (!copied) {
        return false;
    }
    buffer->SetCurrentLength(frameBytes);

    Microsoft::WRL::ComPtr<IMFSample> sample;
    if (!succeeded(MFCreateSample(&sample), "MFCreateSample(webcam)")) {
        return false;
    }
    sample->AddBuffer(buffer.Get());
    sample->SetSampleTime(sampleTime);
    sample->SetSampleDuration(sampleDuration);

    outSample = sample;
    return true;
}

bool MFEncoder::submitVideoSample(IMFSample* sample) {
    if (!sample) {
        return false;
    }

    std::scoped_lock writerLock(writerMutex_);
    if (!sinkWriter_ || finalized_) {
        return false;
    }

    LONGLONG pendingTime = 0;
    LONGLONG nextTime = 0;
    if (pendingVideoSample_ && SUCCEEDED(pendingVideoSample_->GetSampleTime(&pendingTime)) &&
        SUCCEEDED(sample->GetSampleTime(&nextTime)) && nextTime > pendingTime) {
        pendingVideoSample_->SetSampleDuration(nextTime - pendingTime);
    }
    const bool written = writePendingVideoSample();
    pendingVideoSample_ = sample;
    return written;
}

bool MFEncoder::writePendingVideoSample() {
    if (!pendingVideoSample_) {
        return true;
    }
    encodeStage_ = "write-sample";
    const bool written =
        succeeded(sinkWriter_->WriteSample(videoStreamIndex_, pendingVideoSample_.Get()), "WriteSample");
    encodeStage_ = "idle";
    pendingVideoSample_.Reset();
    return written;
}

bool MFEncoder::writeAudio(const BYTE* data, DWORD byteCount, int64_t timestampHns, int64_t durationHns) {
    std::scoped_lock writerLock(writerMutex_);
    if (!sinkWriter_ || finalized_ || !hasAudioStream_) {
        return false;
    }
    if (!data || byteCount == 0 || durationHns <= 0) {
        return true;
    }

    Microsoft::WRL::ComPtr<IMFMediaBuffer> buffer;
    if (!succeeded(MFCreateMemoryBuffer(byteCount, &buffer), "MFCreateMemoryBuffer(audio)")) {
        return false;
    }

    BYTE* destination = nullptr;
    DWORD maxLength = 0;
    DWORD currentLength = 0;
    if (!succeeded(buffer->Lock(&destination, &maxLength, &currentLength),
                   "IMFMediaBuffer::Lock(audio)")) {
        return false;
    }
    if (maxLength < byteCount) {
        buffer->Unlock();
        std::cerr << "ERROR: Media Foundation audio buffer is too small" << std::endl;
        return false;
    }
    std::memcpy(destination, data, byteCount);
    buffer->Unlock();
    buffer->SetCurrentLength(byteCount);

    Microsoft::WRL::ComPtr<IMFSample> sample;
    if (!succeeded(MFCreateSample(&sample), "MFCreateSample(audio)")) {
        return false;
    }
    sample->AddBuffer(buffer.Get());
    sample->SetSampleTime(std::max<int64_t>(0, timestampHns));
    sample->SetSampleDuration(durationHns);

    audioStage_ = "write-audio";
    const bool written =
        succeeded(sinkWriter_->WriteSample(audioStreamIndex_, sample.Get()), "WriteSample(audio)");
    audioStage_ = "idle";
    return written;
}

bool MFEncoder::finalizeSinkWriter() {
    if (std::strcmp(videoEncoderRuntime_, kVideoEncoderRuntimeHardware) != 0) {
        return succeeded(sinkWriter_->Finalize(), "SinkWriter::Finalize");
    }

    auto result = std::make_shared<std::promise<HRESULT>>();
    std::future<HRESULT> done = result->get_future();
    std::thread worker([writer = sinkWriter_, result] {
        const HRESULT comHr = CoInitializeEx(nullptr, COINIT_MULTITHREADED);
        result->set_value(writer->Finalize());
        if (SUCCEEDED(comHr)) {
            CoUninitialize();
        }
    });

    auto readProgress = [&](ULONGLONG& progress, bool& owesFrames) {
        MF_SINK_WRITER_STATISTICS stats{};
        stats.cb = sizeof(stats);
        if (FAILED(sinkWriter_->GetStatistics(videoStreamIndex_, &stats))) {
            return false;
        }
        progress = stats.qwNumSamplesEncoded + stats.qwNumSamplesProcessed + stats.qwByteCountProcessed;
        owesFrames = stats.qwNumSamplesEncoded < stats.qwNumSamplesReceived;
        return true;
    };
    ULONGLONG lastProgress = 0;
    bool owesFrames = false;
    bool watching = readProgress(lastProgress, owesFrames);
    auto lastChange = std::chrono::steady_clock::now();
    while (done.wait_for(std::chrono::milliseconds(100)) != std::future_status::ready) {
        ULONGLONG progress = 0;
        if (!watching || !readProgress(progress, owesFrames)) {
            watching = false;
            continue;
        }
        const auto now = std::chrono::steady_clock::now();
        if (progress != lastProgress || !owesFrames) {
            lastProgress = progress;
            lastChange = now;
        } else if (now - lastChange >= kHardwareFinalizeStallMs) {
            hardwareEncoderStalled_ = true;

            worker.detach();
            std::cerr << "ERROR: The hardware H.264 encoder stopped producing output and its "
                      << "Finalize() did not complete; abandoning it." << std::endl;
            return false;
        }
    }

    worker.join();
    return succeeded(done.get(), "SinkWriter::Finalize");
}

bool MFEncoder::hardwareEncoderStalled() const {
    return hardwareEncoderStalled_;
}

bool MFEncoder::finalize() {
    std::scoped_lock writerLock(writerMutex_);
    if (finalized_) {
        return true;
    }

    finalized_ = true;
    bool ok = true;
    if (sinkWriter_) {

        ok = writePendingVideoSample();
        ok = finalizeSinkWriter() && ok;
        if (hardwareEncoderStalled_) {

            return false;
        }
    }
    pendingVideoSample_.Reset();
    releaseSinkWriter();
    stagingTexture_.Reset();
    scaleOutputView_.Reset();
    scaleInputView_.Reset();
    scaleOutputTexture_.Reset();
    scaleInputTexture_.Reset();

    releaseDxgiPipeline();
    captureContext_.Reset();
    captureDevice_.Reset();
    context_.Reset();
    device_.Reset();
    MFShutdown();
    return ok;
}
