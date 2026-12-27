@preconcurrency import AVFoundation
import CoreImage
import SwiftUI
import Synchronization

/// Measures how much light each camera collects with long exposures.
@MainActor @Observable
final class CameraProbe {
  struct Shot: Identifiable {
    let id = UUID()
    let title: String
    let detail: String
    let image: CGImage?
  }

  private(set) var shots: [Shot] = []
  private(set) var isRunning = false
  private(set) var step = ""
  @ObservationIgnored private let log: EventLog

  init(log: EventLog) { self.log = log }

  func run() async {
    guard !isRunning else { return }
    isRunning = true
    shots = []
    defer {
      isRunning = false
      step = ""
    }
    guard await AVCaptureDevice.requestAccess(for: .video) else {
      log.add("camera: access denied")
      return
    }
    #if os(iOS)
      let types: [AVCaptureDevice.DeviceType] = [
        .builtInWideAngleCamera, .builtInUltraWideCamera, .builtInTelephotoCamera,
      ]
      UIApplication.shared.isIdleTimerDisabled = true
      defer { UIApplication.shared.isIdleTimerDisabled = false }
    #else
      let types: [AVCaptureDevice.DeviceType] = [
        .builtInWideAngleCamera, .external, .continuityCamera,
      ]
    #endif
    let found = AVCaptureDevice.DiscoverySession(
      deviceTypes: types, mediaType: .video, position: .unspecified)
    for device in found.devices {
      do { try await measure(device) } catch {
        log.add("camera \(device.localizedName): \(error)")
      }
    }
  }

  private func measure(_ device: AVCaptureDevice) async throws {
    let camera = try CameraSession(device)
    #if os(iOS)
      let facts: [String] = [
        "f/\(device.lensAperture)", "low light boost \(device.isLowLightBoostSupported)",
        "\(device.formats.count) formats",
        "in the background of other apps \(camera.supportsMultitasking)",
      ]
      log.add("camera \(device.localizedName): \(facts.joined(separator: ", "))")
      // Of the formats with the longest exposure the one with the most light per picture.
      let formats = device.formats.filter {
        let size = CMVideoFormatDescriptionGetDimensions($0.formatDescription)
        return size.width >= 640 && size.width <= 1920
      }
      let longest = formats.map(\.maxExposureDuration.seconds).max() ?? 0
      let candidates = formats.filter { $0.maxExposureDuration.seconds >= longest * 0.99 }
      for isBinned in [true, false] {
        guard
          let format = candidates.filter({ $0.isVideoBinned == isBinned })
            .max(by: { $0.maxISO < $1.maxISO })
        else { continue }
        let size = CMVideoFormatDescriptionGetDimensions(format.formatDescription)
        let name = "\(device.localizedName), \(size.width) × \(size.height)\(isBinned ? ", binned" : "")"
        let limits: [String] = [
          "exposure up to \(format.maxExposureDuration.seconds) s",
          "ISO \(Int(format.minISO)) to \(Int(format.maxISO))",
          "\(format.videoSupportedFrameRateRanges)",
        ]
        log.add("\(name): \(limits.joined(separator: ", "))")
        try await camera.start(format)
        await shoot(camera, name, "Automatik")
        for seconds in [1.0 / 30, 1.0 / 15, 1.0 / 5, 1] where seconds <= longest * 1.01 {
          try await camera.expose(seconds: min(seconds, longest), iso: format.maxISO)
          await shoot(camera, name, "\(Int((1000 * seconds).rounded())) ms, ISO \(Int(format.maxISO))")
        }
      }
    #else
      let modes = [
        ("auto", AVCaptureDevice.ExposureMode.continuousAutoExposure), ("locked", .locked),
        ("custom", .custom),
      ].filter { device.isExposureModeSupported($0.1) }.map(\.0)
      log.add(
        "camera \(device.localizedName): \(device.formats.count) formats, exposure modes \(modes)")
      try await camera.start(device.activeFormat)
      await shoot(camera, device.localizedName, "Automatik")
      if let slowest = device.activeFormat.videoSupportedFrameRateRanges.map(\.minFrameRate).min() {
        try camera.limit(frameRate: slowest)
        await shoot(camera, device.localizedName, "höchstens \(slowest) Bilder/s")
      }
    #endif
    await camera.stop()
  }

  private func shoot(_ camera: CameraSession, _ name: String, _ setting: String) async {
    step = "\(name), \(setting)"
    // The first pictures still have the old settings.
    try? await Task.sleep(for: .seconds(2))
    camera.reset()
    try? await Task.sleep(for: .seconds(4))
    let result = camera.result()
    let number = FloatingPointFormatStyle<Double>().precision(.fractionLength(1))
    let parts: [String] = [
      "\(setting): \(number.format(result.rate)) Bilder/s",
      "Helligkeit \(number.format(result.brightness)) von 255",
      "Rauschen \(number.format(result.noise))",
    ]
    let detail = parts.joined(separator: ", ")
    log.add("camera \(name), \(detail), \(camera.settings)")
    shots.append(Shot(title: name, detail: detail, image: result.image))
  }
}

