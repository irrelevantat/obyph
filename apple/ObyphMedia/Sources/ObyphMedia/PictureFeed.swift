import AVFoundation
import CoreText
import Foundation
import ObyphCore

/// What a card says while there is no picture.
public struct Card: Sendable, Equatable {
  /// The shapes and colors from docs/DESIGN.md. A state never depends on color alone.
  public enum Shape: Sendable { case ring, triangle }

  public var shape: Shape
  public var color: CGColor
  public var title: String
  public var detail: String

  public init(shape: Shape, color: CGColor, title: String, detail: String) {
    (self.shape, self.color, self.title, self.detail) = (shape, color, title, detail)
  }
}

/// Feeds one layer, which is shown in the app and in the floating window.
///
/// Everything happens on the CPU, so that it goes on in the background. After 3.5 seconds without a
/// new picture a card takes its place. An old picture never passes for a live one.
public final class PictureFeed: @unchecked Sendable {
  public struct Report: Sendable, Equatable {
    public var isLive = false
    /// Pictures shown since the start.
    public var shown = 0
    /// Mean time for one picture in milliseconds.
    public var cost = 0.0
    public var size = "–"
    public var error: String?

    public init() {}
  }

  // Everything below belongs to this queue.
  private let queue = DispatchQueue(label: "picture", qos: .userInteractive)
  private let renderer: AVSampleBufferVideoRenderer
  private let converter = PictureConverter()
  private let filter = SoftwareFilter()
  private var settings: NightFilter?
  private var picture = PictureGuard()
  private var card: Card
  private var isBusy = false
  private var report = Report()
  private var timer: (any DispatchSourceTimer)?
  private var tap: AnyObject?

  public init(layer: AVSampleBufferDisplayLayer, card: Card) {
    renderer = layer.sampleBufferRenderer
    self.card = card
    let timer = DispatchSource.makeTimerSource(queue: queue)
    timer.schedule(deadline: .now(), repeating: 0.5)
    timer.setEventHandler { [weak self] in self?.check() }
    timer.resume()
    self.timer = timer
  }

  deinit { timer?.cancel() }

  /// Shows a video track from now on. Nil for none.
  public func show(_ track: NativeTrack?) {
    // Handed over to the queue and not used here again.
    nonisolated(unsafe) let tap = track?.onPicture { [weak self] picture in
      guard let self else { return }
      self.queue.async { self.receive(picture) }
    }
    queue.async { self.tap = tap }
  }

  /// Nil shows the picture as it is.
  public func setFilter(_ filter: NightFilter?) {
    queue.async {
      self.settings = filter
      self.filter.reset()
    }
  }

  /// The text for the time without a picture.
  public func setCard(_ card: Card) {
    queue.async {
      guard card != self.card else { return }
      self.card = card
      self.check()
    }
  }

  public func currentReport() async -> Report {
    await withCheckedContinuation { done in queue.async { done.resume(returning: self.report) } }
  }

  private var now: Double { ProcessInfo.processInfo.systemUptime }

  private func receive(_ received: Picture) {
    let start = now
    do {
      let pixels = try converter.pixels(of: received)
      if let settings { apply(settings, to: pixels) }
      try show(pixels)
      picture.frameArrived(at: now)
      report.isLive = true
      report.shown += 1
      report.cost += ((now - start) * 1000 - report.cost) / 20
      let (width, height) = received.size
      report.size = "\(width) × \(height)"
      report.error = nil
    } catch { report.error = "\(error)" }
  }

  private func apply(_ settings: NightFilter, to pixels: CVPixelBuffer) {
    CVPixelBufferLockBaseAddress(pixels, [])
    defer { CVPixelBufferUnlockBaseAddress(pixels, []) }
    guard let base = CVPixelBufferGetBaseAddress(pixels) else { return }
    let (row, height) = (CVPixelBufferGetBytesPerRow(pixels), CVPixelBufferGetHeight(pixels))
    filter.apply(
      settings, to: UnsafeMutableRawBufferPointer(start: base, count: row * height),
      width: CVPixelBufferGetWidth(pixels), height: height, bytesPerRow: row)
  }

  private func check() {
    guard !picture.isLive(at: now) else { return }
    report.isLive = false
    filter.reset()
    do { try show(CardRenderer.pixels(card)) } catch { report.error = "\(error)" }
  }

