import AVFoundation
import AudioDevice
import Foundation
import ObyphCore

/// The sound output of the parent device. It runs during the whole monitoring.
///
/// iOS suspends an app in the background as soon as its sound ends. A lost connection must not have
/// that effect, because this is when the alarm has to come. So this engine plays silence if there is
/// nothing else, independent of WebRTC. It never touches the microphone.
@MainActor
public final class SoundOutput {
  public enum Status: Sendable, Equatable {
    case stopped
    case running
    /// Something else has the sound, for example a phone call. Tried again with every check.
    case blocked(String)
  }

  public private(set) var status = Status.stopped {
    didSet { if status != oldValue { onChange?(status) } }
  }
  public var onChange: ((Status) -> Void)?
  /// For the log: interruptions, new outputs and restarts.
  public var onEvent: ((String) -> Void)?

  /// Loudness of the partner's sound, from 0 to 1.
  public var volume: Float = 1 {
    didSet { voiceMixer.outputVolume = volume }
  }

  private let device: OBYAudioDevice
  private let mixesWithOthers: Bool
  private let format = AVAudioFormat(
    standardFormatWithSampleRate: OBYAudioDevice.sampleRate, channels: 1)!
  private var engine = AVAudioEngine()
  private var voiceMixer = AVAudioMixerNode()
  private var siren = AVAudioPlayerNode()
  private var alarm: AlarmKind?
  private var observers: [any NSObjectProtocol] = []

  /// With `mixesWithOthers`, music from another app does not interrupt the monitoring.
  public init(device: OBYAudioDevice, mixesWithOthers: Bool) {
    self.device = device
    self.mixesWithOthers = mixesWithOthers
  }

  public func start() {
    guard status == .stopped else { return }
    observe()
    build()
    run()
  }

  public func stop() {
    observers.forEach(NotificationCenter.default.removeObserver)
    observers = []
    engine.stop()
    status = .stopped
    #if os(iOS)
      try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    #endif
  }

  /// Belongs into the regular check. Starts the engine again if it stopped for any reason.
  public func ensureRunning() {
    guard status != .stopped else { return }
    if engine.isRunning { status = .running } else { run() }
  }

  /// Repeats the sound of an alarm until it gets nil.
  public func play(_ kind: AlarmKind?) {
    alarm = kind
    siren.stop()
    guard let kind, engine.isRunning else { return }
    let samples = AlarmTone(kind).samples(rate: format.sampleRate)
    guard
      let buffer = AVAudioPCMBuffer(
        pcmFormat: format, frameCapacity: AVAudioFrameCount(samples.count))
    else { return }
    buffer.frameLength = buffer.frameCapacity
    samples.withUnsafeBufferPointer {
      buffer.floatChannelData![0].update(from: $0.baseAddress!, count: samples.count)
    }
    siren.scheduleBuffer(buffer, at: nil, options: .loops)
    siren.play()
  }

  // MARK: Engine

  private func build() {
    engine = AVAudioEngine()
    voiceMixer = AVAudioMixerNode()
    siren = AVAudioPlayerNode()
    let voice = Self.voice(device, format)
    for node in [voice, voiceMixer, siren] { engine.attach(node) }
    engine.connect(voice, to: voiceMixer, format: format)
    engine.connect(voiceMixer, to: engine.mainMixerNode, format: format)
    engine.connect(siren, to: engine.mainMixerNode, format: format)
    voiceMixer.outputVolume = volume
  }

  /// Outside of the main actor, because the block runs on the audio thread.
  private nonisolated static func voice(_ device: OBYAudioDevice, _ format: AVAudioFormat)
    -> AVAudioSourceNode
  {
    // More than any buffer of the system. Allocated once, because the audio thread must not wait.
    let capacity = 16_384
    let samples = Samples(capacity: capacity)
    return AVAudioSourceNode(format: format) { isSilence, timestamp, frames, output in
      let count = Int(frames)
      let buffers = UnsafeMutableAudioBufferListPointer(output)
      guard count <= capacity, let out = buffers[0].mData?.assumingMemoryBound(to: Float.self) else {
        return kAudioUnitErr_TooManyFramesToProcess
      }
      let isPlaying = device.pullPlayout(samples.pointer, frames: frames, timestamp: timestamp)
      isSilence.pointee = ObjCBool(!isPlaying)
      for index in 0..<count { out[index] = Float(samples.pointer[index]) / 32_768 }
      return noErr
    }
  }

  private final class Samples: @unchecked Sendable {
    let pointer: UnsafeMutablePointer<Int16>
    init(capacity: Int) {
      pointer = .allocate(capacity: capacity)
      pointer.initialize(repeating: 0, count: capacity)
    }
    deinit { pointer.deallocate() }
  }

  private func run() {
    do {
      #if os(iOS)
        let session = AVAudioSession.sharedInstance()
        // Plays with the silent switch on and while the device is locked.
        try session.setCategory(.playback, options: mixesWithOthers ? .mixWithOthers : [])
        try session.setActive(true)
      #endif
      device.outputThreadWillChange()
      engine.prepare()
      try engine.start()
      status = .running
      if alarm != nil { play(alarm) }
    } catch {
      let code = (error as NSError).code
      status = .blocked("\((error as NSError).domain) \(code)")
    }
  }

  // MARK: System events

  private func observe(
    _ name: Notification.Name, _ handler: @escaping @MainActor ([String: Int]) -> Void
  ) {
    observers.append(
      NotificationCenter.default.addObserver(forName: name, object: nil, queue: .main) { note in
        // Only numbers are of interest, and they can cross over.
        let values = (note.userInfo ?? [:]).reduce(into: [String: Int]()) { values, item in
          if let key = item.key as? String, let value = item.value as? Int { values[key] = value }
        }
        MainActor.assumeIsolated { handler(values) }
      })
  }

  private func observe() {
    // The output changed its format, for example with new headphones. The engine has stopped.
    observe(.AVAudioEngineConfigurationChange) { [weak self] _ in
      self?.onEvent?("engine configuration changed")
      self?.ensureRunning()
    }
    #if os(iOS)
      observe(AVAudioSession.interruptionNotification) { [weak self] info in
        guard let self else { return }
        let type = info[AVAudioSessionInterruptionTypeKey].map(UInt.init)
        let hasBegun = type == AVAudioSession.InterruptionType.began.rawValue
        self.onEvent?("interruption \(hasBegun ? "began" : "ended")")
        if hasBegun {
          self.status = .blocked("interruption")
        } else {
          // Even if the system does not suggest it: this is no music player.
          self.ensureRunning()
        }
      }
      observe(AVAudioSession.routeChangeNotification) { [weak self] info in
        let outputs = AVAudioSession.sharedInstance().currentRoute.outputs.map(\.portType.rawValue)
        let reason = info[AVAudioSessionRouteChangeReasonKey] ?? 0
        self?.onEvent?("output \(outputs.joined(separator: ", ")), reason \(reason)")
        self?.ensureRunning()
      }
      observe(AVAudioSession.mediaServicesWereResetNotification) { [weak self] _ in
        self?.onEvent?("media services were reset")
        self?.build()
        self?.run()
      }
    #endif
  }
}
