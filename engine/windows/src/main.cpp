#include "audio_sample_utils.h"
#include "desktop_icon_cover.h"
#include "dpi_awareness.h"
#include "frame_slot_clock.h"
#include "realtime_scheduling.h"
#include "mf_encoder.h"
#include "monitor_utils.h"
#include "wasapi_device_watcher.h"
#include "wasapi_loopback_capture.h"
#include "wasapi_render_keepalive.h"
#include "frame_visibility.h"
#include "webcam_capture.h"
#include "webcam_preview.h"
#include "capture_session.h"
#include "capture_area.h"
#include "presenter.h"
#include "recording_tracks.h"
#include "replay.h"

#include <winrt/Windows.Foundation.h>

#include <algorithm>
#include <atomic>
#include <chrono>
#include <condition_variable>
#include <cctype>
#include <cstdint>
#include <functional>
#include <iostream>
#include <memory>
#include <mutex>
#include <ratio>
#include <string>
#include <string_view>
#include <thread>

namespace {

struct CaptureConfig {
    int schemaVersion = 1;
    int64_t displayId = 0;
    int64_t recordingId = 0;
    std::string sourceType = "display";
    std::string sourceId;
    std::string windowHandle;
    std::string outputPath;
    std::string webcamOutputPath;
    std::string webcamPreviewPath;
    int fps = 60;
    int width = 0;
    int height = 0;
    MonitorBounds bounds{};
    bool hasDisplayBounds = false;
    bool captureSystemAudio = false;
    bool captureMic = false;
    bool captureCursor = false;
    bool webcamEnabled = false;
    bool preferSoftwareEncoder = false;

    std::string softwareEncoderAdapters;
    bool hideDesktopIcons = false;
    std::string microphoneDeviceId;
    std::string microphoneDeviceName;
    double microphoneGain = 1.0;
    std::string webcamDeviceId;
    std::string webcamDeviceName;
    std::string webcamDirectShowClsid;
    int webcamWidth = 0;
    int webcamHeight = 0;
    int webcamFps = 0;
};

struct CaptureControl {
    std::atomic<bool> stopRequested = false;
    std::atomic<bool> paused = false;
    std::mutex mutex;
    std::condition_variable cv;

    std::mutex stopMutex;
    std::condition_variable stopCv;
    std::chrono::steady_clock::time_point pauseStartedAt;
    std::chrono::steady_clock::duration totalPausedDuration{};

    std::chrono::steady_clock::time_point recordingStartedAt;

    int64_t pausedDurationHns() {
        std::scoped_lock lock(mutex);
        auto total = totalPausedDuration;
        if (paused.load()) {
            total += std::chrono::steady_clock::now() - pauseStartedAt;
        }
        return std::chrono::duration_cast<std::chrono::nanoseconds>(total).count() / 100;
    }

    void setPaused(bool nextPaused) {
        std::scoped_lock lock(mutex);
        if (nextPaused == paused.load()) {
            return;
        }
        if (nextPaused) {
            pauseStartedAt = std::chrono::steady_clock::now();
        } else {
            totalPausedDuration += std::chrono::steady_clock::now() - pauseStartedAt;
        }
        paused = nextPaused;
    }

    void requestStop() {
        {
            std::scoped_lock lock(stopMutex);
            stopRequested = true;
        }

        stopCv.notify_all();

        cv.notify_all();
    }

