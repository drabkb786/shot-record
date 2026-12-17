#pragma once

#include <Windows.h>
#include <d3d11.h>
#include <mfapi.h>
#include <mfidl.h>
#include <mfreadwrite.h>
#include <wrl/client.h>

#include <atomic>
#include <cstdint>
#include <mutex>
#include <string>
#include <vector>

struct BgraFrameView {
    const BYTE* data = nullptr;
    int width = 0;
    int height = 0;
};

struct Nv12FrameView {
    const BYTE* data = nullptr;
    int width = 0;
    int height = 0;
};

void convertBgraToNv12Bt709(const BYTE* bgra, int stride, int width, int height, BYTE* nv12);

struct FrameSize {
    int width = 0;
    int height = 0;
};

FrameSize fitH264FrameSize(int width, int height, int fps);

struct AudioInputFormat {
    GUID subtype = MFAudioFormat_PCM;
    UINT32 sampleRate = 0;
    UINT32 channels = 0;
    UINT32 bitsPerSample = 0;
    UINT32 blockAlign = 0;
    UINT32 avgBytesPerSec = 0;
};

class Presenter;

struct MFEncoderOptions {
    Presenter* presenter = nullptr;
    int keyBackground = 0;
    int cameraCorner = 0;
    bool preferSoftwareEncoder = false;
    bool injectDefaultSinkWriterFailureOnce = false;

    bool skipAacRateSnap = false;

    bool injectAacRateProbe = false;

    bool useDxgiInput = false;

    int sourceWidth = 0;
    int sourceHeight = 0;
};

constexpr const char* kVideoEncoderSelectionDefault = "default";
constexpr const char* kVideoEncoderSelectionSoftwarePreferred = "software-preferred";
constexpr const char* kVideoEncoderSelectionSoftwareFallback = "software-fallback";

constexpr const char* kVideoEncoderRuntimeHardware = "hardware";
constexpr const char* kVideoEncoderRuntimeSoftware = "software";

constexpr const char* kVideoEncoderRuntimeUnknown = "unknown";

constexpr const char* kContainerFormatFragmentedMp4 = "fragmented-mp4";
constexpr const char* kContainerFormatMp4 = "mp4";

class MFEncoder {
public:
    MFEncoder() = default;
    ~MFEncoder();

    MFEncoder(const MFEncoder&) = delete;
    MFEncoder& operator=(const MFEncoder&) = delete;

    bool initialize(
        const std::wstring& outputPath,
        int width,
        int height,
        int fps,
        int bitrate,
        ID3D11Device* device,
        ID3D11DeviceContext* context,
        const AudioInputFormat* audioFormat = nullptr,
        MFEncoderOptions options = {});

    bool captureVideoSample(
        ID3D11Texture2D* texture,
        int64_t timestampHns,
        const BgraFrameView* webcamFrame,
        Microsoft::WRL::ComPtr<IMFSample>& outSample);

    bool repeatLastVideoSample(int64_t timestampHns, Microsoft::WRL::ComPtr<IMFSample>& outSample);
    bool captureDxgiSample(
        ID3D11Texture2D* texture,
        int64_t timestampHns,
        Microsoft::WRL::ComPtr<IMFSample>& outSample);
    bool captureNv12Sample(
        const Nv12FrameView& frame,
        int64_t timestampHns,
        Microsoft::WRL::ComPtr<IMFSample>& outSample);
    bool captureBgraSample(
        const BgraFrameView& frame,
        int64_t timestampHns,
        Microsoft::WRL::ComPtr<IMFSample>& outSample);
    bool submitVideoSample(IMFSample* sample);
    bool writeAudio(const BYTE* data, DWORD byteCount, int64_t timestampHns, int64_t durationHns);
    bool finalize();

    bool hardwareEncoderStalled() const;
    const char* videoEncoderSelection() const;

    const char* videoEncoderRuntime() const;

    const char* containerFormat() const;

    bool usesDxgiInput() const;

    const char* encodeStage() const;
    const char* audioStage() const;

private:

    enum class Nv12ConvertResult {
        Ok,
        Contended,
        Failed,
    };

