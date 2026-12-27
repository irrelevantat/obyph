import AudioDevice
import Foundation
import ObyphCore
@preconcurrency import WebRTC

/// Creates connections and tracks. The app needs exactly one.
public final class MediaEngine: Sendable {
  public let audio = OBYAudioDevice()
  private let factory: RTCPeerConnectionFactory

  public init() {
    factory = audio.makeFactory()
  }

  /// The servers that Trystero uses. They only tell a device its public address.
  private static let iceServers =
    [
      "stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302",
      "stun:stun2.l.google.com:19302", "stun:stun.cloudflare.com:3478",
    ].map { RTCIceServer(urlStrings: [$0]) }

  public func makeConnection() -> any PeerConnection {
    let configuration = RTCConfiguration()
    configuration.iceServers = Self.iceServers
    configuration.sdpSemantics = .unifiedPlan
    // A device that changes from Wi-Fi to mobile data can keep its connection this way.
    configuration.continualGatheringPolicy = .gatherContinually
    return NativeConnection { delegate in
      factory.peerConnection(
        with: configuration,
        constraints: RTCMediaConstraints(mandatoryConstraints: nil, optionalConstraints: nil),
        delegate: delegate)
    }
  }

  public func transport(relays: [URL]) -> Transport {
    Transport(
      relays: relays, makeSocket: { WebSocket($0) }, makeConnection: { self.makeConnection() })
  }

  public func makeVideoTrack() -> VideoTrack {
    let source = factory.videoSource()
    return VideoTrack(source: source, track: factory.videoTrack(with: source, trackId: UUID().uuidString))
  }

  /// The sound comes from `audio.pushRecording`.
  public func makeAudioTrack() -> NativeTrack {
    // The filters for voices would remove exactly the sounds a baby monitor is for. Only the
    // automatic volume stays on, as in the web app.
    let constraints = RTCMediaConstraints(
      mandatoryConstraints: [
        "googEchoCancellation": "false", "googNoiseSuppression": "false",
        "googHighpassFilter": "false", "googAutoGainControl": "true",
      ], optionalConstraints: nil)
    let source = factory.audioSource(with: constraints)
    return NativeTrack(factory.audioTrack(with: source, trackId: UUID().uuidString))
  }
}

/// A track of this device or of the partner.
public class NativeTrack: LocalTrack, RemoteTrack, @unchecked Sendable {
  let track: RTCMediaStreamTrack

  init(_ track: RTCMediaStreamTrack) { self.track = track }

  public var id: String { track.trackId }
  public var kind: MediaKind { track.kind == kRTCMediaStreamTrackKindVideo ? .video : .audio }

  /// A disabled track sends black pictures or silence.
  public var isEnabled: Bool {
    get { track.isEnabled }
    set { track.isEnabled = newValue }
  }

  /// Delivers every decoded picture until the returned object is released.
  public func onPicture(_ handler: @escaping @Sendable (Picture) -> Void) -> AnyObject? {
    (track as? RTCVideoTrack).map { PictureTap($0, handler) }
  }
}

/// A track for pictures that the app produces itself, usually from the camera.
public final class VideoTrack: NativeTrack, @unchecked Sendable {
  private let source: RTCVideoSource
  private let capturer: RTCVideoCapturer

  init(source: RTCVideoSource, track: RTCVideoTrack) {
    self.source = source
    capturer = RTCVideoCapturer(delegate: source)
    super.init(track)
  }

  public func send(_ pixels: CVPixelBuffer, at nanoseconds: Int64) {
    let frame = RTCVideoFrame(
      buffer: RTCCVPixelBuffer(pixelBuffer: pixels), rotation: ._0, timeStampNs: nanoseconds)
    source.capturer(capturer, didCapture: frame)
  }
}
