#include <winrt/Windows.Foundation.h>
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