    bool initializeDxgiPipeline();
    void releaseDxgiPipeline();
    bool initializeDxgiEncodingDevice();
    bool initializeVideoProcessor();
    bool initializeBridgeTexture();
    bool initializeSampleAllocator(IMFMediaType* inputType);
    bool initializeScaler();
    bool scaleFrame(ID3D11Texture2D* texture);
    void applyHardwareRateControl(int bitrate);
    int64_t nextSampleTime(int64_t timestampHns, int64_t sampleDuration);
    Nv12ConvertResult convertBgraTextureToNv12(
        ID3D11Texture2D* texture,
        ID3D11Texture2D* outputTexture);
    bool ensureStagingTexture(ID3D11Texture2D* texture);
    bool copyFrameToBuffer(
        ID3D11Texture2D* texture,
        BYTE* destination,
        DWORD destinationSize,
        const BgraFrameView* webcamFrame);
    bool copyBgraFrameToBuffer(const BgraFrameView& frame, BYTE* destination, DWORD destinationSize);

    bool configureAudioStream(const AudioInputFormat& audioFormat, const MFEncoderOptions& options);
    void releaseSinkWriter();

    bool writePendingVideoSample();

    bool finalizeSinkWriter();

    Microsoft::WRL::ComPtr<IMFSinkWriter> sinkWriter_;

    Microsoft::WRL::ComPtr<IMFMediaSink> mediaSink_;
    Microsoft::WRL::ComPtr<IMFByteStream> byteStream_;
    Microsoft::WRL::ComPtr<ID3D11Device> device_;
    Microsoft::WRL::ComPtr<ID3D11DeviceContext> context_;
    Microsoft::WRL::ComPtr<ID3D11Device> captureDevice_;
    Microsoft::WRL::ComPtr<ID3D11DeviceContext> captureContext_;
    Microsoft::WRL::ComPtr<ID3D11Texture2D> captureBridgeTexture_;
    Microsoft::WRL::ComPtr<IDXGIKeyedMutex> captureBridgeMutex_;
    Microsoft::WRL::ComPtr<ID3D11Texture2D> encoderBridgeTexture_;
    Microsoft::WRL::ComPtr<IDXGIKeyedMutex> encoderBridgeMutex_;
    Microsoft::WRL::ComPtr<ID3D11VideoProcessorInputView> bridgeInputView_;
    Microsoft::WRL::ComPtr<ID3D11Texture2D> stagingTexture_;
    Microsoft::WRL::ComPtr<IMFDXGIDeviceManager> dxgiDeviceManager_;
    Microsoft::WRL::ComPtr<IMFVideoSampleAllocatorEx> videoSampleAllocator_;
    Microsoft::WRL::ComPtr<ID3D11VideoDevice> videoDevice_;
    Microsoft::WRL::ComPtr<ID3D11VideoContext> videoContext_;
    Microsoft::WRL::ComPtr<ID3D11VideoProcessorEnumerator> videoProcessorEnumerator_;
    Microsoft::WRL::ComPtr<ID3D11VideoProcessor> videoProcessor_;
    UINT dxgiResetToken_ = 0;

    Microsoft::WRL::ComPtr<ID3D11Texture2D> scaleInputTexture_;
    Microsoft::WRL::ComPtr<ID3D11Texture2D> scaleOutputTexture_;
    Microsoft::WRL::ComPtr<ID3D11VideoProcessorInputView> scaleInputView_;
    Microsoft::WRL::ComPtr<ID3D11VideoProcessorOutputView> scaleOutputView_;

    std::mutex writerMutex_;

    std::mutex timestampMutex_;

    std::atomic<const char*> encodeStage_{"idle"};
    std::atomic<const char*> audioStage_{"idle"};
    DWORD videoStreamIndex_ = 0;
    DWORD audioStreamIndex_ = 0;
    bool hasAudioStream_ = false;

    std::vector<BYTE> bgraScratch_;
    Microsoft::WRL::ComPtr<IMFMediaBuffer> lastVideoBuffer_;

    Microsoft::WRL::ComPtr<IMFSample> pendingVideoSample_;
    Presenter* presenter_ = nullptr;
    int background_ = 0;
    int cameraCorner_ = 0;
    int width_ = 0;
    int height_ = 0;
    int sourceWidth_ = 0;
    int sourceHeight_ = 0;
    int fps_ = 60;
    int64_t firstTimestampHns_ = -1;
    int64_t lastTimestampHns_ = -1;
    bool finalized_ = false;
    bool hardwareEncoderStalled_ = false;
    bool useDxgiInput_ = false;
    const char* videoEncoderSelection_ = kVideoEncoderSelectionDefault;
    const char* videoEncoderRuntime_ = kVideoEncoderRuntimeUnknown;
    const char* containerFormat_ = kContainerFormatMp4;
};
