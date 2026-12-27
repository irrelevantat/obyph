import AVFoundation
import AVKit
import SwiftUI

/// The floating window of the system for a layer of a `PictureFeed`.
@MainActor
public final class PictureInPicture: NSObject {
  public private(set) var isActive = false
  /// Called with every change, with an error if starting failed.
  public var onChange: ((String?) -> Void)?

  private let controller: AVPictureInPictureController
  private let playback = Playback()

  /// Nil if the device has no picture in picture.
  public init?(layer: AVSampleBufferDisplayLayer) {
    guard AVPictureInPictureController.isPictureInPictureSupported() else { return nil }
    controller = AVPictureInPictureController(
      contentSource: .init(sampleBufferDisplayLayer: layer, playbackDelegate: playback))
    super.init()
    controller.delegate = self
    // A live picture has nothing to skip or pause.
    controller.requiresLinearPlayback = true
    #if os(iOS)
      controller.canStartPictureInPictureAutomaticallyFromInline = true
    #endif
  }

  public var isPossible: Bool { controller.isPictureInPicturePossible }

  public func toggle() {
    if controller.isPictureInPictureActive {
      controller.stopPictureInPicture()
    } else {
      controller.startPictureInPicture()
    }
  }

  private func changed(to active: Bool, error: String? = nil) {
    isActive = active
    onChange?(error)
  }
}

extension PictureInPicture: AVPictureInPictureControllerDelegate {
  nonisolated public func pictureInPictureControllerDidStartPictureInPicture(
    _: AVPictureInPictureController
  ) {
    MainActor.assumeIsolated { changed(to: true) }
  }

  nonisolated public func pictureInPictureControllerDidStopPictureInPicture(
    _: AVPictureInPictureController
  ) {
    MainActor.assumeIsolated { changed(to: false) }
  }

  nonisolated public func pictureInPictureController(
    _: AVPictureInPictureController, failedToStartPictureInPictureWithError error: any Error
  ) {
    let text = "\(error)"
    MainActor.assumeIsolated { changed(to: false, error: text) }
  }

  nonisolated public func pictureInPictureController(
    _: AVPictureInPictureController,
    restoreUserInterfaceForPictureInPictureStopWithCompletionHandler done: @escaping (Bool) -> Void
  ) {
    done(true)
  }
}

/// Tells the system that this is a live picture that always plays.
private final class Playback: NSObject, AVPictureInPictureSampleBufferPlaybackDelegate {
  func pictureInPictureController(_: AVPictureInPictureController, setPlaying _: Bool) {}

  func pictureInPictureControllerTimeRangeForPlayback(_: AVPictureInPictureController) -> CMTimeRange {
    CMTimeRange(start: .negativeInfinity, duration: .positiveInfinity)
  }

  func pictureInPictureControllerIsPlaybackPaused(_: AVPictureInPictureController) -> Bool { false }

  func pictureInPictureController(
    _: AVPictureInPictureController, didTransitionToRenderSize _: CMVideoDimensions
  ) {}

  func pictureInPictureController(
    _: AVPictureInPictureController, skipByInterval _: CMTime, completion done: @escaping () -> Void
  ) { done() }
}

/// Shows the layer of a `PictureFeed` in SwiftUI.
public struct PictureView {
  private let layer: AVSampleBufferDisplayLayer

  public init(layer: AVSampleBufferDisplayLayer) { self.layer = layer }
}

#if os(macOS)
  extension PictureView: NSViewRepresentable {
    public final class Host: NSView {
      override public func layout() {
        super.layout()
        layer?.sublayers?.forEach { $0.frame = bounds }
      }
    }

    public func makeNSView(context _: Context) -> Host {
      let view = Host()
      view.wantsLayer = true
      view.layer?.addSublayer(layer)
      return view
    }

    public func updateNSView(_: Host, context _: Context) {}
  }
#else
  extension PictureView: UIViewRepresentable {
    public final class Host: UIView {
      override public func layoutSubviews() {
        super.layoutSubviews()
        layer.sublayers?.forEach { $0.frame = bounds }
      }
    }

    public func makeUIView(context _: Context) -> Host {
      let view = Host()
      view.layer.addSublayer(layer)
      return view
    }

    public func updateUIView(_: Host, context _: Context) {}
  }
#endif
