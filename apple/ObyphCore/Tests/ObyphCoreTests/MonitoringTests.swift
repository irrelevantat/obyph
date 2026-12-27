import Foundation
import Testing

@testable import ObyphCore

@Suite struct WatchdogTests {
  @Test func firesOncePerOutage() {
    var watchdog = Watchdog(timeout: 10)
    #expect(watchdog.hasExpired(at: 100) == false)
    watchdog.beat(at: 100)
    #expect(watchdog.hasExpired(at: 109.9) == false)
    #expect(watchdog.hasExpired(at: 110) == true)
    #expect(watchdog.hasExpired(at: 200) == false)
    watchdog.beat(at: 200)
    #expect(watchdog.isArmed)
  }

  @Test func tripsOnlyWhenArmed() {
    var watchdog = Watchdog(timeout: 10)
    #expect(watchdog.trip() == false)
    watchdog.beat(at: 0)
    #expect(watchdog.trip() == true)
    #expect(watchdog.trip() == false)
    #expect(watchdog.hasExpired(at: 100) == false)
  }
}

@Suite struct PictureGuardTests {
  @Test func oldPicturesAreNotLive() {
    var picture = PictureGuard()
    #expect(!picture.isLive(at: 0))
    picture.frameArrived(at: 1)
    #expect(picture.isLive(at: 4.4))
    #expect(!picture.isLive(at: 4.5))
    picture.frameArrived(at: 5)
    #expect(picture.isLive(at: 5))
  }
}

@Suite struct AlarmToneTests {
  @Test(arguments: AlarmKind.allCases) func soundsAreLoudAndDoNotClick(kind: AlarmKind) {
    let samples = AlarmTone(kind).samples(rate: 48_000)
    #expect(samples.count == 72_000)
    #expect(samples.allSatisfy { abs($0) <= 0.901 })
    #expect((samples.max() ?? 0) > 0.85)
    #expect(samples.first == 0 && samples.last == 0)
  }

  /// Counts the waves of the first tone.
  @Test(arguments: [(AlarmKind.loss, 880.0), (.noise, 660.0), (.motion, 784.0)])
  func pitch(kind: AlarmKind, frequency: Double) {
    let samples = AlarmTone(kind).samples(rate: 48_000)[480..<4800]
    let crossings = zip(samples, samples.dropFirst()).count { (a, b) in a <= 0 && b > 0 }
    let expected = frequency * 0.09
    #expect(abs(Double(crossings) - expected) <= 1)
  }

  @Test func waveFile() {
    let file = AlarmTone(.loss).waveFile(rate: 8000, repetitions: 2)
    #expect(file.count == 44 + 2 * 2 * 12_000)
    #expect(file.prefix(4) == Data("RIFF".utf8))
  }
}

@Suite struct SoftwareFilterTests {
  private func run(_ filter: NightFilter, frames: [UInt8]) -> [UInt8] {
    let software = SoftwareFilter()
    return frames.map { value in
      // Padding at the end of the rows must stay untouched.
      var pixels = [UInt8](repeating: value, count: 2 * 20)
      pixels.withUnsafeMutableBytes {
        software.apply(filter, to: $0, width: 4, height: 2, bytesPerRow: 20)
      }
      #expect(pixels[16] == value)
      #expect(pixels[3] == 255)
      return pixels[21]
    }
  }

  /// The formula of the shader, step by step.
  @Test func matchesTheShader() {
    var filter = NightFilter()
    let cases: [(Double, Double, Double)] = [(1, 1, 1), (2, 1.5, 1), (16, 4, 0.5), (3, 0.5, 3)]
    for (gain, gamma, contrast) in cases {
      (filter.gain, filter.gamma, filter.contrast, filter.average) = (gain, gamma, contrast, 1)
      for value in stride(from: UInt8(0), through: 250, by: 10) {
        var c = min(1, Double(value) / 255 * gain)
        c = pow(c, 1 / gamma)
        c = min(1, max(0, (c - 0.5) * contrast + 0.5))
        let result = run(filter, frames: [value])[0]
        #expect(abs(Double(result) - c * 255) <= 2.5, "\(gain) \(gamma) \(contrast) \(value)")
      }
    }
  }

  @Test func averagesOverFrames() {
    var filter = NightFilter()
    (filter.gain, filter.gamma, filter.average) = (1, 1, 3)
    // Weight 0.5: the first frame counts fully, then every step covers half of the distance.
    #expect(run(filter, frames: [0, 200, 200, 200]) == [0, 100, 150, 175])
  }

  @Test func grayscaleUsesTheWeightsOfTheShader() {
    var filter = NightFilter()
    (filter.gain, filter.gamma, filter.average, filter.grayscale) = (1, 1, 1, true)
    var pixel: [UInt8] = [10, 100, 200, 255]
    pixel.withUnsafeMutableBytes {
      SoftwareFilter().apply(filter, to: $0, width: 1, height: 1, bytesPerRow: 4)
    }
    let gray: Double = 200 * 0.2126 + 100 * 0.7152 + 10 * 0.0722
    let expected = UInt8(gray.rounded())
    #expect(pixel == [expected, expected, expected, 255])
  }
}
