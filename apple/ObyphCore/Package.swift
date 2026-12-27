// swift-tools-version: 6.1
import PackageDescription

// On Apple platforms all cryptography except Schnorr signatures comes from the system. swift-crypto
// has the same API and is used only for running the tests on Linux.
let package = Package(
  name: "ObyphCore",
  platforms: [.iOS(.v18), .macOS(.v15)],
  products: [.library(name: "ObyphCore", targets: ["ObyphCore"])],
  dependencies: [
    .package(url: "https://github.com/21-DOT-DEV/swift-secp256k1.git", exact: "0.25.1"),
    .package(url: "https://github.com/apple/swift-crypto.git", exact: "5.4.0"),
  ],
  targets: [
    .target(
      name: "ObyphCore",
      dependencies: [
        .product(name: "libsecp256k1", package: "swift-secp256k1"),
        .product(name: "Crypto", package: "swift-crypto", condition: .when(platforms: [.linux])),
        .product(
          name: "CryptoExtras", package: "swift-crypto", condition: .when(platforms: [.linux])),
      ]
    ),
    .testTarget(
      name: "ObyphCoreTests",
      dependencies: ["ObyphCore"],
      resources: [.copy("Fixtures")]
    ),
  ],
  swiftLanguageModes: [.v6]
)
