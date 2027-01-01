import ExpoModulesCore
import UserNotifications
import WidgetKit

/// Hands the apps to their home-screen widgets, and takes in what was changed there.
public class HomeWidgetsModule: Module {
  public func definition() -> ModuleDefinition {
    Name("HomeWidgets")
    // iOS runs a widget's buttons outside the app, so changes are picked up when it opens.
    Events("onTap")

    Function("setApps") { (json: String) in
      if WidgetFiles.setApps(json) { WidgetCenter.shared.reloadAllTimelines() }
    }
    Function("taps") { () -> String in WidgetFiles.taps() }
    Function("clearTaps") { (keys: [String]) in WidgetFiles.clearTaps(keys) }
    Function("available") { () -> Bool in
      guard #available(iOS 17, *), let plugins = Bundle.main.builtInPlugInsURL else { return false }
      return WidgetFiles.folder != nil && FileManager.default.fileExists(atPath: plugins.appendingPathComponent("CrewbitWidget.appex").path)
    }
    Function("pin") { (_: String) -> Bool in false }
    Function("remind") { (json: String) in Self.remind(json) }
  }

  /// `json`: a list of {id, title, text, at}, soonest first. An iPhone keeps 64 at most, and
  /// they are worked out again whenever Thingkin runs.
  private static func remind(_ json: String) {
    guard let list = try? JSONSerialization.jsonObject(with: Data(json.utf8)) as? [[String: Any]] else { return }
    let center = UNUserNotificationCenter.current()
    let prefix = "crewbit-reminder-"
    center.getPendingNotificationRequests { waiting in
      center.removePendingNotificationRequests(withIdentifiers: waiting.map(\.identifier).filter { $0.hasPrefix(prefix) })
      guard !list.isEmpty else { return }
      center.requestAuthorization(options: [.alert, .sound]) { allowed, _ in
        guard allowed else { return }
        for item in list.prefix(60) {
          guard let id = item["id"] as? String, let title = item["title"] as? String, let at = item["at"] as? Double else { continue }
          let content = UNMutableNotificationContent()
          content.title = title
          content.body = item["text"] as? String ?? ""
          content.sound = .default
          let date = Calendar.current.dateComponents([.year, .month, .day, .hour, .minute], from: Date(timeIntervalSince1970: at / 1000))
          center.add(UNNotificationRequest(identifier: prefix + id, content: content, trigger: UNCalendarNotificationTrigger(dateMatching: date, repeats: false)))
        }
      }
    }
  }
}
