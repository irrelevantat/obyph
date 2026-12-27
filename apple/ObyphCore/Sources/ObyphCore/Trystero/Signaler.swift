import Foundation

// Port of `signal-handler.mjs` from @trystero-p2p/core 0.27.0.
//
// Whoever hears an announcement and has the smaller peer ID sends an offer. The other one answers
// with an announcement addressed to that peer only. Offers, answers and candidates are encrypted
// with the room key. Every relay carries the same messages, so everything here has to cope with
// copies and with any order.

/// State of the attempt with one other peer.
@SignalingActor
private final class PeerState {
  enum Outbound {
    case idle
    case allocating(PeerSession)
    case advertising(Offer)
    case answered(Offer)
  }

  /// An offer of ours. A class, so that identity tells attempts apart.
  final class Offer {
    let session: PeerSession
    let id: String
    let encrypted: String
    var candidates: [Signal] = []
    var expiry: Task<Void, Never>?

    init(session: PeerSession, id: String, encrypted: String) {
      self.session = session
      self.id = id
      self.encrypted = encrypted
    }
  }

  /// Our answer to an offer of the other side.
  final class Answer {
    let session: PeerSession
    let offer: String
    let offerId: String
    var messages: [String] = []
    var lastSentAt: [Int: Double] = [:]
    var relays: Set<Int> = []
    /// Candidates wait here until the answer is out.
    var queued: [Signal]? = []
    var didSendAnswer = false
    var expiry: Task<Void, Never>?

    init(session: PeerSession, offer: String, offerId: String) {
      self.session = session
      self.offer = offer
      self.offerId = offerId
    }
  }

  enum Slot {
    case reserved
    case retrying(Task<Void, Never>)
    case exhausted
  }

  var outbound = Outbound.idle
  var inbound: Answer?
  var connected: PeerSession?
  var unhealthySince: Double?
  /// Per relay, whether our offer is on its way there.
  var slots: [Int: Slot] = [:]
  var didReportFailure = false
  var lastPing: [Int: Double] = [:]

  /// The open offer, answered or not.
  var offer: Offer? {
    switch outbound {
    case .advertising(let offer), .answered(let offer): offer
    case .idle, .allocating: nil
    }
  }

  var isAnswered: Bool {
    if case .answered = outbound { true } else { false }
  }

  var hasOutbound: Bool {
    if case .idle = outbound { !slots.isEmpty } else { true }
  }

  var isIdle: Bool { connected == nil && inbound == nil && !hasOutbound }

  func cancelRetries() {
    for case .retrying(let timer) in slots.values { timer.cancel() }
  }

  func clearSlots() {
    cancelRetries()
    slots = [:]
  }
}

enum SignalingError: Sendable, Equatable {
  /// Offer and answer were exchanged, but no direct connection came about.
  case connectFailed(peerId: String)
  case decryptFailed(peerId: String)
}

@SignalingActor
final class Signaler {
  private nonisolated static let maxMessage = 131_072
  private nonisolated static let maxDescription = 65_536
  private nonisolated static let maxCandidate = 4_096
  private static let maxPeers = 256
  private static let maxPending = 64
  private static let offerLifetime = 57.333
  private static let answerLifetime = 23.333
  private static let firstRetryDelay = 2.0
  private static let retryDelay = 5.333 * 0.9
  private static let maxRetries = 2
  private static let brokenGrace = 7.533
  private static let decryptErrorPause = 60.0

  struct Context {
    let selfId: String
    let rootTopic: String
    let selfTopic: String
    let keys: RoomKeys
    /// Topic of another peer in this room.
    let topicOf: (_ peerId: String) -> String
    let publish: (_ relay: Int, _ topic: String, _ content: String) -> Void
    let makeSession: (_ isInitiator: Bool) -> PeerSession
    let canConnect: (_ peerId: String) -> Bool
    let onConnected: (PeerSession, _ peerId: String) -> Void
    /// A connected peer was given up before the room noticed it.
    let onLost: () -> Void
    let onError: (SignalingError) -> Void
  }

  private let context: Context
  private var peers: [String: PeerState] = [:]
  private var decryptErrors: [String: Double] = [:]
  private var isLeaving = false

  init(_ context: Context) { self.context = context }

