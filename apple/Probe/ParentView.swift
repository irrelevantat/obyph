import ObyphMedia
import SwiftUI

#if os(iOS)
  import VisionKit
#endif

struct ParentView: View {
  @Bindable var probe: ParentProbe
  @State private var link = ""
  @State private var isScanning = false

  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 16) {
        PictureView(layer: probe.layer)
          .aspectRatio(4 / 3, contentMode: .fit)
          .clipShape(.rect(cornerRadius: 12))
        status
        if probe.isAlarming {
          Button("Alarm ausschalten") { probe.acknowledge() }
            .buttonStyle(.borderedProminent).tint(.red).controlSize(.large)
        }
        if probe.state == .stopped { setup } else { controls }
      }
      .padding()
    }
  }

  private var status: some View {
    Grid(alignment: .leading, horizontalSpacing: 16, verticalSpacing: 4) {
      row("Zustand", word)
      row("Ton", probe.sound)
      row("Lautstärke", "\(Int(probe.level))")
      row("Bild", "\(probe.picture.size), \(probe.picture.shown) Bilder")
      if let error = probe.picture.error { row("Fehler", error) }
    }
    .font(.callout)
  }

  private func row(_ name: String, _ value: String) -> some View {
    GridRow {
      Text(name).foregroundStyle(.secondary)
      Text(value).monospacedDigit()
    }
  }

  private var word: String {
    switch probe.state {
    case .stopped: "Aus"
    case .connecting: "Verbinde …"
    case .watching: "Überwacht"
    case .lost: "Kein Signal"
    }
  }

  @ViewBuilder private var setup: some View {
    Text(probe.hasPairing ? "Ein Babygerät ist gespeichert." : "Koppeln: Link aus der Web-App.")
    HStack {
      TextField("https://…#pair=v1…", text: $link)
        .textFieldStyle(.roundedBorder).autocorrectionDisabled()
        #if os(iOS)
          .textInputAutocapitalization(.never)
        #endif
      Button("Speichern") {
        probe.pair(with: link)
        link = ""
      }
    }
    #if os(iOS)
      if DataScannerViewController.isSupported {
        Button("QR-Code scannen", systemImage: "qrcode") { isScanning = true }
          .sheet(isPresented: $isScanning) {
            CodeScanner { text in
              isScanning = false
              probe.pair(with: text)
            }
          }
      }
    #endif
    if let problem = probe.problem { Text(problem).foregroundStyle(.red) }
    Toggle("Ton neben anderen Apps erlauben", isOn: $probe.mixesWithOthers)
    Button("Überwachung starten") { Task { await probe.start() } }
      .buttonStyle(.borderedProminent).controlSize(.large).disabled(!probe.hasPairing)
  }

  @ViewBuilder private var controls: some View {
    Toggle("Nachtfilter (4-fach heller)", isOn: $probe.filterOn)
    Button("Schwebendes Bild", systemImage: "pip") { probe.floating?.toggle() }
      .disabled(probe.floating == nil)
    Button("Überwachung beenden") { probe.stop() }
    Button("Absturz auslösen", role: .destructive) { probe.crash() }
  }
}

#if os(iOS)
  private struct CodeScanner: UIViewControllerRepresentable {
    let onCode: (String) -> Void

    func makeCoordinator() -> Coordinator { Coordinator(onCode: onCode) }

    func makeUIViewController(context: Context) -> DataScannerViewController {
      let scanner = DataScannerViewController(
        recognizedDataTypes: [.barcode(symbologies: [.qr])], isHighlightingEnabled: true)
      scanner.delegate = context.coordinator
      return scanner
    }

    func updateUIViewController(_ scanner: DataScannerViewController, context _: Context) {
      try? scanner.startScanning()
    }

    static func dismantleUIViewController(_ scanner: DataScannerViewController, coordinator _: Coordinator)
    {
      scanner.stopScanning()
    }

    final class Coordinator: NSObject, DataScannerViewControllerDelegate {
      private let onCode: (String) -> Void
      init(onCode: @escaping (String) -> Void) { self.onCode = onCode }

      func dataScanner(
        _: DataScannerViewController, didAdd items: [RecognizedItem], allItems _: [RecognizedItem]
      ) {
        for case .barcode(let code) in items {
          if let text = code.payloadStringValue, text.contains("#pair=") { return onCode(text) }
        }
      }
    }
  }
#endif
