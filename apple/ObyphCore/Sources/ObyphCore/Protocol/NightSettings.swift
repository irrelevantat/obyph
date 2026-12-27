// The night modes of `src/media/night/settings.ts`, with the same limits.

/// Camera settings the night lab may change. The torch is left out on purpose.
public enum CameraControl: String, Sendable, CaseIterable {
  case exposureMode, exposureCompensation, exposureTime, iso, brightness, contrast, whiteBalanceMode
}

public enum CameraValue: Sendable, Equatable {
  case number(Double)
  case mode(String)

  fileprivate init?(_ json: JSON) {
    switch json {
    case .number(let value) where value.isFinite: self = .number(value)
    case .string(let value) where Self.isMode(value): self = .mode(value)
    default: return nil
    }
  }

  fileprivate static func isMode(_ text: String) -> Bool {
    text.wholeMatch(of: /[a-z\-]{1,40}/) != nil
  }

  var json: JSON {
    switch self {
    case .number(let value): .number(value)
    case .mode(let value): .string(value)
    }
  }
}

public typealias CameraValues = [CameraControl: CameraValue]

/// What a camera supports for one control: some modes or a range.
public enum CameraCapability: Sendable, Equatable {
  case modes([String])
  case range(min: Double, max: Double, step: Double)

  fileprivate init?(_ json: JSON) {
    if let items = json.arrayValue {
      let modes = items.compactMap(\.stringValue).filter(CameraValue.isMode).prefix(20)
      guard !modes.isEmpty else { return nil }
      self = .modes(Array(modes))
      return
    }
    guard let min = json["min"]?.numberValue, let max = json["max"]?.numberValue, min.isFinite,
      max.isFinite, min < max
    else { return nil }
    // Some browsers report no step or a step of 0.
    let step = json["step"]?.numberValue.flatMap { $0 > 0 ? $0 : nil }
    self = .range(min: min, max: max, step: step ?? (max - min) / 100)
  }

  var json: JSON {
    switch self {
    case .modes(let modes): .array(modes.map(JSON.string))
    case .range(let min, let max, let step):
      ["min": .number(min), "max": .number(max), "step": .number(step)]
    }
  }
}

public typealias CameraCaps = [CameraControl: CameraCapability]

/// Keeps what is known and well-formed.
private func parseControls<T>(_ json: JSON?, _ parse: (JSON) -> T?) -> [CameraControl: T] {
  var found: [CameraControl: T] = [:]
  for control in CameraControl.allCases {
    if let value = json?[control.rawValue].flatMap(parse) { found[control] = value }
  }
  return found
}

private func controlsJSON<T>(_ values: [CameraControl: T], _ json: (T) -> JSON) -> JSON {
  .object(
    CameraControl.allCases.compactMap { control in
      values[control].map { .init(control.rawValue, json($0)) }
    })
}

extension [CameraControl: CameraValue] {
  init(json: JSON?) { self = parseControls(json, CameraValue.init) }
  var json: JSON { controlsJSON(self, \.json) }
}

extension [CameraControl: CameraCapability] {
  init(json: JSON?) { self = parseControls(json, CameraCapability.init) }
  var json: JSON { controlsJSON(self, \.json) }
}

/// The picture filter. N3 runs it on the parent device, N4 on the baby device.
public struct NightFilter: Sendable, Equatable {
  public static let gainRange = 1.0...16.0
  public static let gammaRange = 0.5...4.0
  public static let contrastRange = 0.5...3.0
  public static let averageRange = 1.0...16.0

  public var gain = 2.0
  public var gamma = 1.5
  public var contrast = 1.0
  public var grayscale = false
  /// Number of frames in the moving average. 1 turns it off.
  public var average = 4.0

  public init() {}

  init?(json: JSON?) {
    guard let gain = json?["gain"]?.number(in: Self.gainRange),
      let gamma = json?["gamma"]?.number(in: Self.gammaRange),
      let contrast = json?["contrast"]?.number(in: Self.contrastRange),
      let grayscale = json?["grayscale"]?.boolValue,
      let average = json?["average"]?.number(in: Self.averageRange)
    else { return nil }
    (self.gain, self.gamma, self.contrast) = (gain, gamma, contrast)
    (self.grayscale, self.average) = (grayscale, average)
  }

  var json: JSON {
    [
      "gain": .number(gain), "gamma": .number(gamma), "contrast": .number(contrast),
      "grayscale": .bool(grayscale), "average": .number(average),
    ]
  }
}

/// Modes that run on the baby device.
public struct NightSettings: Sendable, Equatable {
  /// 0 keeps the frame rate of the quality preset.
  public static let frameRates = [0, 30, 15, 10, 5]

  /// N1
  public var camera: CameraValues = [:]
  /// N2
  public var frameRate = 0
  /// N4
  public var filterOn = false
  public var filter = NightFilter()

  public init() {}

  init?(json: JSON?) {
    guard let filter = NightFilter(json: json?["filter"]),
      let frameRate = json?["frameRate"]?.numberValue.flatMap({ Int(exactly: $0) }),
      Self.frameRates.contains(frameRate), let filterOn = json?["filterOn"]?.boolValue
    else { return nil }
    camera = CameraValues(json: json?["camera"])
    (self.frameRate, self.filterOn, self.filter) = (frameRate, filterOn, filter)
  }

  var json: JSON {
    [
      "camera": camera.json, "frameRate": .number(Double(frameRate)), "filterOn": .bool(filterOn),
      "filter": filter.json,
    ]
  }
}

/// N5, the red night light on the screen of the baby device.
public struct LightSettings: Sendable, Equatable {
  public static let intensityRange = 1.0...100.0

  public var on = false
  public var intensity = 20.0

  public init(on: Bool = false, intensity: Double = 20) {
    self.on = on
    self.intensity = intensity
  }

  init?(json: JSON?) {
    guard let on = json?["on"]?.boolValue,
      let intensity = json?["intensity"]?.number(in: Self.intensityRange)
    else { return nil }
    self.init(on: on, intensity: intensity)
  }

  var json: JSON { ["on": .bool(on), "intensity": .number(intensity)] }
}

extension JSON {
  func number(in range: ClosedRange<Double>) -> Double? {
    numberValue.flatMap { range.contains($0) ? $0 : nil }
  }
}
