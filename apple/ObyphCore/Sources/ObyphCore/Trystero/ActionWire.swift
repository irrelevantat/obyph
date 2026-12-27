import Foundation

// Port of `action-wire.mjs` from @trystero-p2p/core 0.27.0.

enum ActionPayload: Sendable, Equatable {
  case text(String)
  case json(JSON)
  case binary(Data)

  fileprivate var format: UInt8 {
    switch self {
    case .text: 0
    case .json: 1
    case .binary: 2
    }
  }

  fileprivate var bytes: Data {
    switch self {
    case .text(let text): Data(text.utf8)
    case .json(let json): Data(json.text.utf8)
    case .binary(let data): data
    }
  }

  fileprivate init?(_ bytes: Data, format: UInt8) {
    switch format {
    case 0: self = .text(String(decoding: bytes, as: UTF8.self))
    case 1:
      guard let json = JSON(parsing: Array(bytes)) else { return nil }
      self = .json(json)
    default: self = .binary(bytes)
    }
  }

  var json: JSON? {
    if case .json(let json) = self { json } else { nil }
  }
}

/// The binary frames that actions are sent in. All numbers are big-endian.
///
///     every frame:  version (3) | kind, format << 4, wide << 6
///     inline:       type [32] | metadata length u16 | metadata | payload
///     offer:        type [32] | metadata length u16 | id u32 | size f64 | metadata
///     chunk:        id u32 | offset f64 | bytes
///     accept, reject, cancel: id u32 | reason (reject only)
enum ActionFrame: Equatable {
  static let version: UInt8 = 3
  static let maxBytes = 16_384
  static let maxWideBytes = 65_536
  static let inlineHeader = 36
  static let offerHeader = 48
  static let chunkHeader = 14

  struct Head: Equatable {
    var type: String
    var format: UInt8
    var metadata: Data
  }

  case inline(Head, payload: Data)
  case offer(Head, id: UInt32, size: Int, wide: Bool)
  case chunk(id: UInt32, offset: Int, bytes: Data)
  case accept(id: UInt32)
  case reject(id: UInt32, reason: String)
  case cancel(id: UInt32)

  var data: Data {
    switch self {
    case .inline(let head, let payload):
      return Self.start(0, head) + head.metadata + payload
    case .offer(let head, let id, let size, let wide):
      var out = Self.start(1, head, wide: wide)
      out.append(bigEndian: id)
      out.append(bigEndian: Double(size).bitPattern)
      return out + head.metadata
    case .chunk(let id, let offset, let bytes):
      var out = Self.control(2, id)
      out.append(bigEndian: Double(offset).bitPattern)
      return out + bytes
    case .accept(let id): return Self.control(3, id)
    case .reject(let id, let reason): return Self.control(4, id) + Data(reason.utf8).prefix(200)
    case .cancel(let id): return Self.control(5, id)
    }
  }

  private static func start(_ kind: UInt8, _ head: Head, wide: Bool = false) -> Data {
    var out = Data([version, kind | head.format << 4 | (wide ? 64 : 0)])
    let type = Data(head.type.utf8)
    precondition(type.count <= 32, "action type is too long")
    out += type + Data(count: 32 - type.count)
    out.append(bigEndian: UInt16(head.metadata.count))
    return out
  }

  private static func control(_ kind: UInt8, _ id: UInt32) -> Data {
    var out = Data([version, kind])
    out.append(bigEndian: id)
    return out
  }

