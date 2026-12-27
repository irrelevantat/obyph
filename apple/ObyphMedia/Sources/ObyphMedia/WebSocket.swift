import Foundation
import ObyphCore
import Synchronization

/// One connection to a relay.
final class WebSocket: NSObject, RelaySocket, URLSessionWebSocketDelegate, Sendable {
  private static let connectTimeout = 15.0
  private static let pingInterval = 30.0

  let events: AsyncStream<RelaySocketEvent>
  private let emit: AsyncStream<RelaySocketEvent>.Continuation
  private let task = Mutex<URLSessionWebSocketTask?>(nil)
  private let isOpen = Mutex(false)
  private let lastAnswer = Mutex(ContinuousClock.now)

  init(_ url: URL) {
    (events, emit) = AsyncStream.makeStream()
    super.init()
    let configuration = URLSessionConfiguration.ephemeral
    configuration.httpShouldSetCookies = false
    let session = URLSession(configuration: configuration, delegate: self, delegateQueue: nil)
    let task = session.webSocketTask(with: url)
    self.task.withLock { $0 = task }
    task.resume()
    // The task ends this session as soon as it is done.
    session.finishTasksAndInvalidate()
    Task { [weak self] in
      try? await Task.sleep(for: .seconds(Self.connectTimeout))
      if let self, !self.isOpen.withLock({ $0 }) { self.close() }
    }
  }

  func send(_ text: String) {
    let task = task.withLock { $0 }
    task?.send(.string(text)) { [weak self] error in
      if error != nil { self?.close() }
    }
  }

  func close() {
    let task = task.withLock { task in
      defer { task = nil }
      return task
    }
    task?.cancel(with: .normalClosure, reason: nil)
    emit.yield(.closed)
    emit.finish()
  }

  private func receive() {
    let task = task.withLock { $0 }
    task?.receive { [weak self] result in
      guard let self else { return }
      switch result {
      case .success(.string(let text)):
        self.emit.yield(.text(text))
        self.receive()
      case .success: self.receive()
      case .failure: self.close()
      }
    }
  }

  /// Without this, a connection that died with the network looks alive for many minutes.
  private func keepChecking() {
    Task { [weak self] in
      while let task = self?.task.withLock({ $0 }) {
        let sent = ContinuousClock.now
        task.sendPing { [weak self] error in
          if error == nil { self?.lastAnswer.withLock { $0 = .now } }
        }
        try? await Task.sleep(for: .seconds(Self.pingInterval))
        guard let self else { return }
        if self.lastAnswer.withLock({ $0 }) < sent { return self.close() }
      }
    }
  }

  func urlSession(
    _: URLSession, webSocketTask _: URLSessionWebSocketTask, didOpenWithProtocol _: String?
  ) {
    isOpen.withLock { $0 = true }
    emit.yield(.open)
    receive()
    keepChecking()
  }

  func urlSession(
    _: URLSession, webSocketTask _: URLSessionWebSocketTask,
    didCloseWith _: URLSessionWebSocketTask.CloseCode, reason _: Data?
  ) { close() }

  func urlSession(_: URLSession, task _: URLSessionTask, didCompleteWithError _: (any Error)?) {
    close()
  }
}
