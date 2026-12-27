/// The same values as `src/config.ts`. Both devices have to agree on most of them.
public enum Config {
  public static let appId = "irrelevantat/obyph/v1"
  public static let protocolVersion = 1
  /// Seconds between two signs of life from the baby device.
  public static let heartbeat = 1.0
  public static let lossSeconds = (range: 5.0...60.0, default: 10.0)
  /// Without a heartbeat for this long, the parent no longer claims to be watching.
  public static let fresh = 3.5
  /// Time to reach the baby before the noise or motion alarm can start again.
  public static let alarmPause = 60.0
  /// How long a device looks for its partner before it rebuilds the room and its relay sockets.
  public static let rejoin = 90.0
  /// How long a connection attempt runs before the interface explains possible causes.
  public static let slowConnect = 30.0
}
