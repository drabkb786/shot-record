#pragma once

#include <Windows.h>

inline bool enablePerMonitorV2DpiAwareness() {
    if (SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2)) {
        return true;
    }

    return GetLastError() == ERROR_ACCESS_DENIED &&
           AreDpiAwarenessContextsEqual(GetThreadDpiAwarenessContext(),
                                        DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
}
