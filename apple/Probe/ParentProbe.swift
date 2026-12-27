import AVFoundation
import Metal
import Network
import ObyphCore
import ObyphMedia
import SwiftUI

/// A parent device without comfort: real connection, sound, picture, alarm and dead man's switch.
@MainActor @Observable
final class ParentProbe {
  enum State: Equatable {
    case stopped, connecting, watching, lost
  }

  private(set) var state = State.stopped
  private(set) var level = 0.0
  private(set) var isAlarming = false
  private(set) var sound = "–"
  private(set) var picture = PictureFeed.Report()
  private(set) var video = ReceivedVideo()
  private(set) var problem: String?
  private(set) var hasPairing = false
  /// Goes on without other apps stopping it. Off for comparing.
  var mixesWithOthers = true
  var filterOn = false {
    didSet { applyFilter() }
  }

  @ObservationIgnored let layer = AVSampleBufferDisplayLayer()
  @ObservationIgnored private(set) var floating: PictureInPicture?
  @ObservationIgnored private let log: EventLog
  @ObservationIgnored private let deadMan: DeadMan
  @ObservationIgnored private let alerts = Alerts()
  @ObservationIgnored private let engine = MediaEngine()
  @ObservationIgnored private let keychain = Keychain(service: "obyph.probe")
  @ObservationIgnored private let feed: PictureFeed
  @ObservationIgnored private let gpu = GraphicsCheck()
  @ObservationIgnored private var output: SoundOutput?
  @ObservationIgnored private var link: PartnerLink?
  @ObservationIgnored private var watchdog = Watchdog(timeout: Config.lossSeconds.default)
  @ObservationIgnored private var tasks: [Task<Void, Never>] = []
  @ObservationIgnored private var monitor: NWPathMonitor?
  @ObservationIgnored private var activity: (any NSObjectProtocol)?

  private static let waiting = Card(
    shape: .ring, color: CGColor(red: 0.96, green: 0.75, blue: 0.3, alpha: 1),
    title: "Verbinde …", detail: "Noch kein Bild")
  private static let lost = Card(
    shape: .triangle, color: CGColor(red: 1, green: 0.45, blue: 0.4, alpha: 1),
    title: "Kein Signal", detail: "Das Bild ist nicht aktuell")

  init(log: EventLog) {
    self.log = log
    deadMan = DeadMan(log: log)
    layer.videoGravity = .resizeAspect
    feed = PictureFeed(layer: layer, card: Self.waiting)
    floating = PictureInPicture(layer: layer)
    floating?.onChange = { [weak self] error in
      self?.log.add("floating window \(self?.floating?.isActive == true ? "on" : "off") \(error ?? "")")
    }
    alerts.onAcknowledge = { [weak self] in
      self?.log.add("alarm switched off in the notification")
      self?.acknowledge()
    }
    hasPairing = storedPairing != nil
  }

  // MARK: Pairing

  private var storedPairing: Pairing? {
    do {
      return try keychain.read("pairing").flatMap { JSON(parsing: [UInt8]($0)) }
        .flatMap(Pairing.init(json:))
    } catch {
      log.add("keychain: cannot read, \(error)")
      return nil
    }
  }

  private func store(_ pairing: Pairing) {
    do {
      try keychain.write(Data(pairing.json.text.utf8), "pairing")
      hasPairing = true
    } catch { log.add("keychain: cannot write, \(error)") }
  }

  func pair(with link: String) {
    guard let pairing = Pairing(link: link) else {
      problem = "Das ist kein obyph-Link."
      return
    }
    problem = nil
    store(pairing.merged(into: storedPairing))
  }

  private func identity() -> Identity {
    if let data = try? keychain.read("identity"), let known = Identity(rawRepresentation: data) {
      return known
    }
    let identity = Identity()
    do { try keychain.write(identity.rawRepresentation, "identity") } catch {
      log.add("keychain: cannot write, \(error)")
    }
    return identity
  }

  // MARK: Monitoring

  func start() async {
    guard state == .stopped, let pairing = storedPairing else { return }
    state = .connecting
    await deadMan.prepare()
    await start(with: pairing)
  }

  /// For CI, where nobody can answer questions about permissions.
  func startUnattended() async {
    if state == .stopped { await start(with: Pairing()) }
  }

  private func start(with pairing: Pairing) async {
    state = .connecting
    log.add("start, mixes with others: \(mixesWithOthers)")
    let output = SoundOutput(device: engine.audio, mixesWithOthers: mixesWithOthers)
    output.onStatus { [weak self] in
      self?.sound = $0
      self?.log.add("sound output: \($0)")
    }
    output.onEvent = { [weak self] in self?.log.add("sound: \($0)") }
    output.start()
    self.output = output
    activity = ProcessInfo.processInfo.beginActivity(
      options: [.userInitiated, .idleSystemSleepDisabled], reason: "Watching the baby")

    let relays = Relays.urls(appId: Config.appId).compactMap(URL.init(string:))
    let link = PartnerLink(
      role: .parent, pairing: pairing, identity: identity(),
      transport: engine.transport(relays: relays))
    self.link = link
    let events = link.events
    tasks = [
      Task { [weak self] in
        for await event in events { self?.handle(event) }
      },
      Task { [weak self] in
        while !Task.isCancelled {
          await self?.check()
          try? await Task.sleep(for: .seconds(1))
        }
      },
      Task { [weak self] in
        while !Task.isCancelled {
          try? await Task.sleep(for: .seconds(30))
          if !Task.isCancelled { await self?.report() }
        }
      },
    ]
    await link.start()
    watchNetwork(link)
    applyFilter()
  }

