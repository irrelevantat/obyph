/// Decides when a missing signal becomes an alarm. Fires once per outage. Port of `src/watchdog.ts`.
///
/// Times are seconds of a clock that keeps running during sleep and is never set.
public struct Watchdog: Sendable {
  public var timeout: Double
  private var last: Double?

  public init(timeout: Double) { self.timeout = timeout }

  /// Armed only after the first sign of life, and disarmed again after it fired.
  public var isArmed: Bool { last != nil }

  public mutating func beat(at now: Double) { last = now }

  /// True exactly once when the signal has been missing for too long.
  public mutating func hasExpired(at now: Double) -> Bool {
    guard let last, now - last >= timeout else { return false }
    self.last = nil
    return true
  }

  /// For hard failures, where waiting makes no sense. True if this ends an armed period.
  public mutating func trip() -> Bool {
    defer { last = nil }
    return isArmed
  }
}
