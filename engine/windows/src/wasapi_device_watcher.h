#pragma once

#include <Windows.h>
#include <mmdeviceapi.h>
#include <wrl/client.h>

#include <atomic>
#include <condition_variable>
#include <mutex>
#include <queue>
#include <string>
#include <thread>

class WasapiDeviceWatcher : public IMMNotificationClient {
public:
    WasapiDeviceWatcher() = default;
    ~WasapiDeviceWatcher();

    WasapiDeviceWatcher(const WasapiDeviceWatcher&) = delete;
    WasapiDeviceWatcher& operator=(const WasapiDeviceWatcher&) = delete;

    bool start();

    void stop();

    ULONG STDMETHODCALLTYPE AddRef() override;
    ULONG STDMETHODCALLTYPE Release() override;
    HRESULT STDMETHODCALLTYPE QueryInterface(REFIID riid, void** ppvObject) override;

    HRESULT STDMETHODCALLTYPE OnDeviceStateChanged(LPCWSTR deviceId, DWORD newState) override;
    HRESULT STDMETHODCALLTYPE OnDeviceAdded(LPCWSTR deviceId) override;
    HRESULT STDMETHODCALLTYPE OnDeviceRemoved(LPCWSTR deviceId) override;
    HRESULT STDMETHODCALLTYPE OnDefaultDeviceChanged(EDataFlow flow, ERole role, LPCWSTR defaultDeviceId) override;
    HRESULT STDMETHODCALLTYPE OnPropertyValueChanged(LPCWSTR deviceId, const PROPERTYKEY key) override;

private:
    struct PendingEvent {
        std::wstring eventName;
        std::wstring deviceId;
        std::string extraJson;

        bool needsBaselineLookup = false;
        EDataFlow baselineFlow = eRender;
        std::wstring baselineFlowLabel;
    };

    void enqueue(const wchar_t* eventName, LPCWSTR deviceId, const char* extraJson);
    void enqueueBaseline(EDataFlow flow, const wchar_t* flowLabel);
    void workerLoop();
    void writeDeviceEvent(const PendingEvent& event);
    void writeBaseline(const PendingEvent& event);

    std::atomic<ULONG> refCount_ = 1;
    Microsoft::WRL::ComPtr<IMMDeviceEnumerator> deviceEnumerator_;
    bool registered_ = false;

    std::thread worker_;
    std::mutex queueMutex_;
    std::condition_variable queueCv_;
    std::queue<PendingEvent> queue_;
    bool workerStopRequested_ = false;
};
