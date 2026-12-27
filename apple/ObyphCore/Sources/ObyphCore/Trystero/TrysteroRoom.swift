import Foundation

// Port of the needed parts of `room.mjs`, `strategy.mjs` and `media.mjs` from @trystero-p2p/core
// 0.27.0. Left out: roles, scaling, shared state, pings. This app does not use them, and the web
// app never sends anything that needs them.

public struct RemoteStream: Sendable {
  public let id: String
  public let tracks: [any RemoteTrack]
}

/// How the room reaches the outside world.
public struct Transport: Sendable {
  var relays: [URL]
  var makeSocket: @Sendable (URL) -> any RelaySocket
  var makeConnection: @Sendable () -> any PeerConnection

  public init(
    relays: [URL], makeSocket: @escaping @Sendable (URL) -> any RelaySocket,
    makeConnection: @escaping @Sendable () -> any PeerConnection
  ) {
    self.relays = relays
    self.makeSocket = makeSocket
    self.makeConnection = makeConnection
  }
}

enum RoomError: Error {
  /// Same codes as the web app gets, because the interface explains them.
  case connectFailed, relayFailed, decryptFailed, roomFull, setupFailed

  var code: String {
    switch self {
    case .connectFailed: "peer-connect-failed"
    case .relayFailed: "relay-failed"
    case .decryptFailed: "decrypt-failed"
    case .roomFull: "room-full"
    case .setupFailed: "setup-failed"
    }
  }
}

@SignalingActor
final class TrysteroRoom {
  private static let handshakeTimeout = 10.0
  private static let leaveFlush = 0.05
  private static let maxRejected = 256

  struct Configuration {
    var appId: String
    var roomId: String
    var password: String
    /// Number of users including this one. Nil for no limit.
    var maxUsers: Int?
    var endpoint: Identity
    var user: Identity
  }

  private enum Internal: String {
    case handshake = "@_hsdata"
    case ready = "@_hsready"
    case signal = "@_signal"
    case stream = "@_stream"
    case leave = "@_leave"

    var worksWhilePending: Bool { self != .signal && self != .stream }
  }

  /// One connected device, at first unverified.
  private final class Peer {
    let id: String
    let session: PeerSession
    var channel: ActionChannel!
    var handshake: Handshake?
    /// Set as soon as the other side has proven its identity.
    var userId: String?
    var timer: Task<Void, Never>?
    var sentReady = false
    var gotReady = false
    var holdsSeat = false
    var isActive = false
    var localStreams: [String: String] = [:]
    var remoteTracks: [String: [any RemoteTrack]] = [:]
    var expectedStreams: [String: Int] = [:]
    var emittedStreams: Set<String> = []

    init(id: String, session: PeerSession) {
      self.id = id
      self.session = session
    }
  }

  var onPeerJoin: ((_ peerId: String, _ userId: String) -> Void)?
  var onPeerLeave: ((_ peerId: String) -> Void)?
  var onPeerStream: ((RemoteStream, _ peerId: String, _ userId: String) -> Void)?
  var onAction: ((_ type: String, JSON, _ peerId: String, _ userId: String) -> Void)?
  var onError: ((RoomError) -> Void)?

  private let configuration: Configuration
  private let transport: Transport
  private let actions: Set<String>
  private var relays: [RelayClient] = []
  private var signaler: Signaler?
  private var peers: [String: Peer] = [:]
  /// Users who found the room full, by connection. Saves the handshake when they try again.
  private var rejected: [String: String] = [:]
  private var isLeaving = false

  init(_ configuration: Configuration, transport: Transport, actions: Set<String>) {
    self.configuration = configuration
    self.transport = transport
    self.actions = actions
  }

  // MARK: Joining and leaving

