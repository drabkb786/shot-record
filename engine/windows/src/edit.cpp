#include <Windows.h>
#include <wincrypt.h>
#include <winrt/Windows.Foundation.h>
#include <winrt/Windows.Graphics.Imaging.h>
#include <thread>
#include <vector>
#include <winrt/Windows.Foundation.Collections.h>
#include <winrt/Windows.Storage.h>
#include <winrt/Windows.Storage.Streams.h>
#include <winrt/Windows.Media.Editing.h>
#include <winrt/Windows.Media.MediaProperties.h>
#include <winrt/Windows.Media.Transcoding.h>
#include <algorithm>
#include <chrono>
#include <iostream>

using namespace winrt;
using namespace Windows::Storage;
using namespace Windows::Media::Editing;
using namespace Windows::Media::MediaProperties;
using namespace Windows::Media::Transcoding;
using namespace std::chrono;

int editVideo(int argc, wchar_t* argv[]) {
    try {
        const auto input = StorageFile::GetFileFromPathAsync(argv[2]).get();
        auto clip = MediaClip::CreateFromFileAsync(input).get();
        const auto length = clip.OriginalDuration();
        const auto millis = duration_cast<milliseconds>(length).count();
        if (millis < 1) return 20;
        if (argc == 3) {
            std::cout << millis << std::endl;
            return 0;
        }
        if (argc == 5) {
            const auto start = std::clamp<int64_t>(std::stoll(argv[3]), 0, millis - 1);
            const auto stop = std::clamp<int64_t>(std::stoll(argv[4]), start, millis);
            MediaComposition timeline;
            timeline.Clips().Append(clip);
            const auto origin = steady_clock::now();
            auto at = start;
            do {
                auto thumbnail = timeline.GetThumbnailAsync(milliseconds(at), 720, 0, VideoFramePrecision::NearestFrame).get();
                if (!thumbnail.Size() || thumbnail.Size() > 12000000) return 26;
                const auto size = static_cast<uint32_t>(thumbnail.Size());
                Streams::DataReader reader(thumbnail.GetInputStreamAt(0));
                if (reader.LoadAsync(size).get() != size) return 27;
                std::vector<BYTE> bytes(size);
                reader.ReadBytes(bytes);
                constexpr DWORD flags = CRYPT_STRING_BASE64 | CRYPT_STRING_NOCRLF;
                DWORD len = 0;
                if (!CryptBinaryToStringA(bytes.data(), size, flags, nullptr, &len)) return 28;
                std::string data(len, '\0');
                if (!CryptBinaryToStringA(bytes.data(), size, flags, data.data(), &len)) return 29;
                std::cout << at << " " << data.c_str() << std::endl;
                if (!std::cout || start == stop) break;
                std::this_thread::sleep_until(origin + milliseconds(at - start + 125));
                at = start + duration_cast<milliseconds>(steady_clock::now() - origin).count();
            } while (at < stop);
            return 0;
        }
        auto start = std::stoll(argv[4]);
        auto end = std::stoll(argv[5]);
        if (start < 0 || end <= start || end > millis + 1) return 21;
        auto dest = StorageFile::GetFileFromPathAsync(argv[3]).get();
        if (input.IsEqual(dest)) return 22;
        clip.TrimTimeFromStart(milliseconds(start));
        if (end < millis) clip.TrimTimeFromEnd(length - milliseconds(end));
        MediaComposition timeline;
        timeline.Clips().Append(clip);
        auto profile = timeline.CreateDefaultEncodingProfile();
        auto operation = timeline.RenderToFileAsync(dest, MediaTrimmingPreference::Precise, profile);
        operation.Progress([](auto const&, double progress) {
            std::cout << "progress " << static_cast<int>(progress) << std::endl;
        });
        auto result = operation.get();
        if (result != TranscodeFailureReason::None) {
            std::cerr << "The MP4 encoder returned " << static_cast<int>(result) << std::endl;
            return 23;
        }
        return 0;
    } catch (hresult_error const& error) {
        std::cerr << to_string(error.message()) << " (0x" << std::hex << error.code().value << ")" << std::endl;
        return 24;
    } catch (std::exception const& error) {
        std::cerr << error.what() << std::endl;
        return 25;
    }
}