  func leave() {
    isLeaving = true
    for state in peers.values {
      state.connected?.destroy()
      state.connected = nil
      resetOffer(state)
      clearAnswer(state)
    }
    peers = [:]
  }

  /// The room dropped a connection.
  func detach(_ peerId: String) {
    peers[peerId]?.connected = nil
    prune()
  }

  // MARK: Incoming

  func receive(relay: Int, topic: String, content: String) {
    guard !isLeaving, topic == context.rootTopic || topic == context.selfTopic,
      let envelope = Envelope(content), envelope.peerId != context.selfId
    else { return }
    let peerId = envelope.peerId
    if let state = peers[peerId], let session = state.connected {
      guard isBroken(session, state) else { return }
      state.connected = nil
      session.destroy()
    }
    switch envelope.content {
    case .announcement: receiveAnnouncement(relay, peerId)
    case .offer(let text, let id): receiveOffer(relay, peerId, text, id)
    case .answer(let text, let id): receiveAnswer(peerId, text, id)
    case .candidate(let text, let id): receiveCandidate(peerId, text, id)
    }
  }

  /// A message from a connected peer means that it wants a new connection. Believed only if ours is
  /// really broken, or anyone could tear down connections with copies of old messages.
  private func isBroken(_ session: PeerSession, _ state: PeerState) -> Bool {
    if session.isDead || session.channelIsClosed { return true }
    if session.channelIsOpen {
      state.unhealthySince = nil
      return false
    }
    let since = state.unhealthySince ?? Clock.now
    state.unhealthySince = since
    return Clock.now - since >= Self.brokenGrace
  }

  private struct Envelope {
    enum Content {
      case announcement
      case offer(String, id: String)
      case answer(String, id: String)
      case candidate(String, id: String)
    }

    let peerId: String
    let content: Content

    init?(_ text: String) {
      guard text.utf16.count <= Signaler.maxMessage, let json = JSON(parsing: text), json.isObject,
        let peerId = json["peerId"]?.stringValue, Trystero.isBase62(peerId, length: 20),
        json["peer"] == nil
      else { return nil }
      self.peerId = peerId
      let signals = [("offer", Signaler.maxDescription), ("answer", Signaler.maxDescription),
        ("candidate", Signaler.maxCandidate)]
      var found: [(String, String)] = []
      for (key, limit) in signals {
        guard let value = json[key] else { continue }
        guard let text = value.stringValue, !text.isEmpty, text.utf16.count <= limit else {
          return nil
        }
        found.append((key, text))
      }
      let id = json["offerId"]
      if id != nil || !found.isEmpty {
        guard let id = id?.stringValue, id.wholeMatch(of: /[A-Za-z0-9_.~:!\-]{1,64}/) != nil else {
          return nil
        }
      }
      let offerId = id?.stringValue ?? ""
      // Same order of precedence as the original.
      switch found.first(where: { $0.0 == "offer" }) ?? found.first(where: { $0.0 == "candidate" })
        ?? found.first
      {
      case ("offer", let text)?: content = .offer(text, id: offerId)
      case ("candidate", let text)?: content = .candidate(text, id: offerId)
      case ("answer", let text)?: content = .answer(text, id: offerId)
      default: content = .announcement
      }
    }
  }

  private func encrypt(_ signal: Signal, offerId: String) -> String? {
    let (type, text) = signal.typeAndText
    return try? context.keys.encrypt(text, aad: Self.aad(type, context.selfId, offerId))
  }

  private func decrypt(_ type: String, _ text: String, _ peerId: String, _ offerId: String) throws
    -> Signal?
  {
    Signal(
      type: type, text: try context.keys.decrypt(text, aad: Self.aad(type, peerId, offerId)))
  }

  static func aad(_ type: String, _ peerId: String, _ offerId: String) -> String {
    "\(type)|\(peerId)|\(offerId)"
  }

  // MARK: Our offers

