import Foundation
import InteropKit
import ObyphCore
import Synchronization

/// Forwards calls to the browser of the test and receives its answers.
///
///     out: {"target": id, "call": name, "args": {...}, "seq": n?}
///     in:  {"seq": n, "result": ...} or {"seq": n, "error": text}
///     in:  {"target": id, "event": name, ...}
final class Bridge: Sendable {
  private struct State {
    var next = 0
    var answers: [Int: CheckedContinuation<JSON, any Error>] = [:]
    var listeners: [String: @Sendable (JSON) -> Void] = [:]
  }

  struct Failure: Error { let text: String }

  private let state = Mutex(State())

  func newTarget(_ kind: String, _ listener: @escaping @Sendable (JSON) -> Void) -> String {
    state.withLock {
      $0.next += 1
      let id = "\(kind)\($0.next)"
      $0.listeners[id] = listener
      return id
    }
  }

  func forget(_ target: String) {
    state.withLock { _ = $0.listeners.removeValue(forKey: target) }
  }

  func post(_ target: String, _ call: String, _ args: JSON = [:]) {
    Console.send(["target": .string(target), "call": .string(call), "args": args])
  }

  func call(_ target: String, _ call: String, _ args: JSON = [:]) async throws -> JSON {
    try await withCheckedThrowingContinuation { continuation in
      let seq = state.withLock {
        $0.next += 1
        $0.answers[$0.next] = continuation
        return $0.next
      }
      Console.send([
        "target": .string(target), "call": .string(call), "args": args, "seq": .number(Double(seq)),
      ])
    }
  }

  /// False if this is no line for the bridge.
  func receive(_ line: JSON) -> Bool {
    if let seq = line["seq"]?.numberValue {
      let answer = state.withLock { $0.answers.removeValue(forKey: Int(seq)) }
      if let error = line["error"]?.stringValue {
        answer?.resume(throwing: Failure(text: error))
      } else {
        answer?.resume(returning: line["result"] ?? .null)
      }
      return true
    }
    guard let target = line["target"]?.stringValue else { return false }
    state.withLock { $0.listeners[target] }?(line)
    return true
  }
}

final class BridgeSocket: RelaySocket {
  let events: AsyncStream<RelaySocketEvent>
  private let bridge: Bridge
  private let id: String

  init(_ bridge: Bridge, _ url: URL) {
    self.bridge = bridge
    let (events, continuation) = AsyncStream<RelaySocketEvent>.makeStream()
    self.events = events
    id = bridge.newTarget("ws") { line in
      switch line["event"]?.stringValue {
      case "open": continuation.yield(.open)
      case "text": continuation.yield(.text(line["text"]?.stringValue ?? ""))
      default:
        continuation.yield(.closed)
        continuation.finish()
      }
    }
    bridge.post(id, "open", ["url": .string(url.absoluteString)])
  }

  func send(_ text: String) { bridge.post(id, "send", ["text": .string(text)]) }
  func close() {
    bridge.post(id, "close")
    bridge.forget(id)
  }
}

/// A track that lives in the browser.
final class BridgeTrack: LocalTrack, RemoteTrack {
  let id: String
  let kind: MediaKind

  init(id: String, kind: MediaKind) {
    self.id = id
    self.kind = kind
  }
}

final class BridgeConnection: PeerConnection {
  let events: AsyncStream<PeerConnectionEvent>
  private let continuation: AsyncStream<PeerConnectionEvent>.Continuation
  private let bridge: Bridge
  private let id: String
  private let isOpen: SharedFlag

  final class SharedFlag: Sendable {
    let value = Mutex(false)
  }

  init(_ bridge: Bridge) {
    self.bridge = bridge
    (events, continuation) = AsyncStream.makeStream()
    let isOpen = SharedFlag()
    self.isOpen = isOpen
    id = bridge.newTarget("pc") { [continuation] line in
      guard let event = Self.event(line) else { return }
      switch event {
      case .channelOpen: isOpen.value.withLock { $0 = true }
      case .channelClosed: isOpen.value.withLock { $0 = false }
      default: break
      }
      continuation.yield(event)
    }
    bridge.post(id, "create")
  }

  private static func event(_ line: JSON) -> PeerConnectionEvent? {
    let value = line["value"]?.stringValue ?? ""
    switch line["event"]?.stringValue {
    case "negotiationNeeded": return .negotiationNeeded
    case "candidate":
      return line["candidate"].map {
        .iceCandidate(
          IceCandidate(
            candidate: $0["candidate"]?.stringValue ?? "", sdpMid: $0["sdpMid"]?.stringValue,
            sdpMLineIndex: $0["sdpMLineIndex"]?.numberValue.map { Int($0) }))
      }
    case "connectionState": return ConnectionState(rawValue: value).map { .connectionState($0) }
    case "iceConnectionState":
      return IceConnectionState(rawValue: value).map { .iceConnectionState($0) }
    case "channelOpen": return .channelOpen
    case "channelClosed": return .channelClosed
    case "message": return Data(base64Encoded: value).map { .message($0) }
    case "textMessage": return .textMessage
    case "track":
      return .track(
        streamIds: line["streams"]?.arrayValue?.compactMap(\.stringValue) ?? [],
        track: BridgeTrack(id: value, kind: line["kind"] == "video" ? .video : .audio))
    default: return nil
    }
  }

  private func description(_ json: JSON) throws -> SessionDescription {
    guard let kind = json["type"]?.stringValue.flatMap(SessionDescription.Kind.init),
      let sdp = json["sdp"]?.stringValue
    else { throw Bridge.Failure(text: "no description") }
    return SessionDescription(kind: kind, sdp: sdp)
  }

  func openChannel() { bridge.post(id, "openChannel") }

  func setLocalDescription() async throws -> SessionDescription {
    try description(await bridge.call(id, "setLocalDescription"))
  }

  func setRemoteDescription(_ description: SessionDescription) async throws {
    _ = try await bridge.call(
      id, "setRemoteDescription",
      ["type": .string(description.kind.rawValue), "sdp": .string(description.sdp)])
  }

  func rollback() async throws { _ = try await bridge.call(id, "rollback") }

  func add(_ candidate: IceCandidate) async throws {
    _ = try await bridge.call(
      id, "addCandidate",
      [
        "candidate": .string(candidate.candidate),
        "sdpMid": candidate.sdpMid.map(JSON.string) ?? .null,
        "sdpMLineIndex": candidate.sdpMLineIndex.map { .number(Double($0)) } ?? .null,
      ])
  }

  func send(_ data: Data) -> Bool {
    guard isOpen.value.withLock({ $0 }) else { return false }
    bridge.post(id, "send", ["data": .string(data.base64EncodedString())])
    return true
  }

  var bufferedAmount: Int { 0 }

  func add(_ track: any LocalTrack, streamId: String) {
    bridge.post(id, "addTrack", ["track": .string(track.id), "stream": .string(streamId)])
  }

  func remove(_ track: any LocalTrack) { bridge.post(id, "removeTrack", ["track": .string(track.id)]) }

  func replace(_ old: any LocalTrack, with new: any LocalTrack) {
    bridge.post(id, "replaceTrack", ["old": .string(old.id), "new": .string(new.id)])
  }

  func close() {
    bridge.post(id, "close")
    bridge.forget(id)
    continuation.finish()
  }
}
