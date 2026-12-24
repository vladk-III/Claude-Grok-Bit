// What the widget looks like. Kept apart from the widget so the build can draw it to a picture.
import AppIntents
import SwiftUI

enum Palette {
  // The same colours as mobile/src/ui.tsx, light and dark.
  static let background = both(0xFFFFFF, 0x17181B)
  static let text = both(0x18181B, 0xEDEDEF)
  static let muted = both(0x5F6068, 0xA0A2A9)
  static let accent = both(0xC2410C, 0xFB923C)

  private static func both(_ light: UInt32, _ dark: UInt32) -> Pair { Pair(light: color(light), dark: color(dark)) }
  private static func color(_ hex: UInt32) -> Color {
    Color(red: Double(hex >> 16 & 255) / 255, green: Double(hex >> 8 & 255) / 255, blue: Double(hex & 255) / 255)
  }

  struct Pair: ShapeStyle {
    let light: Color
    let dark: Color
    func resolve(in environment: EnvironmentValues) -> Color.Resolved { (environment.colorScheme == .dark ? dark : light).resolve(in: environment) }
  }
}

enum WidgetSize {
  case small, medium, large
  var numbers: Int { self == .small ? 1 : 3 }
  /// Rows that fit below the numbers.
  func rows(withNumbers: Bool) -> Int {
    switch self {
    case .small: return withNumbers ? 1 : 3
    case .medium: return withNumbers ? 1 : 3
    case .large: return withNumbers ? 6 : 8
    }
  }
}

struct HomeAppView: View {
  let app: HomeApp?
  let day: Date
  let size: WidgetSize

  var body: some View {
    VStack(alignment: .leading, spacing: 8) {
      if let app {
        header(app)
        if !app.numbers.isEmpty { numbers(app) }
        if let list = app.list {
          rows(app, list)
        } else if app.numbers.isEmpty {
          Text("Tap to open").font(.footnote).foregroundStyle(Palette.muted)
        }
      } else {
        Text("⚡ Crewbit").font(.subheadline.weight(.semibold)).foregroundStyle(Palette.text)
        Text("Ask your agents to build an app. It shows up here.").font(.footnote).foregroundStyle(Palette.muted)
      }
      Spacer(minLength: 0)
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
  }

  private func header(_ app: HomeApp) -> some View {
    HStack {
      Text("\(app.icon) \(app.name)").font(.subheadline.weight(.semibold)).foregroundStyle(Palette.text).lineLimit(1)
      Spacer(minLength: 4)
      // The small size can only be tapped as a whole.
      if app.list != nil, size != .small, let url = URL(string: "crewbit://app/\(app.id)?add=1") {
        Link(destination: url) {
          Image(systemName: "plus").font(.body.weight(.semibold)).foregroundStyle(Palette.accent).frame(width: 32, height: 24)
        }
        .accessibilityLabel("Add to \(app.name)")
      }
    }
  }

  private func numbers(_ app: HomeApp) -> some View {
    HStack(alignment: .top, spacing: 12) {
      ForEach(app.numbers.prefix(size.numbers), id: \.label) { number in
        VStack(alignment: .leading, spacing: 0) {
          Text(value(number, from: app.from)).font(.title2.weight(.semibold)).foregroundStyle(Palette.text).minimumScaleFactor(0.6)
          Text(number.label).font(.caption).foregroundStyle(Palette.muted)
        }
        .lineLimit(1)
        .frame(maxWidth: .infinity, alignment: .leading)
      }
    }
  }

  private func value(_ number: HomeApp.Number, from: String) -> String {
    let parts = from.split(separator: "-").compactMap { Int($0) }
    let calendar = Calendar(identifier: .gregorian)
    guard parts.count == 3, let last = number.values.indices.last,
          let start = calendar.date(from: DateComponents(year: parts[0], month: parts[1], day: parts[2])) else { return "–" }
    let days = calendar.dateComponents([.day], from: start, to: calendar.startOfDay(for: day)).day ?? 0
    return number.values[min(max(days, 0), last)]
  }

  @ViewBuilder private func rows(_ app: HomeApp, _ list: HomeApp.List) -> some View {
    if list.rows.isEmpty {
      Text("Nothing here yet.").font(.footnote).foregroundStyle(Palette.muted)
    }
    ForEach(list.rows.prefix(size.rows(withNumbers: !app.numbers.isEmpty)), id: \.id) { row in
      HStack(spacing: 8) {
        if let field = list.tick {
          Button(intent: Tick(HomeTap(key: "", app: app.id, table: list.table, row: row.id, field: field, value: !row.done))) {
            Image(systemName: row.done ? "checkmark.square.fill" : "square").font(.title3).foregroundStyle(row.done ? Palette.accent : Palette.muted)
          }
          .buttonStyle(.plain)
          .accessibilityLabel("\(row.done ? "Untick" : "Tick") \(row.title)")
        }
        VStack(alignment: .leading, spacing: 0) {
          Text(row.title).font(.subheadline).strikethrough(row.done).foregroundStyle(row.done ? Palette.muted : Palette.text)
          if size == .large, !row.sub.isEmpty { Text(row.sub).font(.caption).foregroundStyle(Palette.muted) }
        }
        Spacer(minLength: 4)
        if size != .small { Text(row.value).font(.subheadline).monospacedDigit().foregroundStyle(Palette.text) }
      }
      .lineLimit(1)
    }
  }
}

/// Ticks a row without opening the app, which stores it the next time it runs.
struct Tick: AppIntent {
  static let title: LocalizedStringResource = "Tick an entry"
  static let isDiscoverable = false

  @Parameter(title: "App") var app: String
  @Parameter(title: "Table") var table: String
  @Parameter(title: "Entry") var row: String
  @Parameter(title: "Field") var field: String
  @Parameter(title: "Done") var value: Bool

  init() {}
  init(_ tap: HomeTap) {
    app = tap.app
    table = tap.table
    row = tap.row
    field = tap.field
    value = tap.value
  }

  func perform() async throws -> some IntentResult {
    let time = String(format: "%015.0f", Date().timeIntervalSince1970 * 1000)
    WidgetFiles.add(HomeTap(key: "\(time)-\(UUID().uuidString)", app: app, table: table, row: row, field: field, value: value))
    return .result()
  }
}

extension HomeApp {
  /// Shown while choosing a widget.
  static let sample = HomeApp(
    id: "sample", name: "Shopping", icon: "🛒", from: "2026-01-01",
    numbers: [Number(label: "Items in total", values: ["3"])],
    list: List(table: "items", tick: "bought", rows: [
      Row(id: "1", title: "Bread", sub: "Bakery", value: "1", done: false),
      Row(id: "2", title: "Apples", sub: "Market", value: "6", done: false),
      Row(id: "3", title: "Milk", sub: "", value: "2", done: true),
    ], more: 0))
}
