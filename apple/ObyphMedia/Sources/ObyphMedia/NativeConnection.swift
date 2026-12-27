import Foundation
import ObyphCore
import Synchronization
@preconcurrency import WebRTC

/// A connection of the WebRTC framework, whose methods may be called from any thread.
final class NativeConnection: NSObject, PeerConnection, @unchecked Sendable {
  struct Failure: Error, CustomStringConvertible { let description: String }

  let events: AsyncStream<PeerConnectionEvent>
  private let emit: AsyncStream<PeerConnectionEvent>.Continuation
  private var connection: RTCPeerConnection!
  private let channel = Mutex<RTCDataChannel?>(nil)

  init(_ make: (any RTCPeerConnectionDelegate) -> RTCPeerConnection?) {
    (events, emit) = AsyncStream.makeStream()
    super.init()
    connection = make(self)
  }

  func openChannel() {
    guard
      let channel = connection.dataChannel(
        forLabel: "data", configuration: RTCDataChannelConfiguration())
    else { return }
    adopt(channel)
  }

  private func adopt(_ new: RTCDataChannel) {
    let old = channel.withLock { current in
      let old = current
      current = new
      return old
    }
    old?.delegate = nil
    old?.close()
    new.delegate = self
    // It can be open before the delegate is set.
    if new.readyState == .open { emit.yield(.channelOpen) }
  }

  // MARK: Descriptions

  private func perform(_ body: (@escaping @Sendable ((any Error)?) -> Void) -> Void) async throws {
    try await withCheckedThrowingContinuation { (done: CheckedContinuation<Void, any Error>) in
      body { error in
        if let error { done.resume(throwing: error) } else { done.resume() }
      }
    }
  }

  func setLocalDescription() async throws -> SessionDescription {
    try await perform { connection.setLocalDescriptionWithCompletionHandler($0) }
    guard let description = connection.localDescription else {
      throw Failure(description: "no local description")
    }
    let kind: SessionDescription.Kind = description.type == .offer ? .offer : .answer
    return SessionDescription(kind: kind, sdp: description.sdp)
  }

  func setRemoteDescription(_ description: SessionDescription) async throws {
    let native = RTCSessionDescription(
      type: description.kind == .offer ? .offer : .answer, sdp: description.sdp)
    try await perform { connection.setRemoteDescription(native, completionHandler: $0) }
  }

  func rollback() async throws {
    let native = RTCSessionDescription(type: .rollback, sdp: "")
    try await perform { connection.setLocalDescription(native, completionHandler: $0) }
  }

  func add(_ candidate: ObyphCore.IceCandidate) async throws {
    let native = RTCIceCandidate(
      sdp: candidate.candidate, sdpMLineIndex: Int32(candidate.sdpMLineIndex ?? 0),
      sdpMid: candidate.sdpMid)
    try await perform { connection.add(native, completionHandler: $0) }
  }

  // MARK: Data

  func send(_ data: Data) -> Bool {
    channel.withLock { channel in
      guard let channel, channel.readyState == .open else { return false }
      return channel.sendData(RTCDataBuffer(data: data, isBinary: true))
    }
  }

  var bufferedAmount: Int { channel.withLock { Int($0?.bufferedAmount ?? 0) } }

  // MARK: Tracks

  private func sender(of track: any LocalTrack) -> RTCRtpSender? {
    connection.senders.first { $0.track?.trackId == track.id }
  }

  func add(_ track: any LocalTrack, streamId: String) {
    if let track = track as? NativeTrack { connection.add(track.track, streamIds: [streamId]) }
  }

  func remove(_ track: any LocalTrack) {
    if let sender = sender(of: track) { connection.removeTrack(sender) }
  }

  func replace(_ old: any LocalTrack, with new: any LocalTrack) {
    if let new = new as? NativeTrack { sender(of: old)?.track = new.track }
  }

  func close() {
    let channel = channel.withLock { channel in
      defer { channel = nil }
      return channel
    }
    channel?.delegate = nil
    connection.delegate = nil
    connection.close()
    emit.finish()
  }

