// An app built by the agents, as a widget on the home screen.
import AppIntents
import SwiftUI
import WidgetKit

@main
struct CrewbitWidget: Widget {
  var body: some WidgetConfiguration {
    AppIntentConfiguration(kind: "CrewbitApp", intent: PickApp.self, provider: Provider()) { entry in
      EntryView(entry: entry)
    }
    .configurationDisplayName("Crewbit app")
    .description("Numbers and entries from an app your agents built.")
    .supportedFamilies([.systemSmall, .systemMedium, .systemLarge])
  }
}

struct EntryView: View {
  @Environment(\.widgetFamily) private var family
  let entry: Entry

  var body: some View {
    HomeAppView(app: entry.app, day: entry.date, size: family == .systemSmall ? .small : family == .systemMedium ? .medium : .large)
      .containerBackground(for: .widget) { Rectangle().fill(Palette.background) }
      .widgetURL(entry.app.flatMap { URL(string: "crewbit://app/\($0.id)") })
  }
}

struct Entry: TimelineEntry {
  let date: Date
  let app: HomeApp?
}

struct Provider: AppIntentTimelineProvider {
  func placeholder(in context: Context) -> Entry { Entry(date: .now, app: .sample) }

  func snapshot(for pick: PickApp, in context: Context) async -> Entry {
    Entry(date: .now, app: chosen(pick) ?? (context.isPreview ? .sample : nil))
  }

  /// One entry for each of the next days, as "today" starts again at midnight.
  func timeline(for pick: PickApp, in context: Context) async -> Timeline<Entry> {
    let app = chosen(pick)
    let calendar = Calendar.current
    let today = calendar.startOfDay(for: .now)
    let days = (1...7).compactMap { calendar.date(byAdding: .day, value: $0, to: today) }
    return Timeline(entries: ([.now] + days).map { Entry(date: $0, app: app) }, policy: .atEnd)
  }

  /// The app picked, as it is now with what was ticked here; the newest one when none was picked.
  private func chosen(_ pick: PickApp) -> HomeApp? {
    let apps = WidgetFiles.apps()
    guard var app = pick.app.map({ choice in apps.first { $0.id == choice.id } }) ?? apps.first else { return nil }
    for tap in WidgetFiles.taps() where tap.app == app.id {
      if let i = app.list?.rows.firstIndex(where: { $0.id == tap.row }) { app.list?.rows[i].done = tap.value }
    }
    return app
  }
}

struct PickApp: WidgetConfigurationIntent {
  static let title: LocalizedStringResource = "Choose an app"
  static let description = IntentDescription("The app this widget shows.")

  @Parameter(title: "App") var app: AppChoice?
}

struct AppChoice: AppEntity {
  static let typeDisplayRepresentation: TypeDisplayRepresentation = "App"
  static let defaultQuery = AppQuery()

  let id: String
  let name: String
  var displayRepresentation: DisplayRepresentation { DisplayRepresentation(title: "\(name)") }

  init(_ app: HomeApp) {
    id = app.id
    name = "\(app.icon) \(app.name)"
  }
}

struct AppQuery: EntityQuery {
  func entities(for ids: [String]) async throws -> [AppChoice] { WidgetFiles.apps().filter { ids.contains($0.id) }.map(AppChoice.init) }
  func suggestedEntities() async throws -> [AppChoice] { WidgetFiles.apps().map(AppChoice.init) }
}
