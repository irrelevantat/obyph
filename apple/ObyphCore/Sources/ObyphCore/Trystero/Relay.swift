import Foundation

// Port of `relay-manager.mjs` from @trystero-p2p/core and `index.mjs` from @trystero-p2p/nostr
// 0.27.0. One room has its own sockets here, so joining again also replaces sockets that died
// without a word.

public enum RelaySocketEvent: Sendable {
  case open
  case text(String)
  case closed
}

/// One WebSocket. Never reconnects by itself.
public protocol RelaySocket: AnyObject, Sendable {
  /// Can be read once. Ends after `closed`.
  var events: AsyncStream<RelaySocketEvent> { get }
  func send(_ text: String)
  func close()
}

public enum Relays {
  static let redundancy = 5

  static let defaults = [
    "wss://bucket.coracle.social",
    "wss://fanfares.nostr1.com",
    "wss://no.str.cr",
    "wss://nostr-01.yakihonne.com",
    "wss://nostr-pub.wellorder.net",
    "wss://nostr.azzamo.net",
    "wss://nostr.chaima.info",
    "wss://nostr.data.haus",
    "wss://nostr.hifish.org",
    "wss://nostr.liberty.fans",
    "wss://nostr.overmind.lol",
    "wss://nostr.sathoarder.com",
    "wss://nostrelay.circum.space",
    "wss://relay.angor.io",
    "wss://relay.ditto.pub",
    "wss://relay.dwadziesciajeden.pl",
    "wss://relay.fundstr.me",
    "wss://relay.guggero.org",
    "wss://relay.masize.com",
    "wss://relay.minibolt.info",
    "wss://relay.mostro.network",
    "wss://relay.nostr.com",
    "wss://relay.nostr.net",
    "wss://relay.nostrhub.fr",
    "wss://relay.notoshi.win",
    "wss://relay.primal.net",
    "wss://relay.snort.social",
    "wss://relay.wavlake.com",
    "wss://soloco.nl",
    "wss://yabu.me",
  ]

  /// The relays of an app. Both devices have to come to the same result.
  public static func urls(appId: String) -> [String] {
    Array(Trystero.shuffle(defaults, seed: Trystero.hash32(appId)).prefix(redundancy))
  }
}

/// A subscription to the two topics of a room on one relay, with regular announcements.
@SignalingActor
final class RelayClient {
  private static let retryDelay = 3.333
  private static let maxRetryDelay = 60.0
  private static let subscriptionRetryDelay = 5.333
  private static let steadyInterval = 60.0
  private static let maxBackoff = 900.0
  /// Fast at first, because both devices often start at the same time.
  private static let warmup = [0.233, 0.533, 1.333, 5.333]
  private static let clockSkew = 60

  private enum Phase {
    case connecting(any RelaySocket)
    case open(any RelaySocket)
    case waiting(Task<Void, Never>)
    case closed
  }

  private enum Health {
    case healthy
    case cooldown(delay: Double, until: Double)
    case probation(lastDelay: Double)
  }

  private let url: URL
  private let rootTopic: String
  private let selfTopic: String
  private let peerId: String
  private let signer: NostrSigner
  private let makeSocket: @Sendable (URL) -> any RelaySocket
  private let onMessage: (_ topic: String, _ content: String) -> Void
  /// The very first attempt failed. Later attempts go on.
  private let onFirstFailure: () -> Void

  private var phase: Phase?
  private var health = Health.healthy
  private var didOpen = false
  private var retryDelay = RelayClient.retryDelay
  private let subscription = Trystero.randomId(64)
  private var subscriptionRetry: Task<Void, Never>?
  private var subscriptionRetryDelay = RelayClient.subscriptionRetryDelay
  private var requestedAt: Double?
  private var announceTimer: Task<Void, Never>?
  private var announcements = 0

  init(
    url: URL, rootTopic: String, selfTopic: String, peerId: String, signer: NostrSigner,
    makeSocket: @escaping @Sendable (URL) -> any RelaySocket,
    onMessage: @escaping (String, String) -> Void, onFirstFailure: @escaping () -> Void
  ) {
    self.url = url
    self.rootTopic = rootTopic
    self.selfTopic = selfTopic
    self.peerId = peerId
    self.signer = signer
    self.makeSocket = makeSocket
    self.onMessage = onMessage
    self.onFirstFailure = onFirstFailure
  }

  func start() { connect() }

  func stop() {
    announceTimer?.cancel()
    subscriptionRetry?.cancel()
    let last = phase
    phase = .closed
    switch last {
    case .open(let socket):
      socket.send(JSON.array(["CLOSE", .string(subscription)]).text)
      socket.close()
    case .connecting(let socket): socket.close()
    case .waiting(let timer): timer.cancel()
    case .closed, nil: break
    }
  }

  /// Starts the quick announcements again, for example after the partner was lost.
  func announceAgain() {
    guard didOpen, !isClosed else { return }
    announcements = 0
    announce()
  }

  /// The network changed, so waiting for the next attempt makes no sense.
  func retryNow() {
    guard case .waiting(let timer) = phase else { return }
    timer.cancel()
    retryDelay = Self.retryDelay
    connect()
  }

  /// Lost if the relay is not reachable. The other relays and repeated announcements cover that.
  func publish(topic: String, content: String) {
    guard !isCoolingDown, case .open(let socket) = phase,
      let message = try? NostrEvent.message(topic: topic, content: content, signer: signer)
    else { return }
    socket.send(message)
  }

  private var isClosed: Bool {
    if case .closed = phase { true } else { false }
  }

  // MARK: Socket

