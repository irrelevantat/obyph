import Foundation
import ObyphCore
import UserNotifications

#if canImport(AlarmKit)
  import AlarmKit
  import SwiftUI
#endif

/// An alarm of the system in the near future that a running app keeps pushing back. If the app gets
/// suspended or ends, nobody pushes it back, and it goes off.
///
/// Runs two versions next to each other to compare them: a notification, which Focus and the silent
/// switch can hold back, and on iOS 26 and later an alarm of AlarmKit, which they cannot.
@MainActor
final class DeadMan {
  static let notificationDelay = 20.0
  static let alarmDelay = 45.0
  private static let notificationInterval = 5.0
  private static let alarmInterval = 15.0
  private static let notificationId = "deadman"

  private let log: EventLog
  private var lastNotification = -Double.infinity
  private var lastAlarm = -Double.infinity
  private var alarmId: UUID?
  private var usesAlarm = false
  private var isArmed = false
  private var isScheduling = false
  private(set) var pushes = 0

  init(log: EventLog) { self.log = log }

  /// Asks for permission. Belongs behind a tap.
  func prepare() async {
    let center = UNUserNotificationCenter.current()
    do {
      let granted = try await center.requestAuthorization(options: [.alert, .sound])
      let settings = await center.notificationSettings()
      log.add(
        "notifications \(granted ? "allowed" : "denied"), time sensitive "
          + (settings.timeSensitiveSetting == .enabled ? "on" : "off"))
    } catch { log.add("notifications failed: \(error)") }
    #if canImport(AlarmKit)
      if #available(iOS 26, *) {
        do {
          let state = try await AlarmManager.shared.requestAuthorization()
          usesAlarm = state == .authorized
          // Left over from an app that was killed.
          for alarm in try AlarmManager.shared.alarms { try AlarmManager.shared.cancel(id: alarm.id) }
          log.add("AlarmKit \(state)")
        } catch { log.add("AlarmKit failed: \(error)") }
      }
    #endif
  }

  /// Belongs into every healthy check.
  func push(now: Double) async {
    isArmed = true
    guard !isScheduling else { return }
    isScheduling = true
    defer { isScheduling = false }
    if now - lastNotification >= Self.notificationInterval {
      lastNotification = now
      await pushNotification()
    }
    if usesAlarm, now - lastAlarm >= Self.alarmInterval {
      lastAlarm = now
      await pushAlarm()
    }
    pushes += 1
    // Stopped while a step above was waiting.
    if !isArmed { cancel() }
  }

  /// Only for stopping on purpose.
  func cancel() {
    isArmed = false
    lastNotification = -.infinity
    lastAlarm = -.infinity
    let center = UNUserNotificationCenter.current()
    center.removePendingNotificationRequests(withIdentifiers: [Self.notificationId])
    #if canImport(AlarmKit)
      if #available(iOS 26, *), let alarmId {
        try? AlarmManager.shared.cancel(id: alarmId)
        self.alarmId = nil
      }
    #endif
  }

  private func pushNotification() async {
    let content = UNMutableNotificationContent()
    content.title = "Überwachung unterbrochen"
    content.body = "obyph läuft nicht mehr. Öffne die App."
    content.sound = Alerts.sound
    content.interruptionLevel = .timeSensitive
    // The same identifier replaces the earlier one.
    let request = UNNotificationRequest(
      identifier: Self.notificationId, content: content,
      trigger: UNTimeIntervalNotificationTrigger(
        timeInterval: Self.notificationDelay, repeats: false))
    do { try await UNUserNotificationCenter.current().add(request) } catch {
      log.add("dead man: notification failed: \(error)")
    }
  }

  private func pushAlarm() async {
    #if canImport(AlarmKit)
      guard #available(iOS 26, *) else { return }
      let title: LocalizedStringResource = "Überwachung unterbrochen"
      let alert: AlarmPresentation.Alert
      if #available(iOS 26.1, *) {
        alert = .init(title: title)
      } else {
        alert = .init(
          title: title,
          stopButton: .init(text: "Aus", textColor: .white, systemImageName: "stop.circle"))
      }
      let id = UUID()
      do {
        _ = try await AlarmManager.shared.schedule(
          id: id,
          configuration: .alarm(
            schedule: .fixed(.now + Self.alarmDelay),
            attributes: AlarmAttributes<NoMetadata>(
              presentation: AlarmPresentation(alert: alert), metadata: nil, tintColor: .red)))
        // First the new one, then the old one goes. There is never a moment without an alarm.
        if let alarmId { try AlarmManager.shared.cancel(id: alarmId) }
        alarmId = id
      } catch { log.add("dead man: AlarmKit failed: \(error)") }
    #endif
  }
}

#if canImport(AlarmKit)
  @available(iOS 26, *)
  nonisolated struct NoMetadata: AlarmMetadata {}
#endif

/// The notification for an alarm while the app still runs.
@MainActor
final class Alerts: NSObject, UNUserNotificationCenterDelegate {
  private nonisolated static let category = "alarm"
  private nonisolated static let acknowledge = "acknowledge"
  private static let id = "loss"
  var onAcknowledge: (() -> Void)?

  /// The siren as a file. The system wants less than 30 seconds.
  static let sound: UNNotificationSound = {
    let folder = URL.libraryDirectory.appending(path: "Sounds")
    let file = folder.appending(path: "loss.wav")
    do {
      try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
      try AlarmTone(.loss).waveFile(repetitions: 19).write(to: file)
      return UNNotificationSound(named: UNNotificationSoundName("loss.wav"))
    } catch { return .default }
  }()

  override init() {
    super.init()
    let center = UNUserNotificationCenter.current()
    center.delegate = self
    center.setNotificationCategories([
      UNNotificationCategory(
        identifier: Self.category,
        actions: [UNNotificationAction(identifier: Self.acknowledge, title: "Alarm ausschalten")],
        intentIdentifiers: [])
    ])
  }

  /// Without a sound of its own, because the app plays the siren.
  func show(_ title: String, _ body: String) {
    let content = UNMutableNotificationContent()
    content.title = title
    content.body = body
    content.categoryIdentifier = Self.category
    content.interruptionLevel = .timeSensitive
    UNUserNotificationCenter.current().add(
      UNNotificationRequest(identifier: Self.id, content: content, trigger: nil))
  }

  func remove() {
    UNUserNotificationCenter.current().removeDeliveredNotifications(withIdentifiers: [Self.id])
  }

  private func acknowledged() { onAcknowledge?() }

  // Not the async versions of these methods. They would report back on another thread, and UIKit
  // insists on the main thread.
  nonisolated func userNotificationCenter(
    _: UNUserNotificationCenter, didReceive response: UNNotificationResponse,
    withCompletionHandler done: @escaping () -> Void
  ) {
    let isAcknowledged = response.actionIdentifier == Self.acknowledge
    nonisolated(unsafe) let done = done
    DispatchQueue.main.async {
      if isAcknowledged { self.acknowledged() }
      done()
    }
  }

  nonisolated func userNotificationCenter(
    _: UNUserNotificationCenter, willPresent _: UNNotification,
    withCompletionHandler done: @escaping (UNNotificationPresentationOptions) -> Void
  ) { done([.banner, .list, .sound]) }
}