  /// Nil if the frame breaks the protocol. The sender gets disconnected for that.
  init?(_ data: Data) {
    let bytes = Data(data)
    guard (2...Self.maxWideBytes).contains(bytes.count), bytes[0] == Self.version else { return nil }
    let kind = bytes[1] & 15
    let format = bytes[1] >> 4 & 3
    let flags = bytes[1] >> 6
    guard kind <= 5, format <= 2, flags <= (kind == 1 ? 1 : 0), kind <= 1 || format == 0,
      kind == 2 || bytes.count <= Self.maxBytes
    else { return nil }
    if kind <= 1 {
      let header = kind == 0 ? Self.inlineHeader : Self.offerHeader
      guard bytes.count >= header else { return nil }
      let type = String(decoding: bytes[2..<34].filter { $0 != 0 }, as: UTF8.self)
      let payload = header + Int(bytes.bigEndian(at: 34, as: UInt16.self))
      guard !type.isEmpty, payload <= bytes.count else { return nil }
      let head = Head(type: type, format: format, metadata: Data(bytes[header..<payload]))
      if kind == 0 {
        self = .inline(head, payload: Data(bytes[payload...]))
      } else {
        guard payload == bytes.count, let size = bytes.integerDouble(at: 40), size > 0 else {
          return nil
        }
        self = .offer(head, id: bytes.bigEndian(at: 36, as: UInt32.self), size: size, wide: flags == 1)
      }
      return
    }
    guard bytes.count >= 6 else { return nil }
    let id = bytes.bigEndian(at: 2, as: UInt32.self)
    switch kind {
    case 2:
      guard bytes.count > Self.chunkHeader, let offset = bytes.integerDouble(at: 6), offset >= 0
      else { return nil }
      self = .chunk(id: id, offset: offset, bytes: Data(bytes[Self.chunkHeader...]))
    case 4:
      guard bytes.count <= 206 else { return nil }
      self = .reject(id: id, reason: String(decoding: bytes[6...], as: UTF8.self))
    default:
      guard bytes.count == 6 else { return nil }
      self = kind == 3 ? .accept(id: id) : .cancel(id: id)
    }
  }
}

extension Data {
  fileprivate mutating func append(bigEndian value: some FixedWidthInteger) {
    Swift.withUnsafeBytes(of: value.bigEndian) { append(contentsOf: $0) }
  }

  fileprivate func bigEndian<T: FixedWidthInteger>(at offset: Int, as: T.Type) -> T {
    self[offset..<offset + MemoryLayout<T>.size].reduce(0) { $0 << 8 | T($1) }
  }

  /// JavaScript has no 64 bit integers, so sizes travel as floating point numbers.
  fileprivate func integerDouble(at offset: Int) -> Int? {
    Int(exactly: Double(bitPattern: bigEndian(at: offset, as: UInt64.self)))
      .flatMap { abs($0) <= 1 << 53 ? $0 : nil }
  }
}

/// Sends and receives actions over one connection. Large payloads are offered first and sent in
/// chunks after the receiver agreed.
@SignalingActor
final class ActionChannel {
  /// Far more than any message of this app. The original allows 256 MB.
  static let maxPayload = 1 << 20
  private static let maxIncoming = 8
  private static let timeout = 120.0
  private static let maxBuffered = 65_535

  private struct Incoming {
    let head: ActionFrame.Head
    let size: Int
    let chunkSize: Int
    var data: Data
    var missing: Set<Int>
    var timer: Task<Void, Never>
  }

  private struct Outgoing {
    let data: Data
    var isAccepted = false
    var timer: Task<Void, Never>
  }

  private let transmit: (Data) -> Bool
  private let bufferedAmount: () -> Int
  private let isKnown: (_ type: String) -> Bool
  private let deliver: (_ type: String, ActionPayload, _ metadata: JSON?) -> Void
  /// The other side broke the protocol.
  private let onViolation: () -> Void
  private var incoming: [UInt32: Incoming] = [:]
  private var outgoing: [UInt32: Outgoing] = [:]
  private var nextId: UInt32 = 0
  private var isClosed = false

  init(
    transmit: @escaping (Data) -> Bool, bufferedAmount: @escaping () -> Int,
    isKnown: @escaping (String) -> Bool,
    deliver: @escaping (String, ActionPayload, JSON?) -> Void, onViolation: @escaping () -> Void
  ) {
    self.transmit = transmit
    self.bufferedAmount = bufferedAmount
    self.isKnown = isKnown
    self.deliver = deliver
    self.onViolation = onViolation
  }

  func close() {
    isClosed = true
    incoming.values.forEach { $0.timer.cancel() }
    outgoing.values.forEach { $0.timer.cancel() }
    incoming = [:]
    outgoing = [:]
  }

