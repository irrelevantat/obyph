import AudioDevice
import Foundation
import InteropKit
import ObyphCore
import ObyphMedia
import Synchronization

/// Stands in for the sound hardware, which test machines do not have. Sends a beep once per second
/// and measures what arrives.
final class Sound: Sendable {
  private let level = Mutex<Float>(0)

  init(_ device: OBYAudioDevice) {
    Thread.detachNewThread { [level] in
      let frames = 480
      var (input, output) = ([Int16](repeating: 0, count: frames), [Int16](repeating: 0, count: frames))
      var next = ContinuousClock.now
      var position = 0
      while true {
        for index in 0..<frames {
          let time = Double(position % 48_000) / 48_000
          input[index] = time < 0.3 ? Int16(sin(time * 2 * .pi * 440) * 16_000) : 0
          position += 1
        }
        var timestamp = AudioTimeStamp()
        timestamp.mHostTime = mach_absolute_time()
        timestamp.mSampleTime = Double(position)
        timestamp.mFlags = [.sampleTimeValid, .hostTimeValid]
        device.pushRecording(input, frames: UInt32(frames), timestamp: &timestamp)
        device.pullPlayout(&output, frames: UInt32(frames), timestamp: &timestamp)
        let peak = output.map { Float($0.magnitude) / 32_768 }.max() ?? 0
        // Falls slowly, so that a reading between two beeps still finds one.
        level.withLock { $0 = max($0 * 0.995, peak) }
        next += .milliseconds(10)
        Thread.sleep(until: Date(timeIntervalSinceNow: max(0, (next - .now) / .seconds(1))))
      }
    }
  }

  var current: Float { level.withLock { $0 } }
}

final class NativeMedia: DeviceMedia, @unchecked Sendable {
  let streamId = UUID().uuidString
  let engine = MediaEngine()
  private let sound: Sound
  private let pictures = Mutex((frames: 0, width: 0))
  private var tap: AnyObject?
  private var reporter: Task<Void, Never>?

  init() { sound = Sound(engine.audio) }

  func tracks() async -> [any LocalTrack] { [movingVideo(seed: 0), engine.makeAudioTrack()] }
  func otherVideo() async -> any LocalTrack { movingVideo(seed: 128) }

  /// A picture that changes with every frame.
  private func movingVideo(seed: Int) -> VideoTrack {
    let video = engine.makeVideoTrack()
    Thread.detachNewThread {
      var count = seed
      while true {
        var buffer: CVPixelBuffer?
        CVPixelBufferCreate(
          nil, 640, 480, kCVPixelFormatType_420YpCbCr8BiPlanarFullRange,
          [kCVPixelBufferIOSurfacePropertiesKey: [CFString: Any]()] as CFDictionary, &buffer)
        if let buffer {
          CVPixelBufferLockBaseAddress(buffer, [])
          for plane in 0..<2 {
            let base = CVPixelBufferGetBaseAddressOfPlane(buffer, plane)!
            let row = CVPixelBufferGetBytesPerRowOfPlane(buffer, plane)
            for y in 0..<CVPixelBufferGetHeightOfPlane(buffer, plane) {
              memset(base + y * row, Int32((y / 4 + count * 3) & 255), row)
            }
          }
          CVPixelBufferUnlockBaseAddress(buffer, [])
          video.send(buffer, at: Int64(DispatchTime.now().uptimeNanoseconds))
        }
        count += 1
        Thread.sleep(forTimeInterval: 1.0 / 15)
      }
    }
    return video
  }

  func show(_ stream: RemoteStream) async {
    let video = stream.tracks.first { $0.kind == .video } as? NativeTrack
    tap = video?.onPicture { [weak self] picture in
      self?.pictures.withLock { $0 = ($0.frames + 1, picture.size.width) }
    }
    guard reporter == nil else { return }
    reporter = Task { [weak self] in
      while let self {
        let (frames, width) = self.pictures.withLock { $0 }
        Console.send([
          "event": "media", "frames": .number(Double(frames)), "width": .number(Double(width)),
          "sound": .number(Double(self.sound.current)),
        ])
        try? await Task.sleep(for: .milliseconds(250))
      }
    }
  }
}

let media = NativeMedia()
let device = Device(transport: { media.engine.transport(relays: $0) }, media: media)
for await line in Console.lines() {
  Task { try? await device.run(line) }
}
_exit(0)
