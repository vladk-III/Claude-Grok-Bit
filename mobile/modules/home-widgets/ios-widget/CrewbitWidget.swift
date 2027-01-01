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
    .configurationDisplayName("Thingkin app")
    .description("An app your Things built, to use right here.")
    .supportedFamilies([.systemSmall, .systemMedium, .systemLarge])
    .contentMarginsDisabled()
  }
}

struct EntryView: View {
  let entry: Entry

  var body: some View {
    HomeAppView(app: entry.app, screen: entry.screen, family: entry.family)
      .containerBackground(for: .widget) { Rectangle().fill(Palette.background) }
      .widgetURL(entry.app.flatMap { WidgetScreen.address($0.id, for: entry.screen?.asksForApp == true ? "open:add" : "open") })
  }
}

struct Entry: TimelineEntry {
  let date: Date
  let app: HomeApp?
  let screen: WidgetScreen?
  let family: String
}

struct Provider: AppIntentTimelineProvider {
  func placeholder(in context: Context) -> Entry { sample(context) }

  func snapshot(for pick: PickApp, in context: Context) async -> Entry {
    guard let app = chosen(pick) else { return context.isPreview ? sample(context) : entry(nil, .now, context) }
    return entry(app, .now, context)
  }

  /// One entry for each of the next days, as "today" starts again at midnight, and one
  /// for when a widget left halfway goes back to its start.
  func timeline(for pick: PickApp, in context: Context) async -> Timeline<Entry> {
    let app = chosen(pick)
    let calendar = Calendar.current
    let today = calendar.startOfDay(for: .now)
    let days = (1...4).compactMap { calendar.date(byAdding: .day, value: $0, to: today) }
    let dates = ([Date.now, Date.now.addingTimeInterval(11 * 60)] + days).sorted()
    return Timeline(entries: dates.map { entry(app, $0, context) }, policy: .atEnd)
  }

  /// The app picked; the newest one when none was picked.
  private func chosen(_ pick: PickApp) -> HomeApp? {
    let apps = WidgetFiles.apps()
    return pick.app.flatMap { choice in apps.first { $0.id == choice.id } } ?? apps.first
  }

  private func room(_ context: Context) -> CGSize { CGSize(width: context.displaySize.width - 24, height: context.displaySize.height - 2 * HomeAppView.edge) }
  private func family(_ context: Context) -> String { context.family == .systemSmall ? "small" : context.family == .systemMedium ? "medium" : "large" }

  private func entry(_ app: HomeApp?, _ date: Date, _ context: Context) -> Entry {
    let family = family(context)
    let screen = app.flatMap { app in
      WidgetFiles.data(app.id).flatMap { WidgetEngine.screen(app: $0, changes: WidgetFiles.taps(), place: WidgetPlace.get(app.id, family), at: date, size: room(context)) }
    }
    return Entry(date: date, app: app, screen: screen, family: family)
  }

  private func sample(_ context: Context) -> Entry {
    Entry(date: .now, app: .sample, screen: WidgetEngine.screen(app: HomeApp.sampleData, changes: "[]", place: "", at: .now, size: room(context)), family: family(context))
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
    name = app.name
  }
}

struct AppQuery: EntityQuery {
  func entities(for ids: [String]) async throws -> [AppChoice] { WidgetFiles.apps().filter { ids.contains($0.id) }.map(AppChoice.init) }
  func suggestedEntities() async throws -> [AppChoice] { WidgetFiles.apps().map(AppChoice.init) }
}