  private func receiveAnnouncement(_ relay: Int, _ peerId: String) {
    guard context.canConnect(peerId), peers[peerId] != nil || !isAtCapacity(except: peerId) else {
      return
    }
    let state = state(of: peerId)
    guard state.inbound == nil, state.connected == nil, !state.isAnswered else { return }
    if context.selfId >= peerId, state.offer == nil {
      // The other side makes the offer. Tell it directly that we are here.
      if let last = state.lastPing[relay], Clock.now - last < 1 { return }
      state.lastPing[relay] = Clock.now
      context.publish(
        relay, context.topicOf(peerId),
        JSON.object([.init("peerId", .string(context.selfId))]).text)
      return
    }
    switch state.slots[relay] {
    case nil, .exhausted:
      state.slots[relay] = .reserved
      advertise(relay, peerId, state, attempt: 0)
    case .reserved, .retrying: break
    }
  }

  /// Sends our offer through one relay and repeats it twice if nobody answers.
  private func advertise(_ relay: Int, _ peerId: String, _ state: PeerState, attempt: Int) {
    switch state.outbound {
    case .idle:
      guard !isAtCapacity(except: peerId) else {
        state.slots[relay] = nil
        return
      }
      allocateOffer(peerId, state)
    case .allocating: break
    case .advertising(let offer): send(offer, relay, peerId, state, attempt: attempt)
    case .answered: state.slots[relay] = nil
    }
  }

  /// Creates the connection that makes the offer. Every relay with a reserved slot gets it.
  private func allocateOffer(_ peerId: String, _ state: PeerState) {
    let session = context.makeSession(true)
    state.outbound = .allocating(session)
    let id = Trystero.randomId(12)
    Task { @SignalingActor in
      let sdp = await session.firstOffer()
      guard case .allocating(let current) = state.outbound, current === session, !self.isLeaving,
        self.peers[peerId] === state
      else {
        session.destroy()
        return
      }
      guard let sdp,
        let encrypted = self.encrypt(.description(.init(kind: .offer, sdp: sdp)), offerId: id)
      else {
        session.destroy()
        self.resetOffer(state)
        self.prune()
        return
      }
      let offer = PeerState.Offer(session: session, id: id, encrypted: encrypted)
      offer.expiry = self.expire(offer, peerId, state, after: Self.offerLifetime)
      state.didReportFailure = false
      state.outbound = .advertising(offer)
      self.bind(session, peerId, state)
      session.addSignalHandler(self.offerSignalHandler(offer, peerId, state))
      for (relay, slot) in state.slots {
        if case .reserved = slot { self.send(offer, relay, peerId, state, attempt: 0) }
      }
    }
  }

  private func offerSignalHandler(_ offer: PeerState.Offer, _ peerId: String, _ state: PeerState)
    -> (Signal) -> Void
  {
    { [weak self, weak state] signal in
      guard let self, let state, case .candidate = signal, state.offer === offer,
        state.connected == nil
      else { return }
      offer.candidates.append(signal)
      for (relay, slot) in state.slots {
        if case .reserved = slot { continue }
        self.send(signal, of: offer, relay, peerId)
      }
    }
  }

  private func send(
    _ offer: PeerState.Offer, _ relay: Int, _ peerId: String, _ state: PeerState, attempt: Int
  ) {
    let message: JSON = [
      "peerId": .string(context.selfId), "offerId": .string(offer.id),
      "offer": .string(offer.encrypted),
    ]
    context.publish(relay, context.topicOf(peerId), message.text)
    state.slots[relay] = .retrying(
      after(attempt == 0 ? Self.firstRetryDelay : Self.retryDelay) { [weak self, weak state] in
        guard let self, let state, !self.isLeaving, state.connected == nil else { return }
        guard state.inbound == nil, case .advertising(let current) = state.outbound,
          current === offer
        else {
          state.slots[relay] = nil
          return
        }
        if attempt >= Self.maxRetries {
          state.slots[relay] = .exhausted
        } else {
          self.send(offer, relay, peerId, state, attempt: attempt + 1)
        }
      })
    for candidate in offer.candidates { send(candidate, of: offer, relay, peerId) }
  }

  private func send(_ candidate: Signal, of offer: PeerState.Offer, _ relay: Int, _ peerId: String) {
    guard let encrypted = encrypt(candidate, offerId: offer.id) else { return }
    let message: JSON = [
      "peerId": .string(context.selfId), "offerId": .string(offer.id),
      "candidate": .string(encrypted),
    ]
    context.publish(relay, context.topicOf(peerId), message.text)
  }

