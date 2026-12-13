#pragma once

#include <Windows.h>
#include <avrt.h>
#include <timeapi.h>

#include <iostream>

class HighResolutionTiming {
public:
    HighResolutionTiming() {
        PROCESS_POWER_THROTTLING_STATE throttling{};
        throttling.Version = PROCESS_POWER_THROTTLING_CURRENT_VERSION;
        throttling.ControlMask =
            PROCESS_POWER_THROTTLING_EXECUTION_SPEED | PROCESS_POWER_THROTTLING_IGNORE_TIMER_RESOLUTION;
        throttling.StateMask = 0;
        if (!SetProcessInformation(
                GetCurrentProcess(), ProcessPowerThrottling, &throttling, sizeof(throttling))) {
            std::cerr << "WARNING: Could not opt out of power throttling (error " << GetLastError()
                      << ")" << std::endl;
        }
        periodSet_ = timeBeginPeriod(1) == TIMERR_NOERROR;
        if (!periodSet_) {
            std::cerr << "WARNING: Could not raise the timer resolution to 1 ms" << std::endl;
        }
    }
    ~HighResolutionTiming() {
        if (periodSet_) {
            timeEndPeriod(1);
        }
    }
    HighResolutionTiming(const HighResolutionTiming&) = delete;
    HighResolutionTiming& operator=(const HighResolutionTiming&) = delete;

private:
    bool periodSet_ = false;
};

class MmcssThread {
public:
    explicit MmcssThread(const wchar_t* task) {
        DWORD taskIndex = 0;
        handle_ = AvSetMmThreadCharacteristicsW(task, &taskIndex);
        if (!handle_) {
            std::wcerr << L"WARNING: Could not register thread with MMCSS task \"" << task
                       << L"\" (error " << GetLastError() << L")" << std::endl;
        }
    }
    ~MmcssThread() {
        if (handle_) {
            AvRevertMmThreadCharacteristics(handle_);
        }
    }
    MmcssThread(const MmcssThread&) = delete;
    MmcssThread& operator=(const MmcssThread&) = delete;

private:
    HANDLE handle_ = nullptr;
};
