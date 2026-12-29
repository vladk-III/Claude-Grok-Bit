// Draws the iPhone widget to a picture, in each size, light and dark, while using it as
// taps would (macOS, for the build).
import SwiftUI

let spendingData = """
{"app":{"id":"spending","name":"Spending","currency":"$","tables":[{"name":"expenses","fields":[{"name":"what","type":"text"},{"name":"amount","type":"money"},{"name":"category","type":"choice","options":["Food","Travel","Fun","Bills"]},{"name":"date","type":"date"}]}],"widgets":[{"kind":"total","table":"expenses","how":"sum","field":"amount","when":"month"},{"kind":"total","table":"expenses","how":"sum","field":"amount","when":"today"},{"kind":"chart","table":"expenses","how":"sum","field":"amount","by":"day"},{"kind":"list","table":"expenses"}]},"rows":{"expenses":[{"id":"1","at":3,"what":"Lunch","amount":12.5,"category":"Food","date":"2026-01-24"},{"id":"2","at":2,"what":"Train ticket","amount":27.1,"category":"Travel","date":"2026-01-23"},{"id":"3","at":1,"what":"Cinema","amount":30,"category":"Fun","date":"2026-01-20"}]},"kept":{},"older":{},"talk":true,"buttons":[{"id":"b1","name":"Usual bills"},{"id":"b2","name":"Where did it go?"}],"marks":[",","."]}
"""
let timerData = """
{"app":{"id":"focus","name":"Focus","currency":"$","tables":[{"name":"sessions","fields":[{"name":"minutes","type":"number"},{"name":"date","type":"date"}]}],"widgets":[{"kind":"timer","table":"sessions","field":"minutes"}]},"rows":{"sessions":[]},"kept":{},"older":{},"marks":[",","."]}
"""

@main
struct Draw {
  @MainActor static func main() throws {
    var parts = DateComponents(year: 2026, month: 1, day: 24, hour: 12)
    parts.calendar = Calendar(identifier: .gregorian)
    let now = parts.date!
    let sizes: [(String, CGFloat, CGFloat)] = [("small", 158, 158), ("medium", 338, 158), ("large", 338, 354)]

    /// The widget after these taps.
    func after(_ app: HomeApp, _ data: String, _ acts: [String], _ size: (String, CGFloat, CGFloat)) -> (HomeApp, WidgetScreen) {
      var place = ""
      var ops: [String] = []
      func changes() -> String { "[\(ops.joined(separator: ","))]" }
      for act in acts {
        guard let done = WidgetEngine.press(app: data, changes: changes(), place: place, act: act, at: now) else { fatalError("\(act) failed") }
        place = done.place
        ops += done.ops.map(\.text)
      }
      guard let screen = WidgetEngine.screen(app: data, changes: changes(), place: place, at: now, size: CGSize(width: size.1 - 24, height: size.2 - 12)) else { fatalError("no screen for \(app.name)") }
      return (app, screen)
    }

    let spending = HomeApp(id: "spending", name: "Spending")
    let added = after(spending, spendingData, ["add", "type:T", "type:e", "type:a", "next", "type:4", "next", "pick:Food", "save"], sizes[2]).1
    guard added.parts.contains(where: { $0.title == "Tea" && $0.value == "$4.00" }) else { fatalError("The entry wasn't added: \(added)") }
    // Its two buttons would leave no room for the chart and the entries.
    let charted = spendingData.replacingOccurrences(of: #"{"id":"b1","name":"Usual bills"},{"id":"b2","name":"Where did it go?"}"#, with: "")
    guard after(spending, charted, [], sizes[2]).1.parts.contains(where: { $0.bars?.count == 7 }) else { fatalError("No chart in the large widget") }
    let flows: [(HomeApp, String, [String])] = [
      (.sample, HomeApp.sampleData, []),
      (spending, spendingData, []),
      (spending, charted, []),
      (spending, spendingData, ["add"]),
      (spending, spendingData, ["add", "type:T", "type:e", "type:a", "next", "type:4", "type:.", "type:5"]),
      (spending, spendingData, ["row:1", "delete"]),
      (HomeApp(id: "focus", name: "Focus"), timerData, ["timer:start"]),
    ]
    let sheet = HStack(spacing: 0) {
      ForEach([ColorScheme.light, .dark], id: \.self) { scheme in
        VStack(spacing: 16) {
          ForEach(0..<flows.count, id: \.self) { f in
            HStack(alignment: .top, spacing: 16) {
              ForEach(0..<3) { i in
                let shown = after(flows[f].0, flows[f].1, flows[f].2, sizes[i])
                HomeAppView(app: shown.0, screen: shown.1, family: sizes[i].0)
                  .frame(width: sizes[i].1, height: sizes[i].2)
                  .background(Rectangle().fill(Palette.background))
                  .clipShape(RoundedRectangle(cornerRadius: 22))
              }
            }
          }
        }
        .padding(24)
        .background(scheme == .dark ? Color.black : Color(white: 0.85))
        .environment(\.colorScheme, scheme)
      }
    }
    let renderer = ImageRenderer(content: sheet)
    guard let image = renderer.cgImage, let png = NSBitmapImageRep(cgImage: image).representation(using: .png, properties: [:]) else { fatalError("Nothing was drawn") }
    try png.write(to: URL(fileURLWithPath: CommandLine.arguments[1]))
  }
}
