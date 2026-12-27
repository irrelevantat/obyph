import Foundation
import Testing

@testable import ObyphCore

#if canImport(CryptoKit)
  import CryptoKit
#else
  import Crypto
#endif

private let appId = vectors.at("appId").string
private let roomId = vectors.at("roomId").string
private let password = vectors.at("password").string
private let keys = try! RoomKeys(password: password, appId: appId, roomId: roomId)

@Suite struct JSONTests {
  @Test func writesLikeJavaScript() {
    for text in vectors.at("json").list { #expect(JSON(parsing: text.string)?.text == text.string) }
  }

  @Test(arguments: [
    "", "{", "[1,]", "{\"a\":1,}", "01", "1.", "+1", "nul", "\"\u{1}\"", "\"\\x\"", "\"\\ud800\"",
    "[1] 2", "NaN", "'a'",
  ])
  func rejectsMalformed(text: String) { #expect(JSON(parsing: text) == nil) }

  @Test func surrogatePairsAndDepth() {
    #expect(JSON(parsing: "\"\\ud83d\\udc76\"") == "👶")
    let deep = String(repeating: "[", count: 100) + String(repeating: "]", count: 100)
    #expect(JSON(parsing: deep) == nil)
  }

  @Test func lastDuplicateWins() { #expect(JSON(parsing: "{\"a\":1,\"a\":2}")?["a"] == 2) }
}

@Suite struct PrimitiveTests {
  @Test func hash32() {
    for item in vectors.at("hash32").list {
      #expect(Double(Trystero.hash32(item.at("text").string)) == item.at("hash").number)
    }
  }

  @Test func shuffle() {
    for item in vectors.at("shuffle").list {
      let shuffled = Trystero.shuffle(Array(0..<20), seed: UInt32(item.at("seed").number))
      #expect(shuffled.map(Double.init) == item.at("items").list.map(\.number))
    }
  }

  @Test func relays() {
    #expect(Relays.defaults == vectors.at("defaultRelays").list.map(\.string))
    for item in vectors.at("relays").list {
      #expect(Relays.urls(appId: item.at("appId").string) == item.at("urls").list.map(\.string))
    }
  }

  @Test func topics() {
    for item in vectors.at("topics").list {
      let plain = JSON.array(item.at("parts").list).text
      #expect(plain == item.at("plain").string)
      #expect(hashTopic(plain) == item.at("hash").string)
    }
    let root = Trystero.topicPath(Trystero.name, appId, roomId)
    #expect(root == vectors.at("topics").list[0].at("plain").string)
  }

  @Test func randomIds() {
    let id = Trystero.randomId(20)
    #expect(Trystero.isBase62(id, length: 20))
    #expect(id != Trystero.randomId(20))
    #expect(!Trystero.isBase62("0123456789012345678-", length: 20))
  }

  @Test func base64UrlIsStrict() {
    #expect(Base64URL.decode("AAE") == Data([0, 1]))
    for text in ["", "AAE=", "AAF", "A", "AA+A", "AA A"] { #expect(Base64URL.decode(text) == nil) }
  }
}

@Suite struct CryptoTests {
  @Test func identities() throws {
    for item in vectors.at("identities").list {
      let identity = try #require(Identity(rawRepresentation: item.at("secret").bytes))
      #expect(identity.publicKey.compact == item.at("compact").string)
      #expect(identity.peerId == item.at("peerId").string)
      #expect(identity.userId == item.at("userId").string)
      #expect(identity.rawRepresentation == item.at("secret").bytes)
    }
  }

  @Test func signatures() throws {
    for item in vectors.at("signatures").list {
      let key = try #require(PublicKey(compact: item.at("compact").string))
      let payload = Data(item.at("text").string.utf8)
      #expect(key.verify(item.at("signature").string, payload))
      #expect(!key.verify(item.at("signature").string, payload + [0]))
    }
  }

  @Test func ownSignaturesAreLowS() throws {
    let identity = Identity()
    for index in 0..<64 {
      let payload = Data("message \(index)".utf8)
      let signature = try identity.sign(payload)
      #expect(LowS.isValid(Base64URL.decode(signature)!))
      #expect(identity.publicKey.verify(signature, payload))
    }
  }

  @Test func lowS() {
    for item in vectors.at("lowS").list {
      let (high, low) = (item.at("high").bytes, item.at("low").bytes)
      #expect(!LowS.isValid(high))
      #expect(LowS.isValid(low))
      #expect(LowS.normalize(high) == low)
      #expect(LowS.normalize(low) == low)
    }
    #expect(!LowS.isValid(Data(count: 64)))
    #expect(!LowS.isValid(Data(repeating: 1, count: 63)))
  }

  @Test func encryption() throws {
    for item in vectors.at("encrypted").list {
      let (aad, text) = (item.at("aad").string, item.at("text").string)
      let sealed = item.at("sealed").string
      #expect(try keys.decrypt(sealed, aad: aad) == text)
      let nonce = try AES.GCM.Nonce(data: Base64URL.decode(sealed)!.prefix(12))
      #expect(try keys.encrypt(text, aad: aad, nonce: nonce) == sealed)
      #expect(throws: (any Error).self) { try keys.decrypt(sealed, aad: aad + "x") }
    }
  }

  @Test func associatedData() async {
    let aad = await Signaler.aad("offer", "peer0", "offer-1")
    #expect(aad == vectors.at("encrypted").list[0].at("aad").string)
  }

  @Test func otherKeysFail() throws {
    let item = vectors.at("encrypted").list[1]
    let other = try RoomKeys(password: password + "x", appId: appId, roomId: roomId)
    #expect(throws: (any Error).self) {
      try other.decrypt(item.at("sealed").string, aad: item.at("aad").string)
    }
  }

  @Test func authToken() {
    let item = vectors.at("authToken")
    let token = keys.authToken(
      appId: appId, roomId: roomId, peerId: item.at("peerId").string, seq: Int(item.at("seq").number))
    #expect(token == item.at("token").string)
  }

  @Test func nostrEvents() throws {
    let events = vectors.at("events")
    for item in events.at("items").list {
      let signer = try NostrSigner(secret: [UInt8](item.at("secret").bytes))
      let topic = item.at("topic").string
      #expect(signer.publicKey == item.at("pubkey").string)
      #expect(Double(NostrEvent.kind(of: topic)) == item.at("kind").number)
      let message = try NostrEvent.message(
        topic: topic, content: item.at("content").string, signer: signer,
        createdAt: Int(events.at("createdAt").number), random: [UInt8](events.at("random").bytes))
      #expect(message == item.at("message").string)
    }
  }
}

@Suite struct HandshakeTests {
  private let vector = vectors.at("handshake")
  private var messages: [JSON] { vector.at("messages").list.map { JSON(parsing: $0.string)! } }

  /// One of the two sides that the JavaScript code played.
  private func side(_ index: Int, sdp: [String]? = nil) throws -> Handshake {
    func identity(_ list: String, _ index: Int) -> Identity {
      Identity(rawRepresentation: vector.at(list).list[index].at("secret").bytes)!
    }
    let sdp = sdp ?? vector.at("descriptions").list.map(\.string)
    return try Handshake(
      .init(
        appId: appId, roomId: roomId, endpoint: identity("endpoints", index),
        user: identity("users", index),
        remotePeerId: vector.at("endpoints").list[1 - index].at("peerId").string,
        localFingerprints: Handshake.fingerprints(in: sdp[index]),
        remoteFingerprints: Handshake.fingerprints(in: sdp[1 - index])),
      nonce: messages[index].at("n").string)
  }

  @Test func fingerprints() {
    let sdp = "a=fingerprint:sha-256 B\r\na=x\r\na=fingerprint:sha-256 a \r\na=fingerprint:sha-256 B\r\n"
    #expect(Handshake.fingerprints(in: sdp) == ["sha-256 a", "sha-256 b"])
    #expect(Handshake.fingerprints(in: nil).isEmpty)
  }

  @Test func asInitiator() throws {
    var handshake = try side(0)
    #expect(handshake.opening == messages[0])
    guard case .verified(let userId, let last?) = try handshake.receive(messages[1]) else {
      Issue.record("not verified")
      return
    }
    #expect(userId == vector.at("verified").list[0].string)
    #expect(last["__trystero_id"] == 3)
    // ECDSA signatures are random, so the other side has to judge them.
    var responder = try side(1)
    _ = try responder.receive(messages[0])
    guard case .verified(let other, nil) = try responder.receive(last) else {
      Issue.record("not verified")
      return
    }
    #expect(other == vector.at("verified").list[1].string)
  }

  @Test func asResponder() throws {
    var handshake = try side(1)
    #expect(handshake.opening == nil)
    guard case .send(let answer) = try handshake.receive(messages[0]) else {
      Issue.record("no answer")
      return
    }
    for key in ["__trystero_id", "n", "dtls", "uid", "pk", "uk"] {
      #expect(answer[key] == messages[1][key])
    }
    guard case .verified(let userId, nil) = try handshake.receive(messages[2]) else {
      Issue.record("not verified")
      return
    }
    #expect(userId == vector.at("verified").list[1].string)
  }

  @Test func rejectsManInTheMiddle() throws {
    let sdp = vector.at("descriptions").list.map(\.string)
    var handshake = try side(0, sdp: [sdp[0], sdp[1].replacingOccurrences(of: "CC", with: "EE")])
    #expect(throws: HandshakeError.fingerprintMismatch) { try handshake.receive(messages[1]) }
    // Even with claims that fit, the signatures cover the fingerprints of both connections.
    var other = try side(0, sdp: [sdp[0].replacingOccurrences(of: "AA", with: "EE"), sdp[1]])
    #expect(throws: HandshakeError.invalidIdentity) { try other.receive(messages[1]) }
    #expect(throws: HandshakeError.fingerprintMissing) { try side(0, sdp: ["", ""]) }
  }

  @Test(arguments: ["n", "dtls", "uid", "pk", "uk", "ps", "us", "__trystero_id"])
  func rejectsIncompleteClaims(key: String) throws {
    guard case .object(let members) = messages[1] else { return }
    var handshake = try side(0)
    #expect(throws: (any Error).self) {
      try handshake.receive(.object(members.filter { $0.key != key }))
    }
  }

  @Test func rejectsForeignKeys() throws {
    guard case .object(var members) = messages[1] else { return }
    let index = members.firstIndex { $0.key == "uk" }!
    members[index].value = .string(Identity().publicKey.compact)
    var handshake = try side(0)
    #expect(throws: HandshakeError.invalidIdentity) { try handshake.receive(.object(members)) }
  }
}

@Suite struct ActionTests {
  @Test func inlineFrames() throws {
    for item in vectors.at("actions").at("inline").list {
      let data = item.at("frame").bytes
      let (format, payload): (UInt8, Data) =
        switch item.at("format").string {
        case "text": (0, Data(item.at("payload").string.utf8))
        case "json": (1, Data(item.at("payload").string.utf8))
        default: (2, item.at("payload").bytes)
        }
      let head = ActionFrame.Head(
        type: item.at("type").string, format: format,
        metadata: Data((item.at("metadata").stringValue ?? "").utf8))
      let frame = ActionFrame.inline(head, payload: payload)
      #expect(ActionFrame(data) == frame)
      #expect(frame.data == data)
    }
  }

  /// Plays both sides of the recorded transfer and compares every frame.
  @Test @SignalingActor func bulkTransfer() async throws {
    let vector = vectors.at("actions").at("bulk")
    var sent: [[Data]] = [[], []]
    var received: [ActionPayload] = []
    var channels: [ActionChannel] = []
    for side in 0...1 {
      channels.append(
        ActionChannel(
          transmit: { data in
            sent[side].append(data)
            Task { @SignalingActor in channels[1 - side].receive(data) }
            return true
          },
          bufferedAmount: { 0 }, isKnown: { $0 == "ctl" },
          deliver: { _, payload, _ in received.append(payload) },
          onViolation: { Issue.record("violation") }))
    }
    channels[0].send("ctl", .text(vector.at("text").string))
    for _ in 0..<200 where received.isEmpty { try await Task.sleep(for: .milliseconds(5)) }
    #expect(received == [.text(vector.at("text").string)])
    for side in 0...1 {
      let expected = vector.at("frames").list.filter { $0.at("from").number == Double(side) }
      #expect(sent[side] == expected.map { $0.at("frame").bytes })
    }
    channels.forEach { $0.close() }
  }

  @Test func controlFrames() {
    for frame: ActionFrame in [
      .accept(id: 7), .cancel(id: .max), .reject(id: 1, reason: "no"),
      .chunk(id: 3, offset: 16_370, bytes: Data([1])),
      .offer(.init(type: "ctl", format: 1, metadata: Data("{}".utf8)), id: 2, size: 9, wide: true),
    ] {
      #expect(ActionFrame(frame.data) == frame)
    }
  }

  @Test(arguments: [
    [], [3], [2, 0], [3, 6], [3, 0], [3, 3, 0, 0, 0], [3, 3, 0, 0, 0, 0, 0], [3, 0x30] + Array(repeating: 1, count: 40),
    [3, 0x40] + Array(repeating: 1, count: 40), [3, 0] + Array(repeating: 0, count: 40),
  ] as [[UInt8]])
  func rejectsMalformedFrames(bytes: [UInt8]) { #expect(ActionFrame(Data(bytes)) == nil) }
}
