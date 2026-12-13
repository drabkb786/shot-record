#pragma once

#include <Windows.h>

#include <thread>

class DesktopIconCover {
public:
    DesktopIconCover() = default;
    ~DesktopIconCover();
    DesktopIconCover(const DesktopIconCover&) = delete;
    DesktopIconCover& operator=(const DesktopIconCover&) = delete;

    bool show(HMONITOR monitor);

private:
    std::thread thread_;
    DWORD threadId_ = 0;
};
