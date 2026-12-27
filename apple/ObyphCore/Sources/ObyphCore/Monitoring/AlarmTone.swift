import Foundation

public enum AlarmKind: String, Sendable, CaseIterable {
  case loss, noise, motion
}

/// The alarm sounds of `src/alarm.ts` as samples. Repeats without a gap.
public struct AlarmTone: Sendable {
  public static let duration = 1.5
  private static let gain = 0.9

  private enum Wave { case square, triangle }

  private let wave: Wave
  /// Start in seconds and frequency in hertz. Each tone lasts `length` seconds.
  private let tones: [(start: Double, frequency: Double)]
  private let length: Double

  public init(_ kind: AlarmKind) {
    switch kind {
    case .loss:
      // Harsh two-tone siren.
      (wave, length) = (.square, 0.28)
      tones = [(0, 880), (0.3, 620), (0.6, 880), (0.9, 620)]
    case .noise:
      // Rising chime, clearly different from the siren.
      (wave, length) = (.triangle, 0.19)
      tones = [(0, 660), (0.2, 990), (0.4, 1320)]
    case .motion:
      // Two long falling tones, like a doorbell.
      (wave, length) = (.triangle, 0.48)
      tones = [(0, 784), (0.5, 523)]
    }
  }

  /// One repetition, from -1 to 1.
  public func samples(rate: Double) -> [Float] {
    var out = [Float](repeating: 0, count: Int(Self.duration * rate))
    for (start, frequency) in tones {
      for index in 0..<Int(length * rate) {
        let time = Double(index) / rate
        let phase = (time * frequency).truncatingRemainder(dividingBy: 1)
        let value =
          switch wave {
          case .square: phase < 0.5 ? 1.0 : -1.0
          case .triangle: 1 - 4 * abs(((phase + 0.75).truncatingRemainder(dividingBy: 1)) - 0.5)
          }
        // Short ramps avoid clicks.
        let ramp = min(1, time / 0.01, (length - time) / 0.02)
        out[Int(start * rate) + index] = Float(value * ramp * Self.gain)
      }
    }
    return out
  }

  /// A sound file for notifications, which must be shorter than 30 seconds.
  public func waveFile(rate: Int = 24_000, repetitions: Int = 1) -> Data {
    let once = samples(rate: Double(rate)).map { Int16($0 * 32_767) }
    let size = UInt32(once.count * repetitions * 2)
    var data = Data()
    func text(_ value: String) { data.append(contentsOf: value.utf8) }
    func number(_ value: some FixedWidthInteger) {
      withUnsafeBytes(of: value.littleEndian) { data.append(contentsOf: $0) }
    }
    text("RIFF")
    number(36 + size)
    text("WAVEfmt ")
    number(UInt32(16))
    number(UInt16(1))  // PCM
    number(UInt16(1))  // mono
    number(UInt32(rate))
    number(UInt32(rate * 2))
    number(UInt16(2))
    number(UInt16(16))
    text("data")
    number(size)
    for _ in 0..<repetitions { once.forEach { number($0) } }
    return data
  }
}
