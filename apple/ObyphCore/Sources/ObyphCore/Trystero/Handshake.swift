import Foundation

// Port of `createIdentityHandshake` in `handshake.mjs` from @trystero-p2p/core 0.27.0.

enum HandshakeError: Error {
  case invalidIdentity
  case fingerprintMismatch
  case fingerprintMissing
}

/// Proves who is at the other end of a data channel.
///
/// Three messages: claims of the initiator, claims and signatures of the responder, signatures of
/// the initiator. Both sign the same transcript, which contains the DTLS fingerprints of the
/// connection. Someone in the middle would need different fingerprints, so the signatures fail.
struct Handshake {
  private static let stepKey = "__trystero_id"

  struct Parameters {
    let appId: String
    let roomId: String
    let endpoint: Identity
    let user: Identity
    let remotePeerId: String
    let localFingerprints: [String]
    let remoteFingerprints: [String]
  }

  enum Outcome {
    case send(JSON)
    /// The other side is verified. The message, if any, has to go out first.
    case verified(userId: String, send: JSON?)
  }

  private enum State {
    case waitingForClaims
    case waitingForResponse(nonce: String)
    case waitingForSignatures(transcript: Data, claims: Claims)
    case done
  }

  private struct Claims {
    let nonce: String
    let userId: String
    let peerKey: PublicKey
    let userKey: PublicKey
  }

  private let parameters: Parameters
  private let isInitiator: Bool
  private let nonce: String
  private var state: State

  init(_ parameters: Parameters, nonce: String = UUID().uuidString.lowercased()) throws {
    guard !parameters.localFingerprints.isEmpty, !parameters.remoteFingerprints.isEmpty else {
      throw HandshakeError.fingerprintMissing
    }
    self.parameters = parameters
    self.nonce = nonce
    isInitiator = parameters.endpoint.peerId < parameters.remotePeerId
    state = isInitiator ? .waitingForResponse(nonce: nonce) : .waitingForClaims
  }

  /// The first message, if it is our turn.
  var opening: JSON? { isInitiator ? claims(step: 1, signatures: []) : nil }

  mutating func receive(_ message: JSON) throws -> Outcome {
    switch state {
    case .waitingForClaims:
      let claims = try verifyClaims(message, step: 1)
      let transcript = transcript(
        initiator: (parameters.remotePeerId, claims.nonce, parameters.remoteFingerprints, claims.userId),
        responder: ownParty)
      state = .waitingForSignatures(transcript: transcript, claims: claims)
      return .send(self.claims(step: 2, signatures: try sign(transcript)))
    case .waitingForResponse:
      let claims = try verifyClaims(message, step: 2)
      let transcript = transcript(
        initiator: ownParty,
        responder: (parameters.remotePeerId, claims.nonce, parameters.remoteFingerprints, claims.userId))
      try verifySignatures(message, transcript, claims)
      state = .done
      let signatures = try sign(transcript)
      return .verified(
        userId: claims.userId, send: .object([.init(Self.stepKey, 3)] + signatures))
    case .waitingForSignatures(let transcript, let claims):
      guard message[Self.stepKey] == 3 else { throw HandshakeError.invalidIdentity }
      try verifySignatures(message, transcript, claims)
      state = .done
      return .verified(userId: claims.userId, send: nil)
    case .done: throw HandshakeError.invalidIdentity
    }
  }

  private typealias Party = (peerId: String, nonce: String, fingerprints: [String], userId: String)

  private var ownParty: Party {
    (parameters.endpoint.peerId, nonce, parameters.localFingerprints, parameters.user.userId)
  }

  private func claims(step: Int, signatures: [JSON.Member]) -> JSON {
    .object(
      [
        .init(Self.stepKey, .number(Double(step))),
        .init("n", .string(nonce)),
        .init("dtls", .array(parameters.localFingerprints.map(JSON.string))),
        .init("uid", .string(parameters.user.userId)),
        .init("pk", .string(parameters.endpoint.publicKey.compact)),
        .init("uk", .string(parameters.user.publicKey.compact)),
      ] + signatures)
  }

  private func verifyClaims(_ message: JSON, step: Int) throws -> Claims {
    guard message[Self.stepKey] == .number(Double(step)),
      let nonce = message["n"]?.stringValue, nonce.utf16.count >= 16,
      let fingerprints = message["dtls"]?.arrayValue?.compactMap(\.stringValue),
      let userId = message["uid"]?.stringValue,
      let peerKey = message["pk"]?.stringValue.flatMap(PublicKey.init(compact:)),
      let userKey = message["uk"]?.stringValue.flatMap(PublicKey.init(compact:))
    else { throw HandshakeError.invalidIdentity }
    guard fingerprints == parameters.remoteFingerprints else {
      throw HandshakeError.fingerprintMismatch
    }
    guard peerKey.peerId == parameters.remotePeerId, userKey.userId == userId else {
      throw HandshakeError.invalidIdentity
    }
    return Claims(nonce: nonce, userId: userId, peerKey: peerKey, userKey: userKey)
  }

  private func transcript(initiator: Party, responder: Party) -> Data {
    Self.transcript(
      appId: parameters.appId, roomId: parameters.roomId, initiator: initiator, responder: responder)
  }

  static func transcript(
    appId: String, roomId: String,
    initiator: (peerId: String, nonce: String, fingerprints: [String], userId: String),
    responder: (peerId: String, nonce: String, fingerprints: [String], userId: String)
  ) -> Data {
    let json: JSON = [
      .string(Trystero.domainTag("id-hs", 2)), .string(appId), .string(roomId),
      .string(initiator.peerId), .string(responder.peerId),
      .string(initiator.nonce), .string(responder.nonce),
      .array(initiator.fingerprints.map(JSON.string)),
      .array(responder.fingerprints.map(JSON.string)),
      .string(initiator.userId), .string(responder.userId),
    ]
    return Data(json.text.utf8)
  }

  private func sign(_ transcript: Data) throws -> [JSON.Member] {
    [
      .init("ps", .string(try parameters.endpoint.sign(transcript))),
      .init("us", .string(try parameters.user.sign(transcript))),
    ]
  }

  private func verifySignatures(_ message: JSON, _ transcript: Data, _ claims: Claims) throws {
    guard let peer = message["ps"]?.stringValue, let user = message["us"]?.stringValue,
      claims.peerKey.verify(peer, transcript), claims.userKey.verify(user, transcript)
    else { throw HandshakeError.invalidIdentity }
  }

  /// The certificate fingerprints in a session description, in a fixed order.
  static func fingerprints(in sdp: String?) -> [String] {
    let lines = (sdp ?? "").split(whereSeparator: \.isNewline)
    let prefix = "a=fingerprint:"
    return Set(
      lines.filter { $0.hasPrefix(prefix) }
        .map { $0.dropFirst(prefix.count).trimmingCharacters(in: .whitespaces).lowercased() }
        .filter { !$0.isEmpty }
    ).sorted()
  }
}
