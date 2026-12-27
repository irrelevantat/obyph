import Foundation

public struct Pairing: Sendable, Equatable {
  public var roomId: String
  public var key: String
  /// `userId` of the partner device, set on the first successful connection.
  public var pin: String?

  public init(roomId: String, key: String, pin: String? = nil) {
    self.roomId = roomId
    self.key = key
    self.pin = pin
  }

  /// A new random pairing.
  public init() {
    self.init(roomId: Self.random(16), key: Self.random(24))
  }

  private static func random(_ count: Int) -> String {
    var generator = SystemRandomNumberGenerator()
    return Base64URL.encode(
      Data((0..<count).map { _ in UInt8.random(in: 0...255, using: &generator) }))
  }

  /// Accepts a full link or only its fragment.
  public init?(link: String) {
    // Unpadded base64url lengths of 16 and 24 bytes.
    let pattern = /(?:^|#)pair=v1\.([A-Za-z0-9_\-]{22})\.([A-Za-z0-9_\-]{32})$/
    let text = link.trimmingCharacters(in: .whitespacesAndNewlines)
    guard let match = text.firstMatch(of: pattern) else { return nil }
    self.init(roomId: String(match.1), key: String(match.2))
  }

  /// The link for the partner device. It carries the secret but never the pin.
  public func link(base: String) -> String { "\(base)#pair=v1.\(roomId).\(key)" }

  /// Opening the same link again must not remove an existing pin.
  public func merged(into current: Pairing?) -> Pairing {
    if let current, current.roomId == roomId, current.key == key { current } else { self }
  }

  public func isForeign(_ userId: String) -> Bool { pin != nil && pin != userId }
}

/// The secret stays out of logs, even if somebody prints a pairing by accident.
extension Pairing: CustomStringConvertible, CustomDebugStringConvertible, CustomReflectable {
  public var description: String { "Pairing(pinned: \(pin != nil))" }
  public var debugDescription: String { description }
  public var customMirror: Mirror { Mirror(self, children: ["pinned": pin != nil]) }
}

extension Pairing {
  /// For the keychain. The same shape as in the web app's storage.
  public var json: JSON {
    .object(
      [.init("roomId", .string(roomId)), .init("key", .string(key))]
        + (pin.map { [.init("pin", .string($0))] } ?? []))
  }

  public init?(json: JSON) {
    guard let roomId = json["roomId"]?.stringValue, let key = json["key"]?.stringValue else {
      return nil
    }
    let pin = json["pin"]
    if pin != nil, pin?.stringValue == nil { return nil }
    self.init(roomId: roomId, key: key, pin: pin?.stringValue)
  }
}
