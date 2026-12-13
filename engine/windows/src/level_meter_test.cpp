#include "level_meter.h"

int main() {
    LevelMeter mic, desktop;
    int16_t samples[9600]{};
    auto data = reinterpret_cast<const unsigned char*>(samples);
    desktop.measure(data, sizeof(samples));
    if (desktop.peak != 0 || desktop.active != 0) return 1;
    for (int i=0; i<4800; ++i) samples[i] = i % 2 ? -104 : 104;
    samples[0] = -32768;
    samples[5500] = 103;
    mic.measure(data, sizeof(samples));
    if (mic.peak != 32768 || mic.activeMs(48000,2) != 50 || desktop.peak != 0) return 2;
    desktop.measure(data + 2, 3);
    if (desktop.peak != 104 || desktop.active != 1 || desktop.activeMs(0,2) != 0) return 3;
    return 0;
}
