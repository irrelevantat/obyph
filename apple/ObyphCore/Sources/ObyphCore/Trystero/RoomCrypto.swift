import Foundation

#if canImport(CryptoKit)
  import CommonCrypto
  import CryptoKit
#else
  import Crypto
  import CryptoExtras
#endif

// Port of `crypto.mjs` from @trystero-p2p/core 0.27.0.

enum CryptoError: Error {
  case invalidCiphertext
  case keyDerivationFailed
}

/// The keys of a room, derived from the pairing key.
struct RoomKeys: Sendable {
  static let iterations = 600_000

  let aes: SymmetricKey
  let hmac: SymmetricKey

  /// Slow on purpose, about a third of a second on a phone.
  init(password: String, appId: String, roomId: String) throws {
    let salt = Data(
      SHA256.hash(
        data: Data(
          JSON.array([.string(Trystero.domainTag("pbkdf2-master", 3)), .string(appId), .string(roomId)])
            .text.utf8)))
    let master = try Self.pbkdf2(Data(password.utf8), salt: salt)
    aes = Self.expand(master, "room-aes")
    hmac = Self.expand(master, "room-hmac")
  }

  private static func expand(_ master: SymmetricKey, _ purpose: String) -> SymmetricKey {
    HKDF<SHA256>.deriveKey(
      inputKeyMaterial: master, salt: Data(count: 32),
      info: Data(Trystero.domainTag(purpose, 3).utf8), outputByteCount: 32)
  }

  private static func pbkdf2(_ password: Data, salt: Data) throws -> SymmetricKey {
    #if canImport(CryptoKit)
      var derived = [UInt8](repeating: 0, count: 32)
      defer { derived.withUnsafeMutableBytes { _ = memset_s($0.baseAddress, 32, 0, 32) } }
      let status = password.withUnsafeBytes { password in
        salt.withUnsafeBytes { salt in
          CCKeyDerivationPBKDF(
            CCPBKDFAlgorithm(kCCPBKDF2), password.bindMemory(to: CChar.self).baseAddress,
            password.count, salt.bindMemory(to: UInt8.self).baseAddress, salt.count,
            CCPseudoRandomAlgorithm(kCCPRFHmacAlgSHA256), UInt32(iterations), &derived, 32)
        }
      }
      guard status == kCCSuccess else { throw CryptoError.keyDerivationFailed }
      return SymmetricKey(data: derived)
    #else
      return try KDF.Insecure.PBKDF2.deriveKey(
        from: password, salt: salt, using: .sha256, outputByteCount: 32,
        unsafeUncheckedRounds: iterations)
    #endif
  }

  /// `aad` binds the text to its purpose, its sender and its offer.
  func encrypt(_ text: String, aad: String, nonce: AES.GCM.Nonce = .init()) throws -> String {
    let box = try AES.GCM.seal(
      Data(text.utf8), using: aes, nonce: nonce, authenticating: Data(aad.utf8))
    return Base64URL.encode(Data(nonce) + box.ciphertext + box.tag)
  }

  func decrypt(_ text: String, aad: String) throws -> String {
    guard let packed = Base64URL.decode(text), packed.count >= 28 else {
      throw CryptoError.invalidCiphertext
    }
    let box = try AES.GCM.SealedBox(combined: packed)
    return String(decoding: try AES.GCM.open(box, using: aes, authenticating: Data(aad.utf8)), as: UTF8.self)
  }

  /// Not used by the web app, which joins without the `scale` plugin. Kept because it proves with
  /// the test vectors that the second key is right, too.
  func authToken(appId: String, roomId: String, peerId: String, seq: Int) -> String {
    let payload = JSON.array([
      .string(Trystero.domainTag("ov-auth", 3)), .string(appId), .string(roomId), .string(peerId),
      .number(Double(seq)),
    ])
    return Base64URL.encode(
      Data(HMAC<SHA256>.authenticationCode(for: Data(payload.text.utf8), using: hmac)))
  }
}

func hashTopic(_ plain: String) -> String {
  Base64URL.encode(Data(SHA256.hash(data: Data(plain.utf8))))
}

/// ECDSA P-256 signatures as Trystero wants them: raw `r || s`, with `s` in the lower half.
enum LowS {
  static let order: [UInt8] = [
    0xFF, 0xFF, 0xFF, 0xFF, 0x00, 0x00, 0x00, 0x00, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF,
    0xBC, 0xE6, 0xFA, 0xAD, 0xA7, 0x17, 0x9E, 0x84, 0xF3, 0xB9, 0xCA, 0xC2, 0xFC, 0x63, 0x25, 0x51,
  ]
  static let halfOrder: [UInt8] = [
    0x7F, 0xFF, 0xFF, 0xFF, 0x80, 0x00, 0x00, 0x00, 0x7F, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF,
    0xDE, 0x73, 0x7D, 0x56, 0xD3, 0x8B, 0xCF, 0x42, 0x79, 0xDC, 0xE5, 0x61, 0x7E, 0x31, 0x92, 0xA8,
  ]

  static func normalize(_ signature: Data) -> Data {
    let bytes = Array(signature)
    guard bytes.count == 64, less(halfOrder, bytes[32...]) else { return signature }
    var out = bytes
    var borrow = 0
    for index in stride(from: 31, through: 0, by: -1) {
      let value = Int(order[index]) - Int(bytes[32 + index]) - borrow
      out[32 + index] = UInt8(value & 0xFF)
      borrow = value < 0 ? 1 : 0
    }
    return Data(out)
  }

  static func isValid(_ signature: Data) -> Bool {
    let bytes = Array(signature)
    guard bytes.count == 64 else { return false }
    let (r, s) = (bytes[..<32], bytes[32...])
    return r.contains { $0 != 0 } && less(r, order) && s.contains { $0 != 0 } && !less(halfOrder, s)
  }

  private static func less(_ a: some Sequence<UInt8>, _ b: some Sequence<UInt8>) -> Bool {
    a.lexicographicallyPrecedes(b)
  }
}
