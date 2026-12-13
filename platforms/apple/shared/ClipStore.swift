import Foundation
import AVFoundation

enum ClipIssue: LocalizedError {
    case insufficientSpace, invalid, encoder
    var errorDescription: String? {
        switch self {
        case .insufficientSpace: return "Free up storage before recording."
        case .invalid: return "Video could not be verified. The unfinished file was kept."
        case .encoder: return "Unable to finish the video. The unfinished file was kept."
        }
    }
}

enum ClipStore {
    static func checkSpace(_ directory: URL) throws {
        let attributes = try FileManager.default.attributesOfFileSystem(forPath: directory.path)
        if let free = attributes[.systemFreeSize] as? NSNumber, free.int64Value < 200 * 1024 * 1024 {
            throw ClipIssue.insufficientSpace
        }
    }

    static func commit(_ source: URL, to destination: URL) async throws {
        let asset = AVURLAsset(url: source, options: [AVURLAssetPreferPreciseDurationAndTimingKey: true])
        guard let track = try await asset.loadTracks(withMediaType: .video).first else {
            NSLog("No video track in output")
            throw ClipIssue.invalid
        }
        let duration = try await asset.load(.duration)
        guard duration.seconds.isFinite, duration.seconds > 0 else {
            NSLog("The video has no duration")
            throw ClipIssue.invalid
        }
        let reader = try AVAssetReader(asset: asset)
        let out = AVAssetReaderTrackOutput(track: track, outputSettings: nil)
        guard reader.canAdd(out) else { throw ClipIssue.invalid }
        reader.add(out)
        guard reader.startReading() else { throw reader.error ?? ClipIssue.invalid }
        var found = false
        for _ in 0..<8 {
            guard let sample = out.copyNextSampleBuffer() else { break }
            if CMSampleBufferIsValid(sample) && CMSampleBufferGetNumSamples(sample) > 0 &&
                (CMSampleBufferGetDataBuffer(sample) != nil || CMSampleBufferGetImageBuffer(sample) != nil) {
                found = true
                break
            }
        }
        reader.cancelReading()
        guard found else {
            NSLog("Cannot read a first video sample")
            throw ClipIssue.invalid
        }
        try FileManager.default.moveItem(at: source, to: destination)
    }

    static func writer(at url: URL, width: Int, height: Int, orientation: Int) throws -> (AVAssetWriter, AVAssetWriterInput) {
        let scale = min(1.0, 1920.0 / Double(max(width, height)))
        let options: [String:Any] = [
            AVVideoCodecKey: AVVideoCodecType.h264,
            AVVideoWidthKey: Int(Double(width) * scale) / 2 * 2,
            AVVideoHeightKey: Int(Double(height) * scale) / 2 * 2,
            AVVideoCompressionPropertiesKey: [AVVideoAverageBitRateKey: 6_000_000]
        ]
        let input = AVAssetWriterInput(mediaType: .video, outputSettings: options)
        input.expectsMediaDataInRealTime = true
        switch orientation {
        case 6: input.transform = CGAffineTransform(rotationAngle: .pi / 2)
        case 8: input.transform = CGAffineTransform(rotationAngle: -.pi / 2)
        case 3: input.transform = CGAffineTransform(rotationAngle: .pi)
        default: break
        }
        let encoder = try AVAssetWriter(outputURL: url, fileType: .mp4)
        guard encoder.canAdd(input) else { throw ClipIssue.encoder }
        encoder.add(input)
        return (encoder, input)
    }
}
