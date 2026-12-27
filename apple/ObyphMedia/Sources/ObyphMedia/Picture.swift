@preconcurrency import Accelerate
import CoreVideo
import Foundation
import ObyphCore
@preconcurrency import WebRTC

/// A decoded picture of the partner.
public struct Picture: @unchecked Sendable {
  let frame: RTCVideoFrame

  /// Size as it should be seen, after turning.
  public var size: (width: Int, height: Int) {
    let (width, height) = (Int(frame.width), Int(frame.height))
    return frame.rotation == ._90 || frame.rotation == ._270 ? (height, width) : (width, height)
  }
}

/// Passes on every picture of a track until it is released.
final class PictureTap: NSObject, RTCVideoRenderer {
  private let track: RTCVideoTrack
  private let handler: @Sendable (Picture) -> Void

  init(_ track: RTCVideoTrack, _ handler: @escaping @Sendable (Picture) -> Void) {
    self.track = track
    self.handler = handler
    super.init()
    // The track holds its renderers strongly, so a middleman keeps this object releasable.
    relay.target = self
    track.add(relay)
  }

  deinit { track.remove(relay) }

  private let relay = Relay()

  private final class Relay: NSObject, RTCVideoRenderer {
    weak var target: PictureTap?
    func setSize(_: CGSize) {}
    func renderFrame(_ frame: RTCVideoFrame?) { target?.renderFrame(frame) }
  }

  func setSize(_: CGSize) {}

  func renderFrame(_ frame: RTCVideoFrame?) {
    if let frame { handler(Picture(frame: frame)) }
  }
}

/// Turns decoded pictures into BGRA pixels, on the CPU only. Used by one thread at a time.
final class PictureConverter {
  enum Failure: Error { case unsupportedFormat, outOfMemory, vImage(Int) }

  private var pool: CVPixelBufferPool?
  private var poolSize = (width: 0, height: 0)
  private var turned: CVPixelBufferPool?
  private var turnedSize = (width: 0, height: 0)
  private var conversions: [Bool: vImage_YpCbCrToARGB] = [:]

  /// The result belongs to the caller, who may change it.
  func pixels(of picture: Picture) throws -> CVPixelBuffer {
    let frame = picture.frame
    let upright = try buffer(Int(frame.width), Int(frame.height), &pool, &poolSize)
    if let native = frame.buffer as? RTCCVPixelBuffer {
      try convert(native, to: upright)
    } else {
      try convert(frame.buffer.toI420(), to: upright)
    }
    if frame.rotation == ._0 { return upright }
    let (width, height) = picture.size
    let result = try buffer(width, height, &turned, &turnedSize)
    try access(upright, readOnly: true) { from in
      try access(result) { to in
        var background: [UInt8] = [0, 0, 0, 255]
        // vImage counts quarter turns against the clock, WebRTC in degrees with the clock.
        let quarters = UInt8((360 - frame.rotation.rawValue) / 90 % 4)
        try check(vImageRotate90_ARGB8888(&from, &to, quarters, &background, vImage_Flags(kvImageNoFlags)))
      }
    }
    return result
  }

  private func buffer(
    _ width: Int, _ height: Int, _ pool: inout CVPixelBufferPool?,
    _ size: inout (width: Int, height: Int)
  ) throws -> CVPixelBuffer {
    if pool == nil || size != (width, height) {
      let attributes: [CFString: Any] = [
        kCVPixelBufferPixelFormatTypeKey: kCVPixelFormatType_32BGRA,
        kCVPixelBufferWidthKey: width, kCVPixelBufferHeightKey: height,
        kCVPixelBufferIOSurfacePropertiesKey: [CFString: Any](),
      ]
      pool = nil
      CVPixelBufferPoolCreate(nil, nil, attributes as CFDictionary, &pool)
      size = (width, height)
    }
    var buffer: CVPixelBuffer?
    if let pool { CVPixelBufferPoolCreatePixelBuffer(nil, pool, &buffer) }
    guard let buffer else { throw Failure.outOfMemory }
    return buffer
  }

