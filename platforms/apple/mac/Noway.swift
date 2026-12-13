import SwiftUI
import AppKit
import ScreenCaptureKit
import AVFoundation

final class Delegate: NSObject, NSApplicationDelegate {
    var saving = false
    var awaiting = false
    var onExit: (() -> Void)?
    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        if saving {
            if !awaiting {
                awaiting = true
                onExit?()
            }
            return .terminateLater
        }
        return .terminateNow
    }
    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }
}

@MainActor
final class Recorder: NSObject, ObservableObject, SCStreamDelegate, SCRecordingOutputDelegate {
    @Published var state = "Ready"
    @Published var running = false
    @Published var busy = false
    @Published var cursor = true
    @Published var audio = false
    @Published var fps = 30
    @Published var started = Date()
    @Published var saved: URL?
    var delegate: Delegate?
    private var stream: SCStream?
    private var recording: SCRecordingOutput?
    private var destination: URL?
    private var pending: URL?
    private var stopping = false
    private var starting = false
    private var stopRequested = false
    let folder = FileManager.default.urls(for: .moviesDirectory, in: .userDomainMask)[0].appendingPathComponent("Noway Shot")

    func begin() async {
        guard !running, !busy else { return }
        busy = true
        stopRequested = false
        delegate?.saving = true
        state = "Waiting for screen access…"
        do {
            let sources = try await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: true)
            if stopRequested { finish("Cancelled"); return }
            guard let display = sources.displays.first(where: { $0.displayID == CGMainDisplayID() }) else {
                finish("No main display available.")
                return
            }
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            try ClipStore.checkSpace(folder)
            let file = folder.appendingPathComponent("Noway Shot \(UUID().uuidString.prefix(10)).mp4")
            let settings = SCStreamConfiguration()
            let scale = min(1.0, 3840.0 / Double(max(display.width, display.height)))
            settings.width = Int(Double(display.width) * scale) / 2 * 2
            settings.height = Int(Double(display.height) * scale) / 2 * 2
            settings.showsCursor = cursor
            settings.capturesAudio = audio
            settings.excludesCurrentProcessAudio = true
            settings.minimumFrameInterval = CMTime(value: 1, timescale: CMTimeScale(fps))
            let excluded = sources.applications.filter { $0.processID == ProcessInfo.processInfo.processIdentifier }
            let filter = SCContentFilter(display: display, excludingApplications: excluded, exceptingWindows: [])
            let current = SCStream(filter: filter, configuration: settings, delegate: self)
            let config = SCRecordingOutputConfiguration()
            let partial = file.deletingPathExtension().appendingPathExtension("partial.mp4")
            config.outputURL = partial
            config.outputFileType = .mp4
            config.videoCodecType = .h264
            let output = SCRecordingOutput(configuration: config, delegate: self)
            try current.addRecordingOutput(output)
            stream = current
            recording = output
            destination = file
            pending = partial
            starting = true
            try await current.startCapture()
            starting = false
            if stopRequested { await stop() }
        } catch {
            finish(error.localizedDescription)
        }
    }

    func stop() async {
        stopRequested = true
        guard !starting, !stopping, let current = stream else { return }
        stopping = true
        busy = true
        state = "Saving video…"
        do { try await current.stopCapture() }
        catch { finish(error.localizedDescription) }
    }

    private func finish(_ message: String) {
        starting = false
        stopping = false
        stream = nil
        recording = nil
        running = false
        busy = false
        state = message
        delegate?.saving = false
        if delegate?.awaiting == true { NSApplication.shared.reply(toApplicationShouldTerminate: true) }
    }

    nonisolated func recordingOutputDidStartRecording(_ recordingOutput: SCRecordingOutput) {
        Task { @MainActor in
            guard recordingOutput === self.recording, !self.stopRequested else { return }
            self.running = true
            self.busy = false
            self.started = Date()
            self.state = "Recording main display"
        }
    }

    nonisolated func recordingOutputDidFinishRecording(_ recordingOutput: SCRecordingOutput) {
        Task { @MainActor in
            guard recordingOutput === self.recording else { return }
            guard let file = self.destination, let partial = self.pending else { self.finish("No video path."); return }
            do {
                try await ClipStore.commit(partial, to: file)
                self.saved = file
                self.finish("Saved to Movies / Noway Shot")
            } catch { self.finish(error.localizedDescription) }
        }
    }

    nonisolated func recordingOutput(_ recordingOutput: SCRecordingOutput, didFailWithError error: Error) {
        Task { @MainActor in
            if recordingOutput === self.recording { self.finish(error.localizedDescription) }
        }
    }

    nonisolated func stream(_ stream: SCStream, didStopWithError error: Error) {
        Task { @MainActor in
            if stream === self.stream { self.finish(error.localizedDescription) }
        }
    }
}

@main
struct NowayShot: App {
    @NSApplicationDelegateAdaptor(Delegate.self) private var delegate
    @StateObject private var recorder = Recorder()
    var body: some Scene {
        Window("Noway Shot", id: "recorder") {
            VStack(spacing: 18) {
                HStack {
                    Image(systemName: "record.circle.fill").foregroundStyle(.pink)
                    Text("Noway Shot").bold()
                    Spacer()
                    Text("Main display").foregroundStyle(.secondary).font(.body)
                }.font(.title2)
                VStack(spacing: 10) {
                    Text(recorder.state).font(.headline).multilineTextAlignment(.center)
                    Group {
                        if recorder.running { Text(recorder.started, style: .timer) }
                        else { Text("00:00") }
                    }.font(.system(size: 36, weight: .bold, design: .monospaced))
                }.frame(maxWidth: .infinity, minHeight: 118).padding(10)
                    .background(Color(red: 0.09, green: 0.11, blue: 0.21)).foregroundStyle(.white).cornerRadius(18)
                HStack {
                    Toggle("Cursor", isOn: $recorder.cursor)
                    Toggle("Mac audio", isOn: $recorder.audio)
                    Spacer()
                    Picker("FPS", selection: $recorder.fps) {
                        ForEach([15, 30, 60], id: \.self) { rate in Text(String(rate)).tag(rate) }
                    }.frame(width: 112)
                }.disabled(recorder.running || recorder.busy)
                Button {
                    Task {
                        if recorder.running { await recorder.stop() }
                        else { await recorder.begin() }
                    }
                } label: {
                    Text(recorder.running ? "Stop and save" : "Start recording").frame(maxWidth: .infinity)
                }.buttonStyle(.borderedProminent).tint(.pink).controlSize(.large).disabled(recorder.busy)
                HStack {
                    Text("MP4   ·   Movies / Noway Shot").foregroundStyle(.secondary)
                    Spacer()
                    if let saved = recorder.saved {
                        Button("Play") { NSWorkspace.shared.open(saved) }
                        Button("Show in Finder") { NSWorkspace.shared.activateFileViewerSelecting([saved]) }
                    }
                }
            }.padding(24).frame(width: 474).onAppear {
                recorder.delegate = delegate
                delegate.onExit = { [weak recorder] in Task { @MainActor in await recorder?.stop() } }
            }
        }.windowResizability(.contentSize)
    }
}