  func join() async {
    let configuration = configuration
    // Deriving the keys takes long enough to notice, so it must not block anything.
    let keys = await Task.detached {
      try? RoomKeys(
        password: configuration.password, appId: configuration.appId, roomId: configuration.roomId)
    }.value
    guard !isLeaving else { return }
    guard let keys, let signer = try? NostrSigner() else {
      onError?(.setupFailed)
      return
    }
    let selfId = configuration.endpoint.peerId
    let root = Trystero.topicPath(Trystero.name, configuration.appId, configuration.roomId)
    let rootTopic = hashTopic(root)
    let topicOf = { hashTopic(Trystero.topicPath(root, $0)) }
    let makeConnection = transport.makeConnection
    let signaler = Signaler(
      .init(
        selfId: selfId, rootTopic: rootTopic, selfTopic: topicOf(selfId), keys: keys,
        topicOf: topicOf,
        publish: { [weak self] relay, topic, content in
          self?.relays[relay].publish(topic: topic, content: content)
        },
        makeSession: { PeerSession(isInitiator: $0, connection: makeConnection()) },
        canConnect: { [weak self] in self?.canConnect($0) ?? false },
        onConnected: { [weak self] in self?.accept($0, $1) },
        onLost: { [weak self] in self?.announceAgain() },
        onError: { [weak self] error in
          switch error {
          case .connectFailed: self?.onError?(.connectFailed)
          case .decryptFailed: self?.onError?(.decryptFailed)
          }
        }))
    self.signaler = signaler
    relays = transport.relays.enumerated().map { index, url in
      RelayClient(
        url: url, rootTopic: rootTopic, selfTopic: topicOf(selfId), peerId: selfId, signer: signer,
        makeSocket: transport.makeSocket,
        onMessage: { [weak signaler] in signaler?.receive(relay: index, topic: $0, content: $1) },
        onFirstFailure: { [weak self] in self?.onError?(.relayFailed) })
    }
    relays.forEach { $0.start() }
  }

  /// Says goodbye, so that the others do not have to wait for a timeout.
  func leave() {
    guard !isLeaving else { return }
    isLeaving = true
    (onPeerJoin, onPeerLeave, onPeerStream, onAction, onError) = (nil, nil, nil, nil, nil)
    relays.forEach { $0.stop() }
    let peers = Array(peers.values)
    self.peers = [:]
    for peer in peers {
      send(.leave, .text(""), to: peer)
      peer.timer?.cancel()
    }
    let signaler = signaler
    _ = after(Self.leaveFlush) {
      for peer in peers {
        peer.channel.close()
        peer.session.destroy()
      }
      signaler?.leave()
    }
  }

  private func announceAgain() {
    if !isLeaving { relays.forEach { $0.announceAgain() } }
  }

  /// For network changes. Waiting relays are tried at once.
  func retryRelays() { relays.forEach { $0.retryNow() } }

  // MARK: Peers

  /// Verified devices, by connection.
  var activePeers: [(peerId: String, userId: String)] {
    peers.values.compactMap { peer in
      peer.isActive ? peer.userId.map { (peer.id, $0) } : nil
    }
  }

  func session(of peerId: String) -> PeerSession? {
    peers[peerId].flatMap { $0.isActive ? $0.session : nil }
  }

  /// Closes one connection without looking for a new one.
  func disconnect(_ peerId: String) {
    if let peer = peers[peerId] { exit(peer, announce: false) }
  }

  private func isFull(for userId: String, except peerId: String) -> Bool {
    guard let maxUsers = configuration.maxUsers else { return false }
    var users: Set = [configuration.user.userId]
    for peer in peers.values {
      if peer.isActive || (peer.holdsSeat && peer.id != peerId), let userId = peer.userId {
        users.insert(userId)
      }
    }
    return !users.contains(userId) && users.count >= maxUsers
  }

  private func canConnect(_ peerId: String) -> Bool {
    guard !isLeaving else { return false }
    if peers[peerId]?.isActive == true { return true }
    guard let userId = peers[peerId]?.userId ?? rejected[peerId] else { return true }
    return !isFull(for: userId, except: peerId)
  }