  private func receiveAnswer(_ peerId: String, _ text: String, _ offerId: String) {
    guard let state = peers[peerId] else { return }
    guard context.canConnect(peerId) else {
      if state.offer?.id == offerId { resetOffer(state) }
      return
    }
    let answer: Signal?
    do { answer = try decrypt("answer", text, peerId, offerId) } catch {
      reportDecryptError(peerId)
      return
    }
    guard let answer, case .advertising(let offer) = state.outbound, offer.id == offerId,
      !offer.session.isDead
    else { return }
    // Candidates still go through the relays, but the offer needs no more repetition.
    state.cancelRetries()
    for (relay, slot) in state.slots {
      if case .reserved = slot { state.slots[relay] = nil } else { state.slots[relay] = .exhausted }
    }
    offer.expiry?.cancel()
    offer.expiry = expire(offer, peerId, state, after: Self.answerLifetime)
    state.outbound = .answered(offer)
    offer.session.receive(answer)
  }

  private func expire(
    _ offer: PeerState.Offer, _ peerId: String, _ state: PeerState, after seconds: Double
  ) -> Task<Void, Never> {
    after(seconds) { [weak self, weak state] in
      guard let self, let state, state.connected == nil, state.offer === offer else { return }
      if state.isAnswered { self.reportConnectFailure(state, peerId) }
      self.resetOffer(state)
      self.prune()
    }
  }

  // MARK: Our answers

  private func receiveOffer(_ relay: Int, _ peerId: String, _ text: String, _ offerId: String) {
    guard context.canConnect(peerId) else { return }
    if let state = peers[peerId] {
      if state.inbound != nil || state.isAnswered {
        repeatAnswer(relay, peerId, state, text, offerId)
        return
      }
      // Both sides made an offer. The one with the smaller ID counts.
      if state.hasOutbound, context.selfId < peerId { return }
    }
    guard !isAtCapacity(except: peerId) else { return }
    let offer: Signal?
    do { offer = try decrypt("offer", text, peerId, offerId) } catch {
      reportDecryptError(peerId)
      return
    }
    guard let offer else { return }
    let state = state(of: peerId)
    if state.hasOutbound { resetOffer(state) }

    let session = context.makeSession(false)
    let answer = PeerState.Answer(session: session, offer: text, offerId: offerId)
    answer.lastSentAt[relay] = Clock.now
    answer.relays.insert(relay)
    answer.expiry = after(Self.answerLifetime) { [weak self, weak state] in
      guard let self, let state, state.connected == nil, state.inbound === answer else { return }
      if answer.didSendAnswer { self.reportConnectFailure(state, peerId) }
      self.clearAnswer(state)
      self.prune()
    }
    state.didReportFailure = false
    state.inbound = answer
    bind(session, peerId, state)
    session.addSignalHandler { [weak self, weak state] signal in
      guard let self, let state, state.inbound === answer else { return }
      switch signal {
      case .candidate where answer.queued != nil: answer.queued?.append(signal)
      case .candidate: self.send(signal, of: answer, peerId)
      case .description:
        self.send(signal, of: answer, peerId)
        answer.didSendAnswer = true
        let queued = answer.queued ?? []
        answer.queued = nil
        for candidate in queued { self.send(candidate, of: answer, peerId) }
      }
    }
    session.receive(offer)
  }

  private func send(_ signal: Signal, of answer: PeerState.Answer, _ peerId: String) {
    guard let encrypted = encrypt(signal, offerId: answer.offerId) else { return }
    let key = if case .candidate = signal { "candidate" } else { "answer" }
    let message: JSON = .object([
      .init("peerId", .string(context.selfId)), .init("offerId", .string(answer.offerId)),
      .init(key, .string(encrypted)),
    ])
    answer.messages.append(message.text)
    for relay in answer.relays {
      answer.lastSentAt[relay] = Clock.now
      context.publish(relay, context.topicOf(peerId), message.text)
    }
  }

  /// The same offer again means that our answer got lost or came through another relay.
  private func repeatAnswer(
    _ relay: Int, _ peerId: String, _ state: PeerState, _ offer: String, _ offerId: String
  ) {
    guard let answer = state.inbound, !answer.session.isDead, answer.offer == offer,
      answer.offerId == offerId
    else { return }
    if let last = answer.lastSentAt[relay], Clock.now - last < 1 { return }
    answer.lastSentAt[relay] = Clock.now
    answer.relays.insert(relay)
    for message in answer.messages { context.publish(relay, context.topicOf(peerId), message) }
  }

