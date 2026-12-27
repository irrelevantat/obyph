import Foundation

#if canImport(CryptoKit)
  import CryptoKit
#else
  import Crypto
#endif

// Port of the needed parts of `identity.mjs` from @trystero-p2p/core 0.27.0.

/// A P-256 public key in Trystero's compact form `x.y`, both base64url.
struct PublicKey: Sendable, Equatable {
  let compact: String
  private let key: P256.Signing.PublicKey

  static func == (a: PublicKey, b: PublicKey) -> Bool { a.compact == b.compact }

  fileprivate init(_ key: P256.Signing.PublicKey) {
    self.key = key
    let raw = key.rawRepresentation
    compact = "\(Base64URL.encode(raw.prefix(32))).\(Base64URL.encode(raw.suffix(32)))"
  }

  init?(compact: String) {
    let parts = compact.split(separator: ".", omittingEmptySubsequences: false)
    guard compact.utf8.count == 87, parts.count == 2,
      let x = Base64URL.decode(String(parts[0])), let y = Base64URL.decode(String(parts[1])),
      x.count == 32, y.count == 32,
      let key = try? P256.Signing.PublicKey(rawRepresentation: x + y)
    else { return nil }
    self.key = key
    self.compact = compact
  }

  /// Name of a connection. Changes with every start of the app.
  var peerId: String { digest("pid", 20) }
  /// Name of a device. This is what gets pinned.
  var userId: String { digest("uid", 22) }

  private func digest(_ purpose: String, _ length: Int) -> String {
    let text = "\(Trystero.domainTag(purpose, 1)):\(compact)"
    return Trystero.encodeBase62(SHA256.hash(data: Data(text.utf8)), length: length)
  }

  func verify(_ signature: String, _ payload: Data) -> Bool {
    guard let raw = Base64URL.decode(signature), LowS.isValid(raw),
      let parsed = try? P256.Signing.ECDSASignature(rawRepresentation: raw)
    else { return false }
    return key.isValidSignature(parsed, for: payload)
  }
}

/// A key pair that proves who somebody is.
public struct Identity: Sendable {
  private let key: P256.Signing.PrivateKey
  let publicKey: PublicKey

  /// A new random identity.
  public init() {
    self.init(P256.Signing.PrivateKey())
  }

  public init?(rawRepresentation: Data) {
    guard let key = try? P256.Signing.PrivateKey(rawRepresentation: rawRepresentation) else {
      return nil
    }
    self.init(key)
  }

  private init(_ key: P256.Signing.PrivateKey) {
    self.key = key
    publicKey = PublicKey(key.publicKey)
  }

  /// The secret key. Belongs into the keychain and nowhere else.
  public var rawRepresentation: Data { key.rawRepresentation }
  public var userId: String { publicKey.userId }
  var peerId: String { publicKey.peerId }

  func sign(_ payload: Data) throws -> String {
    Base64URL.encode(LowS.normalize(try key.signature(for: payload).rawRepresentation))
  }
}
