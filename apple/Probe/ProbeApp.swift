import SwiftUI

/// Not the app. Small tests on real devices for what no simulator can show. See
/// docs/TESTING-APPLE.md.
@main
struct ProbeApp: App {
  @State private var log = EventLog()
  @State private var parent: ParentProbe?
  @State private var camera: CameraProbe?
  @Environment(\.scenePhase) private var phase

  var body: some Scene {
    WindowGroup {
      TabView {
        if let parent {
          Tab("Eltern", systemImage: "ear") { ParentView(probe: parent) }
        }
        if let camera {
          Tab("Kamera", systemImage: "camera") { CameraView(probe: camera) }
        }
        Tab("Protokoll", systemImage: "list.bullet") { LogView(log: log) }
      }
      .task {
        guard parent == nil else { return }
        log.add("app started, \(DeviceInfo.text)")
        parent = ParentProbe(log: log)
        camera = CameraProbe(log: log)
        if ProcessInfo.processInfo.environment["PROBE_AUTOSTART"] != nil {
          await parent?.startUnattended()
        }
      }
      .onChange(of: phase) { _, new in log.add("scene is \(new)") }
    }
  }
}

enum DeviceInfo {
  static var text: String {
    var name = utsname()
    uname(&name)
    let model = withUnsafeBytes(of: &name.machine) { bytes in
      String(decoding: bytes.prefix { $0 != 0 }, as: UTF8.self)
    }
    return "\(model), \(ProcessInfo.processInfo.operatingSystemVersionString)"
  }
}
