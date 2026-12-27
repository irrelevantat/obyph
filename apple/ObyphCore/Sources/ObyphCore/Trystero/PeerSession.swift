import Foundation

// Port of `peer.mjs` from @trystero-p2p/core 0.27.0.

enum Signal: Sendable {
  case description(SessionDescription)
  case candidate(IceCandidate)

  /// Type and text as they are encrypted for the relays.
  var typeAndText: (type: String, text: String) {
    switch self {
    case .description(let description): (description.kind.rawValue, description.sdp)
    case .candidate(let candidate): ("candidate", candidate.json.text)
    }
  }

  init?(type: String, text: String) {
    switch type {
    case "offer": self = .description(.init(kind: .offer, sdp: text))
    case "answer": self = .description(.init(kind: .answer, sdp: text))
    case "candidate":
      // Anything longer is no candidate.
      guard text.utf16.count <= 8192, let json = JSON(parsing: text),
        let candidate = IceCandidate(json: json)
      else { return nil }
      self = .candidate(candidate)
    default: return nil
    }
  }
}

/// One WebRTC connection attempt, and later the connection itself.
///
/// All descriptions and candidates go through one queue. The JavaScript version has to track
/// half-finished steps instead, but what goes over the wire is the same.
@SignalingActor
final class PeerSession {
  private static let closeDelay = 5.0
  private static let maxPendingCandidates = 128
  private static let maxFrameBytes = 65_536

  let isInitiator: Bool
  private let connection: any PeerConnection
  private(set) var localDescription: SessionDescription?
  private(set) var remoteDescription: SessionDescription?
  private(set) var connectionState = ConnectionState.new
  private(set) var iceConnectionState = IceConnectionState.new
  private(set) var channelIsOpen = false
  private(set) var channelIsClosed = false
  private(set) var isDead = false

  var onConnect: (() -> Void)?
  var onClose: (() -> Void)?
  var onError: ((any Error) -> Void)?
  var onData: ((Data) -> Void)?
  var onTrack: ((_ streamId: String, _ track: any RemoteTrack) -> Void)?
  private var signalHandlers: [(Signal) -> Void] = []
  private var pendingSignals: [Signal] = []

  private var isStable = true
  private var sentFirstOffer = false
  private var offerWaiters: [CheckedContinuation<String?, Never>] = []
  private var pendingCandidates: [IceCandidate] = []
  private var graceTimer: Task<Void, Never>?
  private var steps: AsyncStream<@SignalingActor () async -> Void>.Continuation?
  private var tasks: [Task<Void, Never>] = []

  init(isInitiator: Bool, connection: any PeerConnection) {
    self.isInitiator = isInitiator
    self.connection = connection
    let (steps, continuation) = AsyncStream<@SignalingActor () async -> Void>.makeStream()
    self.steps = continuation
    let events = connection.events
    // The loops end with the streams, which `die` finishes.
    tasks.append(
      Task { @SignalingActor in
        for await step in steps { await step() }
      })
    tasks.append(
      Task { @SignalingActor [weak self] in
        for await event in events { self?.handle(event) }
      })
    if isInitiator {
      connection.openChannel()
      enqueue { await $0.makeOffer() }
    }
  }

  // MARK: Signals

  /// The first offer, as text. Nil if the connection died before.
  func firstOffer() async -> String? {
    if isDead { return nil }
    if sentFirstOffer { return localDescription?.sdp }
    return await withCheckedContinuation { offerWaiters.append($0) }
  }

  /// Handlers add up: the relays and the data channel both carry signals during the change-over.
  func addSignalHandler(_ handler: @escaping (Signal) -> Void) {
    guard !isDead else { return }
    signalHandlers.append(handler)
    if signalHandlers.count == 1 {
      let queued = pendingSignals
      pendingSignals = []
      queued.forEach(emit)
    }
  }

  func receive(_ signal: Signal) {
    guard !isDead else { return }
    switch signal {
    case .candidate(let candidate):
      enqueue { await $0.apply(candidate) }
    case .description(let description):
      // A late copy of the first handshake must not disturb an open connection.
      if channelIsOpen, !description.sdp.contains("a=rtpmap") { return }
      enqueue { await $0.apply(description) }
    }
  }

  private func emit(_ signal: Signal) {
    guard !isDead else { return }
    if signalHandlers.isEmpty { pendingSignals.append(signal) } else { signalHandlers.forEach { $0(signal) } }
  }

  private func enqueue(_ step: @escaping @SignalingActor (PeerSession) async -> Void) {
    steps?.yield { [weak self] in
      guard let self, !self.isDead else { return }
      await step(self)
    }
  }

  private func makeOffer() async {
    guard isStable else { return }
    do {
      let offer = try await connection.setLocalDescription()
      guard !isDead else { return }
      localDescription = offer
      isStable = false
      if sentFirstOffer || !isInitiator {
        emit(.description(offer))
      } else {
        sentFirstOffer = true
        resolveOffer(offer.sdp)
      }
    } catch { fail(error) }
  }

