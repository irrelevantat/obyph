// swift-tools-version: 6.1
import PackageDescription

let package = Package(
  name: "ObyphMedia",
  platforms: [.iOS(.v18), .macOS(.v15)],
  products: [.library(name: "ObyphMedia", targets: ["ObyphMedia", "AudioDevice"])],
  dependencies: [
    .package(path: "../ObyphCore"),
    // Prebuilt from the original WebRTC sources, with a checksum for the download.
    .package(url: "https://github.com/stasel/WebRTC.git", exact: "159.0.0"),
  ],
  targets: [
    // Objective-C, because the Mac version of the framework lacks the header of this protocol.
    .target(name: "AudioDevice", dependencies: [.product(name: "WebRTC", package: "WebRTC")]),
    .target(
      name: "ObyphMedia",
      dependencies: ["AudioDevice", "ObyphCore", .product(name: "WebRTC", package: "WebRTC")]),
  ],
  swiftLanguageModes: [.v6]
)
