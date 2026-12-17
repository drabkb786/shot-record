#include "audio_sample_utils.h"
#include "recording_tracks.h"
#include "presenter.h"
#include <filesystem>
#include <fstream>
#include <iostream>

int main() {
    namespace fs = std::filesystem;
    auto format = makeAacCompatibleAudioFormat({});
    auto dir = fs::temp_directory_path() / (L"Noway-Tracks-" + std::to_wstring(GetCurrentProcessId()));
    if (!fs::create_directory(dir)) return 1;
    const auto micPath = dir / L"mic.wav", pcPath = dir / L"pc.wav";
    RecordingTrack mic, pc;
    if (!mic.open(micPath.wstring(), format) || !pc.open(pcPath.wstring(), format)) return 2;
    std::atomic<int> blocks{0};
    bool synced = true;
    std::vector<int16_t> left, right;
    AudioMixer mixer(format,format,format,true,true,1.,
        [&](const BYTE* p,DWORD n,int64_t t,int64_t len) {
            synced &= n==1920 && len==100000 && t==blocks.load()*100000LL;
            synced &= *reinterpret_cast<const int16_t*>(p)==left.back()+right.back();
            ++blocks;
            return true;
        });
    mixer.tracks = [&](const BYTE* a,const BYTE* b,DWORD n) {
        left.push_back(*reinterpret_cast<const int16_t*>(a));
        right.push_back(*reinterpret_cast<const int16_t*>(b));
        return mic.append(a,n) && pc.append(b,n);
    };
    std::vector<int16_t> a(960,1100), b(960,2300);
    if (!mixer.start()) return 3;
    mixer.beginTimeline();
    for(int i=0;i<105;++i) {
        if (i==30) mixer.mute(true,true);
        if (i==55) { mixer.mute(true,false); mixer.mute(false,true); }
        if (i==78) {
            mixer.setPaused(true);
            Sleep(160);
            int n=blocks.load();
            Sleep(60);
            if (blocks!=n) return 4;
            mixer.setPaused(false);
            mixer.mute(false,false);
        }
        mixer.pushMicrophone(reinterpret_cast<BYTE*>(a.data()),1920);
        mixer.pushSystem(reinterpret_cast<BYTE*>(b.data()),1920);
        Sleep(10);
    }
    mixer.setPaused(true);
    mixer.stop();
    if (!synced || !mic.finish() || !pc.finish()) return 5;
    if (fs::file_size(micPath)!=80+1920ull*blocks || fs::file_size(pcPath)!=fs::file_size(micPath)) return 6;
    std::ifstream file(micPath,std::ios::binary);
    char header[80];
    file.read(header,80);
    if (!file || memcmp(header,"RIFF",4) || memcmp(header+72,"data",4)) return 7;
    file.close();
    fs::remove(micPath);
    fs::remove(pcPath);
    fs::remove(dir);
    int both=0, micOnly=0, pcOnly=0;
    for(size_t i=0;i<left.size();++i) {
        if (left[i]==1100 && right[i]==2300) ++both;
        if (!left[i] && right[i]==2300) ++pcOnly;
        if (left[i]==1100 && !right[i]) ++micOnly;
    }
    std::cout << "PCM clock " << blocks.load()*10 << " ms, 10ms blocks mixed=" << both
              << " microphone=" << micOnly << " system=" << pcOnly << " drift=0 samples\n";
    if (!both || !micOnly || !pcOnly) return 8;
    Presenter pen;
    std::vector<BYTE> frame(320*240*4,180);
    pen.command("pointer 5000 5000 11 3 1");
    pen.draw(frame.data(),320,240);
    if (frame[0]!=60 || frame[(120*320+160)*4+2]!=255) return 9;
    pen.command("clear");
    pen.command("hide");
    frame.assign(frame.size(),180);
    pen.draw(frame.data(),320,240);
    if (std::count(frame.begin(),frame.end(),180)!=static_cast<int>(frame.size())) return 10;
    pen.command("pointer 7000 6000 4 0 0");
    frame[(144*320+224)*4]=77;
    pen.draw(frame.data(),320,240);
    if (frame[(120*320+160)*4]!=77) return 11;
    std::cout << "Spotlight, pointer ink, clearing, zoom passed\n";
}
