// The messages of `src/protocol.ts`. They travel as JSON in the action `ctl`.

public enum Role: String, Sendable, CaseIterable {
  case baby, parent
}

public enum Quality: String, Sendable, CaseIterable {
  case audio, low, medium, high

  public static let `default` = Quality.medium

  public struct Preset: Sendable, Equatable {
    public let width: Int
    public let height: Int
    public let frameRate: Int
    /// Bits per second.
    public let maxBitrate: Int
  }

  /// Nil means that no video is sent.
  public var preset: Preset? {
    switch self {
    case .audio: nil
    case .low: Preset(width: 320, height: 240, frameRate: 10, maxBitrate: 150_000)
    case .medium: Preset(width: 640, height: 480, frameRate: 15, maxBitrate: 400_000)
    case .high: Preset(width: 1280, height: 720, frameRate: 24, maxBitrate: 1_200_000)
    }
  }
}

/// What the baby device really does, as opposed to what was asked for.
public struct BabyState: Sendable, Equatable {
  /// How the N4 filter runs. The names come from the browser. `worker` means at full speed.
  public enum FilterPath: String, Sendable {
    case off, worker, canvas, failed
  }

  public var quality = Quality.default
  /// Camera settings as reported by the system. Zero if unknown.
  public var width = 0.0
  public var height = 0.0
  public var frameRate = 0.0
  /// Encoder limit in bits per second, 0 if none is active.
  public var maxBitrate = 0.0
  public var camera: CameraValues = [:]
  public var filterPath = FilterPath.off
  public var filterFps = 0.0
  /// Whether the red night light is showing.
  public var lightOn = false
  /// Name of the last error while applying settings, or an empty string.
  public var error = ""

  public init() {}

  init?(json: JSON?) {
    guard let quality = json?["quality"]?.stringValue.flatMap(Quality.init),
      let width = json?["width"]?.number(in: 0...10_000),
      let height = json?["height"]?.number(in: 0...10_000),
      let frameRate = json?["frameRate"]?.number(in: 0...1000),
      let maxBitrate = json?["maxBitrate"]?.number(in: 0...1e9),
      let filterPath = json?["filterPath"]?.stringValue.flatMap(FilterPath.init),
      let filterFps = json?["filterFps"]?.number(in: 0...1000),
      let lightOn = json?["lightOn"]?.boolValue,
      let error = json?["error"]?.stringValue, error.utf16.count <= 100
    else { return nil }
    (self.quality, self.width, self.height) = (quality, width, height)
    (self.frameRate, self.maxBitrate) = (frameRate, maxBitrate)
    camera = CameraValues(json: json?["camera"])
    (self.filterPath, self.filterFps) = (filterPath, filterFps)
    (self.lightOn, self.error) = (lightOn, error)
  }

  var json: JSON {
    [
      "quality": .string(quality.rawValue), "width": .number(width), "height": .number(height),
      "frameRate": .number(frameRate), "maxBitrate": .number(maxBitrate), "camera": camera.json,
      "filterPath": .string(filterPath.rawValue), "filterFps": .number(filterFps),
      "lightOn": .bool(lightOn), "error": .string(error),
    ]
  }
}

public enum Message: Sendable, Equatable {
  /// Sent by both sides first. `seen` tells the partner that its own hello has arrived.
  case hello(role: Role, seen: Bool)
  /// `mic` and `camera` are false while the device delivers no usable signal.
  case heartbeat(level: Double, mic: Bool, camera: Bool)
  case setQuality(Quality)
  case setNight(NightSettings)
  case setLight(LightSettings)
  case caps(CameraCaps)
  case state(BabyState)

  /// Nil for anything that is not a well-formed message of this protocol version.
  public init?(json: JSON) {
    guard json["v"] == .number(Double(Config.protocolVersion)) else { return nil }
    switch json["type"]?.stringValue {
    case "hello":
      guard let role = json["role"]?.stringValue.flatMap(Role.init),
        let seen = json["seen"]?.boolValue
      else { return nil }
      self = .hello(role: role, seen: seen)
    case "hb":
      guard let level = json["level"]?.number(in: 0...100), let mic = json["mic"]?.boolValue,
        let camera = json["camera"]?.boolValue
      else { return nil }
      self = .heartbeat(level: level, mic: mic, camera: camera)
    case "setQuality":
      guard let quality = json["quality"]?.stringValue.flatMap(Quality.init) else { return nil }
      self = .setQuality(quality)
    case "setNight":
      guard let night = NightSettings(json: json["night"]) else { return nil }
      self = .setNight(night)
    case "setLight":
      guard let light = LightSettings(json: json["light"]) else { return nil }
      self = .setLight(light)
    case "caps": self = .caps(CameraCaps(json: json["caps"]))
    case "state":
      guard let state = BabyState(json: json["state"]) else { return nil }
      self = .state(state)
    default: return nil
    }
  }

  public var json: JSON {
    let (type, fields): (String, [JSON.Member]) =
      switch self {
      case .hello(let role, let seen):
        ("hello", [.init("role", .string(role.rawValue)), .init("seen", .bool(seen))])
      case .heartbeat(let level, let mic, let camera):
        (
          "hb",
          [.init("level", .number(level)), .init("mic", .bool(mic)), .init("camera", .bool(camera))]
        )
      case .setQuality(let quality): ("setQuality", [.init("quality", .string(quality.rawValue))])
      case .setNight(let night): ("setNight", [.init("night", night.json)])
      case .setLight(let light): ("setLight", [.init("light", light.json)])
      case .caps(let caps): ("caps", [.init("caps", caps.json)])
      case .state(let state): ("state", [.init("state", state.json)])
      }
    return .object(
      [.init("v", .number(Double(Config.protocolVersion))), .init("type", .string(type))] + fields)
  }
}
