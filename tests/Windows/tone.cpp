#include <Windows.h>
#include <mfapi.h>
#include <mfidl.h>
#include <mfreadwrite.h>
#include <winrt/base.h>
#include <wrl/client.h>
#include <iostream>
#include <cmath>

using Microsoft::WRL::ComPtr;
using winrt::check_hresult;

static ComPtr<IMFMediaType> audio(bool compressed) {
    ComPtr<IMFMediaType> t;
    check_hresult(MFCreateMediaType(&t));
    check_hresult(t->SetGUID(MF_MT_MAJOR_TYPE, MFMediaType_Audio));
    check_hresult(t->SetGUID(MF_MT_SUBTYPE, compressed ? MFAudioFormat_AAC : MFAudioFormat_PCM));
    check_hresult(t->SetUINT32(MF_MT_AUDIO_SAMPLES_PER_SECOND,48000));
    check_hresult(t->SetUINT32(MF_MT_AUDIO_NUM_CHANNELS,2));
    check_hresult(t->SetUINT32(MF_MT_AUDIO_BITS_PER_SAMPLE,16));
    check_hresult(t->SetUINT32(MF_MT_AUDIO_AVG_BYTES_PER_SECOND,compressed ? 16000 : 192000));
    if (!compressed) check_hresult(t->SetUINT32(MF_MT_AUDIO_BLOCK_ALIGNMENT,4));
    return t;
}

static ComPtr<IMFMediaType> video(bool compressed) {
    ComPtr<IMFMediaType> t;
    check_hresult(MFCreateMediaType(&t));
    check_hresult(t->SetGUID(MF_MT_MAJOR_TYPE,MFMediaType_Video));
    check_hresult(t->SetGUID(MF_MT_SUBTYPE,compressed ? MFVideoFormat_H264 : MFVideoFormat_NV12));
    check_hresult(t->SetUINT32(MF_MT_INTERLACE_MODE,MFVideoInterlace_Progressive));
    if (compressed) check_hresult(t->SetUINT32(MF_MT_AVG_BITRATE,1500000));
    check_hresult(MFSetAttributeSize(t.Get(),MF_MT_FRAME_SIZE,320,240));
    check_hresult(MFSetAttributeRatio(t.Get(),MF_MT_FRAME_RATE,25,1));
    check_hresult(MFSetAttributeRatio(t.Get(),MF_MT_PIXEL_ASPECT_RATIO,1,1));
    return t;
}

static void generate(const wchar_t* path) {
    ComPtr<IMFSinkWriter> sink;
    check_hresult(MFCreateSinkWriterFromURL(path,nullptr,nullptr,&sink));
    DWORD v=0,a=0;
    check_hresult(sink->AddStream(video(true).Get(),&v));
    check_hresult(sink->AddStream(audio(true).Get(),&a));
    check_hresult(sink->SetInputMediaType(v,video(false).Get(),nullptr));
    check_hresult(sink->SetInputMediaType(a,audio(false).Get(),nullptr));
    check_hresult(sink->BeginWriting());
    for (int i=0;i<60;i++) {
        for (auto stream : {v,a}) {
            DWORD bytes = stream==v ? 320*240*3/2 : 1920*4;
            ComPtr<IMFSample> s;
            ComPtr<IMFMediaBuffer> b;
            check_hresult(MFCreateSample(&s));
            check_hresult(MFCreateMemoryBuffer(bytes,&b));
            BYTE* data=nullptr;
            check_hresult(b->Lock(&data,nullptr,nullptr));
            if (stream==v) {
                memset(data,128,bytes);
                for (int p=0;p<320*240;p++) data[p]=((p%320)/10)%2 ? 215 : 48;
            } else {
                auto pcm = reinterpret_cast<short*>(data);
                for (int n=0;n<1920;n++) pcm[n*2]=pcm[n*2+1]=short(std::sin((i*1920+n)*440.0*6.283185307/48000)*9500);
            }
            check_hresult(b->Unlock());
            check_hresult(b->SetCurrentLength(bytes));
            check_hresult(s->AddBuffer(b.Get()));
            check_hresult(s->SetSampleTime(i*400000LL));
            check_hresult(s->SetSampleDuration(400000));
            check_hresult(sink->WriteSample(stream,s.Get()));
        }
    }
    check_hresult(sink->Finalize());
}

static bool inspect(const wchar_t* path) {
    ComPtr<IMFSourceReader> reader;
    check_hresult(MFCreateSourceReaderFromURL(path,nullptr,&reader));
    constexpr DWORD stream=static_cast<DWORD>(MF_SOURCE_READER_FIRST_AUDIO_STREAM);
    check_hresult(reader->SetStreamSelection(static_cast<DWORD>(MF_SOURCE_READER_ALL_STREAMS),FALSE));
    check_hresult(reader->SetStreamSelection(stream,TRUE));
    check_hresult(reader->SetCurrentMediaType(stream,nullptr,audio(false).Get()));
    unsigned loud=0,frames=0;
    for (;;) {
        ComPtr<IMFSample> sample;
        DWORD flags=0;
        check_hresult(reader->ReadSample(stream,0,nullptr,&flags,nullptr,&sample));
        if (flags & MF_SOURCE_READERF_ENDOFSTREAM) break;
        if (!sample) continue;
        ComPtr<IMFMediaBuffer> b;
        check_hresult(sample->ConvertToContiguousBuffer(&b));
        BYTE* data=nullptr;
        DWORD bytes=0;
        check_hresult(b->Lock(&data,nullptr,&bytes));
        for (DWORD i=0;i<bytes/4;i++)
            if (std::abs(int(reinterpret_cast<short*>(data)[2*i]))>1500) loud++;
        frames+=bytes/4;
        b->Unlock();
    }
    std::cout << "Decoded PCM frames " << frames << ", above threshold " << loud << std::endl;
    return frames>48000 && frames<68000 && loud>28000;
}

int wmain(int argc,wchar_t** argv) {
    if (argc!=3) return 1;
    winrt::init_apartment();
    check_hresult(MFStartup(MF_VERSION));
    try {
        if (wcscmp(argv[1],L"--make")==0) generate(argv[2]);
        else if (!inspect(argv[2])) return 2;
    } catch (winrt::hresult_error const& error) {
        std::cerr << winrt::to_string(error.message()) << std::endl;
        return 3;
    }
    MFShutdown();
    return 0;
}
