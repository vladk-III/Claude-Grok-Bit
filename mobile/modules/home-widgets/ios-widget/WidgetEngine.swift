// What a widget shows and what a tap does is worked out by a small JavaScript program
// (shared/src/apps/widget.ts), the same one on Android and iPhone, run here without the app.
import Foundation
import JavaScriptCore

/// See WidgetView in shared/src/apps/widget.ts.
struct WidgetScreen: Decodable {
  struct Key: Decodable {
    var text: String
    var act: String
    var look: String?
    var icon: String?
  }
  struct Number: Decodable {
    var value: String
    var label: String
  }
  struct Bar: Decodable {
    var label: String
    var high: Double
    var value: String
    var on: Bool?
  }
  struct Tick: Decodable {
    var on: Bool
    var act: String
  }
  struct Part: Decodable {
    var part: String
    var title: String?
    var act: String?
    var back: String?
    var keys: [Key]?
    var items: [Number]?
    var bars: [Bar]?
    var sub: String?
    var value: String?
    var done: Bool?
    var late: Bool?
    var tick: Tick?
    var text: String?
    var label: String?
    /// Milliseconds since 1970 a running clock counts from.
    var since: Double?
  }
  var small: Bool
  var parts: [Part]
  var opens: Bool
}

enum WidgetEngine {
  struct Pressed: Decodable {
    struct Op: Decodable {
      var key: String
      var text: String
    }
    var place: String
    var ops: [Op]
  }

  private static let lock = NSLock()
  private static let context: JSContext? = {
    let context = JSContext()
    context?.evaluateScript(widgetEngineCode)
    return context
  }()

  private static func call<T: Decodable>(_ function: String, _ arguments: [String]) -> T? {
    lock.lock()
    defer { lock.unlock() }
    guard let context else { return nil }
    context.exception = nil
    let result = context.objectForKeyedSubscript(function)?.call(withArguments: arguments)
    if let problem = context.exception {
      NSLog("Thingkin widget: %@ failed: %@", function, problem.toString() ?? "")
      return nil
    }
    guard let text = result?.toString() else { return nil }
    return try? JSONDecoder().decode(T.self, from: Data(text.utf8))
  }

  private static func milliseconds(_ date: Date) -> String { String(format: "%.0f", date.timeIntervalSince1970 * 1000) }

  static func screen(app: String, changes: String, place: String, at date: Date, size: CGSize) -> WidgetScreen? {
    let env = "{\"now\":\(milliseconds(date)),\"width\":\(Int(size.width)),\"height\":\(Int(size.height)),\"typing\":\"keys\"}"
    return call("crewbitView", [app, changes, place, env])
  }

  static func press(app: String, changes: String, place: String, act: String, at date: Date) -> Pressed? {
    call("crewbitPress", [app, changes, place, act, milliseconds(date)])
  }
}