  func stop() {
    log.add("stop")
    tasks.forEach { $0.cancel() }
    tasks = []
    deadMan.cancel()
    acknowledge()
    monitor?.cancel()
    monitor = nil
    let link = link
    self.link = nil
    Task { await link?.stop() }
    feed.show(nil)
    output?.stop()
    output = nil
    if let activity { ProcessInfo.processInfo.endActivity(activity) }
    activity = nil
    state = .stopped
    lastCheck = nil
    watchdog = Watchdog(timeout: Config.lossSeconds.default)
  }

  func acknowledge() {
    isAlarming = false
    output?.play(nil)
    alerts.remove()
  }

  /// The hardest end there is. The dead man's switch has to notice.
  func crash() {
    log.add("ending the app on purpose, the dead man has to follow")
    exit(1)
  }

  private func watchNetwork(_ link: PartnerLink) {
    let monitor = NWPathMonitor()
    monitor.pathUpdateHandler = { [weak self] path in
      let text = "\(path.status), \(path.availableInterfaces.map(\.name).joined(separator: " "))"
      Task { @MainActor in self?.log.add("network: \(text)") }
      Task { await link.networkChanged() }
    }
    monitor.start(queue: .main)
    self.monitor = monitor
  }

  private func handle(_ event: LinkEvent) {
    switch event {
    case .connected:
      log.add("connected")
      let link = link
      Task { await link?.send(.setQuality(.medium)) }
    case .disconnected:
      log.add("disconnected")
      // The connection is certainly gone, so there is nothing to wait for.
      if watchdog.trip() { raiseAlarm("connection closed") }
    case .message(.heartbeat(let level, let mic, _)):
      self.level = level
      // A connection without sound protects nobody.
      guard mic else { return }
      if state != .watching {
        log.add("heartbeat")
        state = .watching
      }
      watchdog.beat(at: Self.time)
    case .message: break
    case .stream(let stream):
      log.add("stream with \(stream.tracks.map(\.kind.rawValue).joined(separator: ", "))")
      feed.show(stream.tracks.first { $0.kind == .video } as? NativeTrack)
    case .pinned(let pairing):
      log.add("paired")
      store(pairing)
    case .error(let code): log.add("link: \(code)")
    }
  }

  /// Runs on while the device sleeps, unlike the clock behind `Task.sleep`.
  private static var time: Double {
    Double(clock_gettime_nsec_np(CLOCK_MONOTONIC_RAW)) / 1e9
  }

  @ObservationIgnored private var lastCheck: Double?

  private func check() async {
    let time = Self.time
    if let lastCheck, time - lastCheck > 3 {
      log.add("no checks for \(Int(time - lastCheck)) s, the app was suspended")
    }
    lastCheck = time
    output?.ensureRunning()
    if watchdog.hasExpired(at: time) { raiseAlarm("no heartbeat") }
    // Pushed back only while there is sound. Without it, the system may suspend the app any moment.
    if output?.status == .running { await deadMan.push(now: time) }
    picture = await feed.currentReport()
  }

  private func raiseAlarm(_ reason: String) {
    log.add("ALARM: \(reason)")
    state = .lost
    feed.setCard(Self.lost)
    isAlarming = true
    output?.play(.loss)
    alerts.show("Kein Signal", "Die Verbindung zum Babygerät ist unterbrochen.")
  }

  /// Regular numbers for the log.
  private func report() async {
    let before = video.framesDecoded
    if let connection = await link?.connection, let new = await ReceivedVideo(of: connection) {
      video = new
    }
    #if os(iOS)
      let app = ["active", "inactive", "background"][UIApplication.shared.applicationState.rawValue]
    #else
      let app = NSApp.isActive ? "active" : "inactive"
    #endif
    let graphics = await gpu.run()
    let cost = picture.cost.formatted(.number.precision(.fractionLength(1)))
    let parts: [String] = [
      app, "\(state)", "sound \(sound)", "level \(Int(level))",
      "decoded \(max(0, video.framesDecoded - before)) in 30 s by \(video.decoder) \(video.codec)",
      "shown \(picture.shown)", picture.size, "\(cost) ms",
      floating?.isActive == true ? "window on" : "window off", "Metal \(graphics)",
      ProcessInfo.processInfo.thermalState.name,
    ]
    log.add(parts.joined(separator: ", "))
  }

  private func applyFilter() {
    var filter = NightFilter()
    filter.gain = 4
    feed.setFilter(filterOn ? filter : nil)
  }
}

extension SoundOutput {
  fileprivate func onStatus(_ handler: @escaping (String) -> Void) {
    onChange = {
      switch $0 {
      case .stopped: handler("aus")
      case .running: handler("läuft")
      case .blocked(let reason): handler("blockiert: \(reason)")
      }
    }
  }
}

extension ProcessInfo.ThermalState {
  fileprivate var name: String {
    switch self {
    case .nominal: "cool"
    case .fair: "warm"
    case .serious: "hot"
    case .critical: "too hot"
    @unknown default: "unknown heat"
    }
  }
}

/// Finds out whether the graphics chip may be used right now.
private final class GraphicsCheck: @unchecked Sendable {
  private let queue = MTLCreateSystemDefaultDevice()?.makeCommandQueue()

  func run() async -> String {
    guard let queue, let buffer = queue.device.makeBuffer(length: 1024),
      let commands = queue.makeCommandBuffer(), let encoder = commands.makeBlitCommandEncoder()
    else { return "missing" }
    encoder.fill(buffer: buffer, range: 0..<1024, value: 1)
    encoder.endEncoding()
    return await withCheckedContinuation { done in
      commands.addCompletedHandler { finished in
        let error = finished.error.map { "refused (\(($0 as NSError).code))" }
        done.resume(returning: error ?? "works")
      }
      commands.commit()
    }
  }
}
