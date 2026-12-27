import Foundation
import libsecp256k1

#if canImport(CryptoKit)
  import CryptoKit
#else
  import Crypto
#endif

// Port of `protocol.mjs` from @trystero-p2p/nostr 0.27.0.

enum NostrError: Error {
  case signingFailed
}

/// A throwaway Nostr key. Relays demand a signature, but nobody relies on it: the content is
/// authenticated by the room key.
struct NostrSigner: Sendable {
  private let secret: [UInt8]
  let publicKey: String

  init() throws {
    var secret = [UInt8](repeating: 0, count: 32)
    var generator = SystemRandomNumberGenerator()
    while true {
      for index in secret.indices { secret[index] = .random(in: 0...255, using: &generator) }
      if let signer = try? NostrSigner(secret: secret) {
        self = signer
        return
      }
    }
  }

  init(secret: [UInt8]) throws {
    guard secret.count == 32 else { throw NostrError.signingFailed }
    self.secret = secret
    publicKey = try Self.withKeyPair(secret) { context, pair in
      var point = secp256k1_xonly_pubkey()
      var bytes = [UInt8](repeating: 0, count: 32)
      guard secp256k1_keypair_xonly_pub(context, &point, nil, &pair) == 1,
        secp256k1_xonly_pubkey_serialize(context, &bytes, &point) == 1
      else { throw NostrError.signingFailed }
      return hex(bytes)
    }
  }

  /// BIP 340 signature of a 32 byte hash.
  func sign(_ hash: [UInt8], random: [UInt8]? = nil) throws -> [UInt8] {
    let random = random ?? (0..<32).map { _ in UInt8.random(in: 0...255) }
    guard hash.count == 32, random.count == 32 else { throw NostrError.signingFailed }
    return try Self.withKeyPair(secret) { context, pair in
      var signature = [UInt8](repeating: 0, count: 64)
      guard secp256k1_schnorrsig_sign32(context, &signature, hash, &pair, random) == 1 else {
        throw NostrError.signingFailed
      }
      return signature
    }
  }

  private static func withKeyPair<T>(
    _ secret: [UInt8], _ body: (OpaquePointer, inout secp256k1_keypair) throws -> T
  ) throws -> T {
    guard let context = secp256k1_context_create(UInt32(SECP256K1_CONTEXT_NONE)) else {
      throw NostrError.signingFailed
    }
    defer { secp256k1_context_destroy(context) }
    var pair = secp256k1_keypair()
    guard secp256k1_keypair_create(context, &pair, secret) == 1 else {
      throw NostrError.signingFailed
    }
    return try body(context, &pair)
  }
}

private func hex(_ bytes: some Sequence<UInt8>) -> String {
  bytes.map { String($0 >> 4, radix: 16) + String($0 & 15, radix: 16) }.joined()
}

enum NostrEvent {
  /// Each topic has its own event kind in the ephemeral range, so relays do not store it.
  static func kind(of topic: String) -> Int {
    var hash: UInt32 = 2_166_136_261
    for unit in topic.utf16 { hash = (hash ^ UInt32(unit)) &* 16_777_619 }
    return Int(hash % 10_000) + 20_000
  }

  /// The complete message for a relay.
  static func message(
    topic: String, content: String, signer: NostrSigner,
    createdAt: Int = Int(Date().timeIntervalSince1970), random: [UInt8]? = nil
  ) throws -> String {
    let kind = JSON.number(Double(kind(of: topic)))
    let tags: JSON = [["x", .string(topic)]]
    let created = JSON.number(Double(createdAt))
    let serialized: JSON = [
      0, .string(signer.publicKey), created, kind, tags, .string(content),
    ]
    let id = Array(SHA256.hash(data: Data(serialized.text.utf8)))
    let event: JSON = [
      "kind": kind, "tags": tags, "created_at": created, "content": .string(content),
      "pubkey": .string(signer.publicKey), "id": .string(hex(id)),
      "sig": .string(hex(try signer.sign(id, random: random))),
    ]
    return JSON.array(["EVENT", event]).text
  }
}
