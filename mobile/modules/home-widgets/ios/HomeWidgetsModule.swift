import ExpoModulesCore
import WidgetKit

/// Hands the apps to their home-screen widgets, and takes in what was ticked there.
public class HomeWidgetsModule: Module {
  public func definition() -> ModuleDefinition {
    Name("HomeWidgets")
    // iOS runs a widget's buttons outside the app, so ticks are picked up when it opens.
    Events("onTap")

    Function("setApps") { (json: String) in
      if WidgetFiles.setApps(json) { WidgetCenter.shared.reloadAllTimelines() }
    }
    Function("taps") { () -> String in
      let data = (try? JSONEncoder().encode(WidgetFiles.taps())) ?? Data("[]".utf8)
      return String(decoding: data, as: UTF8.self)
    }
    Function("clearTaps") { (keys: [String]) in WidgetFiles.clearTaps(keys) }
    Function("available") { () -> Bool in
      guard #available(iOS 17, *), let plugins = Bundle.main.builtInPlugInsURL else { return false }
      return WidgetFiles.folder != nil && FileManager.default.fileExists(atPath: plugins.appendingPathComponent("CrewbitWidget.appex").path)
    }
    Function("pin") { (_: String) -> Bool in false }
  }
}