  private func show(_ pixels: CVPixelBuffer) throws {
    if renderer.status == .failed {
      report.error = renderer.error.map { "\($0)" }
      renderer.flush()
    }
    let description = try CMVideoFormatDescription(imageBuffer: pixels)
    let time = CMClockGetTime(CMClockGetHostTimeClock())
    let timing = CMSampleTimingInfo(
      duration: .invalid, presentationTimeStamp: time, decodeTimeStamp: .invalid)
    let sample = try CMSampleBuffer(
      imageBuffer: pixels, formatDescription: description, sampleTiming: timing)
    // There is no timeline. Every picture is shown as soon as it is there.
    if let attachments = CMSampleBufferGetSampleAttachmentsArray(sample, createIfNecessary: true),
      CFArrayGetCount(attachments) > 0
    {
      let first = unsafeBitCast(CFArrayGetValueAtIndex(attachments, 0), to: CFMutableDictionary.self)
      CFDictionarySetValue(
        first, Unmanaged.passUnretained(kCMSampleAttachmentKey_DisplayImmediately).toOpaque(),
        Unmanaged.passUnretained(kCFBooleanTrue).toOpaque())
    }
    renderer.enqueue(sample)
  }
}

/// Draws a card with Core Graphics, which also works in the background.
enum CardRenderer {
  private static let (width, height) = (640, 480)

  static func pixels(_ card: Card) throws -> CVPixelBuffer {
    var buffer: CVPixelBuffer?
    CVPixelBufferCreate(
      nil, width, height, kCVPixelFormatType_32BGRA,
      [kCVPixelBufferIOSurfacePropertiesKey: [CFString: Any]()] as CFDictionary, &buffer)
    guard let buffer else { throw PictureConverter.Failure.outOfMemory }
    CVPixelBufferLockBaseAddress(buffer, [])
    defer { CVPixelBufferUnlockBaseAddress(buffer, []) }
    guard
      let context = CGContext(
        data: CVPixelBufferGetBaseAddress(buffer), width: width, height: height, bitsPerComponent: 8,
        bytesPerRow: CVPixelBufferGetBytesPerRow(buffer), space: CGColorSpaceCreateDeviceRGB(),
        bitmapInfo: CGImageAlphaInfo.premultipliedFirst.rawValue
          | CGBitmapInfo.byteOrder32Little.rawValue)
    else { throw PictureConverter.Failure.outOfMemory }
    context.setFillColor(CGColor(red: 0.05, green: 0.06, blue: 0.09, alpha: 1))
    context.fill(CGRect(x: 0, y: 0, width: width, height: height))
    context.setStrokeColor(card.color)
    context.setLineWidth(18)
    context.setLineJoin(.round)
    let center = CGPoint(x: width / 2, y: 330)
    switch card.shape {
    case .ring:
      context.addArc(
        center: center, radius: 62, startAngle: 0.6, endAngle: 5.6, clockwise: false)
    case .triangle:
      context.move(to: CGPoint(x: center.x - 76, y: center.y - 56))
      context.addLine(to: CGPoint(x: center.x, y: center.y + 72))
      context.addLine(to: CGPoint(x: center.x + 76, y: center.y - 56))
      context.closePath()
    }
    context.strokePath()
    draw(card.title, size: 64, y: 160, color: card.color, in: context)
    draw(
      card.detail, size: 34, y: 95, color: CGColor(gray: 0.85, alpha: 1), in: context)
    return buffer
  }

  private static func draw(
    _ text: String, size: CGFloat, y: CGFloat, color: CGColor, in context: CGContext
  ) {
    let font = CTFontCreateUIFontForLanguage(.emphasizedSystem, size, nil)
    let attributes =
      [kCTFontAttributeName: font as Any, kCTForegroundColorAttributeName: color] as CFDictionary
    guard let string = CFAttributedStringCreate(nil, text as CFString, attributes) else { return }
    let line = CTLineCreateWithAttributedString(string)
    let bounds = CTLineGetBoundsWithOptions(line, [])
    // Long texts shrink instead of running out of the picture.
    let scale = min(1, CGFloat(width - 40) / max(1, bounds.width))
    context.saveGState()
    context.translateBy(x: (CGFloat(width) - bounds.width * scale) / 2, y: y)
    context.scaleBy(x: scale, y: scale)
    context.textPosition = .zero
    CTLineDraw(line, context)
    context.restoreGState()
  }
}
