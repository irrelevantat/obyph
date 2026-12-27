import SwiftUI

/// Survives the end of the app, because that is one of the tests. Contains no secrets.
@MainActor @Observable
final class EventLog {
  private(set) var lines: [String] = []
  let file = URL.documentsDirectory.appending(path: "probe.log")

  init() {
    let old = (try? String(contentsOf: file, encoding: .utf8)) ?? ""
    lines = old.split(separator: "\n").suffix(2000).map(String.init)
  }

  func add(_ text: String) {
    let time = Date.now.formatted(
      .verbatim(
        "\(year: .defaultDigits)-\(month: .twoDigits)-\(day: .twoDigits) \(hour: .twoDigits(clock: .twentyFourHour, hourCycle: .zeroBased)):\(minute: .twoDigits):\(second: .twoDigits)",
        locale: Locale(identifier: "en_US_POSIX"), timeZone: .current, calendar: .current))
    let line = "\(time)  \(text)"
    lines.append(line)
    if lines.count > 2500 { lines.removeFirst(500) }
    let data = Data((line + "\n").utf8)
    // Has to be writable while the device is locked.
    if let handle = try? FileHandle(forWritingTo: file) {
      _ = try? handle.seekToEnd()
      try? handle.write(contentsOf: data)
      try? handle.close()
    } else {
      #if os(iOS)
        try? data.write(to: file, options: .completeFileProtectionUntilFirstUserAuthentication)
      #else
        try? data.write(to: file)
      #endif
    }
  }

  func clear() {
    lines = []
    try? FileManager.default.removeItem(at: file)
  }
}

struct LogView: View {
  let log: EventLog

  var body: some View {
    VStack {
      HStack {
        ShareLink("Protokoll senden", item: log.file)
        Spacer()
        Button("Leeren", role: .destructive) { log.clear() }
      }
      .padding()
      ScrollView {
        LazyVStack(alignment: .leading, spacing: 4) {
          ForEach(Array(log.lines.enumerated().reversed()), id: \.offset) { _, line in
            Text(line).font(.caption.monospaced()).textSelection(.enabled)
          }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal)
      }
    }
  }
}
