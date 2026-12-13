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

    static func commit(_ source: URL, to destination: URL) throws {
        let asset = AVURLAsset(url: source)
        guard let track = asset.tracks(withMediaType: .video).first,
              asset.duration.seconds.isFinite, asset.duration.seconds > 0 else { throw ClipIssue.invalid }
        let reader = try AVAssetReader(asset: asset)
        let out = AVAssetReaderTrackOutput(track: track, outputSettings: nil)
        guard reader.canAdd(out) else { throw ClipIssue.invalid }
        reader.add(out)
        guard reader.startReading(), let sample = out.copyNextSampleBuffer(),
              CMSampleBufferGetTotalSampleSize(sample) > 0 else { throw ClipIssue.invalid }
        reader.cancelReading()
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
