// The folder the app and its widgets share. Also compiled into the widget itself
// (see mobile/plugins/with-ios-widget.js).
import Foundation

struct HomeApp: Codable, Hashable {
  struct Number: Codable, Hashable {
    var label: String
    var values: [String]
  }
  struct Row: Codable, Hashable {
    var id: String
    var title: String
    var sub: String
    var value: String
    var done: Bool
  }
  struct List: Codable, Hashable {
    var table: String
    var tick: String?
    var rows: [Row]
    var more: Int
  }
  var id: String
  var name: String
  var icon: String
  var from: String
  var numbers: [Number]
  var list: List?
}

struct HomeTap: Codable {
  var key: String
  var app: String
  var table: String
  var row: String
  var field: String
  var value: Bool
}

enum WidgetFiles {
  private static let entitlement = "com.apple.security.application-groups"

  /// AltStore, SideStore and Sideloadly give the shared folder a name of their own when
  /// they sign the app. The signing profile inside the app says which.
  private static var groups: [String] {
    var names: [String] = []
    if let url = Bundle.main.url(forResource: "embedded", withExtension: "mobileprovision"),
       let data = try? Data(contentsOf: url),
       let start = data.range(of: Data("<?xml".utf8)),
       let end = data.range(of: Data("</plist>".utf8)),
       start.lowerBound < end.upperBound,
       let plist = try? PropertyListSerialization.propertyList(from: data[start.lowerBound..<end.upperBound], format: nil) as? [String: Any],
       let rights = plist["Entitlements"] as? [String: Any] {
      names = rights[entitlement] as? [String] ?? []
    }
    names += Bundle.main.object(forInfoDictionaryKey: "ALTAppGroups") as? [String] ?? []
    return names.filter { $0.contains("crewbit") } + ["group.com.crewbit.app"]
  }

  static let folder: URL? = groups.lazy.compactMap { FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: $0) }.first

  private static var appsFile: URL? { folder?.appendingPathComponent("apps.json") }
  private static var tapsFolder: URL? { folder?.appendingPathComponent("taps", isDirectory: true) }

  /// True when something changed.
  static func setApps(_ json: String) -> Bool {
    guard let file = appsFile else { return false }
    let data = Data(json.utf8)
    if (try? Data(contentsOf: file)) == data { return false }
    // Readable by the widget while the phone is locked, once it was unlocked after a restart.
    return (try? data.write(to: file, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])) != nil
  }

  static func apps() -> [HomeApp] {
    guard let file = appsFile, let data = try? Data(contentsOf: file) else { return [] }
    return (try? JSONDecoder().decode([HomeApp].self, from: data)) ?? []
  }

  /// One file for each tap, so the widget and the app never write to the same one.
  static func add(_ tap: HomeTap) {
    guard let folder = tapsFolder, let data = try? JSONEncoder().encode(tap) else { return }
    try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    try? data.write(to: folder.appendingPathComponent("\(tap.key).json"), options: .atomic)
  }

  /// Oldest first: keys start with the time.
  static func taps() -> [HomeTap] {
    guard let folder = tapsFolder, let names = try? FileManager.default.contentsOfDirectory(atPath: folder.path) else { return [] }
    return names.filter { $0.hasSuffix(".json") }.sorted().compactMap { name in
      guard let data = try? Data(contentsOf: folder.appendingPathComponent(name)) else { return nil }
      return try? JSONDecoder().decode(HomeTap.self, from: data)
    }
  }

  static func clearTaps(_ keys: [String]) {
    guard let folder = tapsFolder else { return }
    for key in keys { try? FileManager.default.removeItem(at: folder.appendingPathComponent("\(key).json")) }
  }
}
