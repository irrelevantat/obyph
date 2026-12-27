import Foundation

@testable import ObyphCore

/// Output of the original JavaScript code. See `apple/tools/generate-vectors.mjs`.
let vectors: JSON = {
  let url = Bundle.module.url(forResource: "Fixtures/vectors", withExtension: "json")!
  return JSON(parsing: [UInt8](try! Data(contentsOf: url)))!
}()

/// Tests should fail loudly if the shape of the vectors is not what they expect.
extension JSON {
  func at(_ key: String) -> JSON { self[key]! }
  var string: String { stringValue! }
  var number: Double { numberValue! }
  var list: [JSON] { arrayValue! }
  /// Bytes as standard base64.
  var bytes: Data { Data(base64Encoded: string)! }
  var orNil: JSON? { self == .null ? nil : self }
}
