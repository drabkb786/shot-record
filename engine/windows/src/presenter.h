#pragma once
#include <Windows.h>
#include <algorithm>
#include <cmath>
#include <cstring>
#include <deque>
#include <mutex>
#include <sstream>
#include <string>
#include <vector>

class Presenter {
    struct Mark { int x, y; bool start; };
    std::mutex gate;
    std::deque<Mark> ink;
    std::vector<BYTE> label;
    int x = -1, y = -1, clickX = -1, clickY = -1, modes = 0, keys = 0;
    bool drawing = false;
    ULONGLONG pulse = 0;
    static constexpr int labelWidth = 244, labelHeight = 32;

    void makeLabel(int value) {
        if (keys == value) return;
        keys = value;
        label.clear();
        if (!keys) return;
        const wchar_t* names[] = {L"Ctrl", L"Shift", L"Alt", L"Left", L"Up", L"Right", L"Down"};
        std::wstring text;
        for (int i = 0; i < 7; ++i)
            if (keys & (1 << i)) text += (text.empty() ? L"" : L" + ") + std::wstring(names[i]);
        BITMAPINFO info{};
        info.bmiHeader.biSize = sizeof(BITMAPINFOHEADER);
        info.bmiHeader.biWidth = labelWidth;
        info.bmiHeader.biHeight = -labelHeight;
        info.bmiHeader.biPlanes = 1;
        info.bmiHeader.biBitCount = 32;
        HDC dc = CreateCompatibleDC(nullptr);
        if (!dc) return;
        void* bits = nullptr;
        HBITMAP bmp = CreateDIBSection(dc, &info, DIB_RGB_COLORS, &bits, nullptr, 0);
        if (bmp) {
            auto old = SelectObject(dc, bmp);
            SetTextColor(dc, RGB(255,255,255));
            SetBkColor(dc, RGB(30,28,62));
            RECT r{0,0,labelWidth,labelHeight};
            ExtTextOutW(dc, 10, 8, ETO_OPAQUE | ETO_CLIPPED, &r, text.c_str(), static_cast<UINT>(text.size()), nullptr);
            GdiFlush();
            auto bytes = static_cast<BYTE*>(bits);
            label.assign(bytes, bytes + labelWidth * labelHeight * 4);
            SelectObject(dc, old);
            DeleteObject(bmp);
        }
        DeleteDC(dc);
    }

public:
    void command(const std::string& line) {
        std::scoped_lock lock(gate);
        if (line == "clear") { ink.clear(); drawing = false; return; }
        if (line == "hide") { x = y = -1; drawing = false; makeLabel(0); pulse = 0; return; }
        std::istringstream input(line);
        std::string cmd;
        int u, v, mask, down, key;
        if (!(input >> cmd >> u >> v >> mask >> down >> key) || cmd != "pointer" ||
            u < 0 || u > 10000 || v < 0 || v > 10000) return;
        x = u; y = v; modes = mask;
        makeLabel(key & 127);
        if ((mask & 1) && (down & 2)) { pulse = GetTickCount64() + 400; clickX = u; clickY = v; }
        bool pen = (mask & 8) && (down & 1);
        if (pen && (!drawing || ink.empty() || ink.back().x != x || ink.back().y != y)) {
            if (ink.size() >= 4096) ink.pop_front();
            ink.push_back({x,y,!drawing});
        }
        drawing = pen;
    }

    void draw(BYTE* image, int w, int h) {
        std::scoped_lock lock(gate);
        int px = x * w / 10000, py = y * h / 10000;
        if (x >= 0 && (modes & 2)) {
            int r = std::max(32, std::min(w,h) / 6);
            for (int j=0; j<h; ++j) {
                auto p = image + j*w*4;
                for (int i=0; i<w; ++i, p+=4) {
                    if ((i-px)*(i-px)+(j-py)*(j-py) > r*r) {
                        p[0] /= 3; p[1] /= 3; p[2] /= 3;
                    }
                }
            }
        }
        auto dot = [&](int cx, int cy, int radius) {
            for (int j=std::max(0,cy-radius);j<std::min(h,cy+radius+1);++j)
                for (int i=std::max(0,cx-radius);i<std::min(w,cx+radius+1);++i) {
                    auto p = image + (j*w+i)*4;
                    p[0] = 58; p[1] = 198; p[2] = 255;
                }
        };
        int a=-1,b=-1;
        for (auto& p : ink) {
            int u=p.x*w/10000, v=p.y*h/10000;
            int steps = p.start || a<0 ? 1 : std::max({1,std::abs(u-a),std::abs(v-b)});
            for (int i=1;i<=steps;++i) dot(a+(u-a)*i/steps,b+(v-b)*i/steps,std::max(1,h/460));
            a=u; b=v;
        }
        auto now = GetTickCount64();
        if (pulse > now) {
            double r = (12. + (400 - (pulse - now))/14.) * std::max(0.7,h/900.);
            for (int i=0;i<180;++i)
                dot(clickX*w/10000 + static_cast<int>(r*std::cos(i*.035)),
                    clickY*h/10000 + static_cast<int>(r*std::sin(i*.035)),1);
        }
        if (x>=0 && (modes & 4)) {
            int left=std::clamp(px-w/4,0,w/2), top=std::clamp(py-h/4,0,h/2);
            for (int j=0;j<h/2;++j)
                std::memmove(image+j*w*2,image+((top+j)*w+left)*4,w*2);
            for (int j=h-1;j>=0;--j) for(int i=w-1;i>=0;--i)
                std::memmove(image+(j*w+i)*4,image+(j/2*(w/2)+i/2)*4,4);
        }
        if (!label.empty() && h>=labelHeight+16 && w>32) {
            for(int j=0;j<labelHeight;++j)
                std::memcpy(image+((h-16-labelHeight+j)*w+16)*4,label.data()+j*labelWidth*4,std::min(w-32,labelWidth)*4);
        }
    }
};
