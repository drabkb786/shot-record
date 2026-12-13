#pragma once

#include <cstdint>
#include <vector>

bool hasVisibleBgraContent(const std::vector<std::uint8_t>& frame);

bool hasVisibleNv12Content(const std::vector<std::uint8_t>& frame);

bool hasVisibleWebcamContent(const std::vector<std::uint8_t>& frame, bool isNv12);
