import SwiftUI
import ReplayKit
import AVKit

struct BroadcastButton: UIViewRepresentable {
    func makeUIView(context: Context) -> RPSystemBroadcastPickerView {
        let button = RPSystemBroadcastPickerView(frame: CGRect(x: 0, y: 0, width: 72, height: 72))
        button.preferredExtension = (Bundle.main.bundleIdentifier ?? "my.noway.shot") + ".Broadcast"
        button.showsMicrophoneButton = false
        button.tintColor = .white
        return button
    }
    func updateUIView(_ view: RPSystemBroadcastPickerView, context: Context) {}
}

struct LibraryView: View {
    @Environment(\.scenePhase) var phase
    @State private var canRecord = false
    @State private var clips = [URL]()
    @State private var message = "Use the iOS broadcast button below."
    private var directory: URL? {
        FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: "group." + (Bundle.main.bundleIdentifier ?? "my.noway.shot"))
    }

    func reload() {
        #if targetEnvironment(simulator)
        message = "Screen recording requires an iPhone or iPad with a signed app."
        #else
        guard let directory else {
            message = "The app and broadcast extension need the same App Group."
            return
        }
        canRecord = true
        let files = (try? FileManager.default.contentsOfDirectory(at: directory, includingPropertiesForKeys: nil)) ?? []
        clips = files.filter { $0.pathExtension == "mp4" && !$0.lastPathComponent.contains(".partial.") }.sorted { $0.lastPathComponent > $1.lastPathComponent }
        let error = directory.appendingPathComponent("failure.txt")
        message = (try? String(contentsOf: error, encoding: .utf8)) ?? "Tap the button and choose Start Broadcast."
        #endif
    }

    var body: some View {
        NavigationStack {
            List {
                VStack(spacing: 16) {
                    Text("Screen recording").font(.headline)
                    if canRecord {
                        BroadcastButton().frame(width: 72, height: 72).background(.pink, in: Circle())
                    } else {
                        Image(systemName: "record.circle").font(.system(size: 56)).foregroundColor(.pink)
                    }
                    Text(message).multilineTextAlignment(.center)
                    Text("Video only. Stop from the red iOS indicator. Recordings stay on this device.").font(.footnote)
                }.frame(maxWidth: .infinity).padding(18)
                    .foregroundColor(.white).listRowBackground(Color(red: 0.09, green: 0.11, blue: 0.21))
                Section("Recordings") {
                    if clips.isEmpty { Text("Finished videos will appear here.").foregroundColor(.secondary) }
                    ForEach(clips, id: \.self) { url in
                        NavigationLink {
                            VideoPlayer(player: AVPlayer(url: url))
                                .navigationTitle("Recording")
                                .toolbar { ShareLink(item: url) }
                        } label: {
                            Label(url.deletingPathExtension().lastPathComponent, systemImage: "play.circle")
                        }
                    }
                }
            }.navigationTitle("Noway Shot").refreshable { reload() }
                .onAppear { reload() }
                .onChange(of: phase) { if $0 == .active { reload() } }
        }
    }
}

@main
struct NowayShotApp: App {
    var body: some Scene { WindowGroup { LibraryView() } }
}
