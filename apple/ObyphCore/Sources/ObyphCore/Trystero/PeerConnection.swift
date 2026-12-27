import Foundation

public struct SessionDescription: Sendable, Equatable {
  public enum Kind: String, Sendable {
    case offer, answer, rollback
  }

  public var kind: Kind
  public var sdp: String

  public init(kind: Kind, sdp: String) {
    self.kind = kind
    self.sdp = sdp
  }
}

public struct IceCandidate: Sendable, Equatable {
  public var candidate: String
  public var sdpMid: String?
  public var sdpMLineIndex: Int?
  public var usernameFragment: String?

  public init(
    candidate: String, sdpMid: String?, sdpMLineIndex: Int?, usernameFragment: String? = nil
  ) {
    self.candidate = candidate
    self.sdpMid = sdpMid
    self.sdpMLineIndex = sdpMLineIndex
    // Native WebRTC only names it inside the candidate line.
    self.usernameFragment =
      usernameFragment ?? candidate.firstMatch(of: /\bufrag (\S+)/).map { String($0.1) }
  }

  init?(json: JSON) {
    guard json.isObject else { return nil }
    self.init(
      candidate: json["candidate"]?.stringValue ?? "", sdpMid: json["sdpMid"]?.stringValue,
      sdpMLineIndex: json["sdpMLineIndex"]?.numberValue.flatMap { Int(exactly: $0) },
      usernameFragment: json["usernameFragment"]?.stringValue)
  }

  var json: JSON {
    [
      "candidate": .string(candidate),
      "sdpMid": sdpMid.map(JSON.string) ?? .null,
      "sdpMLineIndex": sdpMLineIndex.map { .number(Double($0)) } ?? .null,
      "usernameFragment": usernameFragment.map(JSON.string) ?? .null,
    ]
  }
}

public enum ConnectionState: String, Sendable {
  case new, connecting, connected, disconnected, failed, closed
}

public enum IceConnectionState: String, Sendable {
  case new, checking, connected, completed, disconnected, failed, closed
}

public enum MediaKind: String, Sendable {
  case audio, video
}

/// A track of this device. The media layer knows what is behind it.
public protocol LocalTrack: AnyObject, Sendable {
  var id: String { get }
  var kind: MediaKind { get }
}

/// A track of the other device.
public protocol RemoteTrack: AnyObject, Sendable {
  var id: String { get }
  var kind: MediaKind { get }
}

public enum PeerConnectionEvent: Sendable {
  case negotiationNeeded
  case iceCandidate(IceCandidate)
  case connectionState(ConnectionState)
  case iceConnectionState(IceConnectionState)
  case channelOpen
  case channelClosed
  case message(Data)
  /// Trystero sends binary messages only.
  case textMessage
  case track(streamIds: [String], track: any RemoteTrack)
}

/// What the signaling needs from WebRTC: one connection with one ordered data channel.
///
/// Implemented with the WebRTC framework by `ObyphMedia`. The Linux test program implements it with
/// a real browser, so the signaling can be tested without a Mac.
public protocol PeerConnection: AnyObject, Sendable {
  /// Can be read once. Ends after `close()`.
  var events: AsyncStream<PeerConnectionEvent> { get }

  /// Creates the data channel. Only the side that makes the first offer calls this. The other side
  /// adopts the channel that arrives.
  func openChannel()
  /// Creates and applies the offer or answer that fits the current state.
  func setLocalDescription() async throws -> SessionDescription
  func setRemoteDescription(_ description: SessionDescription) async throws
  /// Takes back an own offer that was not answered yet.
  func rollback() async throws
  func add(_ candidate: IceCandidate) async throws

  /// False if the channel is not open.
  func send(_ data: Data) -> Bool
  var bufferedAmount: Int { get }

  func add(_ track: any LocalTrack, streamId: String)
  func remove(_ track: any LocalTrack)
  func replace(_ old: any LocalTrack, with new: any LocalTrack)
  func close()
}
