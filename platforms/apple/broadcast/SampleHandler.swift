import ReplayKit
import AVFoundation
import CoreMedia

class SampleHandler: RPBroadcastSampleHandler {
    private var folder: URL?
    private var finalURL: URL?
    private var temporary: URL?
    private var writer: AVAssetWriter?
    private var video: AVAssetWriterInput?
    private var pauseStart: CMTime?
    private var last: CMTime?
    private var offset = CMTime.zero
    private var resuming = false
    private var stopped = false

    private func fail(_ reason: String) {
        guard !stopped else { return }
        stopped = true
        writer?.cancelWriting()
        if let folder {
            try? reason.write(to: folder.appendingPathComponent("failure.txt"), atomically: true, encoding: .utf8)
        }
        finishBroadcastWithError(NSError(domain: "NowayShot", code: 1, userInfo: [NSLocalizedDescriptionKey: reason]))
    }

    override func broadcastStarted(withSetupInfo setupInfo: [String: NSObject]?) {
        let appID = String((Bundle.main.bundleIdentifier ?? "").dropLast(".Broadcast".count))
        guard let location = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: "group." + appID) else {
            fail("App Group is unavailable.")
            return
        }
        folder = location
        try? FileManager.default.removeItem(at: location.appendingPathComponent("failure.txt"))
        let format = DateFormatter()
        format.locale = Locale(identifier: "en_US_POSIX")
        format.dateFormat = "yyyy-MM-dd HH-mm-ss"
        let name = "Noway Shot \(format.string(from: Date())) \(UUID().uuidString.prefix(5))"
        temporary = location.appendingPathComponent(name + ".partial.mp4")
        finalURL = location.appendingPathComponent(name + ".mp4")
    }

    private func start(_ frame: CVPixelBuffer, at time: CMTime, sample: CMSampleBuffer) throws {
        guard let temporary else { fail("Missing recording location."); return }
        let w = CVPixelBufferGetWidth(frame), h = CVPixelBufferGetHeight(frame)
        let scale = min(1.0, 1920.0 / Double(max(w,h)))
        let options: [String:Any] = [
            AVVideoCodecKey: AVVideoCodecType.h264,
            AVVideoWidthKey: Int(Double(w)*scale)/2*2,
            AVVideoHeightKey: Int(Double(h)*scale)/2*2,
            AVVideoCompressionPropertiesKey: [AVVideoAverageBitRateKey: 6_000_000]
        ]
        let input = AVAssetWriterInput(mediaType: .video, outputSettings: options)
        input.expectsMediaDataInRealTime = true
        if let orientation = CMGetAttachment(sample, key: RPVideoSampleOrientationKey as CFString, attachmentModeOut: nil) as? NSNumber {
            switch orientation.intValue {
            case 6: input.transform = CGAffineTransform(rotationAngle: .pi / 2)
            case 8: input.transform = CGAffineTransform(rotationAngle: -.pi / 2)
            case 3: input.transform = CGAffineTransform(rotationAngle: .pi)
            default: break
            }
        }
        let encoder = try AVAssetWriter(outputURL: temporary, fileType: .mp4)
        guard encoder.canAdd(input) else { fail("Unsupported video size."); return }
        encoder.add(input)
        guard encoder.startWriting() else { fail(encoder.error?.localizedDescription ?? "Cannot start recording."); return }
        encoder.startSession(atSourceTime: time)
        writer = encoder
        video = input
    }

    override func broadcastPaused() { pauseStart = last }
    override func broadcastResumed() { resuming = true }

    override func processSampleBuffer(_ sample: CMSampleBuffer, with type: RPSampleBufferType) {
        guard type == .video, !stopped, let frame = CMSampleBufferGetImageBuffer(sample) else { return }
        let time = CMSampleBufferGetPresentationTimeStamp(sample)
        if writer == nil {
            do { try start(frame, at: time, sample: sample) }
            catch { fail(error.localizedDescription); return }
        }
        guard let video, video.isReadyForMoreMediaData else { return }
        if resuming, let previous = pauseStart {
            offset = offset + (time - previous) - CMTime(value: 1, timescale: 30)
            resuming = false
        }
        last = time
        var info = CMSampleTimingInfo(duration: CMSampleBufferGetDuration(sample), presentationTimeStamp: time - offset, decodeTimeStamp: .invalid)
        var adjusted: CMSampleBuffer?
        let result = CMSampleBufferCreateCopyWithNewTiming(allocator: kCFAllocatorDefault, sampleBuffer: sample, sampleTimingEntryCount: 1, sampleTimingArray: &info, sampleBufferOut: &adjusted)
        guard result == noErr, let adjusted, video.append(adjusted) else {
            fail(writer?.error?.localizedDescription ?? "Video encoding stopped.")
            return
        }
    }

    override func broadcastFinished() {
        guard !stopped, let writer, let temporary, let finalURL else { return }
        stopped = true
        video?.markAsFinished()
        let done = DispatchSemaphore(value: 0)
        writer.finishWriting {
            if writer.status == .completed { try? FileManager.default.moveItem(at: temporary, to: finalURL) }
            done.signal()
        }
        _ = done.wait(timeout: .now() + 5)
    }
}
