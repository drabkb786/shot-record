#pragma once

#include <Windows.h>
#include <dshow.h>

inline bool isBgraDshowSubtype(const GUID& subtype) {
    return subtype == MEDIASUBTYPE_RGB32 || subtype == MEDIASUBTYPE_ARGB32;
}
