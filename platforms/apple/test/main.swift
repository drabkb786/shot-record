import AVFoundation
import Foundation

let root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
defer { try? FileManager.default.removeItem(at: root) }
try ClipStore.checkSpace(root)
let source = root.appendingPathComponent("Clip.partial.mp4")
let saved = root.appendingPathComponent("Clip.mp4")
let (encoder, track) = try ClipStore.writer(at: source, width: 320, height: 240, orientation: 1)
let feed = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput: track, sourcePixelBufferAttributes: [
    kCVPixelBufferPixelFormatTypeKey as String: Int(kCVPixelFormatType_32BGRA),
    kCVPixelBufferWidthKey as String: 320,
    kCVPixelBufferHeightKey as String: 240
])
precondition(encoder.startWriting())
encoder.startSession(atSourceTime: .zero)
for n in 0..<36 {
    let deadline = Date().addingTimeInterval(6)
    while !track.isReadyForMoreMediaData && Date() < deadline { Thread.sleep(forTimeInterval: 0.01) }
    var ptr: CVPixelBuffer?
    precondition(CVPixelBufferPoolCreatePixelBuffer(nil, feed.pixelBufferPool!, &ptr) == kCVReturnSuccess)
    let frame = ptr!
    CVPixelBufferLockBaseAddress(frame, [])
    memset(CVPixelBufferGetBaseAddress(frame)!, Int32(n * 5), CVPixelBufferGetBytesPerRow(frame) * 240)
    CVPixelBufferUnlockBaseAddress(frame, [])
    precondition(feed.append(frame, withPresentationTime: CMTime(value: Int64(n), timescale: 30)))
}
track.markAsFinished()
let done = DispatchSemaphore(value: 0)
encoder.finishWriting { done.signal() }
precondition(done.wait(timeout: .now()+12) == .success)
precondition(encoder.status == .completed)
try ClipStore.commit(source, to: saved)
let asset = AVURLAsset(url: saved)
precondition(abs(asset.duration.seconds - 1.2) < 0.06)
let reader = try AVAssetReader(asset: asset)
let output = AVAssetReaderTrackOutput(track: asset.tracks(withMediaType: .video)[0], outputSettings: [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA])
reader.add(output)
precondition(reader.startReading())
var count = 0
while let sample = output.copyNextSampleBuffer() {
    precondition(CMSampleBufferGetImageBuffer(sample) != nil)
    count += 1
}
precondition(count == 36)
print("PASS Apple clip, 36 decoded frames", asset.duration.seconds)
let broken = root.appendingPathComponent("empty.mp4")
try Data().write(to: source)
do {
    try ClipStore.commit(source, to: broken)
    fatalError("Empty video accepted")
} catch {
    precondition(FileManager.default.fileExists(atPath: source.path))
    precondition(!FileManager.default.fileExists(atPath: broken.path))
    print("PASS Unreadable input preserved")
}
