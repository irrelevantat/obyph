/// Decides whether a picture may pass for a live one. The rule of `src/floating.ts`.
///
/// The web version also has to find out whether the browser really shows the frames. Here the app
/// feeds the window itself, so only the age of the last frame counts.
public struct PictureGuard: Sendable {
  /// Longer than the gap between two frames at the lowest frame rate, plus a bad moment.
  public static let stall = 3.5

  private var lastFrame: Double?

  public init() {}

  public mutating func frameArrived(at now: Double) { lastFrame = now }

  /// False if a card has to replace the picture.
  public func isLive(at now: Double) -> Bool {
    lastFrame.map { now - $0 < Self.stall } ?? false
  }
}
