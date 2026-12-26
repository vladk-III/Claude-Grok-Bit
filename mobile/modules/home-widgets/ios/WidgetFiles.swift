// The folder the app and its widgets share. Also compiled into the widget itself
// (see mobile/plugins/with-ios-widget.js).
import Foundation

struct HomeApp: Codable, Hashable {
  var id: String
  var name: String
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
  private static func dataFile(_ app: String) -> URL? {
    folder?.appendingPathComponent("app-\(app.filter { $0.isLetter || $0.isNumber || $0 == "_" || $0 == "-" }).json")
  }

  /// `json`: a list of {id, name, data}. True when something changed.
  static func setApps(_ json: String) -> Bool {
    guard let folder, let appsFile, let list = try? JSONSerialization.jsonObject(with: Data(json.utf8)) as? [[String: String]] else { return false }
    var changed = false
    func write(_ data: Data, _ file: URL) {
      if (try? Data(contentsOf: file)) == data { return }
      // Readable by the widget while the phone is locked, once it was unlocked after a restart.
      if (try? data.write(to: file, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])) != nil { changed = true }
    }
    var apps: [HomeApp] = []
    var files: Set<String> = []
    for item in list {
      guard let id = item["id"], let name = item["name"], let data = item["data"], let file = dataFile(id) else { continue }
      write(Data(data.utf8), file)
      apps.append(HomeApp(id: id, name: name))
      files.insert(file.lastPathComponent)
    }
    let encoder = JSONEncoder()
    encoder.outputFormatting = .sortedKeys
    if let data = try? encoder.encode(apps) { write(data, appsFile) }
    for name in (try? FileManager.default.contentsOfDirectory(atPath: folder.path)) ?? [] where name.hasPrefix("app-") && !files.contains(name) {
      try? FileManager.default.removeItem(at: folder.appendingPathComponent(name))
    }
    return changed
  }

  static func apps() -> [HomeApp] {
    guard let file = appsFile, let data = try? Data(contentsOf: file) else { return [] }
    return (try? JSONDecoder().decode([HomeApp].self, from: data)) ?? []
  }

  /// What the widget's program works with; nil until the app has written it.
  static func data(_ app: String) -> String? {
    guard let file = dataFile(app), let data = try? Data(contentsOf: file) else { return nil }
    return String(decoding: data, as: UTF8.self)
  }

  /// A change made in a widget. One file for each, so the widget and the app never write to the same one.
  static func add(key: String, text: String) {
    guard let folder = tapsFolder else { return }
    try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    try? Data(text.utf8).write(to: folder.appendingPathComponent("\(key).json"), options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
  }

  /// Changes the app hasn't stored yet, as a JSON list, oldest first: keys start with the time.
  static func taps() -> String {
    guard let folder = tapsFolder, let names = try? FileManager.default.contentsOfDirectory(atPath: folder.path) else { return "[]" }
    let texts = names.filter { $0.hasSuffix(".json") }.sorted().compactMap { name -> String? in
      guard let data = try? Data(contentsOf: folder.appendingPathComponent(name)), (try? JSONSerialization.jsonObject(with: data)) != nil else { return nil }
      return String(decoding: data, as: UTF8.self)
    }
    return "[\(texts.joined(separator: ","))]"
  }

  static func clearTaps(_ keys: [String]) {
    guard let folder = tapsFolder else { return }
    for key in keys { try? FileManager.default.removeItem(at: folder.appendingPathComponent("\(key).json")) }
  }
}
