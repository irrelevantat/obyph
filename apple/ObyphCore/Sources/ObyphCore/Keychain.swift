#if canImport(Security)
  import Foundation
  import Security

  /// Secrets of this device. They never leave it: not with a backup, and not through iCloud.
  ///
  /// Readable after the first unlock since the start of the device, so that a locked device can
  /// connect again.
  public struct Keychain: Sendable {
    public struct Failure: Error, Equatable { public let status: OSStatus }

    private let service: String

    public init(service: String) { self.service = service }

    private func query(_ name: String) -> [CFString: Any] {
      [
        kSecClass: kSecClassGenericPassword, kSecAttrService: service, kSecAttrAccount: name,
        kSecUseDataProtectionKeychain: true,
      ]
    }

    public func read(_ name: String) throws -> Data? {
      var query = query(name)
      query[kSecReturnData] = true
      var found: CFTypeRef?
      switch SecItemCopyMatching(query as CFDictionary, &found) {
      case errSecSuccess: return found as? Data
      case errSecItemNotFound: return nil
      case let status: throw Failure(status: status)
      }
    }

    public func write(_ data: Data, _ name: String) throws {
      let values: [CFString: Any] = [
        kSecValueData: data,
        kSecAttrAccessible: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly,
      ]
      var status = SecItemUpdate(query(name) as CFDictionary, values as CFDictionary)
      if status == errSecItemNotFound {
        status = SecItemAdd(query(name).merging(values) { $1 } as CFDictionary, nil)
      }
      if status != errSecSuccess { throw Failure(status: status) }
    }

    public func remove(_ name: String) throws {
      let status = SecItemDelete(query(name) as CFDictionary)
      if status != errSecSuccess, status != errSecItemNotFound { throw Failure(status: status) }
    }
  }
#endif