  private func access(
    _ pixels: CVPixelBuffer, readOnly: Bool = false, _ body: (inout vImage_Buffer) throws -> Void
  ) throws {
    let flags: CVPixelBufferLockFlags = readOnly ? .readOnly : []
    CVPixelBufferLockBaseAddress(pixels, flags)
    defer { CVPixelBufferUnlockBaseAddress(pixels, flags) }
    var image = vImage_Buffer(
      data: CVPixelBufferGetBaseAddress(pixels), height: vImagePixelCount(CVPixelBufferGetHeight(pixels)),
      width: vImagePixelCount(CVPixelBufferGetWidth(pixels)),
      rowBytes: CVPixelBufferGetBytesPerRow(pixels))
    try body(&image)
  }

  private func check(_ error: vImage_Error) throws {
    if error != kvImageNoError { throw Failure.vImage(error) }
  }

  private func conversion(fullRange: Bool) throws -> vImage_YpCbCrToARGB {
    if let known = conversions[fullRange] { return known }
    var range =
      fullRange
      ? vImage_YpCbCrPixelRange(
        Yp_bias: 0, CbCr_bias: 128, YpRangeMax: 255, CbCrRangeMax: 255, YpMax: 255, YpMin: 0,
        CbCrMax: 255, CbCrMin: 0)
      : vImage_YpCbCrPixelRange(
        Yp_bias: 16, CbCr_bias: 128, YpRangeMax: 235, CbCrRangeMax: 240, YpMax: 255, YpMin: 0,
        CbCrMax: 255, CbCrMin: 0)
    var made = vImage_YpCbCrToARGB()
    try check(
      vImageConvert_YpCbCrToARGB_GenerateConversion(
        kvImage_YpCbCrToARGBMatrix_ITU_R_601_4, &range, &made, kvImage420Yp8_CbCr8, kvImageARGB8888,
        vImage_Flags(kvImageNoFlags)))
    conversions[fullRange] = made
    return made
  }

  /// From ARGB to BGRA.
  private static let order: [UInt8] = [3, 2, 1, 0]

  private func convert(_ source: RTCCVPixelBuffer, to target: CVPixelBuffer) throws {
    let pixels = source.pixelBuffer
    let format = CVPixelBufferGetPixelFormatType(pixels)
    let isFull = format == kCVPixelFormatType_420YpCbCr8BiPlanarFullRange
    guard isFull || format == kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange,
      !source.requiresCropping()
    else { return try convert(source.toI420(), to: target) }
    var conversion = try conversion(fullRange: isFull)
    CVPixelBufferLockBaseAddress(pixels, .readOnly)
    defer { CVPixelBufferUnlockBaseAddress(pixels, .readOnly) }
    var (luma, chroma) = (plane(pixels, 0), plane(pixels, 1))
    try access(target) { target in
      try check(
        vImageConvert_420Yp8_CbCr8ToARGB8888(
          &luma, &chroma, &target, &conversion, Self.order, 255, vImage_Flags(kvImageNoFlags)))
    }
  }

  private func plane(_ pixels: CVPixelBuffer, _ index: Int) -> vImage_Buffer {
    vImage_Buffer(
      data: CVPixelBufferGetBaseAddressOfPlane(pixels, index),
      height: vImagePixelCount(CVPixelBufferGetHeightOfPlane(pixels, index)),
      width: vImagePixelCount(CVPixelBufferGetWidthOfPlane(pixels, index)),
      rowBytes: CVPixelBufferGetBytesPerRowOfPlane(pixels, index))
  }

  private func convert(_ source: any RTCI420BufferProtocol, to target: CVPixelBuffer) throws {
    var conversion = try conversion(fullRange: false)
    func plane(_ data: UnsafePointer<UInt8>, _ width: Int32, _ height: Int32, _ stride: Int32)
      -> vImage_Buffer
    {
      vImage_Buffer(
        data: UnsafeMutableRawPointer(mutating: data), height: vImagePixelCount(height),
        width: vImagePixelCount(width), rowBytes: Int(stride))
    }
    var y = plane(source.dataY, source.width, source.height, source.strideY)
    var u = plane(source.dataU, source.chromaWidth, source.chromaHeight, source.strideU)
    var v = plane(source.dataV, source.chromaWidth, source.chromaHeight, source.strideV)
    try access(target) { target in
      try check(
        vImageConvert_420Yp8_Cb8_Cr8ToARGB8888(
          &y, &u, &v, &target, &conversion, Self.order, 255, vImage_Flags(kvImageNoFlags)))
    }
  }
}