  private func apply(_ description: SessionDescription) async {
    do {
      switch description.kind {
      case .offer:
        if !isStable {
          // Both sides made an offer. The one who opened the connection wins.
          if isInitiator { return }
          try await connection.rollback()
          isStable = true
        }
        try await connection.setRemoteDescription(description)
        remoteDescription = description
        await flushCandidates()
        guard !isDead else { return }
        let answer = try await connection.setLocalDescription()
        guard !isDead else { return }
        localDescription = answer
        emit(.description(answer))
      case .answer:
        try await connection.setRemoteDescription(description)
        remoteDescription = description
        isStable = true
        await flushCandidates()
      case .rollback: return
      }
    } catch { fail(error) }
  }

  private func apply(_ candidate: IceCandidate) async {
    guard isApplicable(candidate) else {
      if pendingCandidates.count >= Self.maxPendingCandidates { pendingCandidates.removeFirst() }
      pendingCandidates.append(candidate)
      return
    }
    // One useless candidate is no reason to give up. The others may work.
    try? await connection.add(candidate)
  }

  private func flushCandidates() async {
    let candidates = pendingCandidates
    pendingCandidates = []
    let ufrag = remoteUfrag
    for candidate in candidates where !isDead {
      // Left over from an older description.
      if let ufrag, let own = candidate.usernameFragment, own != ufrag { continue }
      await apply(candidate)
    }
  }

  private func isApplicable(_ candidate: IceCandidate) -> Bool {
    guard let remoteDescription else { return false }
    let sections = remoteDescription.sdp.split(whereSeparator: \.isNewline)
      .count { $0.hasPrefix("m=") }
    if let index = candidate.sdpMLineIndex, sections > 0, index >= sections { return false }
    if let ufrag = remoteUfrag, let own = candidate.usernameFragment { return own == ufrag }
    return true
  }

  private var remoteUfrag: String? {
    remoteDescription?.sdp.firstMatch(of: /a=ice-ufrag:(\S+)/).map { String($0.1) }
  }

  private func resolveOffer(_ sdp: String?) {
    let waiters = offerWaiters
    offerWaiters = []
    waiters.forEach { $0.resume(returning: sdp) }
  }

  // MARK: Life cycle

  private func handle(_ event: PeerConnectionEvent) {
    guard !isDead else { return }
    switch event {
    case .negotiationNeeded:
      // The first offer is made without waiting for this.
      if remoteDescription != nil { enqueue { await $0.makeOffer() } }
    case .iceCandidate(let candidate): emit(.candidate(candidate))
    case .connectionState(let state):
      connectionState = state
      checkState()
    case .iceConnectionState(let state):
      iceConnectionState = state
      checkState()
    case .channelOpen:
      guard !channelIsOpen else { return }
      channelIsOpen = true
      onConnect?()
    case .channelClosed:
      channelIsOpen = false
      channelIsClosed = true
      die()
    case .message(let data):
      if data.count > Self.maxFrameBytes { die() } else { onData?(data) }
    case .textMessage: die()
    case .track(let streamIds, let track):
      if let streamId = streamIds.first { onTrack?(streamId, track) }
    }
  }

  private var isDisconnected: Bool {
    connectionState == .disconnected || iceConnectionState == .disconnected
  }

  private func checkState() {
    if [.failed, .closed].contains(connectionState) || [.failed, .closed].contains(iceConnectionState)
    {
      die()
    } else if [.connected, .connecting].contains(connectionState)
      || [.connected, .completed, .checking].contains(iceConnectionState)
    {
      graceTimer?.cancel()
      graceTimer = nil
    } else if isDisconnected, graceTimer == nil {
      graceTimer = after(Self.closeDelay) { [weak self] in
        guard let self else { return }
        self.graceTimer = nil
        if self.isDisconnected { self.die() }
      }
    }
  }

  private func fail(_ error: any Error) {
    if !isDead { onError?(error) }
  }

  /// Ends everything and tells the owner once.
  private func die() {
    guard !isDead else { return }
    isDead = true
    channelIsOpen = false
    graceTimer?.cancel()
    connection.close()
    steps?.finish()
    steps = nil
    resolveOffer(nil)
    pendingSignals = []
    pendingCandidates = []
    let notify = onClose
    (onConnect, onClose, onError, onData, onTrack) = (nil, nil, nil, nil, nil)
    signalHandlers = []
    notify?()
  }

  func destroy() { die() }

  // MARK: Data and media

  func send(_ data: Data) -> Bool { !isDead && connection.send(data) }
  var bufferedAmount: Int { connection.bufferedAmount }

  func add(_ track: any LocalTrack, streamId: String) { connection.add(track, streamId: streamId) }
  func remove(_ track: any LocalTrack) { connection.remove(track) }
  func replace(_ old: any LocalTrack, with new: any LocalTrack) { connection.replace(old, with: new) }

  /// For statistics and encoder parameters in the media layer.
  var underlying: any PeerConnection { connection }
}
