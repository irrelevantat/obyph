import Foundation
import InteropKit
import ObyphCore

struct BridgeMedia: DeviceMedia {
  let streamId = "bridge-stream"

  func tracks() async -> [any LocalTrack] {
    [BridgeTrack(id: "camera", kind: .video), BridgeTrack(id: "microphone", kind: .audio)]
  }
  func otherVideo() async -> any LocalTrack { BridgeTrack(id: "canvas", kind: .video) }
  // The test looks at the browser itself.
  func show(_ stream: RemoteStream) async {}
}

let bridge = Bridge()
let device = Device(
  transport: { relays in
    Transport(
      relays: relays, makeSocket: { BridgeSocket(bridge, $0) },
      makeConnection: { BridgeConnection(bridge) })
  }, media: BridgeMedia())

for await line in Console.lines() where !bridge.receive(line) {
  Task { try? await device.run(line) }
}
_exit(0)