    void waitForStop(bool setupTest) {
        std::unique_lock lock(stopMutex);
        if (setupTest) {
            if (!stopCv.wait_until(lock, recordingStartedAt + std::chrono::seconds(8),
                    [&] { return stopRequested.load(); })) {
                lock.unlock();
                requestStop();
            }
        } else {
            stopCv.wait(lock, [&] { return stopRequested.load(); });
        }
    }
};

int readEnvInt(const char* name, int fallback) {
    char raw[32]{};
    const DWORD length = GetEnvironmentVariableA(name, raw, static_cast<DWORD>(sizeof(raw)));
    if (length == 0 || length >= sizeof(raw)) {
        return fallback;
    }

    try {
        return std::stoi(raw);
    } catch (...) {
        return fallback;
    }
}

bool useLegacyFrameCallback() {
    return readEnvInt("OPENSCREEN_WGC_LEGACY_FRAME_CALLBACK", 0) != 0;
}

std::wstring utf8ToWide(const std::string& value) {
    if (value.empty()) {
        return {};
    }

    const int size = MultiByteToWideChar(CP_UTF8, 0, value.data(), static_cast<int>(value.size()), nullptr, 0);
    std::wstring result(static_cast<size_t>(size), L'\0');
    MultiByteToWideChar(CP_UTF8, 0, value.data(), static_cast<int>(value.size()), result.data(), size);
    return result;
}

std::string wideToUtf8(const std::wstring& value) {
    if (value.empty()) {
        return {};
    }

    const int size = WideCharToMultiByte(CP_UTF8, 0, value.data(), static_cast<int>(value.size()), nullptr, 0, nullptr, nullptr);
    std::string result(static_cast<size_t>(size), '\0');
    WideCharToMultiByte(CP_UTF8, 0, value.data(), static_cast<int>(value.size()), result.data(), size, nullptr, nullptr);
    return result;
}

std::string jsonEscape(const std::string& value) {
    std::string result;
    result.reserve(value.size());
    for (const char c : value) {
        switch (c) {
            case '\\':
                result += "\\\\";
                break;
            case '"':
                result += "\\\"";
                break;
            case '\n':
                result += "\\n";
                break;
            case '\r':
                result += "\\r";
                break;
            case '\t':
                result += "\\t";
                break;
            default:
                result.push_back(c);
                break;
        }
    }
    return result;
}

std::string formatLuid(const LUID& luid) {
    return std::to_string(luid.HighPart) + ":" + std::to_string(luid.LowPart);
}

std::string reportCaptureAdapters(ID3D11Device* device, HMONITOR targetMonitor) {
    if (!device) {
        return {};
    }

    Microsoft::WRL::ComPtr<IDXGIDevice> dxgiDevice;
    if (FAILED(device->QueryInterface(IID_PPV_ARGS(&dxgiDevice)))) {
        return {};
    }
    Microsoft::WRL::ComPtr<IDXGIAdapter> deviceAdapter;
    if (FAILED(dxgiDevice->GetAdapter(&deviceAdapter))) {
        return {};
    }
    DXGI_ADAPTER_DESC deviceDesc{};
    if (FAILED(deviceAdapter->GetDesc(&deviceDesc))) {
        return {};
    }
    const std::string deviceAdapterName = wideToUtf8(deviceDesc.Description);

    Microsoft::WRL::ComPtr<IDXGIFactory1> factory;
    if (FAILED(deviceAdapter->GetParent(IID_PPV_ARGS(&factory)))) {
        return deviceAdapterName;
    }

    std::wstring monitorAdapterName;
    std::string monitorAdapterLuid;
    bool monitorAdapterFound = false;
    bool sameAdapter = false;

    bool enumerationUnavailable = false;

    for (UINT adapterIndex = 0;; ++adapterIndex) {
        Microsoft::WRL::ComPtr<IDXGIAdapter1> adapter;
        if (FAILED(factory->EnumAdapters1(adapterIndex, &adapter)) || !adapter) {
            break;
        }
        for (UINT outputIndex = 0;; ++outputIndex) {
            Microsoft::WRL::ComPtr<IDXGIOutput> output;

            const HRESULT outputHr = adapter->EnumOutputs(outputIndex, &output);
            if (outputHr == DXGI_ERROR_NOT_CURRENTLY_AVAILABLE) {
                enumerationUnavailable = true;
                break;
            }
            if (FAILED(outputHr) || !output) {
                break;
            }
            DXGI_OUTPUT_DESC outputDesc{};
            if (FAILED(output->GetDesc(&outputDesc)) || outputDesc.Monitor != targetMonitor) {
                continue;
            }
            DXGI_ADAPTER_DESC1 adapterDesc{};
            if (FAILED(adapter->GetDesc1(&adapterDesc))) {
                continue;
            }
            monitorAdapterName = adapterDesc.Description;
            monitorAdapterLuid = formatLuid(adapterDesc.AdapterLuid);
            monitorAdapterFound = true;

            sameAdapter = adapterDesc.AdapterLuid.LowPart == deviceDesc.AdapterLuid.LowPart &&
                adapterDesc.AdapterLuid.HighPart == deviceDesc.AdapterLuid.HighPart;
        }
        if (monitorAdapterFound) {
            break;
        }
    }

    std::cout << "{\"event\":\"capture-adapter\",\"schemaVersion\":2,\"deviceAdapter\":\""
              << jsonEscape(wideToUtf8(deviceDesc.Description)) << "\",\"deviceLuid\":\""
              << formatLuid(deviceDesc.AdapterLuid) << "\",\"monitorAdapter\":";
    if (monitorAdapterFound) {
        std::cout << "\"" << jsonEscape(wideToUtf8(monitorAdapterName)) << "\",\"monitorLuid\":\""
                  << monitorAdapterLuid << "\",\"monitorLookup\":\"ok\",\"sameAdapter\":"
                  << (sameAdapter ? "true" : "false");
    } else if (enumerationUnavailable) {

        std::cout << "null,\"monitorLuid\":null,\"monitorLookup\":\"unavailable\",\"sameAdapter\":null";
    } else {

        std::cout << "null,\"monitorLuid\":null,\"monitorLookup\":\"no-output-claims-it\",\"sameAdapter\":null";
    }
    std::cout << "}" << std::endl;

    for (UINT adapterIndex = 0;; ++adapterIndex) {
        Microsoft::WRL::ComPtr<IDXGIAdapter1> adapter;
        if (FAILED(factory->EnumAdapters1(adapterIndex, &adapter)) || !adapter) {
            break;
        }
        DXGI_ADAPTER_DESC1 desc{};
        if (FAILED(adapter->GetDesc1(&desc))) {
            continue;
        }
        std::cerr << "[adapters] " << adapterIndex << " luid=" << formatLuid(desc.AdapterLuid)
                  << " \"" << wideToUtf8(desc.Description) << "\"";
        UINT outputCount = 0;
        bool outputsUnavailable = false;
        for (UINT outputIndex = 0;; ++outputIndex) {
            Microsoft::WRL::ComPtr<IDXGIOutput> output;
            const HRESULT outputHr = adapter->EnumOutputs(outputIndex, &output);
            if (outputHr == DXGI_ERROR_NOT_CURRENTLY_AVAILABLE) {
                outputsUnavailable = true;
                break;
            }
            if (FAILED(outputHr) || !output) {
                break;
            }
            DXGI_OUTPUT_DESC outputDesc{};
            if (SUCCEEDED(output->GetDesc(&outputDesc))) {
                std::cerr << (outputCount == 0 ? " outputs=" : ",") << wideToUtf8(outputDesc.DeviceName)
                          << (outputDesc.Monitor == targetMonitor ? "(captured)" : "");
            }
            ++outputCount;
        }
        if (outputsUnavailable) {

            std::cerr << " outputs=unavailable";
        } else if (outputCount == 0) {
            std::cerr << " outputs=none";
        }
        std::cerr << std::endl;
    }
    return deviceAdapterName;
}

bool findBool(const std::string& json, const std::string& key, bool fallback) {
    auto pos = json.find("\"" + key + "\"");
    if (pos == std::string::npos) {
        return fallback;
    }
    pos = json.find(':', pos);
    if (pos == std::string::npos) {
        return fallback;
    }
    pos += 1;
    while (pos < json.size() && std::isspace(static_cast<unsigned char>(json[pos]))) {
        pos += 1;
    }
    if (json.compare(pos, 4, "true") == 0) {
        return true;
    }
    if (json.compare(pos, 5, "false") == 0) {
        return false;
    }
    return fallback;
}

int64_t findInt64(const std::string& json, const std::string& key, int64_t fallback) {
    auto pos = json.find("\"" + key + "\"");
    if (pos == std::string::npos) {
        return fallback;
    }
    pos = json.find(':', pos);
    if (pos == std::string::npos) {
        return fallback;
    }
    pos += 1;
    while (pos < json.size() && std::isspace(static_cast<unsigned char>(json[pos]))) {
        pos += 1;
    }
    try {
        return std::stoll(json.substr(pos));
    } catch (...) {
        return fallback;
    }
}

int findInt(const std::string& json, const std::string& key, int fallback) {
    return static_cast<int>(findInt64(json, key, fallback));
}

double findDouble(const std::string& json, const std::string& key, double fallback) {
    auto pos = json.find("\"" + key + "\"");
    if (pos == std::string::npos) {
        return fallback;
    }
    pos = json.find(':', pos);
    if (pos == std::string::npos) {
        return fallback;
    }
    pos += 1;
    while (pos < json.size() && std::isspace(static_cast<unsigned char>(json[pos]))) {
        pos += 1;
    }
    try {
        return std::stod(json.substr(pos));
    } catch (...) {
        return fallback;
    }
}

std::string findString(const std::string& json, const std::string& key) {
    auto pos = json.find("\"" + key + "\"");
    if (pos == std::string::npos) {
        return {};
    }
    pos = json.find(':', pos);
    if (pos == std::string::npos) {
        return {};
    }
    pos += 1;
    while (pos < json.size() && std::isspace(static_cast<unsigned char>(json[pos]))) {
        pos += 1;
    }
    if (pos >= json.size() || json[pos] != '"') {
        return {};
    }
    pos += 1;

    std::string result;
    while (pos < json.size()) {
        const char c = json[pos++];
        if (c == '"') {
            break;
        }
        if (c == '\\' && pos < json.size()) {
            const char escaped = json[pos++];
            switch (escaped) {
                case '\\':
                case '"':
                case '/':
                    result.push_back(escaped);
                    break;
                case 'n':
                    result.push_back('\n');
                    break;
                case 'r':
                    result.push_back('\r');
                    break;
                case 't':
                    result.push_back('\t');
                    break;
                default:
                    result.push_back(escaped);
                    break;
            }
            continue;
        }
        result.push_back(c);
    }
    return result;
}

std::string parseWindowHandleFromSourceId(const std::string& sourceId) {
    constexpr char prefix[] = "window:";
    if (sourceId.rfind(prefix, 0) != 0) {
        return {};
    }

    const size_t start = sizeof(prefix) - 1;
    const size_t end = sourceId.find(':', start);
    const std::string handle = sourceId.substr(start, end == std::string::npos ? std::string::npos : end - start);
    return handle.empty() ? std::string{} : handle;
}

HWND parseWindowHandle(const std::string& value) {
    if (value.empty()) {
        return nullptr;
    }

    try {
        size_t parsed = 0;
        const int base = value.rfind("0x", 0) == 0 || value.rfind("0X", 0) == 0 ? 16 : 10;
        const uint64_t handleValue = std::stoull(value, &parsed, base);
        if (parsed != value.size() || handleValue == 0) {
            return nullptr;
        }
        return reinterpret_cast<HWND>(static_cast<uintptr_t>(handleValue));
    } catch (...) {
        return nullptr;
    }
}

bool parseConfig(const std::string& json, CaptureConfig& config) {
    config.schemaVersion = findInt(json, "schemaVersion", 1);
    if (config.outputPath.empty()) {
        return false;
    }

    config.recordingId = findInt64(json, "recordingId", 0);
    config.sourceType = findString(json, "sourceType");
    if (config.sourceType.empty()) {
        config.sourceType = "display";
    }
    config.sourceId = findString(json, "sourceId");
    config.windowHandle = findString(json, "windowHandle");
    if (config.windowHandle.empty()) {
        config.windowHandle = parseWindowHandleFromSourceId(config.sourceId);
    }
    config.displayId = findInt64(json, "displayId", 0);
    config.fps = std::clamp(findInt(json, "fps", 60), 1, 120);
    config.width = findInt(json, "videoWidth", findInt(json, "width", 0));
    config.height = findInt(json, "videoHeight", findInt(json, "height", 0));
    config.bounds.x = findInt(json, "displayX", 0);
    config.bounds.y = findInt(json, "displayY", 0);
    config.bounds.width = findInt(json, "displayW", 0);
    config.bounds.height = findInt(json, "displayH", 0);
    config.hasDisplayBounds = findBool(json, "hasDisplayBounds", false);
    config.captureSystemAudio = findBool(json, "captureSystemAudio", false);
    config.captureMic = findBool(json, "captureMic", false);
    config.captureCursor = findBool(json, "captureCursor", false);
    config.webcamEnabled = findBool(json, "webcamEnabled", false);
    config.preferSoftwareEncoder = findBool(json, "preferSoftwareEncoder", false);
    config.softwareEncoderAdapters = findString(json, "softwareEncoderAdapters");
    config.hideDesktopIcons = findBool(json, "hideDesktopIcons", false);
    config.microphoneDeviceId = findString(json, "microphoneDeviceId");
    config.microphoneDeviceName = findString(json, "microphoneDeviceName");
    config.microphoneGain = findDouble(json, "microphoneGain", 1.0);
    config.webcamDeviceId = findString(json, "webcamDeviceId");
    config.webcamDeviceName = findString(json, "webcamDeviceName");
    config.webcamDirectShowClsid = findString(json, "webcamDirectShowClsid");
    config.webcamOutputPath = findString(json, "webcamPath");
    config.webcamPreviewPath = findString(json, "webcamPreviewPath");
    config.webcamWidth = findInt(json, "webcamWidth", 0);
    config.webcamHeight = findInt(json, "webcamHeight", 0);
    config.webcamFps = findInt(json, "webcamFps", 0);
    return true;
}

void readCaptureCommands(CaptureControl& control, const std::function<void(bool)>& onPauseChanged,
                         const std::function<void(const std::string&)>& extra) {
    std::string line;
    while (std::getline(std::cin, line)) {
        if (line.rfind("\xEF\xBB\xBF", 0) == 0) line.erase(0, 3);

        while (!line.empty() && (line.back() == '\r' || line.back() == '\n')) {
            line.pop_back();
        }
        if (line == "stop" || line == "q" || line == "quit") {

            std::cerr << "[stop-timing] step=command-received elapsed_ms=0" << std::endl;
            control.requestStop();
            return;
        }
        if (line == "pause") {
            control.setPaused(true);
            onPauseChanged(true);
            std::cout << "{\"event\":\"recording-paused\",\"schemaVersion\":2}" << std::endl;
            control.cv.notify_all();
            continue;
        }
        if (line == "resume") {
            control.setPaused(false);
            onPauseChanged(false);
            std::cout << "{\"event\":\"recording-resumed\",\"schemaVersion\":2}" << std::endl;
            control.cv.notify_all();
            continue;
        }
        if (!control.stopRequested) extra(line);
    }

    std::cerr << "[stop-timing] step=stdin-eof elapsed_ms=0" << std::endl;
    control.requestStop();
}

}

