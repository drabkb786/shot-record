#include <Windows.h>
#include <objidl.h>
#include <gdiplus.h>
#include <wincrypt.h>
#include <mferror.h>
#include <winrt/base.h>
#include "mf_encoder.h"
#include "webcam_preview_bitmap.h"
#include <algorithm>
#include <chrono>
#include <cmath>
#include <fstream>
#include <iostream>
#include <stdexcept>
#include <thread>

using namespace Gdiplus;
using Microsoft::WRL::ComPtr;
using winrt::check_hresult;
using namespace std::chrono;
namespace {
struct Effect {
    int kind, start, end, x, y, w, h, level;
    std::wstring text;
};
struct Position { int time, x, y, click; };
struct Plan {
    int start, end, halo, follow;
    std::vector<Effect> effects;
    std::vector<Position> points;
    std::vector<Position> clicks;
    explicit Plan(const wchar_t* path) {
        std::ifstream f(path, std::ios::binary);
        f.exceptions(std::ios::failbit | std::ios::badbit);
        auto get = [&]() { int n; f.read(reinterpret_cast<char*>(&n), 4); return n; };
        auto bounded = [&](int max) {
            int value = get();
            if (value < 0 || value > max) throw std::runtime_error("Invalid project data.");
            return value;
        };
        start = bounded(1000000000); end = bounded(1000000000);
        if (end < start) throw std::runtime_error("Invalid range.");
        halo = bounded(1); follow = bounded(1);
        int count = bounded(2000);
        for (int i = 0; i < count; ++i) {
            Effect item{bounded(3), bounded(1000000000), bounded(1000000000), bounded(10000),
                bounded(10000), bounded(10000), bounded(10000), bounded(400), {}};
            int chars = bounded(600);
            item.text.resize(chars);
            if (chars) f.read(reinterpret_cast<char*>(item.text.data()), chars * 2);
            effects.push_back(std::move(item));
        }
        count = bounded(1000000);
        for (int i = 0; i < count; ++i) {
            Position point{bounded(1000000000), bounded(10000), bounded(10000), bounded(1)};
            points.push_back(point);
            if (point.click) clicks.push_back(point);
        }
    }
    bool active(int t) const {
        if (halo) {
            const auto* point = last(points,t);
            if (point && t-point->time <= 200) return true;
        }
        if (follow) {
            const auto* point = last(clicks,t);
            if (point && t-point->time < 2000) return true;
        }
        return std::any_of(effects.begin(), effects.end(), [t](const Effect& e) {
            return e.start <= t && t < e.end;
        });
    }
    static const Position* last(const std::vector<Position>& data, int time) {
        const auto it = std::upper_bound(data.begin(), data.end(), time, [](int t, const Position& v) { return t < v.time; });
        return it == data.begin() ? nullptr : &*(it - 1);
    }
};

void transform(const Plan& plan, int time, int w, int h, std::vector<BYTE>& bgra) {
    Bitmap image(w, h, w * 4, PixelFormat32bppRGB, bgra.data());
    Graphics g(&image);
    g.SetSmoothingMode(SmoothingModeAntiAlias);
    const Position* point = Plan::last(plan.points, time);
    const Position* click = Plan::last(plan.clicks, time);
    float zoom = 1.f;
    int fx = 5000, fy = 5000;
    auto focus = [&](int from, int until, int x, int y, int level) {
        float fade = std::clamp(std::min(time - from, until - time) / 250.f, 0.f, 1.f);
        zoom = 1.f + (std::max(100, level) / 100.f - 1.f) * fade * fade * (3.f - 2.f * fade);
        fx = x; fy = y;
    };
    if (plan.follow && click && time - click->time < 2000)
        focus(click->time, click->time + 2000, click->x, click->y, 170);
    const Effect* caption = nullptr;
    for (const auto& item : plan.effects) {
        if (time < item.start || time >= item.end) continue;
        if (item.kind == 1) focus(item.start, item.end, item.x, item.y, item.level);
        if (item.kind == 2) {
            const int x = item.x * w / 10000, y = item.y * h / 10000;
            const int bw = std::min(w - x, (item.w * w + 9999) / 10000);
            const int bh = std::min(h - y, (item.h * h + 9999) / 10000);
            if (bw < 1 || bh < 1) continue;
            const int div = std::max(10, h / 42);
            const int sw = std::max(1, bw / div), sh = std::max(1, bh / div);
            Bitmap reduced(sw, sh, PixelFormat32bppRGB);
            {
                Graphics low(&reduced);
                low.SetInterpolationMode(InterpolationModeHighQualityBilinear);
                if (low.DrawImage(&image, Rect(0,0,sw,sh), x,y,bw,bh,UnitPixel) != Ok)
                    throw std::runtime_error("Could not apply blur.");
            }
            g.SetInterpolationMode(InterpolationModeBilinear);
            ImageAttributes edge;
            edge.SetWrapMode(WrapModeTileFlipXY);
            if (g.DrawImage(&reduced, Rect(x,y,bw,bh), 0,0,sw,sh,UnitPixel,&edge) != Ok)
                throw std::runtime_error("Could not draw blur.");
        }
        if (item.kind == 3) caption = &item;
    }
    if (plan.halo && point && time - point->time <= 200) {
        int radius = std::max(10, h / 48);
        int x = point->x * w / 10000, y = point->y * h / 10000;
        SolidBrush glow(Color(110,255,222,35));
        Pen ring(Color(235,255,213,24), 2.f);
        g.FillEllipse(&glow,x-radius,y-radius,radius*2,radius*2);
        g.DrawEllipse(&ring,x-radius,y-radius,radius*2,radius*2);
        if (click && time - click->time < 430) {
            int r = radius + radius * (time - click->time) / 250;
            Pen wave(Color(220,255,85,76), 3.f);
            g.DrawEllipse(&wave,click->x*w/10000-r,click->y*h/10000-r,r*2,r*2);
        }
    }
    if (zoom > 1.001f) {
        g.Flush(FlushIntentionSync);
        int width = std::max(1, int(w / zoom)), height = std::max(1, int(h / zoom));
        int x = std::clamp(fx * w / 10000 - width / 2, 0, w-width);
        int y = std::clamp(fy * h / 10000 - height / 2, 0, h-height);
        auto copy = bgra;
        Bitmap snapshot(w,h,w*4,PixelFormat32bppRGB,copy.data());
        g.SetInterpolationMode(InterpolationModeBilinear);
        if (g.DrawImage(&snapshot,Rect(0,0,w,h),x,y,width,height,UnitPixel) != Ok)
            throw std::runtime_error("Could not draw zoom.");
    }
    if (caption) {
        float size = std::max(12.f, std::min(h * .048f, w * .064f));
        FontFamily family(L"Segoe UI");
        Font font(&family,size,FontStyleBold,UnitPixel);
        StringFormat format;
        format.SetAlignment(StringAlignmentCenter);
        format.SetLineAlignment(StringAlignmentCenter);
        format.SetTrimming(StringTrimmingEllipsisCharacter);
        const auto text = caption->text.c_str();
        RectF measured;
        g.MeasureString(text, -1, &font, RectF(0,0,w*.86f,h*.4f), &format, &measured);
        float boxH = std::min(h*.55f, std::max(size*1.65f,measured.Height + size*.55f));
        float boxW = std::min(w*.94f,measured.Width + size*1.8f);
        RectF bounds((w-boxW)/2,h*.93f-boxH,boxW,boxH);
        SolidBrush plate(Color(210,12,15,30)), white(Color(255,255,255,255));
        g.FillRectangle(&plate,bounds);
        g.SetTextRenderingHint(TextRenderingHintAntiAliasGridFit);
        if (g.DrawString(text,-1,&font,bounds,&format,&white) != Ok) throw std::runtime_error("Cannot draw caption.");
    }
}

void readPlanes(IMFSample* sample, std::vector<BYTE>& nv) {
    ComPtr<IMFMediaBuffer> buffer;
    check_hresult(sample->ConvertToContiguousBuffer(&buffer));
    ComPtr<IMF2DBuffer> image;
    if (SUCCEEDED(buffer.As(&image))) {
        check_hresult(image->ContiguousCopyTo(nv.data(),DWORD(nv.size())));
    } else {
        BYTE* data;
        DWORD length;
        check_hresult(buffer->Lock(&data,nullptr,&length));
        if (length == nv.size()) std::memcpy(nv.data(),data,length);
        buffer->Unlock();
        if (length != nv.size()) throw std::runtime_error("Unexpected NV12 stride.");
    }
}

void expand(const std::vector<BYTE>& nv, int w, int h, std::vector<BYTE>& pixels) {
    for (int y=0;y<h;++y) {
        const BYTE* uv = nv.data()+w*h+(y/2)*w;
        for (int x=0;x<w;++x) {
            int n=y*w+x;
            int l=std::max(0,int(nv[n])-16)*298;
            int u=uv[x&~1]-128, v=uv[x|1]-128;
            auto* p = &pixels[size_t(n)*4];
            p[0] = BYTE(std::clamp((l+541*u+128)>>8,0,255));
            p[1] = BYTE(std::clamp((l-55*u-136*v+128)>>8,0,255));
            p[2] = BYTE(std::clamp((l+459*v+128)>>8,0,255));
            p[3] = 255;
        }
    }
}

void emitFrame(int at, const std::vector<BYTE>& pixels, int width, int height) {
    auto bmp = webcamPreviewBitmap(pixels,width,height,false,800);
    constexpr DWORD flags = CRYPT_STRING_BASE64 | CRYPT_STRING_NOCRLF;
    DWORD n = 0;
    if (!CryptBinaryToStringA(bmp.data(), DWORD(bmp.size()), flags, nullptr, &n)) throw std::runtime_error("Preview conversion failed.");
    std::string data(n,'\0');
    if (!CryptBinaryToStringA(bmp.data(), DWORD(bmp.size()), flags, data.data(), &n)) throw std::runtime_error("Preview conversion failed.");
    std::cout << at << " " << data.c_str() << std::endl;
}

void render(const wchar_t* video, const wchar_t* output, const Plan& plan) {
    bool preview = wcscmp(output,L"--watch") == 0;
    constexpr DWORD all=static_cast<DWORD>(MF_SOURCE_READER_ALL_STREAMS);
    constexpr DWORD any=static_cast<DWORD>(MF_SOURCE_READER_ANY_STREAM);
    DWORD vid=all, aud=all, outVideo=0, outAudio=0;
    ComPtr<IMFSourceReader> reader;
    ComPtr<IMFSinkWriter> writer;
    check_hresult(MFCreateSourceReaderFromURL(video,nullptr,&reader));
    check_hresult(reader->SetStreamSelection(all,FALSE));
    ComPtr<IMFMediaType> native, audio;
    for (DWORD i=0;i<32;++i) {
        ComPtr<IMFMediaType> mt;
        if (FAILED(reader->GetNativeMediaType(i,0,&mt))) break;
        GUID major{};
        check_hresult(mt->GetGUID(MF_MT_MAJOR_TYPE,&major));
        if (major==MFMediaType_Video && !native) { vid=i; native=mt; }
        if (!preview && major==MFMediaType_Audio && !audio) { aud=i; audio=mt; }
    }
    if (!native) throw std::runtime_error("No video track.");
    UINT32 width,height,num=30,den=1;
    check_hresult(MFGetAttributeSize(native.Get(),MF_MT_FRAME_SIZE,&width,&height));
    if (width<2 || height<2 || width>8192 || height>8192 || (width|height)&1)
        throw std::runtime_error("Effects require even video dimensions.");
    if (FAILED(MFGetAttributeRatio(native.Get(),MF_MT_FRAME_RATE,&num,&den)) || !num || !den) { num=30; den=1; }
    check_hresult(reader->SetStreamSelection(vid,TRUE));
    ComPtr<IMFMediaType> raw;
    check_hresult(MFCreateMediaType(&raw));
    check_hresult(raw->SetGUID(MF_MT_MAJOR_TYPE,MFMediaType_Video));
    check_hresult(raw->SetGUID(MF_MT_SUBTYPE,MFVideoFormat_NV12));
    check_hresult(reader->SetCurrentMediaType(vid,nullptr,raw.Get()));
    if (!preview) {
        check_hresult(MFCreateSinkWriterFromURL(output,nullptr,nullptr,&writer));
        auto setFormat = [&](IMFMediaType* mt) {
            check_hresult(mt->SetUINT32(MF_MT_INTERLACE_MODE,MFVideoInterlace_Progressive));
            check_hresult(MFSetAttributeSize(mt,MF_MT_FRAME_SIZE,width,height));
            check_hresult(MFSetAttributeRatio(mt,MF_MT_FRAME_RATE,num,den));
            check_hresult(MFSetAttributeRatio(mt,MF_MT_PIXEL_ASPECT_RATIO,1,1));
        };
        ComPtr<IMFMediaType> encoded;
        check_hresult(MFCreateMediaType(&encoded));
        check_hresult(encoded->SetGUID(MF_MT_MAJOR_TYPE,MFMediaType_Video));
        check_hresult(encoded->SetGUID(MF_MT_SUBTYPE,MFVideoFormat_H264));
        check_hresult(encoded->SetUINT32(MF_MT_AVG_BITRATE,std::clamp(width*height*6u,1500000u,50000000u)));
        setFormat(encoded.Get());
        check_hresult(writer->AddStream(encoded.Get(),&outVideo));
        setFormat(raw.Get());
        check_hresult(writer->SetInputMediaType(outVideo,raw.Get(),nullptr));
        if (audio) {
            GUID codec{};
            check_hresult(audio->GetGUID(MF_MT_SUBTYPE,&codec));
            if (codec != MFAudioFormat_AAC) throw std::runtime_error("Effects export supports AAC audio.");
            check_hresult(reader->SetStreamSelection(aud,TRUE));
            check_hresult(writer->AddStream(audio.Get(),&outAudio));
        }
        check_hresult(writer->BeginWriting());
    }
    LONGLONG begin=plan.start*10000LL, until=plan.end*10000LL;
    if (begin>20000000LL) {
        PROPVARIANT where{};
        where.vt=VT_I8;
        where.hVal.QuadPart=begin-10000000;
        check_hresult(reader->SetCurrentPosition(GUID_NULL,where));
    }
    bool doneVideo=false, doneAudio=!audio, wrote=false;
    int reported=-1, next=plan.start;
    auto startClock=steady_clock::now();
    std::vector<BYTE> pixels;
    const DWORD bytes=width*height*3/2;
    std::vector<BYTE> nv(bytes);
    unsigned processed=0, unchanged=0;
    while (!doneVideo || !doneAudio) {
        DWORD index=0,flags=0;
        LONGLONG tick=0;
        ComPtr<IMFSample> input;
        check_hresult(reader->ReadSample(any,0,&index,&flags,&tick,&input));
        if (flags & MF_SOURCE_READERF_ERROR) throw std::runtime_error("Frame decode failed.");
        bool still=preview && begin==until;
        LONGLONG duration=0;
        if (input) input->GetSampleDuration(&duration);
        if (duration<=0) duration=10000000LL*den/num;
        if ((!still && tick>=until) || (flags & MF_SOURCE_READERF_ENDOFSTREAM)) {
            if (index==vid) doneVideo=true;
            if (index==aud) doneAudio=true;
            if (!doneVideo || !doneAudio) check_hresult(reader->SetStreamSelection(index,FALSE));
            continue;
        }
        if (!input || tick+duration<=begin) continue;
        LONGLONG stamp=std::max(tick,begin);
        if (index==aud) {
            if (tick < begin) continue;
            check_hresult(input->SetSampleTime(tick-begin));
            check_hresult(writer->WriteSample(outAudio,input.Get()));
            continue;
        }
        if (index!=vid) throw std::runtime_error("Unknown media track.");
        int ms=int(stamp/10000);
        if (preview && ms<next) continue;
        bool active=plan.active(ms);
        readPlanes(input.Get(),nv);
        if (preview || active) {
            if (pixels.empty()) pixels.resize(size_t(width)*height*4);
            expand(nv,width,height,pixels);
            if (active) transform(plan,ms,width,height,pixels);
        }
        if (preview) {
            if (!wrote) startClock=steady_clock::now();
            emitFrame(ms,pixels,width,height);
            if (still || !std::cout) return;
            next=ms+120;
            std::this_thread::sleep_until(startClock+milliseconds(next-plan.start));
        } else {
            ComPtr<IMFMediaBuffer> buffer;
            ComPtr<IMFSample> result;
            check_hresult(MFCreateMemoryBuffer(bytes,&buffer));
            BYTE* dest;
            check_hresult(buffer->Lock(&dest,nullptr,nullptr));
            if (active) {
                convertBgraToNv12Bt709(pixels.data(),width*4,width,height,dest);
                ++processed;
            } else {
                std::memcpy(dest,nv.data(),bytes);
                ++unchanged;
            }
            check_hresult(buffer->Unlock());
            check_hresult(buffer->SetCurrentLength(bytes));
            check_hresult(MFCreateSample(&result));
            check_hresult(result->AddBuffer(buffer.Get()));
            check_hresult(result->SetSampleTime(stamp-begin));
            check_hresult(result->SetSampleDuration(std::min(tick+duration,until)-stamp));
            check_hresult(writer->WriteSample(outVideo,result.Get()));
            int progress=int(100*(stamp-begin)/(until-begin));
            if (reported!=progress) std::cout << "progress " << (reported=progress) << std::endl;
        }
        wrote=true;
    }
    if (!wrote) throw std::runtime_error("No frames in the selection.");
    if (writer) {
        check_hresult(writer->Finalize());
        std::cout << "frames " << processed << " " << unchanged << std::endl;
    }
}
}

int applyEffects(const wchar_t* input,const wchar_t* output,const wchar_t* path) {
    ULONG_PTR token=0;
    GdiplusStartupInput settings;
    if (GdiplusStartup(&token,&settings,nullptr)!=Ok) return 51;
    if (FAILED(MFStartup(MF_VERSION))) { GdiplusShutdown(token); return 52; }
    int code=0;
    try { render(input,output,Plan(path)); }
    catch (const winrt::hresult_error& e) {
        std::cerr << winrt::to_string(e.message()) << " (0x" << std::hex << e.code().value << ")" << std::endl;
        code=53;
    }
    catch (const std::exception& e) { std::cerr << e.what() << std::endl; code=54; }
    MFShutdown();
    GdiplusShutdown(token);
    return code;
}