  fileprivate func statistics() async -> [String: RTCStatistics] {
    await withCheckedContinuation { done in
      connection.statistics { done.resume(returning: $0.statistics) }
    }
  }
}

extension NativeConnection: RTCPeerConnectionDelegate {
  func peerConnection(_: RTCPeerConnection, didChange _: RTCSignalingState) {}
  func peerConnection(_: RTCPeerConnection, didAdd _: RTCMediaStream) {}
  func peerConnection(_: RTCPeerConnection, didRemove _: RTCMediaStream) {}
  func peerConnection(_: RTCPeerConnection, didChange _: RTCIceGatheringState) {}
  func peerConnection(_: RTCPeerConnection, didRemove _: [RTCIceCandidate]) {}

  func peerConnectionShouldNegotiate(_: RTCPeerConnection) { emit.yield(.negotiationNeeded) }

  func peerConnection(_: RTCPeerConnection, didGenerate candidate: RTCIceCandidate) {
    emit.yield(
      .iceCandidate(
        ObyphCore.IceCandidate(
          candidate: candidate.sdp, sdpMid: candidate.sdpMid,
          sdpMLineIndex: Int(candidate.sdpMLineIndex))))
  }

  func peerConnection(_: RTCPeerConnection, didChange state: RTCIceConnectionState) {
    let state: IceConnectionState? =
      switch state {
      case .new: .new
      case .checking: .checking
      case .connected: .connected
      case .completed: .completed
      case .failed: .failed
      case .disconnected: .disconnected
      case .closed: .closed
      default: nil
      }
    if let state { emit.yield(.iceConnectionState(state)) }
  }

  func peerConnection(_: RTCPeerConnection, didChange state: RTCPeerConnectionState) {
    let state: ConnectionState? =
      switch state {
      case .new: .new
      case .connecting: .connecting
      case .connected: .connected
      case .disconnected: .disconnected
      case .failed: .failed
      case .closed: .closed
      default: nil
      }
    if let state { emit.yield(.connectionState(state)) }
  }

  func peerConnection(_: RTCPeerConnection, didOpen channel: RTCDataChannel) { adopt(channel) }

  func peerConnection(
    _: RTCPeerConnection, didAdd receiver: RTCRtpReceiver, streams: [RTCMediaStream]
  ) {
    guard let track = receiver.track else { return }
    emit.yield(.track(streamIds: streams.map(\.streamId), track: NativeTrack(track)))
  }
}

extension NativeConnection: RTCDataChannelDelegate {
  func dataChannelDidChangeState(_ channel: RTCDataChannel) {
    switch channel.readyState {
    case .open: emit.yield(.channelOpen)
    case .closed: emit.yield(.channelClosed)
    default: break
    }
  }

  func dataChannel(_: RTCDataChannel, didReceiveMessageWith buffer: RTCDataBuffer) {
    emit.yield(buffer.isBinary ? .message(buffer.data) : .textMessage)
  }
}

/// How the received picture is decoded.
public struct ReceivedVideo: Sendable, Equatable {
  public var codec = ""
  public var decoder = ""
  public var framesDecoded = 0
  public var framesDropped = 0

  public init() {}

  /// Nil if this is no connection of this module or nothing arrives.
  public init?(of connection: any PeerConnection) async {
    guard let all = await (connection as? NativeConnection)?.statistics(),
      let video = all.values.first(where: {
        $0.type == "inbound-rtp" && $0.values["kind"] as? String == "video"
      })
    else { return nil }
    if let id = video.values["codecId"] as? String {
      codec = all[id]?.values["mimeType"] as? String ?? ""
    }
    decoder = video.values["decoderImplementation"] as? String ?? ""
    framesDecoded = (video.values["framesDecoded"] as? NSNumber)?.intValue ?? 0
    framesDropped = (video.values["framesDropped"] as? NSNumber)?.intValue ?? 0
  }
}