int applyEffects(const wchar_t* input,const wchar_t* output,const wchar_t* path);
int editVideo(int argc, wchar_t* argv[]);
int remuxRecording(const wchar_t* input, const wchar_t* output);
int verifyMedia(const wchar_t* path, bool full);

int wmain(int argc, wchar_t* argv[]) {

    if (!enablePerMonitorV2DpiAwareness()) {
        std::cerr << "ERROR: Could not enable per-monitor-v2 DPI awareness" << std::endl;
        return 1;
    }
    const HighResolutionTiming highResolutionTiming;

    if (argc < 2) {
        std::cerr << "ERROR: Missing JSON config argument" << std::endl;
        return 1;
    }

    winrt::init_apartment(winrt::apartment_type::multi_threaded);

    if (argc == 2 && wcscmp(argv[1], L"--devices") == 0) {
        WasapiLoopbackCapture::listEndpoints();
        return 0;
    }
    if ((argc == 3 && wcscmp(argv[1], L"--duration") == 0) ||
        (argc == 5 && wcscmp(argv[1], L"--frames") == 0) ||
        (argc == 6 && wcscmp(argv[1], L"--trim") == 0)) return editVideo(argc, argv);
    if (argc == 5 && wcscmp(argv[1], L"--effects") == 0) return applyEffects(argv[2], argv[3], argv[4]);
    if (argc == 4 && wcscmp(argv[1], L"--remux") == 0) return remuxRecording(argv[2], argv[3]);
    if (argc != 3) return 1;
    if (wcscmp(argv[1], L"--verify") == 0 || wcscmp(argv[1], L"--decode") == 0) {
        return verifyMedia(argv[2], wcscmp(argv[1], L"--decode") == 0);
    }
    const auto request = wideToUtf8(argv[1]);
    CaptureArea area{findBool(request, "isArea", false), findInt(request, "areaX", 0),
        findInt(request, "areaY", 0), findInt(request, "areaWidth", 0), findInt(request, "areaHeight", 0)};
    CaptureConfig config;
    config.outputPath = wideToUtf8(argv[2]);
    if (!parseConfig(wideToUtf8(argv[1]), config)) {
        std::cerr << "ERROR: Failed to parse config JSON" << std::endl;
        return 1;
    }

    char injectDefaultSinkWriterFailure[2]{};
    const DWORD injectDefaultSinkWriterFailureLength = GetEnvironmentVariableA(
        "OPENSCREEN_WGC_TEST_INJECT_DEFAULT_SINK_WRITER_FAILURE_ONCE",
        injectDefaultSinkWriterFailure,
        static_cast<DWORD>(sizeof(injectDefaultSinkWriterFailure)));
    const bool injectDefaultSinkWriterFailureOnce =
        injectDefaultSinkWriterFailureLength == 1 &&
        injectDefaultSinkWriterFailure[0] == '1';

    const int testStallReadbackMs =
        std::max(0, readEnvInt("OPENSCREEN_WGC_TEST_STALL_READBACK_MS", 0));

    const int testStallFrameCallbackMs =
        std::max(0, readEnvInt("OPENSCREEN_WGC_TEST_STALL_FRAME_CALLBACK_MS", 0));

    std::cout << "{\"event\":\"ready\",\"schemaVersion\":2}" << std::endl;

    DesktopIconCover desktopIconCover;
    CaptureSession session;
    HMONITOR capturedMonitor = nullptr;
    if (config.sourceType == "display") {
        HMONITOR monitor = findMonitorForCapture(
            config.displayId,
            config.hasDisplayBounds ? &config.bounds : nullptr);
        if (!monitor) {
            std::cerr << "ERROR: Could not resolve monitor" << std::endl;
            return 1;
        }
        capturedMonitor = monitor;
        if (!session.initialize(monitor, config.fps, config.captureCursor)) {
            std::cerr << "ERROR: Failed to initialize display capture: Windows Graphics Capture "
                         "was refused and DXGI Desktop Duplication could not start either"
                      << std::endl;
            return 1;
        }

        if (config.hideDesktopIcons && !desktopIconCover.show(monitor)) {
            std::cerr << "WARNING: Desktop icons stay visible in this recording" << std::endl;
        }
    } else if (config.sourceType == "window") {
        HWND window = parseWindowHandle(config.windowHandle);
        DWORD owner = 0;
        if (!window || !IsWindow(window) || !GetWindowThreadProcessId(window, &owner) ||
            owner != static_cast<DWORD>(findInt64(wideToUtf8(argv[1]), "ownerPid", 0))) {
            std::cerr << "ERROR: Native window capture requires a valid HWND" << std::endl;
            return 1;
        }

        capturedMonitor = MonitorFromWindow(window, MONITOR_DEFAULTTONEAREST);

        const bool includeSecondaryWindows =
            readEnvInt("OPENSCREEN_WGC_DISABLE_SECONDARY_WINDOWS", 0) != 1;
        if (!session.initialize(window, config.fps, config.captureCursor, includeSecondaryWindows)) {
            std::cerr << "ERROR: Failed to initialize window capture (Windows Graphics Capture)" << std::endl;
            return 1;
        }
    } else {
        std::cerr << "ERROR: Unsupported native capture source type: " << config.sourceType << std::endl;
        return 1;
    }

    if (!area.fits(session.captureWidth(), session.captureHeight()) ||
        (area.enabled && config.hasDisplayBounds &&
            (config.bounds.width != session.captureWidth() || config.bounds.height != session.captureHeight()))) {
        std::cerr << "ERROR: The area no longer matches your screen. Select it again." << std::endl;
        return 1;
    }
    if (config.outputPath == "--preview") return area.preview(session);

    const std::string captureAdapterName = reportCaptureAdapters(session.device(), capturedMonitor);
    if (!captureAdapterName.empty() &&
        ("\n" + config.softwareEncoderAdapters + "\n").find("\n" + captureAdapterName + "\n") !=
            std::string::npos) {
        std::cerr << "INFO: The hardware encoder stalled on this adapter before; "
                  << "using the software encoder." << std::endl;
        config.preferSoftwareEncoder = true;
    }

    const int captureWidth = area.enabled ? area.width : (std::max(2, session.captureWidth()) / 2) * 2;
    const int captureHeight = area.enabled ? area.height : (std::max(2, session.captureHeight()) / 2) * 2;
    const FrameSize encodeSize = fitH264FrameSize(captureWidth, captureHeight, config.fps);
    const int width = encodeSize.width;
    const int height = encodeSize.height;
    if (width != captureWidth || height != captureHeight) {
        std::cout << "{\"event\":\"encode-size\",\"schemaVersion\":2,\"captureWidth\":" << captureWidth
                  << ",\"captureHeight\":" << captureHeight << ",\"width\":" << width
                  << ",\"height\":" << height << "}" << std::endl;
    }

    const int pixels = width * height;
    const int bitrate = pixels >= 3840 * 2160 ? 45'000'000 : pixels >= 2560 * 1440 ? 28'000'000 : 18'000'000;

    WebcamCapture webcamCapture;
    bool webcamActive = false;

    bool writeSeparateWebcam = config.webcamEnabled && !config.webcamOutputPath.empty();
    if (config.webcamEnabled) {
        if (!webcamCapture.initialize(
                utf8ToWide(config.webcamDeviceId),
                utf8ToWide(config.webcamDeviceName),
                utf8ToWide(config.webcamDirectShowClsid),
                config.webcamWidth,
                config.webcamHeight,
                config.webcamFps > 0 ? config.webcamFps : config.fps,
                writeSeparateWebcam)) {

            std::cerr << "ERROR: Camera is unavailable. Check permissions or turn off Webcam." << std::endl;
            return 1;
        } else {
            std::cout << "{\"event\":\"webcam-format\",\"schemaVersion\":2,\"width\":" << webcamCapture.width()
                      << ",\"height\":" << webcamCapture.height()
                      << ",\"fps\":" << webcamCapture.fps()
                      << ",\"deviceName\":\"" << jsonEscape(wideToUtf8(webcamCapture.selectedDeviceName()))
                      << "\"}" << std::endl;

        }
    }

    WasapiLoopbackCapture loopbackCapture;
    WasapiLoopbackCapture microphoneCapture;

    const bool deviceWatchEnabled = readEnvInt("OPENSCREEN_WGC_LOG_AUDIO_DEVICE_EVENTS", 0) == 1;
    WasapiDeviceWatcher deviceWatcher;
    bool deviceWatchActive = false;
    const auto stopDeviceWatchIfActive = [&]() {
        if (deviceWatchActive) {
            deviceWatcher.stop();
            deviceWatchActive = false;
        }
    };

    const bool renderKeepAliveEnabled =
        !config.captureSystemAudio && readEnvInt("OPENSCREEN_WGC_DISABLE_AUDIO_KEEPALIVE", 0) != 1;
    WasapiRenderKeepAlive renderKeepAlive;
    bool renderKeepAliveActive = false;
    const auto stopRenderKeepAliveIfActive = [&]() {
        if (renderKeepAliveActive) {
            renderKeepAlive.stop();
            renderKeepAliveActive = false;
        }
    };
    const AudioInputFormat* audioFormat = nullptr;
    AudioInputFormat encoderAudioFormat{};
    AudioInputFormat systemAudioFormat{};
    AudioInputFormat microphoneAudioFormat{};
    if (config.captureSystemAudio) {
        if (!loopbackCapture.initializeSystemLoopback(utf8ToWide(findString(request, "speakerDeviceId")))) {
            std::cerr << "ERROR: Failed to initialize WASAPI loopback capture" << std::endl;
            return 1;
        }
        systemAudioFormat = loopbackCapture.inputFormat();
        audioFormat = &loopbackCapture.inputFormat();
    }
    if (config.captureMic) {
        if (!microphoneCapture.initializeMicrophone(
                utf8ToWide(config.microphoneDeviceId),
                utf8ToWide(config.microphoneDeviceName))) {
            std::cerr << "ERROR: Failed to initialize WASAPI microphone capture" << std::endl;
            return 1;
        }
        microphoneAudioFormat = microphoneCapture.inputFormat();
        if (!audioFormat) {
            audioFormat = &microphoneCapture.inputFormat();
        }
    }
    if (audioFormat) {
        std::cout << "{\"event\":\"audio-format\",\"schemaVersion\":2,\"sampleRate\":" << audioFormat->sampleRate
                  << ",\"channels\":" << audioFormat->channels
                  << ",\"bitsPerSample\":" << audioFormat->bitsPerSample
                  << ",\"system\":" << (config.captureSystemAudio ? "true" : "false")
                  << ",\"microphone\":" << (config.captureMic ? "true" : "false");
        if (config.captureMic) {
            std::cout << ",\"microphoneDeviceName\":\""
                      << jsonEscape(wideToUtf8(microphoneCapture.selectedDeviceName())) << "\"";
        }
        std::cout << "}" << std::endl;
        AudioInputFormat sourceForEncoder = *audioFormat;
        const int forcedAacSourceRate = readEnvInt("OPENSCREEN_WGC_FORCE_AAC_SOURCE_RATE", 0);
        if (forcedAacSourceRate > 0) {
            sourceForEncoder.sampleRate = static_cast<UINT32>(forcedAacSourceRate);
            sourceForEncoder.avgBytesPerSec =
                sourceForEncoder.sampleRate * sourceForEncoder.blockAlign;
        }
        if (readEnvInt("OPENSCREEN_WGC_DISABLE_AAC_RATE_SNAP", 0) == 1) {
            encoderAudioFormat = sourceForEncoder;
            encoderAudioFormat.subtype = MFAudioFormat_PCM;
            encoderAudioFormat.channels = 2;
            encoderAudioFormat.bitsPerSample = 16;
            encoderAudioFormat.blockAlign = 4;
            encoderAudioFormat.avgBytesPerSec = encoderAudioFormat.sampleRate * 4;
        } else {
            encoderAudioFormat = makeAacCompatibleAudioFormat(sourceForEncoder);
        }

        std::cout << "{\"event\":\"encoder-audio-format\",\"schemaVersion\":2,\"sampleRate\":"
                  << encoderAudioFormat.sampleRate
                  << ",\"channels\":" << encoderAudioFormat.channels
                  << ",\"bitsPerSample\":" << encoderAudioFormat.bitsPerSample
                  << ",\"forcedSourceRate\":" << forcedAacSourceRate
                  << ",\"snapDisabled\":"
                  << (readEnvInt("OPENSCREEN_WGC_DISABLE_AAC_RATE_SNAP", 0) == 1 ? "true" : "false")
                  << ",\"aacRateProbe\":"
                  << (readEnvInt("OPENSCREEN_WGC_TEST_INJECT_AAC_RATE_PROBE", 0) == 1 ? "true"
                                                                                   : "false")
                  << "}" << std::endl;
    }

    const int replaySeconds = std::clamp(findInt(request, "replaySeconds", 0), 0, 30);
    const bool splitAudio = findBool(request, "stems", false);
    const bool live = findBool(request, "presenter", false);
    const std::wstring base(argv[2]);
    Presenter presenter;
    constexpr std::wstring_view suffix = L".partial.mp4";
    Replay replay(replaySeconds, width, height, encoderAudioFormat,
                  base.ends_with(suffix) ? base.substr(0,base.size()-suffix.size()) : base);
    RecordingTrack micFile, pcFile;
    if (splitAudio && ((config.captureMic && !micFile.open(base + L".mic.wav", encoderAudioFormat)) ||
                         (config.captureSystemAudio && !pcFile.open(base + L".pc.wav", encoderAudioFormat)))) {
        std::cerr << "ERROR: Could not open separate audio tracks." << std::endl;
        return 1;
    }
    MFEncoderOptions encoderOptions{};
    encoderOptions.presenter = live ? &presenter : nullptr;
    encoderOptions.keyBackground = findInt(request, "backdrop", 0);
    encoderOptions.cameraCorner = findInt(request, "cameraCorner", 0);
    encoderOptions.preferSoftwareEncoder = config.preferSoftwareEncoder;
    encoderOptions.injectDefaultSinkWriterFailureOnce = injectDefaultSinkWriterFailureOnce;
    encoderOptions.skipAacRateSnap = readEnvInt("OPENSCREEN_WGC_DISABLE_AAC_RATE_SNAP", 0) == 1;
    encoderOptions.injectAacRateProbe =
        readEnvInt("OPENSCREEN_WGC_TEST_INJECT_AAC_RATE_PROBE", 0) == 1;

    encoderOptions.useDxgiInput =
        readEnvInt("OPENSCREEN_WGC_ENABLE_DXGI_INPUT", 0) == 1 &&
        !live && !replaySeconds && !config.preferSoftwareEncoder &&
        (!config.webcamEnabled || writeSeparateWebcam);
    if (width != captureWidth || height != captureHeight) {
        encoderOptions.sourceWidth = captureWidth;
        encoderOptions.sourceHeight = captureHeight;
    }

    MFEncoder encoder;
    if (!encoder.initialize(
            utf8ToWide(config.outputPath),
            width,
            height,
            config.fps,
            bitrate,
            session.device(),
            session.context(),
            audioFormat ? &encoderAudioFormat : nullptr,
            encoderOptions)) {
        std::cerr << "ERROR: Failed to initialize Media Foundation encoder" << std::endl;
        return 1;
    }

    const bool usesDxgiInput = encoder.usesDxgiInput();
    std::cout << "{\"event\":\"encoder-selection\",\"schemaVersion\":2,\"video\":\""
              << encoder.videoEncoderSelection()
              << "\",\"videoInput\":\"" << (usesDxgiInput ? "dxgi-nv12" : "cpu-rgb32")

              << "\",\"container\":\"" << encoder.containerFormat()
              << "\",\"preferSoftwareEncoder\":"
              << (config.preferSoftwareEncoder ? "true" : "false")

              << ",\"videoEncoderRuntime\":\"" << encoder.videoEncoderRuntime()
              << "\"}" << std::endl;
    MFEncoder webcamEncoder;
    if (writeSeparateWebcam) {
        MFEncoderOptions webcamEncoderOptions = encoderOptions;
        webcamEncoderOptions.injectDefaultSinkWriterFailureOnce = false;
        webcamEncoderOptions.useDxgiInput = false;
        webcamEncoderOptions.sourceWidth = 0;
        webcamEncoderOptions.sourceHeight = 0;

        const int webcamPixels = std::max(1, webcamCapture.width()) * std::max(1, webcamCapture.height());
        const int webcamBitrate = webcamPixels >= 3840 * 2160   ? 40'000'000
                                  : webcamPixels >= 2560 * 1440 ? 24'000'000
                                  : webcamPixels >= 1920 * 1080 ? 16'000'000
                                  : webcamPixels >= 1280 * 720  ? 8'000'000
                                                                : 4'000'000;
        if (!webcamEncoder.initialize(
                utf8ToWide(config.webcamOutputPath),
                webcamCapture.width(),
                webcamCapture.height(),
                webcamCapture.fps(),
                webcamBitrate,
                session.device(),
                session.context(),
                nullptr,
                webcamEncoderOptions)) {
            std::cerr << "ERROR: Failed to initialize native webcam encoder" << std::endl;
            return 1;
        }
    }

    const bool legacyFrameCallback = !area.enabled && useLegacyFrameCallback() && !session.usingDxgi();
    CaptureControl control;
    std::atomic<bool> firstFrameWritten = false;
    std::atomic<bool> encodeFailed = false;

    std::atomic<uint64_t> contendedFrames = 0;
    Microsoft::WRL::ComPtr<ID3D11Texture2D> latestFrameTexture;
    std::vector<BYTE> latestWebcamFrame;
    int latestWebcamWidth = 0;
    int latestWebcamHeight = 0;
    uint64_t latestWebcamSequence = 0;
    bool hasVisibleWebcamFrame = false;
    uint64_t cameraUpdates = 0;
    int64_t lastCameraHns = 0, firstCameraHns = -1;
    int64_t firstVideo = -1, lastVideo = 0, audioEnd = 0;
    uint64_t submitted = 0, updates = 0;
    LARGE_INTEGER origin{};

    std::timed_mutex frameMutex;
    std::condition_variable_any frameCv;

    if (legacyFrameCallback) {
        session.setFrameCallback([&](ID3D11Texture2D* texture, int64_t  ) {
            if (control.stopRequested || control.paused) {
                return;
            }
            std::scoped_lock lock(frameMutex);
            if (!latestFrameTexture) {
                D3D11_TEXTURE2D_DESC desc{};
                texture->GetDesc(&desc);
                desc.BindFlags = 0;
                desc.CPUAccessFlags = 0;
                desc.MiscFlags = 0;
                if (FAILED(session.device()->CreateTexture2D(&desc, nullptr, &latestFrameTexture))) {
                    encodeFailed = true;
                    control.requestStop();
                    return;
                }
            }

            if (testStallFrameCallbackMs > 0 && firstFrameWritten.load()) {
                std::this_thread::sleep_for(std::chrono::milliseconds(testStallFrameCallbackMs));
            }
            session.context()->CopyResource(latestFrameTexture.Get(), texture);
            if (!firstFrameWritten.exchange(true)) {
                frameCv.notify_all();
            }
        });
    }

    auto writeVideoFrames = [&]() {
        const MmcssThread mmcss(L"Capture");
        const auto frameDuration = std::chrono::duration_cast<std::chrono::steady_clock::duration>(
            std::chrono::duration<double>(1.0 / config.fps));
        uint64_t frameIndex = 0;

        uint64_t uniqueFrames = 0;
        int64_t lastEncodedVideoTimestampHns = -1;
        int64_t lastWebcamTimestampHns = -1;

        FrameSlotClock videoClock(config.fps);
        FrameSlotClock webcamClock(webcamCapture.fps());

        using Hns = std::chrono::duration<int64_t, std::ratio<1, 10'000'000>>;
        auto recordingElapsedHns = [&]() {
            const auto elapsed = std::chrono::steady_clock::now() - control.recordingStartedAt;
            return std::max<int64_t>(
                0,
                std::chrono::duration_cast<Hns>(elapsed).count() - control.pausedDurationHns());
        };
        while (!control.stopRequested && !encodeFailed) {

            int64_t tickStartHns = recordingElapsedHns();
            Microsoft::WRL::ComPtr<IMFSample> videoSample;
            Microsoft::WRL::ComPtr<IMFSample> webcamSample;
            bool hasVideoSample = false;
            bool hasWebcamSample = false;

            bool pictureChanged = legacyFrameCallback;

            std::unique_lock<std::timed_mutex> legacyLock;
            {
                if (legacyFrameCallback) {

                    legacyLock = std::unique_lock<std::timed_mutex>(frameMutex, std::defer_lock);
                    if (!legacyLock.try_lock_for(std::chrono::milliseconds(100))) {
                        if (control.stopRequested || encodeFailed) {
                            break;
                        }
                        continue;
                    }
                    frameCv.wait_for(legacyLock, std::chrono::milliseconds(100), [&] {
                        return control.stopRequested.load() ||
                            encodeFailed.load() ||
                            (!control.paused.load() && latestFrameTexture);
                    });
                    if (control.stopRequested || encodeFailed) {
                        break;
                    }
                    if (control.paused || !latestFrameTexture) {
                        continue;
                    }

                    tickStartHns = recordingElapsedHns();
                } else {
                    if (control.paused) {
                        std::this_thread::sleep_for(std::chrono::milliseconds(100));
                        continue;
                    }

                    ID3D11Texture2D* wgcTexture = nullptr;
                    int64_t wgcTimestampHns = 0;
                    const bool gotFrame = session.tryGetNextFrame(&wgcTexture, &wgcTimestampHns);
                    if (session.sourceEnded()) {
                        std::cout << "{\"event\":\"source-ended\"}" << std::endl;
                        control.requestStop();
                        break;
                    }
                    pictureChanged = gotFrame;
                    if (gotFrame) {
                        const bool copied = area.copy(session, wgcTexture, latestFrameTexture, false);
                        session.releaseFrame();
                        if (!copied) {
                            std::cerr << "ERROR: Capture size changed or frame could not be copied." << std::endl;
                            control.requestStop();
                            break;
                        }
                        uniqueFrames += 1;
                        firstFrameWritten = true;
                    } else if (!latestFrameTexture) {

                        std::this_thread::sleep_for(std::chrono::milliseconds(1));
                        continue;
                    }
                }
                if (webcamActive) {
                    WebcamFrameSnapshot candidateWebcamFrame;
                    if (webcamCapture.copyLatestFrame(candidateWebcamFrame, latestWebcamSequence) &&
                        hasVisibleWebcamContent(candidateWebcamFrame.data, webcamCapture.deliversNv12())) {
                        latestWebcamFrame = std::move(candidateWebcamFrame.data);
                        latestWebcamWidth = candidateWebcamFrame.width;
                        latestWebcamHeight = candidateWebcamFrame.height;
                        latestWebcamSequence = candidateWebcamFrame.sequence;
                        hasVisibleWebcamFrame = true;
                        ++cameraUpdates;
                        lastCameraHns = tickStartHns;
                        pictureChanged = pictureChanged || !writeSeparateWebcam;
                    }
                }
                const BgraFrameView webcamFrame{
                    hasVisibleWebcamFrame && !latestWebcamFrame.empty() ? latestWebcamFrame.data() : nullptr,
                    latestWebcamWidth,
                    latestWebcamHeight,
                };

                const int64_t frameTimestampHns =
                    sampleTimeForTick(tickStartHns, lastEncodedVideoTimestampHns);
                if (writeSeparateWebcam && webcamFrame.data) {

                    if (tickStartHns >= webcamClock.nextDueHns()) {
                        const int64_t webcamTimestampHns =
                            sampleTimeForTick(tickStartHns, lastWebcamTimestampHns);

                        hasWebcamSample =
                            webcamCapture.deliversNv12()
                                ? webcamEncoder.captureNv12Sample(
                                      Nv12FrameView{
                                          webcamFrame.data, webcamFrame.width, webcamFrame.height},
                                      webcamTimestampHns,
                                      webcamSample)
                                : webcamEncoder.captureBgraSample(
                                      webcamFrame, webcamTimestampHns, webcamSample);
                        if (!hasWebcamSample) {
                            encodeFailed = true;
                            control.requestStop();
                            break;
                        }
                        lastWebcamTimestampHns = webcamTimestampHns;
                        webcamClock.advance(tickStartHns);
                    }
                }
                if (testStallReadbackMs > 0) {
                    std::this_thread::sleep_for(std::chrono::milliseconds(testStallReadbackMs));
                }
                if (latestFrameTexture) {

                    bool captured = false;
                    if (!live && !usesDxgiInput && !pictureChanged &&
                        encoder.repeatLastVideoSample(frameTimestampHns, videoSample)) {

                        captured = true;
                    } else if (usesDxgiInput) {
                        captured = encoder.captureDxgiSample(
                            latestFrameTexture.Get(),
                            frameTimestampHns,
                            videoSample);
                    } else {
                        captured = encoder.captureVideoSample(
                            latestFrameTexture.Get(),
                            frameTimestampHns,
                            !writeSeparateWebcam && webcamFrame.data ? &webcamFrame : nullptr,
                            videoSample);
                    }
                    if (!captured) {
                        encodeFailed = true;
                        control.requestStop();
                        break;
                    }

                    hasVideoSample = videoSample != nullptr;
                    if (hasVideoSample) {
                        lastEncodedVideoTimestampHns = frameTimestampHns;
                    } else {
                        contendedFrames += 1;
                    }
                }
            }

            if (legacyLock.owns_lock()) {
                legacyLock.unlock();
            }

            if (hasWebcamSample && firstCameraHns < 0) firstCameraHns = lastWebcamTimestampHns;
            if (hasVideoSample) {
                if (firstVideo < 0) firstVideo = lastEncodedVideoTimestampHns;
                lastVideo = lastEncodedVideoTimestampHns;
                ++submitted;
                if (replaySeconds) replay.video(videoSample.Get(), lastVideo);
            }
            if (hasWebcamSample && !webcamEncoder.submitVideoSample(webcamSample.Get())) {
                encodeFailed = true;
                control.requestStop();
                break;
            }
            if (hasVideoSample && !encoder.submitVideoSample(videoSample.Get())) {
                encodeFailed = true;
                control.requestStop();
                break;
            }

            frameIndex += 1;

            const int64_t nowHns = recordingElapsedHns();
            videoClock.advance(tickStartHns);
            std::this_thread::sleep_for(std::min<std::chrono::steady_clock::duration>(
                std::chrono::duration_cast<std::chrono::steady_clock::duration>(
                    Hns(videoClock.nextDueHns() - nowHns)),
                frameDuration));
        }
        updates = uniqueFrames;
        const auto pacingElapsedMs = std::chrono::duration_cast<std::chrono::milliseconds>(
                                         std::chrono::steady_clock::now() - control.recordingStartedAt)
                                         .count();
        std::cerr << "[pacing] frames=" << frameIndex << " elapsed_ms=" << pacingElapsedMs
                  << " last_sample_ms=" << lastEncodedVideoTimestampHns / 10'000
                  << " unique_frames=" << uniqueFrames << " unique_fps="
                  << (pacingElapsedMs > 0 ? uniqueFrames * 1000.0 / pacingElapsedMs : 0.0)
                  << std::endl;
    };

    std::thread videoWriterThread;

    auto stopVideoWriter = [&]() {
        if (videoWriterThread.joinable()) {
            videoWriterThread.join();
        }
    };

    auto startVideoWriter = [&]() {
        videoWriterThread = std::thread(writeVideoFrames);
    };

    std::unique_ptr<AudioMixer> audioMixer;
    auto startAudioCaptures = [&]() -> bool {
        if (!audioFormat) {
            return true;
        }

        audioMixer = std::make_unique<AudioMixer>(
            encoderAudioFormat,
            config.captureSystemAudio ? systemAudioFormat : encoderAudioFormat,
            config.captureMic ? microphoneAudioFormat : encoderAudioFormat,
            config.captureSystemAudio,
            config.captureMic,
            config.microphoneGain,
            [&](const BYTE* data, DWORD byteCount, int64_t timestampHns, int64_t durationHns) {
                audioEnd = timestampHns + durationHns;
                if (replaySeconds) replay.audio(data, byteCount, timestampHns);
                if (!encoder.writeAudio(data, byteCount, timestampHns, durationHns)) {
                    encodeFailed = true;
                    control.requestStop();
                    return false;
                }
                return true;
            });

        if (splitAudio) audioMixer->tracks = [&](const BYTE* mic, const BYTE* pc, DWORD n) {
            if (micFile.append(mic,n) && pcFile.append(pc,n)) return true;
            std::cerr << "ERROR: Could not write a separate audio track. Check available space." << std::endl;
            encodeFailed = true;
            control.requestStop();
            return false;
        };
        if (!audioMixer->start()) {
            std::cerr << "ERROR: Failed to start native audio mixer" << std::endl;
            return false;
        }

        if (config.captureMic) {
            if (!microphoneCapture.start([&](const BYTE* data, DWORD byteCount, int64_t timestampHns, int64_t durationHns) {
                    (void)timestampHns;
                    (void)durationHns;
                    if (control.stopRequested || !audioMixer) {
                        return;
                    }

                    audioMixer->pushMicrophone(data, byteCount);
                })) {
                std::cerr << "ERROR: Failed to start WASAPI microphone capture" << std::endl;
                audioMixer->stop();
                return false;
            }
        }

        if (config.captureSystemAudio) {
            if (!loopbackCapture.start([&](const BYTE* data, DWORD byteCount, int64_t timestampHns, int64_t durationHns) {
                    (void)timestampHns;
                    (void)durationHns;
                    if (control.stopRequested || !audioMixer) {
                        return;
                    }

                    audioMixer->pushSystem(data, byteCount);
                })) {
                std::cerr << "ERROR: Failed to start WASAPI loopback capture" << std::endl;
                microphoneCapture.stop();
                audioMixer->stop();
                return false;
            }
        }

        return true;
    };

    if (deviceWatchEnabled) {
        deviceWatchActive = deviceWatcher.start();
        if (!deviceWatchActive) {
            std::cerr << "WARNING: Failed to start audio device watcher; continuing without it"
                      << std::endl;
        }
    }

    if (renderKeepAliveEnabled) {
        renderKeepAliveActive = renderKeepAlive.start();
        if (!renderKeepAliveActive) {
            std::cerr << "WARNING: Failed to start render keep-alive stream; continuing without it"
                      << std::endl;
        }
    }

    if (!startAudioCaptures()) {
        stopDeviceWatchIfActive();
        stopRenderKeepAliveIfActive();
        return 1;
    }
    if (config.webcamEnabled) {
        if (!webcamCapture.start()) {
            microphoneCapture.stop();
            loopbackCapture.stop();
            stopDeviceWatchIfActive();
            stopRenderKeepAliveIfActive();
            if (audioMixer) {
                audioMixer->stop();
            }
            std::cerr << "ERROR: Failed to start native webcam capture" << std::endl;
            return 1;
        }
        webcamActive = true;
        const auto webcamDeadline = std::chrono::steady_clock::now() + std::chrono::seconds(3);
        while (std::chrono::steady_clock::now() < webcamDeadline && !hasVisibleWebcamFrame) {
            WebcamFrameSnapshot candidateWebcamFrame;
            if (webcamCapture.copyLatestFrame(candidateWebcamFrame, latestWebcamSequence) &&
                hasVisibleWebcamContent(candidateWebcamFrame.data, webcamCapture.deliversNv12())) {
                latestWebcamFrame = std::move(candidateWebcamFrame.data);
                latestWebcamWidth = candidateWebcamFrame.width;
                latestWebcamHeight = candidateWebcamFrame.height;
                latestWebcamSequence = candidateWebcamFrame.sequence;
                hasVisibleWebcamFrame = true;
                break;
            }
            std::this_thread::sleep_for(std::chrono::milliseconds(20));
        }
        if (!hasVisibleWebcamFrame) {
            std::cerr << "WARNING: Native webcam started but no visible frame was available before screen capture"
                      << std::endl;
        }
    }

    WebcamPreview webcamPreview(webcamCapture, config.webcamEnabled ? utf8ToWide(config.webcamPreviewPath) : L"");

    if (!session.start()) {
        webcamCapture.stop();
        microphoneCapture.stop();
        loopbackCapture.stop();
        stopDeviceWatchIfActive();
        stopRenderKeepAliveIfActive();
        if (audioMixer) {
            audioMixer->stop();
        }
        std::cerr << "ERROR: Failed to start native capture session (" << session.backendName() << ")"
              << std::endl;
        return 1;
    }

    std::mutex commandGate;
    std::thread stdinThread(readCaptureCommands, std::ref(control), [&](bool isPaused) {
        if (audioMixer) {
            audioMixer->setPaused(isPaused);
        }
        if (isPaused) presenter.command("hide");
    }, [&](const std::string& cmd) {
        std::scoped_lock lock(commandGate);
        if (control.stopRequested) return;
        if (cmd == "replay") replay.save();
        else if (audioMixer && (cmd == "mic-off" || cmd == "mic-on")) audioMixer->mute(true, cmd == "mic-off");
        else if (audioMixer && (cmd == "pc-off" || cmd == "pc-on")) audioMixer->mute(false, cmd == "pc-off");
        else if (live) presenter.command(cmd);
    });

    if (audioMixer) {
        audioMixer->beginTimeline();
    }
    QueryPerformanceCounter(&origin);
    control.recordingStartedAt = std::chrono::steady_clock::now();
    startVideoWriter();

    bool firstFrameArrived = false;
    {
        const auto deadline = std::chrono::steady_clock::now() + std::chrono::seconds(10);
        while (!firstFrameWritten.load() && !control.stopRequested.load() &&
               std::chrono::steady_clock::now() < deadline) {
            std::this_thread::sleep_for(std::chrono::milliseconds(10));
        }
        firstFrameArrived = firstFrameWritten.load();
    }
    if (!firstFrameArrived) {
        control.requestStop();
        if (stdinThread.joinable()) {
            stdinThread.detach();
        }
        stopVideoWriter();
        microphoneCapture.stop();
        loopbackCapture.stop();
        stopDeviceWatchIfActive();
        stopRenderKeepAliveIfActive();
        webcamCapture.stop();
        if (audioMixer) {
            audioMixer->stop();
        }
        session.stop();
        std::cerr << "ERROR: Timed out waiting for first WGC frame" << std::endl;
        return 1;
    }

    std::cout << "{\"event\":\"recording-started\",\"schemaVersion\":2,\"clock\":" << origin.QuadPart
              << ",\"width\":" << width << ",\"height\":" << height << "}" << std::endl;
    std::cout << "Recording started" << std::endl;

    control.waitForStop(findBool(request, "setupTest", false));

    if (audioMixer) {
        audioMixer->setPaused(true);
    }

    const auto stopStart = std::chrono::steady_clock::now();
    auto stopElapsedMs = [&] {
        return std::chrono::duration_cast<std::chrono::milliseconds>(
            std::chrono::steady_clock::now() - stopStart).count();
    };

    std::atomic<const char*> currentStopStep{"stop-wait"};
    std::atomic<bool> shutdownComplete = false;

    const int shutdownBudgetMs = std::max(2000, readEnvInt("OPENSCREEN_WGC_STOP_BUDGET_MS", 50000));
    const int stepBudgetMs =
        std::min(shutdownBudgetMs, std::max(1000, readEnvInt("OPENSCREEN_WGC_STEP_BUDGET_MS", 8000)));
    std::atomic<int64_t> currentStepDeadlineMs{stepBudgetMs};

    auto beginStopStep = [&](const char* step, int budgetMs) {
        currentStopStep = step;

        currentStepDeadlineMs =
            std::min<int64_t>(stopElapsedMs() + budgetMs, shutdownBudgetMs);
        std::cerr << "[stop-timing] step=" << step << " elapsed_ms=" << stopElapsedMs()
                  << " phase=begin" << std::endl;
    };

    auto logStopStep = [&](const char* step) {
        std::cerr << "[stop-timing] step=" << step << " elapsed_ms=" << stopElapsedMs() << std::endl;
    };

    std::thread shutdownWatchdog([&] {
        while (!shutdownComplete.load()) {

            if (stopElapsedMs() >= currentStepDeadlineMs.load() && !shutdownComplete.load()) {
                const char* step = currentStopStep.load();

                std::cerr << "[stop-timing] step=" << step << " elapsed_ms=" << stopElapsedMs()
                          << " phase=abandoned encode_stage=" << encoder.encodeStage()
                          << " audio_stage=" << encoder.audioStage() << std::endl;
                std::cout << "{\"event\":\"stop-timeout\",\"schemaVersion\":2,\"step\":\"" << step
                          << "\"}" << std::endl;
                std::cout.flush();
                std::cerr.flush();

                TerminateProcess(GetCurrentProcess(), 3);
            }
            std::this_thread::sleep_for(std::chrono::milliseconds(50));
        }
    });

    beginStopStep("wgc-quiesce", stepBudgetMs);

    const bool wgcDrained = session.quiesceLegacyCallback();
    std::cerr << "[stop-timing] step=wgc-quiesce elapsed_ms=" << stopElapsedMs()
              << " drained=" << (wgcDrained ? "true" : "false")
              << " mode=" << (legacyFrameCallback ? "legacy-callback" : "pull")
              << std::endl;
    beginStopStep("microphone", stepBudgetMs);
    microphoneCapture.stop();
    logStopStep("microphone");
    beginStopStep("loopback", stepBudgetMs);
    loopbackCapture.stop();
    logStopStep("loopback");
    if (deviceWatchActive) {
        beginStopStep("device-watcher", stepBudgetMs);
        stopDeviceWatchIfActive();
        logStopStep("device-watcher");
    }
    if (renderKeepAliveActive) {
        beginStopStep("render-keepalive", stepBudgetMs);
        stopRenderKeepAliveIfActive();
        logStopStep("render-keepalive");
    }
    beginStopStep("webcam", stepBudgetMs);
    webcamCapture.stop();
    logStopStep("webcam");
    beginStopStep("audio-mixer", stepBudgetMs);
    if (audioMixer) {
        audioMixer->stop();
    }
    if (!micFile.finish() || !pcFile.finish()) {
        std::cerr << "ERROR: Could not finalize separate audio tracks" << std::endl;
        encodeFailed = true;
    }
    logStopStep("audio-mixer");
    beginStopStep("video-writer-join", stepBudgetMs);
    if (wgcDrained) {
        stopVideoWriter();
        logStopStep("video-writer-join");
    } else {

        videoWriterThread.detach();
        std::cerr << "[stop-timing] step=video-writer-join elapsed_ms=" << stopElapsedMs()
                  << " phase=abandoned encode_stage=" << encoder.encodeStage()
                  << " audio_stage=" << encoder.audioStage() << " reason=frame-callback-stuck"
                  << std::endl;
        std::cout << "{\"event\":\"stop-timeout\",\"schemaVersion\":2,\"step\":\"video-writer-join\"}"
                  << std::endl;
        std::cout.flush();
        std::cerr.flush();
        TerminateProcess(GetCurrentProcess(), 3);
    }
    if (usesDxgiInput) {
        std::cerr << "[frame-drops] gpu_bridge_contended=" << contendedFrames.load() << std::endl;
    }

    beginStopStep("encoder-finalize", shutdownBudgetMs);

    auto abandonStalledEncoder = [&](const char* step) {
        std::cerr << "[stop-timing] step=" << step << " elapsed_ms=" << stopElapsedMs()
                  << " phase=abandoned reason=hardware-encoder-stalled" << std::endl;
        std::cout << "{\"event\":\"hardware-encoder-stalled\",\"schemaVersion\":2,\"adapter\":\""
                  << jsonEscape(captureAdapterName) << "\"}" << std::endl;
        std::cout << "{\"event\":\"stop-timeout\",\"schemaVersion\":2,\"step\":\"" << step
                  << "\"}" << std::endl;
        std::cout.flush();
        std::cerr.flush();
        TerminateProcess(GetCurrentProcess(), 3);
    };
    const bool screenFinalized = encoder.finalize();
    if (encoder.hardwareEncoderStalled()) {
        abandonStalledEncoder("encoder-finalize");
    }
    logStopStep("encoder-finalize");
    if (!screenFinalized) {
        std::cerr << "ERROR: Failed to finalize the recording" << std::endl;
    }

    {
        std::scoped_lock lock(commandGate);
        replay.finish();
    }
    if (!encodeFailed && screenFinalized) {
        const LevelMeter mic = audioMixer ? audioMixer->microphoneLevel : LevelMeter{};
        const LevelMeter pc = audioMixer ? audioMixer->systemLevel : LevelMeter{};
        std::cout << "{\"event\":\"capture-stats\",\"micPeak\":" << mic.peak
                  << ",\"micMs\":" << mic.activeMs(encoderAudioFormat.sampleRate, encoderAudioFormat.channels)
                  << ",\"pcPeak\":" << pc.peak
                  << ",\"pcMs\":" << pc.activeMs(encoderAudioFormat.sampleRate, encoderAudioFormat.channels)
                  << ",\"cameraUpdates\":" << cameraUpdates
                  << ",\"videoFrames\":" << submitted << ",\"sourceFrames\":" << updates
                  << ",\"firstVideoMs\":" << firstVideo / 10000
                  << ",\"lastVideoMs\":" << lastVideo / 10000 << ",\"audioMs\":" << audioEnd / 10000
                  << ",\"cameraOffsetMs\":" << (firstCameraHns < 0 ? 0 : firstCameraHns / 10000)
                  << ",\"lastCameraMs\":" << lastCameraHns / 10000 << "}" << std::endl;
        std::cout << "{\"event\":\"recording-stopped\",\"schemaVersion\":2,\"screenPath\":\""
                  << jsonEscape(config.outputPath) << "\"";
        if (writeSeparateWebcam) {
            std::cout << ",\"webcamPath\":\"" << jsonEscape(config.webcamOutputPath) << "\"";
        }
        std::cout << "}" << std::endl;
        std::cout << "Recording stopped. Output path: " << config.outputPath << std::endl;
    }

    bool webcamFinalized = true;
    if (writeSeparateWebcam) {
        beginStopStep("webcam-encoder-finalize", shutdownBudgetMs);
        webcamFinalized = webcamEncoder.finalize();
        if (webcamEncoder.hardwareEncoderStalled()) {
            abandonStalledEncoder("webcam-encoder-finalize");
        }
        logStopStep("webcam-encoder-finalize");
        if (!webcamFinalized) {
            std::cerr << "ERROR: Failed to finalize the webcam recording" << std::endl;
        }
    }

    beginStopStep("wgc-session-close", stepBudgetMs);
    session.stop();
    logStopStep("wgc-session-close");

    shutdownComplete = true;
    shutdownWatchdog.join();

    if (stdinThread.joinable()) {
        stdinThread.detach();
    }

    if (encodeFailed) {
        std::cerr << "ERROR: Failed to encode WGC frame" << std::endl;
        return 1;
    }
    if (!screenFinalized || !webcamFinalized) {
        return 1;
    }

    return 0;
}