  private func accept(_ session: PeerSession, _ peerId: String) {
    guard canConnect(peerId) else {
      session.destroy()
      signaler?.detach(peerId)
      return
    }
    if let old = peers[peerId] {
      if old.session === session { return }
      old.session.destroy()
      remove(old)
    }
    let peer = Peer(id: peerId, session: session)
    peers[peerId] = peer
    // Weak everywhere: the session keeps these closures, and the peer keeps the session.
    peer.channel = ActionChannel(
      transmit: { [weak session] in session?.send($0) ?? false },
      bufferedAmount: { [weak session] in session?.bufferedAmount ?? 0 },
      isKnown: { [weak self, weak peer] type in
        guard let self, let peer else { return false }
        if let action = Internal(rawValue: type) { return peer.isActive || action.worksWhilePending }
        return peer.isActive && self.actions.contains(type)
      },
      deliver: { [weak self, weak peer] type, payload, _ in
        guard let self, let peer, self.isCurrent(peer) else { return }
        if let action = Internal(rawValue: type) {
          self.receive(action, payload, peer)
        } else if let json = payload.json, let userId = peer.userId {
          self.onAction?(type, json, peer.id, userId)
        }
      },
      onViolation: { [weak self, weak peer] in
        if let self, let peer { self.exit(peer) }
      })
    session.onData = { [weak peer] in peer?.channel.receive($0) }
    session.onTrack = { [weak self, weak peer] streamId, track in
      guard let self, let peer else { return }
      peer.remoteTracks[streamId, default: []].append(track)
      self.emitStream(streamId, peer)
    }
    session.onClose = { [weak self, weak peer] in
      if let self, let peer { self.exit(peer) }
    }
    session.onError = { [weak self, weak peer] _ in
      if let self, let peer { self.exit(peer) }
    }
    startHandshake(peer)
  }

  private func isCurrent(_ peer: Peer) -> Bool { peers[peer.id] === peer }

  private func remove(_ peer: Peer) {
    guard isCurrent(peer) else { return }
    peers[peer.id] = nil
    peer.timer?.cancel()
    peer.channel.close()
    if peer.isActive { onPeerLeave?(peer.id) }
  }

  private func exit(_ peer: Peer, announce: Bool = true) {
    guard isCurrent(peer) else { return }
    remove(peer)
    peer.session.destroy()
    signaler?.detach(peer.id)
    if announce { announceAgain() }
  }

  // MARK: Admission

  private func startHandshake(_ peer: Peer) {
    peer.timer = after(Self.handshakeTimeout) { [weak self, weak peer] in
      if let self, let peer { self.exit(peer) }
    }
    do {
      let handshake = try Handshake(
        .init(
          appId: configuration.appId, roomId: configuration.roomId,
          endpoint: configuration.endpoint, user: configuration.user, remotePeerId: peer.id,
          localFingerprints: Handshake.fingerprints(in: peer.session.localDescription?.sdp),
          remoteFingerprints: Handshake.fingerprints(in: peer.session.remoteDescription?.sdp)))
      peer.handshake = handshake
      if let opening = handshake.opening { send(.handshake, .json(opening), to: peer) }
    } catch { exit(peer) }
  }

  private func receiveHandshake(_ payload: ActionPayload, _ peer: Peer) {
    guard peer.userId == nil, peer.handshake != nil else { return }
    do {
      guard let json = payload.json else { throw HandshakeError.invalidIdentity }
      switch try peer.handshake!.receive(json) {
      case .send(let answer): send(.handshake, .json(answer), to: peer)
      case .verified(let userId, let last):
        if let last { send(.handshake, .json(last), to: peer) }
        peer.userId = userId
        admit(peer, userId)
      }
    } catch { exit(peer) }
  }

  private func admit(_ peer: Peer, _ userId: String) {
    if isFull(for: userId, except: peer.id) { return reject(peer, userId) }
    peer.holdsSeat = true
    // With a seat limit, the responder waits. Otherwise it would count someone who was turned down.
    let isResponder = configuration.endpoint.peerId > peer.id
    if configuration.maxUsers == nil || !isResponder || peer.gotReady { sendReady(peer) }
  }

  private func reject(_ peer: Peer, _ userId: String) {
    if rejected.count >= Self.maxRejected { rejected = [:] }
    rejected[peer.id] = userId
    send(.ready, .json(["ok": false, "err": "room full"]), to: peer)
    // Give the message time to leave.
    _ = after(Self.leaveFlush) { [weak self, weak peer] in
      if let self, let peer { self.exit(peer, announce: false) }
    }
  }