  private func receiveCandidate(_ peerId: String, _ text: String, _ offerId: String) {
    guard let state = peers[peerId], state.offer != nil || state.inbound != nil,
      let candidate = try? decrypt("candidate", text, peerId, offerId)
    else { return }
    if let offer = state.offer, offer.id == offerId {
      offer.session.receive(candidate)
    } else if let answer = state.inbound, answer.offerId == offerId {
      answer.session.receive(candidate)
    }
  }

  // MARK: Shared

  private func bind(_ session: PeerSession, _ peerId: String, _ state: PeerState) {
    session.onConnect = { [weak self, weak state] in
      guard let self, let state else { return }
      self.connected(session, peerId, state)
    }
    let ended = { [weak self, weak state] in
      guard let self, let state else { return }
      if state.connected == nil {
        if let offer = state.offer, offer.session === session {
          if state.isAnswered { self.reportConnectFailure(state, peerId) }
          self.resetOffer(state)
        } else if let answer = state.inbound, answer.session === session {
          if answer.didSendAnswer { self.reportConnectFailure(state, peerId) }
          self.clearAnswer(state)
        }
      } else if state.connected === session {
        state.connected = nil
        self.context.onLost()
      }
      self.prune()
    }
    session.onClose = ended
    session.onError = { _ in ended() }
  }

  private func connected(_ session: PeerSession, _ peerId: String, _ state: PeerState) {
    guard !isLeaving else {
      session.destroy()
      return
    }
    if let current = state.connected, current !== session {
      if !current.isDead, !current.channelIsClosed {
        session.destroy()
        return
      }
      current.destroy()
    }
    state.connected = session
    state.unhealthySince = nil
    clearAnswer(state, keeping: session)
    resetOffer(state, keeping: session)
    context.onConnected(session, peerId)
  }

  private func resetOffer(_ state: PeerState, keeping session: PeerSession? = nil) {
    state.lastPing = [:]
    state.clearSlots()
    let offer = state.offer
    if case .allocating(let session) = state.outbound { session.destroy() }
    state.outbound = .idle
    state.didReportFailure = false
    offer?.expiry?.cancel()
    if let offer, offer.session !== session { offer.session.destroy() }
  }

  private func clearAnswer(_ state: PeerState, keeping session: PeerSession? = nil) {
    state.lastPing = [:]
    let answer = state.inbound
    state.inbound = nil
    answer?.expiry?.cancel()
    if let answer, answer.session !== session { answer.session.destroy() }
  }

  private func state(of peerId: String) -> PeerState {
    if let state = peers[peerId] { return state }
    if peers.count >= Self.maxPeers,
      let key = peers.first(where: { $0.value.isIdle })?.key
        ?? peers.first(where: { $0.value.connected == nil })?.key,
      let evicted = peers.removeValue(forKey: key)
    {
      clearAnswer(evicted)
      resetOffer(evicted)
    }
    let state = PeerState()
    peers[peerId] = state
    return state
  }

  private func prune() {
    peers = peers.filter { !$0.value.isIdle }
  }

  /// Someone with the link could announce many devices. Unlimited connections would cost too much.
  private func isAtCapacity(except peerId: String) -> Bool {
    var count = 0
    for (id, state) in peers where id != peerId && state.connected == nil {
      if case .allocating = state.outbound { count += 1 }
      if state.offer != nil { count += 1 }
      if state.inbound != nil { count += 1 }
    }
    return count >= Self.maxPending
  }

  private func reportConnectFailure(_ state: PeerState, _ peerId: String) {
    guard !isLeaving, state.connected == nil, !state.didReportFailure else { return }
    state.didReportFailure = true
    context.onError(.connectFailed(peerId: peerId))
  }

  private func reportDecryptError(_ peerId: String) {
    if let last = decryptErrors[peerId], Clock.now - last < Self.decryptErrorPause { return }
    if decryptErrors.count >= 512 { decryptErrors = [:] }
    decryptErrors[peerId] = Clock.now
    context.onError(.decryptFailed(peerId: peerId))
  }
}