  func send(_ type: String, _ payload: ActionPayload) {
    guard !isClosed else { return }
    let bytes = payload.bytes
    let head = ActionFrame.Head(type: type, format: payload.format, metadata: Data())
    if ActionFrame.inlineHeader + bytes.count <= ActionFrame.maxBytes {
      _ = transmit(ActionFrame.inline(head, payload: bytes).data)
      return
    }
    let id = nextId
    nextId &+= 1
    outgoing[id] = Outgoing(
      data: bytes, timer: after(Self.timeout) { [weak self] in self?.outgoing[id] = nil })
    _ = transmit(ActionFrame.offer(head, id: id, size: bytes.count, wide: false).data)
  }

  func receive(_ data: Data) {
    guard !isClosed else { return }
    guard let frame = ActionFrame(data) else { return onViolation() }
    switch frame {
    case .inline(let head, let payload):
      if isKnown(head.type) { complete(head, payload) }
    case .offer(let head, let id, let size, let wide): receiveOffer(head, id, size, wide)
    case .chunk(let id, let offset, let bytes): receiveChunk(id, offset, bytes)
    case .accept(let id):
      guard let transfer = outgoing[id], !transfer.isAccepted else { return }
      outgoing[id]?.isAccepted = true
      Task { await stream(id, transfer.data) }
    case .reject(let id, _): outgoing.removeValue(forKey: id)?.timer.cancel()
    case .cancel(let id): incoming.removeValue(forKey: id)?.timer.cancel()
    }
  }

  private func complete(_ head: ActionFrame.Head, _ bytes: Data) {
    var metadata: JSON?
    if !head.metadata.isEmpty {
      guard let parsed = JSON(parsing: Array(head.metadata)) else { return onViolation() }
      metadata = parsed
    }
    guard let payload = ActionPayload(bytes, format: head.format) else { return onViolation() }
    deliver(head.type, payload, metadata)
  }

  private func receiveOffer(_ head: ActionFrame.Head, _ id: UInt32, _ size: Int, _ wide: Bool) {
    if incoming[id] != nil { return onViolation() }
    guard isKnown(head.type), size <= Self.maxPayload, incoming.count < Self.maxIncoming else {
      _ = transmit(ActionFrame.reject(id: id, reason: "payload rejected by receiver").data)
      return
    }
    let chunkSize = (wide ? ActionFrame.maxWideBytes : ActionFrame.maxBytes) - ActionFrame.chunkHeader
    incoming[id] = Incoming(
      head: head, size: size, chunkSize: chunkSize, data: Data(count: size),
      missing: Set(stride(from: 0, to: size, by: chunkSize)),
      timer: after(Self.timeout) { [weak self] in
        guard let self, self.incoming.removeValue(forKey: id) != nil else { return }
        _ = self.transmit(ActionFrame.reject(id: id, reason: "action transfer timed out").data)
      })
    _ = transmit(ActionFrame.accept(id: id).data)
  }

  private func receiveChunk(_ id: UInt32, _ offset: Int, _ bytes: Data) {
    guard let transfer = incoming[id] else { return }
    guard transfer.missing.contains(offset),
      bytes.count == min(transfer.chunkSize, transfer.size - offset)
    else { return onViolation() }
    incoming[id]!.missing.remove(offset)
    incoming[id]!.data.replaceSubrange(offset..<offset + bytes.count, with: bytes)
    if incoming[id]!.missing.isEmpty, let done = incoming.removeValue(forKey: id) {
      done.timer.cancel()
      complete(done.head, done.data)
    }
  }

  private func stream(_ id: UInt32, _ data: Data) async {
    let size = ActionFrame.maxBytes - ActionFrame.chunkHeader
    for offset in stride(from: 0, to: data.count, by: size) {
      while !isClosed, bufferedAmount() > Self.maxBuffered { try? await Task.sleep(for: .milliseconds(20)) }
      guard !isClosed, outgoing[id] != nil,
        transmit(
          ActionFrame.chunk(
            id: id, offset: offset, bytes: data.subdata(in: offset..<min(offset + size, data.count))
          ).data)
      else { break }
    }
    outgoing.removeValue(forKey: id)?.timer.cancel()
  }
}