/// Runs one camera and measures its pictures. Nothing is stored.
private final class CameraSession: NSObject, AVCaptureVideoDataOutputSampleBufferDelegate,
  @unchecked Sendable
{
  struct Result {
    var rate = 0.0
    var brightness = 0.0
    /// Mean difference between neighboring pictures, which is noise as long as nothing moves.
    var noise = 0.0
    var image: CGImage?
  }

  private struct State {
    var times: [Double] = []
    var brightness = 0.0
    var noise = 0.0
    var last: [UInt8] = []
    var image: CGImage?
  }

  private let device: AVCaptureDevice
  private let session = AVCaptureSession()
  private let queue = DispatchQueue(label: "camera")
  private let state = Mutex(State())
  private let context = CIContext()

  init(_ device: AVCaptureDevice) throws {
    self.device = device
    super.init()
    session.beginConfiguration()
    defer { session.commitConfiguration() }
    #if os(iOS)
      session.sessionPreset = .inputPriority
    #endif
    session.addInput(try AVCaptureDeviceInput(device: device))
    let output = AVCaptureVideoDataOutput()
    output.videoSettings = [
      kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_420YpCbCr8BiPlanarFullRange
    ]
    output.setSampleBufferDelegate(self, queue: queue)
    session.addOutput(output)
  }

  #if os(iOS)
    var supportsMultitasking: Bool { session.isMultitaskingCameraAccessSupported }
    var settings: String {
      "real \(Int(device.exposureDuration.seconds * 1000)) ms, ISO \(Int(device.iso))"
    }
  #else
    var settings: String { "" }
  #endif

  func start(_ format: AVCaptureDevice.Format) async throws {
    try device.lockForConfiguration()
    device.activeFormat = format
    if device.isExposureModeSupported(.continuousAutoExposure) {
      device.exposureMode = .continuousAutoExposure
    }
    device.unlockForConfiguration()
    await withCheckedContinuation { done in
      queue.async {
        if !self.session.isRunning { self.session.startRunning() }
        done.resume()
      }
    }
  }

  func stop() async {
    await withCheckedContinuation { done in
      queue.async {
        self.session.stopRunning()
        done.resume()
      }
    }
  }

  func limit(frameRate: Double) throws {
    try device.lockForConfiguration()
    defer { device.unlockForConfiguration() }
    device.activeVideoMaxFrameDuration = CMTime(seconds: 1 / frameRate, preferredTimescale: 1000)
  }

  #if os(iOS)
    func expose(seconds: Double, iso: Float) async throws {
      try device.lockForConfiguration()
      let slowest = device.activeFormat.videoSupportedFrameRateRanges.map(\.maxFrameDuration)
        .max { $0 < $1 }
      let duration = CMTime(seconds: seconds, preferredTimescale: 1_000_000)
      // A picture cannot take longer than the time until the next one.
      if let slowest { device.activeVideoMaxFrameDuration = CMTimeMinimum(slowest, CMTimeMaximum(duration, CMTime(value: 1, timescale: 30))) }
      let longest = CMTimeMinimum(duration, device.activeFormat.maxExposureDuration)
      let shortest = device.activeFormat.minExposureDuration
      await withCheckedContinuation { (done: CheckedContinuation<Void, Never>) in
        device.setExposureModeCustom(duration: CMTimeMaximum(shortest, longest), iso: iso) { _ in
          done.resume()
        }
      }
      device.unlockForConfiguration()
    }
  #endif

  func reset() { state.withLock { $0 = State() } }

  func result() -> Result {
    state.withLock { state in
      var result = Result()
      if let first = state.times.first, let last = state.times.last, last > first {
        result.rate = Double(state.times.count - 1) / (last - first)
      }
      let count = Double(max(1, state.times.count))
      result.brightness = state.brightness / count
      result.noise = state.noise / max(1, count - 1)
      result.image = state.image
      return result
    }
  }

  func captureOutput(
    _: AVCaptureOutput, didOutput sample: CMSampleBuffer, from _: AVCaptureConnection
  ) {
    guard let pixels = sample.imageBuffer else { return }
    CVPixelBufferLockBaseAddress(pixels, .readOnly)
    let base = CVPixelBufferGetBaseAddressOfPlane(pixels, 0)!.assumingMemoryBound(to: UInt8.self)
    let row = CVPixelBufferGetBytesPerRowOfPlane(pixels, 0)
    var values: [UInt8] = []
    for y in stride(from: 0, to: CVPixelBufferGetHeight(pixels), by: 8) {
      for x in stride(from: 0, to: CVPixelBufferGetWidth(pixels), by: 8) {
        values.append(base[y * row + x])
      }
    }
    CVPixelBufferUnlockBaseAddress(pixels, .readOnly)
    let time = sample.presentationTimeStamp.seconds
    let needsImage = state.withLock { $0.image == nil }
    var image: CGImage?
    if needsImage {
      let picture = CIImage(cvPixelBuffer: pixels)
      let scale = 480 / picture.extent.width
      let small = picture.transformed(by: CGAffineTransform(scaleX: scale, y: scale))
      image = context.createCGImage(small, from: small.extent)
    }
    state.withLock { state in
      state.times.append(time)
      state.brightness += values.reduce(0) { $0 + Double($1) } / Double(values.count)
      if state.last.count == values.count {
        let sum = zip(values, state.last).reduce(0) { $0 + abs(Int($1.0) - Int($1.1)) }
        state.noise += Double(sum) / Double(values.count)
      }
      state.last = values
      if let image { state.image = image }
    }
  }
}

struct CameraView: View {
  let probe: CameraProbe

  var body: some View {
    ScrollView {
      LazyVStack(alignment: .leading, spacing: 16) {
        Text("Stell das Gerät im dunklen Zimmer ruhig hin. Die Messung dauert etwa zwei Minuten.")
        Button("Messung starten") { Task { await probe.run() } }
          .buttonStyle(.borderedProminent).disabled(probe.isRunning)
        if probe.isRunning { ProgressView(probe.step) }
        ForEach(probe.shots) { shot in
          VStack(alignment: .leading) {
            if let image = shot.image {
              Image(decorative: image, scale: 1).resizable().scaledToFit()
                .frame(maxWidth: 480)
            }
            Text(shot.title).font(.headline)
            Text(shot.detail).font(.callout).monospacedDigit()
          }
        }
      }
      .padding()
    }
  }
}
