import Foundation
import ObyphCore
import Synchronization

/// Commands come in through standard input and events go out through standard output, both as one
/// JSON value per line.
public enum Console {
  private static let output = Mutex(FileHandle.standardOutput)

  public static func send(_ json: JSON) {
    output.withLock { try? $0.write(contentsOf: Data((json.text + "\n").utf8)) }
  }

  public static func lines() -> AsyncStream<JSON> {
    let (stream, continuation) = AsyncStream<JSON>.makeStream()
    Thread.detachNewThread {
      while let line = readLine() {
        if let json = JSON(parsing: line) { continuation.yield(json) }
      }
      continuation.finish()
    }
    return stream
  }
}
