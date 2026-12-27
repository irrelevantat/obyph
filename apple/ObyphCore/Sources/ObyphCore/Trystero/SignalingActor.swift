/// All connection logic runs here, one step after another, like the event loop it was ported from.
@globalActor
public actor SignalingActor {
  public static let shared = SignalingActor()
}

/// Runs `body` later, unless the returned task is cancelled before.
@SignalingActor
func after(_ seconds: Double, _ body: @escaping @SignalingActor () -> Void) -> Task<Void, Never> {
  Task { @SignalingActor in
    try? await Task.sleep(for: .seconds(seconds))
    if !Task.isCancelled { body() }
  }
}

/// A monotonic clock in seconds that does not jump when the time is set.
@SignalingActor
enum Clock {
  private static let start = ContinuousClock.now

  static var now: Double {
    let (seconds, attoseconds) = (ContinuousClock.now - start).components
    return Double(seconds) + Double(attoseconds) / 1e18
  }
}