  private func connect() {
    let socket = makeSocket(url)
    phase = .connecting(socket)
    let events = socket.events
    Task { @SignalingActor [weak self] in
      for await event in events {
        guard let self, self.isCurrent(socket) else { return }
        switch event {
        case .open: self.opened(socket)
        case .text(let text): self.receive(text)
        case .closed:
          self.lost()
          return
        }
      }
      if let self, self.isCurrent(socket) { self.lost() }
    }
  }

  private func isCurrent(_ socket: any RelaySocket) -> Bool {
    switch phase {
    case .connecting(let current), .open(let current): current === socket
    default: false
    }
  }

  private func opened(_ socket: any RelaySocket) {
    phase = .open(socket)
    retryDelay = Self.retryDelay
    let isFirst = !didOpen
    didOpen = true
    if isFirst {
      subscribe()
      announce()
    } else {
      resubscribe()
    }
  }

  private func lost() {
    if !didOpen, retryDelay == Self.retryDelay { onFirstFailure() }
    let delay = Double.random(in: 0...retryDelay)
    retryDelay = min(retryDelay * 2, Self.maxRetryDelay)
    phase = .waiting(after(delay) { [weak self] in self?.connect() })
  }

  // MARK: Subscription

  private func subscribe() {
    guard case .open(let socket) = phase else { return }
    subscriptionRetry?.cancel()
    subscriptionRetry = nil
    requestedAt = Clock.now
    let topics = [selfTopic, rootTopic]
    let kinds = Set(topics.map(NostrEvent.kind)).sorted().map { JSON.number(Double($0)) }
    let since = Int(Date().timeIntervalSince1970) - Self.clockSkew
    let filter: JSON = [
      "kinds": .array(kinds), "since": .number(Double(since)),
      "#x": .array(topics.map(JSON.string)),
    ]
    socket.send(JSON.array(["REQ", .string(subscription), filter]).text)
  }

  private func resubscribe() {
    if cooldown > 0 {
      retrySubscription(rateLimited: true)
    } else {
      subscribe()
      publishAnnouncement()
    }
  }

  private func retrySubscription(rateLimited: Bool) {
    guard !isClosed, subscriptionRetry == nil || rateLimited else { return }
    let delay = max(rateLimited ? cooldown : subscriptionRetryDelay, Self.subscriptionRetryDelay)
    subscriptionRetryDelay = min(subscriptionRetryDelay * 2, Self.steadyInterval)
    subscriptionRetry?.cancel()
    subscriptionRetry = after(delay) { [weak self] in
      self?.subscriptionRetry = nil
      self?.resubscribe()
    }
  }

  private func receive(_ text: String) {
    guard let message = JSON(parsing: text)?.arrayValue, let type = message.first?.stringValue
    else { return }
    func item(_ index: Int) -> JSON? { index < message.count ? message[index] : nil }
    switch type {
    case "EVENT":
      guard item(1)?.stringValue == subscription, let event = item(2),
        let content = event["content"]?.stringValue,
        let topic = event["tags"]?.arrayValue?.lazy.compactMap(\.arrayValue)
          .first(where: { $0.first == "x" })?.dropFirst().first?.stringValue,
        topic == rootTopic || topic == selfTopic
      else { return }
      onMessage(topic, content)
    case "EOSE":
      guard item(1)?.stringValue == subscription, let requestedAt else { return }
      self.requestedAt = nil
      subscriptionRetry?.cancel()
      subscriptionRetry = nil
      subscriptionRetryDelay = Self.subscriptionRetryDelay
      // A slow relay may have missed the answers to the first announcement.
      if Clock.now - requestedAt >= 1 { publishAnnouncement() }
    case "OK":
      if item(2) == true {
        if case .probation = currentHealth { health = .healthy }
      } else if item(2) == false {
        reject(item(3)?.stringValue ?? "")
      }
    case "CLOSED":
      guard item(1)?.stringValue == subscription else { return }
      let reason = item(2)?.stringValue ?? ""
      if reject(reason) { retrySubscription(rateLimited: reason.hasPrefix("rate-limited:")) }
    default: break
    }
  }

  /// False if this relay will never work.
  @discardableResult
  private func reject(_ reason: String) -> Bool {
    if ["blocked:", "restricted:", "auth-required:", "pow:"].contains(where: reason.hasPrefix) {
      stop()
      return false
    }
    if reason.hasPrefix("rate-limited:") { backOff() }
    return true
  }

  // MARK: Rate limits

  private var currentHealth: Health {
    if case .cooldown(let delay, let until) = health, Clock.now >= until {
      health = .probation(lastDelay: delay)
    }
    return health
  }

  private var cooldown: Double {
    if case .cooldown(_, let until) = currentHealth { max(0, until - Clock.now) } else { 0 }
  }

  private var isCoolingDown: Bool { cooldown > 0 }

  private func backOff() {
    let delay =
      switch currentHealth {
      case .healthy: Self.steadyInterval
      case .cooldown(let last, _), .probation(let last):
        min(max(Self.steadyInterval, last * 2), Self.maxBackoff)
      }
    health = .cooldown(delay: delay, until: Clock.now + delay)
  }

  // MARK: Announcements

  private func announce() {
    announceTimer?.cancel()
    guard !isClosed else { return }
    publishAnnouncement()
    var delay = max(Self.steadyInterval, cooldown)
    if announcements < Self.warmup.count { delay = min(delay, Self.warmup[announcements]) }
    announcements += 1
    announceTimer = after(delay) { [weak self] in self?.announce() }
  }

  private func publishAnnouncement() {
    // The nonce makes every announcement a new event, which relays would drop otherwise.
    let content: JSON = ["peerId": .string(peerId), "nonce": .string(Trystero.randomId(8))]
    publish(topic: rootTopic, content: content.text)
  }
}
