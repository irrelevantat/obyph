import Foundation
import ObyphCore

/// Camera, microphone and screen of the simulated device.
public protocol DeviceMedia: Sendable {
  var streamId: String { get }
  func tracks() async throws -> [any LocalTrack]
  /// Another picture for the running stream, like after changing the camera.
  func otherVideo() async throws -> any LocalTrack
  /// Shows a stream of the partner and reports what arrives with `media` events.
  func show(_ stream: RemoteStream) async
}

/// Runs one obyph device that does what the test says.
@SignalingActor
public final class Device {
  private let transport: @Sendable ([URL]) -> Transport
  private let media: any DeviceMedia
  private var link: PartnerLink?
  private var tracks: [any LocalTrack] = []

  public nonisolated init(
    transport: @escaping @Sendable ([URL]) -> Transport, media: any DeviceMedia
  ) {
    self.transport = transport
    self.media = media
  }

  public func run(_ command: JSON) async throws {
    switch command["do"]?.stringValue {
    case "start": try await start(command)
    case "send":
      if let message = command["message"].flatMap(Message.init(json:)) { link?.send(message) }
    case "replaceVideo":
      let new = try await media.otherVideo()
      if let index = tracks.firstIndex(where: { $0.kind == .video }) {
        link?.replace(tracks[index], with: new)
        tracks[index] = new
      }
    case "stop":
      link?.stop()
      link = nil
      // The goodbye needs a moment.
      try await Task.sleep(for: .milliseconds(200))
      // Not `exit`, which would wait for the thread that is reading.
      _exit(0)
    default: Console.send(["event": "unknown command"])
    }
  }

  private func start(_ command: JSON) async throws {
    guard let role = command["role"]?.stringValue.flatMap(Role.init),
      var pairing = command["link"]?.stringValue.flatMap(Pairing.init(link:))
    else { return Console.send(["event": "bad command"]) }
    pairing.pin = command["pin"]?.stringValue
    // Only tests hand out identities like this. The app keeps its own in the keychain.
    let identity =
      command["identity"]?.stringValue.flatMap { Data(base64Encoded: $0) }
      .flatMap(Identity.init(rawRepresentation:)) ?? Identity()
    let urls =
      command["relays"]?.arrayValue?.compactMap(\.stringValue) ?? Relays.urls(appId: Config.appId)
    let link = PartnerLink(
      role: role, pairing: pairing, identity: identity,
      transport: transport(urls.compactMap(URL.init(string:))))
    self.link = link
    if role == .baby {
      tracks = try await media.tracks()
      link.setStream(id: media.streamId, tracks: tracks)
    }
    Console.send([
      "event": "started", "identity": .string(identity.rawRepresentation.base64EncodedString()),
      "userId": .string(identity.userId),
    ])
    let events = link.events
    let media = media
    Task {
      for await event in events {
        switch event {
        case .connected: Console.send(["event": "connected"])
        case .disconnected: Console.send(["event": "disconnected"])
        case .message(let message):
          Console.send(["event": "message", "message": message.json])
        case .stream(let stream):
          Console.send([
            "event": "stream", "id": .string(stream.id),
            "kinds": .array(stream.tracks.map { .string($0.kind.rawValue) }),
          ])
          await media.show(stream)
        case .pinned(let pairing):
          Console.send(["event": "pinned", "pin": pairing.pin.map(JSON.string) ?? .null])
        case .error(let code): Console.send(["event": "error", "code": .string(code)])
        }
      }
    }
    link.start()
  }
}