  private func sendReady(_ peer: Peer) {
    peer.sentReady = true
    send(.ready, .text(""), to: peer)
    activate(peer)
  }

  private func receiveReady(_ payload: ActionPayload, _ peer: Peer) {
    guard !peer.isActive else { return }
    if let json = payload.json, json["ok"] == false {
      // An unverified device has no say in this.
      guard peer.userId != nil else { return }
      if json["err"] == "room full" { onError?(.roomFull) }
      return exit(peer, announce: false)
    }
    peer.gotReady = true
    guard peer.holdsSeat else { return }
    if peer.sentReady { activate(peer) } else { sendReady(peer) }
  }

  private func activate(_ peer: Peer) {
    guard peer.sentReady, peer.gotReady, !peer.isActive, let userId = peer.userId else { return }
    peer.timer?.cancel()
    peer.isActive = true
    peer.handshake = nil
    // From now on, new tracks are negotiated over the connection itself.
    peer.session.addSignalHandler { [weak self, weak peer] signal in
      guard let self, let peer else { return }
      let (type, text) = signal.typeAndText
      self.send(.signal, .json(["type": .string(type), "sdp": .string(text)]), to: peer)
    }
    onPeerJoin?(peer.id, userId)
  }

  // MARK: Messages

  private func send(_ action: Internal, _ payload: ActionPayload, to peer: Peer) {
    peer.channel.send(action.rawValue, payload)
  }

  func send(_ type: String, _ json: JSON, to peerId: String) {
    if let peer = peers[peerId], peer.isActive { peer.channel.send(type, .json(json)) }
  }

  private func receive(_ action: Internal, _ payload: ActionPayload, _ peer: Peer) {
    switch action {
    case .handshake: receiveHandshake(payload, peer)
    case .ready: receiveReady(payload, peer)
    case .leave: exit(peer)
    case .signal:
      guard let type = payload.json?["type"]?.stringValue,
        let text = payload.json?["sdp"]?.stringValue, let signal = Signal(type: type, text: text)
      else { return }
      peer.session.receive(signal)
    case .stream:
      guard let json = payload.json, json["k"]?.stringValue != nil,
        let streamId = json["s"]?.stringValue
      else { return }
      peer.expectedStreams[streamId] =
        json["t"]?.numberValue.flatMap { Int(exactly: $0) }.map { max(1, $0) } ?? 1
      emitStream(streamId, peer)
    }
  }

  // MARK: Media

  private static var streamKeys: [String: String] = [:]

  /// Sends tracks to a peer. Doing it again for the same stream changes nothing.
  func addStream(id: String, tracks: [any LocalTrack], to peerId: String) {
    guard let peer = peers[peerId], peer.isActive, !tracks.isEmpty else { return }
    let isNew = peer.localStreams[id] == nil
    let key = Self.streamKeys[id] ?? UUID().uuidString.lowercased()
    Self.streamKeys[id] = key
    peer.localStreams[id] = key
    // The other side needs this to know when the stream is complete.
    let meta: JSON = [
      "k": .string(key), "s": .string(id), "t": .number(Double(tracks.count)),
    ]
    send(.stream, .json(meta), to: peer)
    if isNew { tracks.forEach { peer.session.add($0, streamId: id) } }
  }

  /// Exchanges what is sent, without a new negotiation.
  func replace(_ old: any LocalTrack, with new: any LocalTrack) {
    for peer in peers.values where peer.isActive { peer.session.replace(old, with: new) }
  }

  private func emitStream(_ streamId: String, _ peer: Peer) {
    guard peer.isActive, let userId = peer.userId, let count = peer.expectedStreams[streamId],
      let tracks = peer.remoteTracks[streamId], tracks.count >= count,
      peer.emittedStreams.insert(streamId).inserted
    else { return }
    onPeerStream?(RemoteStream(id: streamId, tracks: tracks), peer.id, userId)
  }
}
