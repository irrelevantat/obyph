import Foundation

// Port of `primitives.mjs` and the pure parts of `utils.mjs` from @trystero-p2p/core 0.27.0.

enum Trystero {
  static let name = "Trystero"

  static func domainTag(_ name: String, _ version: Int) -> String { "trystero:\(name):v\(version)" }

  /// The plain text behind a topic, a JSON array of its parts.
  static func topicPath(_ parts: String...) -> String { JSON.array(parts.map(JSON.string)).text }

  /// FNV-1a with a final mix.
  static func hash32(_ text: String) -> UInt32 {
    var hash: UInt32 = 2_166_136_261
    for byte in text.utf8 { hash = (hash ^ UInt32(byte)) &* 16_777_619 }
    hash ^= hash >> 16
    hash = hash &* 2_246_822_507
    hash ^= hash >> 13
    hash = hash &* 3_266_489_909
    return hash ^ hash >> 16
  }

  /// Seeded, so that every device with the same app ID picks the same relays.
  static func shuffle<T>(_ items: [T], seed: UInt32) -> [T] {
    var items = items
    var state: UInt32 = seed == 0 ? 1 : seed
    var left = items.count
    while left > 0 {
      state = state &+ 1_831_565_813
      var t = (state ^ state >> 15) &* (1 | state)
      t = (t &+ (t ^ t >> 7) &* (61 | t)) ^ t
      let random = Double(t ^ t >> 14) / 4_294_967_296
      let pick = Int(random * Double(left))
      left -= 1
      items.swapAt(left, pick)
    }
    return items
  }

  private static let base62 = Array("0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz")

  static func randomId(_ length: Int) -> String {
    var generator = SystemRandomNumberGenerator()
    return String((0..<length).map { _ in base62.randomElement(using: &generator)! })
  }

  /// The last `length` base 62 digits of a big-endian number.
  static func encodeBase62(_ bytes: some Sequence<UInt8>, length: Int) -> String {
    var number = Array(bytes)
    var digits: [Character] = []
    for _ in 0..<length {
      var remainder = 0
      for index in number.indices {
        let value = remainder << 8 | Int(number[index])
        number[index] = UInt8(value / 62)
        remainder = value % 62
      }
      digits.append(base62[remainder])
    }
    return String(digits.reversed())
  }

  static func isBase62(_ text: String, length: Int) -> Bool {
    let bytes = text.utf8
    return bytes.count == length
      && bytes.allSatisfy {
        (0x30...0x39).contains($0) || (0x41...0x5A).contains($0) || (0x61...0x7A).contains($0)
      }
  }
}

enum Base64URL {
  static func encode(_ data: some DataProtocol) -> String {
    Data(data).base64EncodedString()
      .replacingOccurrences(of: "+", with: "-")
      .replacingOccurrences(of: "/", with: "_")
      .replacingOccurrences(of: "=", with: "")
  }

  /// Accepts the one canonical spelling only: no padding, no stray characters or bits.
  static func decode(_ text: String) -> Data? {
    guard !text.isEmpty, !text.utf8.contains(where: { "+/=".utf8.contains($0) }) else { return nil }
    let padded =
      text.replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
      + String(repeating: "=", count: (4 - text.utf8.count % 4) % 4)
    guard let data = Data(base64Encoded: padded), encode(data) == text else { return nil }
    return data
  }
}
