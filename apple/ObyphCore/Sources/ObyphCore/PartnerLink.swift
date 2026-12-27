import Foundation

public enum LinkEvent: Sendable {
  /// The partner is ready. Can come again for the same connection if a greeting was lost.
  case connected
  case disconnected
  case message(Message)
  case stream(RemoteStream)
  /// Comes once, when an unpaired device has pinned its partner. Has to be stored.
  case pinned(Pairing)
  /// One of the error codes of the web app.
  case error(code: String)
}

/// The connection to the one partner device. Port of `src/room.ts`.
///
/// A peer becomes the partner only after a verified `userId` (pin) and a hello with the opposite
/// role. Everyone else gets no stream, and nothing they send is processed.
@SignalingActor
public final class PartnerLink {
  private static let action = "ctl"

  public nonisolated let events: AsyncStream<LinkEvent>
  private nonisolated let emit: AsyncStream<LinkEvent>.Continuation

  private let role: Role
  private var pairing: Pairing
  private let user: Identity
  /// Stays the same for all connections of this link, like in a browser tab.
  private let endpoint = Identity()
  private let transport: Transport
  private var room: TrysteroRoom?
  private var partner: String?
  private var early: [String: RemoteStream] = [:]
  private var stream: (id: String, tracks: [any LocalTrack])?
  private var timer: Task<Void, Never>?
  private var joinedAt = 0.0
  private var seatLimit = false

  public nonisolated init(role: Role, pairing: Pairing, identity: Identity, transport: Transport) {
    self.role = role
    self.pairing = pairing
    user = identity
    self.transport = transport
    (events, emit) = AsyncStream.makeStream()
  }

  public func start() {
    guard timer == nil else { return }
    join()
    timer = Task { @SignalingActor [weak self] in
      while !Task.isCancelled {
        try? await Task.sleep(for: .seconds(1))
        if !Task.isCancelled { self?.maintain() }
      }
    }
  }

  public func stop() {
    timer?.cancel()
    timer = nil
    leave()
    emit.finish()
  }

  /// For impatient users. Does nothing while connected.
  public func reconnect() {
    if partner == nil, timer != nil { rejoin() }
  }

  /// The network changed. Relays that wait for their next attempt are tried at once.
  public func networkChanged() { room?.retryRelays() }

  public var isConnected: Bool { partner != nil }

  /// The connection to the partner, for statistics and encoder parameters.
  public var connection: (any PeerConnection)? {
    partner.flatMap { room?.session(of: $0)?.underlying }
  }

  public func send(_ message: Message) {
    if let partner { send(message, to: partner) }
  }

  /// Sets the stream for the current and every future connection.
  public func setStream(id: String, tracks: [any LocalTrack]) {
    stream = (id, tracks)
    pushStream()
  }

  public func replace(_ old: any LocalTrack, with new: any LocalTrack) {
    if let index = stream?.tracks.firstIndex(where: { $0 === old }) { stream?.tracks[index] = new }
    room?.replace(old, with: new)
  }

  // MARK: Room

  private func join() {
    joinedAt = Clock.now
    seatLimit = pairing.pin == nil
    let room = TrysteroRoom(
      .init(
        appId: Config.appId, roomId: pairing.roomId, password: pairing.key,
        // Once pinned, the pin decides who may talk to us. A seat limit would then only help
        // someone who has the link to keep the real partner out.
        maxUsers: seatLimit ? 2 : nil, endpoint: endpoint, user: user),
      transport: transport, actions: [Self.action])
    self.room = room
    room.onAction = { [weak self] _, json, peerId, userId in self?.receive(json, peerId, userId) }
    room.onPeerJoin = { [weak self] peerId, userId in
      guard let self else { return }
      if !self.pairing.isForeign(userId) {
        self.greet(peerId, seen: false)
      } else if self.seatLimit, self.partner == nil {
        // Foreign peers are ignored, not disconnected. They would reconnect at once, and that churn
        // measurably delays the real partner. But if one takes the only free seat, the room has to
        // be rebuilt without a limit. Never do that without need: it also cuts off a partner who is
        // just reconnecting.
        self.rejoin()
      }
    }
    room.onPeerLeave = { [weak self] in self?.drop($0) }
    room.onPeerStream = { [weak self] stream, peerId, userId in
      guard let self, !self.pairing.isForeign(userId) else { return }
      if peerId == self.partner {
        self.emit.yield(.stream(stream))
      } else {
        self.early[peerId] = stream
      }
    }
    room.onError = { [weak self] in self?.emit.yield(.error(code: $0.code)) }
    Task { await room.join() }
  }

  private func leave() {
    let wasConnected = partner != nil
    room?.leave()
    room = nil
    partner = nil
    early = [:]
    if wasConnected { emit.yield(.disconnected) }
  }

  private func rejoin() {
    leave()
    join()
  }

  private func maintain() {
    guard partner == nil else { return }
    for (peerId, userId) in room?.activePeers ?? [] where !pairing.isForeign(userId) {
      greet(peerId, seen: false)
    }
    // Relay sockets can die silently, for example while the system had the app suspended.
    if Clock.now - joinedAt > Config.rejoin { rejoin() }
  }

  // MARK: Partner

  private func receive(_ json: JSON, _ peerId: String, _ userId: String) {
    guard !pairing.isForeign(userId), let message = Message(json: json) else { return }
    if case .hello(let role, let seen) = message {
      meet(peerId, userId, role: role, seen: seen)
    } else if peerId == partner {
      emit.yield(.message(message))
    }
  }

  private func meet(_ peerId: String, _ userId: String, role: Role, seen: Bool) {
    if role == self.role {
      // Two devices with the same role would fill a room with a seat limit and block the partner.
      if seatLimit, peerId != partner { room?.disconnect(peerId) }
      return
    }
    // One partner at a time. A newcomer takes over only if the old connection is broken, for
    // example when the partner app crashed and was opened again.
    if let partner, peerId != partner {
      if room?.session(of: partner)?.connectionState == .connected { return }
      drop(partner)
    }
    let isNew = partner == nil
    if !isNew, seen { return }
    if !seen { greet(peerId, seen: true) }
    if isNew {
      partner = peerId
      if pairing.pin == nil {
        pairing.pin = userId
        emit.yield(.pinned(pairing))
      }
    }
    emit.yield(.connected)
    pushStream()
    if let stream = early.removeValue(forKey: peerId) { emit.yield(.stream(stream)) }
  }

  private func drop(_ peerId: String) {
    early[peerId] = nil
    guard peerId == partner else { return }
    partner = nil
    joinedAt = Clock.now
    emit.yield(.disconnected)
  }

  private func greet(_ peerId: String, seen: Bool) { send(.hello(role: role, seen: seen), to: peerId) }

  private func send(_ message: Message, to peerId: String) {
    room?.send(Self.action, message.json, to: peerId)
  }

  private func pushStream() {
    guard let stream, let partner else { return }
    room?.addStream(id: stream.id, tracks: stream.tracks, to: partner)
  }
}
