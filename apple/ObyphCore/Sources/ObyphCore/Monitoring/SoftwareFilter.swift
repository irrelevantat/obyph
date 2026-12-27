import Foundation

/// The night filter of `src/media/night/renderer.ts` on the CPU.
///
/// iOS forbids work on the graphics chip while the app is in the background, and that is where
/// picture in picture runs. The steps are the same: moving average, gain, gamma, contrast, gray.
public final class SoftwareFilter {
  /// Fine enough for the highest gain. One step changes the output by about one level.
  private static let levels = 4096

  private var history: [Float] = []
  private var size = (width: 0, height: 0)
  private var table: [UInt8] = []
  private var tableFilter: NightFilter?

  public init() {}

  /// Weight of the newest frame in an exponential moving average over about `frames` frames.
  static func averageWeight(_ frames: Double) -> Double { 2 / (frames + 1) }

  /// What gain, gamma and contrast make of one color value from 0 to 1.
  static func grade(_ value: Double, _ filter: NightFilter) -> Double {
    let bright = pow(min(1, max(0, value * filter.gain)), 1 / filter.gamma)
    return min(1, max(0, (bright - 0.5) * filter.contrast + 0.5))
  }

  /// Forgets the earlier frames, for example after a pause.
  public func reset() { size = (0, 0) }

  /// Changes a picture in place. Four bytes per pixel, blue first.
  public func apply(
    _ filter: NightFilter, to pixels: UnsafeMutableRawBufferPointer, width: Int, height: Int,
    bytesPerRow: Int
  ) {
    prepareTable(filter)
    let isFirst = size != (width, height)
    if isFirst {
      history = [Float](repeating: 0, count: width * height * 4)
      size = (width, height)
    }
    let weight = isFirst ? 1 : Float(Self.averageWeight(filter.average))
    let scale = Float(Self.levels - 1) / 255
    let isGray = filter.grayscale
    history.withUnsafeMutableBufferPointer { history in
      table.withUnsafeBufferPointer { table in
        for y in 0..<height {
          let row = pixels.baseAddress!.advanced(by: y * bytesPerRow)
            .assumingMemoryBound(to: UInt8.self)
          let past = history.baseAddress! + y * width * 4
          for index in 0..<width * 4 {
            past[index] += (Float(row[index]) - past[index]) * weight
          }
          for x in 0..<width {
            let at = x * 4
            let blue = table[Int(past[at] * scale + 0.5)]
            let green = table[Int(past[at + 1] * scale + 0.5)]
            let red = table[Int(past[at + 2] * scale + 0.5)]
            if isGray {
              // The weights 0.2126, 0.7152 and 0.0722 as parts of 65536.
              let redPart = UInt32(red) * 13_933
              let greenPart = UInt32(green) * 46_871
              let bluePart = UInt32(blue) * 4732
              let gray = UInt8((redPart + greenPart + bluePart + 32_768) >> 16)
              (row[at], row[at + 1], row[at + 2]) = (gray, gray, gray)
            } else {
              (row[at], row[at + 1], row[at + 2]) = (blue, green, red)
            }
            row[at + 3] = 255
          }
        }
      }
    }
  }

  private func prepareTable(_ filter: NightFilter) {
    guard filter != tableFilter else { return }
    tableFilter = filter
    table = (0..<Self.levels).map {
      UInt8((Self.grade(Double($0) / Double(Self.levels - 1), filter) * 255).rounded())
    }
  }
}
