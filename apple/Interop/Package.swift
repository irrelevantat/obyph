// swift-tools-version: 6.1
import PackageDescription

// Test programs that act as one obyph device. `tests/interop` runs them against the web app.
//
// `interop-bridge` has the real signaling, but borrows WebRTC and WebSockets from the browser of the
// test. It runs everywhere and finds signaling errors within seconds. `interop-native` uses the same
// media code as the app and needs a Mac.
var package = Package(
  name: "Interop",
  platforms: [.macOS(.v15)],
  dependencies: [.package(path: "../ObyphCore")],
  targets: [
    .target(name: "InteropKit", dependencies: ["ObyphCore"]),
    .executableTarget(name: "interop-bridge", dependencies: ["InteropKit"]),
  ],
  swiftLanguageModes: [.v6]
)

#if os(macOS)
  package.dependencies.append(.package(path: "../ObyphMedia"))
  package.targets.append(
    .executableTarget(name: "interop-native", dependencies: ["InteropKit", "ObyphMedia"]))
#endif
