// What the widget looks like. Kept apart from the widget so the build can draw it to a picture.
import AppIntents
import SwiftUI

enum Palette {
  // The same colours as mobile/src/ui.tsx, light and dark.
  static let background = both(0xFFFFFF, 0x000000)
  static let text = both(0x000000, 0xFFFFFF)
  static let muted = both(0x565656, 0xABABAB)
  static let accent = both(0x000000, 0xFFFFFF)
  static let onAccent = both(0xFFFFFF, 0x000000)
  static let danger = both(0xC01818, 0xFF7272)
  static let key = both(0xF0F0F0, 0x1C1C1C)
  static let keyOn = both(0xD9D9D9, 0x454545)
  static let bar = both(0x6E6E6E, 0x8E8E8E)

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

struct HomeAppView: View {
  /// Space above and below the parts; the program is told the height without it.
  static let edge: CGFloat = 6

  let app: HomeApp?
  let screen: WidgetScreen?
  /// Which widget this is: "small", "medium" or "large".
  let family: String

  private var compact: Bool { screen?.small ?? false }
  private func high(_ part: String) -> CGFloat {
    // The same as HEIGHT in shared/src/apps/widget.ts.
    switch part {
    case "head": return compact ? 32 : 48
    case "numbers", "clock": return compact ? 40 : 52
    case "chart": return compact ? 72 : 92
    case "row": return compact ? 32 : 44
    case "keys": return compact ? 32 : 48
    case "big": return compact ? 28 : 40
    default: return compact ? 24 : 32
    }
  }

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      if let app, let screen {
        ForEach(Array(screen.parts.enumerated()), id: \.offset) { _, part in
          draw(part, app).frame(maxWidth: .infinity).frame(height: high(part.part))
        }
        if screen.opens { Spacer(minLength: 0) } else { still(app) { Color.clear } }
      } else {
        VStack(alignment: .leading, spacing: 8) {
          Text("Thingkin").font(.subheadline.weight(.semibold)).foregroundStyle(Palette.text)
          Text(app == nil ? "Ask your Things to build an app. It shows up here." : "Open Thingkin once to show your app here.").font(.footnote).foregroundStyle(Palette.muted)
          Spacer(minLength: 0)
        }
        .padding(.horizontal, 16)
        .padding(.top, 10)
      }
    }
    .padding(.vertical, Self.edge)
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
  }

  /// Anything in a widget that isn't a button opens the app, so what only shows something is a button that does nothing.
  @ViewBuilder private func still<V: View>(_ app: HomeApp, @ViewBuilder _ content: () -> V) -> some View {
    if screen?.opens == true {
      content()
    } else {
      Button(intent: Press(app: app.id, family: family, act: "stay")) {
        content().frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading).contentShape(Rectangle())
      }
      .buttonStyle(.plain)
      .accessibilityHidden(true)
    }
  }

  @ViewBuilder private func button<V: View>(_ act: String, _ app: HomeApp, @ViewBuilder _ content: () -> V) -> some View {
    let label = content().frame(maxWidth: .infinity, maxHeight: .infinity).contentShape(Rectangle())
    if act == "stay" {
      still(app) { label }
    } else if act.hasPrefix("open") || act == "talk" || act.hasPrefix("run:") {
      // The small size has no links; there it's the widget's own address (see CrewbitWidget.swift).
      if family != "small", let url = WidgetScreen.address(app.id, for: act) {
        Link(destination: url) { label }
      } else {
        label
      }
    } else {
      Button(intent: Press(app: app.id, family: family, act: act)) { label }.buttonStyle(.plain)
    }
  }

  @ViewBuilder private func draw(_ part: WidgetScreen.Part, _ app: HomeApp) -> some View {
    switch part.part {
    case "head": head(part, app)
    case "numbers":
      still(app) {
        HStack(alignment: .top, spacing: 12) {
          ForEach(Array((part.items ?? []).enumerated()), id: \.offset) { _, n in number(Text(n.value), n.label) }
        }
        .padding(.horizontal, 16)
      }
      .accessibilityHidden(false)
    case "chart":
      still(app) { chart(part) }
        .accessibilityHidden(false)
        .accessibilityElement()
        .accessibilityLabel("\(part.title ?? ""): " + (part.bars ?? []).map { "\($0.label) \($0.value)" }.joined(separator: ", "))
    case "row": row(part, app)
    case "keys":
      HStack(spacing: 4) { ForEach(Array((part.keys ?? []).enumerated()), id: \.offset) { _, k in key(k, app) } }
        .padding(.horizontal, 12)
        .padding(.vertical, 2)
    case "clock":
      HStack(spacing: 8) {
        still(app) {
          number(part.since.map { Text(Date(timeIntervalSince1970: $0 / 1000), style: .timer) } ?? Text(part.text ?? ""), part.label ?? "")
        }
        HStack(spacing: 4) { ForEach(Array((part.keys ?? []).enumerated()), id: \.offset) { _, k in key(k, app) } }.frame(height: compact ? 30 : 38)
      }
      .padding(.leading, 16)
      .padding(.trailing, 12)
    case "big":
      still(app) { Text(part.text ?? "").font(compact ? .title3 : .title).monospacedDigit().foregroundStyle(Palette.text).lineLimit(1).truncationMode(.head).padding(.horizontal, 16) }
    default:
      still(app) { Text(part.text ?? "").font(.footnote).foregroundStyle(Palette.muted).lineLimit(1).padding(.horizontal, 16) }
    }
  }

  private func number(_ value: Text, _ label: String) -> some View {
    VStack(alignment: .leading, spacing: 0) {
      value.font((compact ? Font.headline : Font.title3).weight(.semibold)).monospacedDigit().foregroundStyle(Palette.text).minimumScaleFactor(0.6)
      Text(label).font(.caption).foregroundStyle(Palette.muted)
    }
    .lineLimit(1)
    .frame(maxWidth: .infinity, alignment: .leading)
  }

  private func chart(_ part: WidgetScreen.Part) -> some View {
    VStack(alignment: .leading, spacing: 6) {
      HStack(spacing: 8) {
        Text(part.title ?? "").foregroundStyle(Palette.muted)
        Spacer(minLength: 0)
        Text(part.value ?? "").fontWeight(.semibold).monospacedDigit().foregroundStyle(Palette.text).layoutPriority(1)
      }
      .font(.caption)
      .lineLimit(1)
      HStack(spacing: 0) {
        ForEach(Array((part.bars ?? []).enumerated()), id: \.offset) { _, b in
          VStack(spacing: 3) {
            GeometryReader { space in
              UnevenRoundedRectangle(topLeadingRadius: 4, topTrailingRadius: 4)
                .fill(b.on == true ? Palette.accent : Palette.bar)
                .frame(height: space.size.height * b.high / 100)
                .frame(maxHeight: .infinity, alignment: .bottom)
            }
            .padding(.horizontal, 6)
            Text(b.label).font(.caption2).foregroundStyle(Palette.muted).lineLimit(1)
          }
          .frame(maxWidth: .infinity)
        }
      }
    }
    .padding(.horizontal, 16)
    .padding(.bottom, 6)
  }

  private func head(_ part: WidgetScreen.Part, _ app: HomeApp) -> some View {
    HStack(spacing: 0) {
      if let back = part.back {
        button(back, app) { image("back").foregroundStyle(Palette.muted) }.frame(width: 40).accessibilityLabel("Back")
      }
      let title = Text(part.title ?? "").font(.subheadline.weight(.semibold)).foregroundStyle(Palette.text).lineLimit(1)
        .frame(maxWidth: .infinity, alignment: .leading).padding(.leading, part.back == nil ? 16 : 0)
      if let act = part.act { button(act, app) { title } } else { still(app) { title } }
      ForEach(Array((part.keys ?? []).enumerated()), id: \.offset) { _, k in
        button(k.act, app) {
          image(k.icon ?? "").foregroundStyle(k.look == "main" ? Palette.accent : Palette.muted)
        }
        .frame(width: 40)
        .accessibilityLabel(k.text)
      }
    }
    .padding(.trailing, 6)
  }

  private func row(_ part: WidgetScreen.Part, _ app: HomeApp) -> some View {
    HStack(spacing: 0) {
      if let tick = part.tick {
        button(tick.act, app) {
          Image(systemName: tick.on ? "checkmark.square.fill" : "square").font(compact ? .body : .title3).foregroundStyle(tick.on ? Palette.accent : Palette.muted)
        }
        .frame(width: 34)
        .accessibilityLabel("\(tick.on ? "Untick" : "Tick") \(part.title ?? "")")
      }
      button(part.act ?? "stay", app) {
        HStack(spacing: 8) {
          VStack(alignment: .leading, spacing: 0) {
            Text(part.title ?? "").font(compact ? .footnote : .subheadline).strikethrough(part.done ?? false).foregroundStyle(part.done == true ? Palette.muted : Palette.text)
            if let sub = part.sub, !sub.isEmpty { Text(sub).font(.caption2).foregroundStyle(part.late == true ? Palette.danger : Palette.muted) }
          }
          Spacer(minLength: 4)
          Text(part.value ?? "").font(compact ? .footnote : .subheadline).monospacedDigit().foregroundStyle(Palette.text)
        }
        .lineLimit(1)
      }
    }
    .padding(.leading, part.tick == nil ? 16 : 9)
    .padding(.trailing, 16)
  }

  private func key(_ k: WidgetScreen.Key, _ app: HomeApp) -> some View {
    button(k.act, app) {
      Group {
        if let icon = k.icon { image(icon) } else { Text(k.text).font(.subheadline).lineLimit(1).minimumScaleFactor(0.7) }
      }
      .foregroundStyle(k.look == "main" ? Palette.onAccent : k.look == "on" ? Palette.accent : k.look == "danger" ? Palette.danger : k.look == "quiet" ? Palette.muted : Palette.text)
      .frame(maxWidth: .infinity, maxHeight: .infinity)
      .background(k.look == "main" ? Palette.accent : k.look == "on" ? Palette.keyOn : Palette.key, in: RoundedRectangle(cornerRadius: 8))
    }
    .accessibilityLabel(k.text)
  }

  private func image(_ name: String) -> some View {
    let names = ["add": "plus", "back": "chevron.left", "next": "chevron.right", "done": "checkmark", "up": "chevron.up", "down": "chevron.down", "erase": "delete.left", "delete": "trash", "mic": "mic", "filter": "line.3.horizontal.decrease"]
    return Image(systemName: names[name] ?? "circle").font(.subheadline.weight(.semibold))
  }
}

extension WidgetScreen {
  /// iPhones let nothing listen or be typed over the home screen, so agents help inside the app there.
  static func address(_ app: String, for act: String) -> URL? {
    let how = act == "open:add" ? "?add=1" : act == "talk" ? "?talk=1" : act.hasPrefix("run:") ? "?run=\(act.dropFirst(4))" : ""
    return URL(string: "crewbit://app/\(app)\(how)")
  }
  /// Whether the text to add can only be typed in the app.
  var asksForApp: Bool { parts.contains { $0.keys?.contains { $0.act == "open:add" } ?? false } }
}

/// Where someone is within a widget. iOS doesn't say which widget a button was on, so
/// two of the same app and size move together.
enum WidgetPlace {
  static func get(_ app: String, _ family: String) -> String { UserDefaults.standard.string(forKey: "place-\(app)-\(family)") ?? "" }
  static func set(_ place: String, _ app: String, _ family: String) { UserDefaults.standard.set(place, forKey: "place-\(app)-\(family)") }
}

/// A tap in the widget, carried out without opening the app, which stores the change the next time it runs.
struct Press: AppIntent {
  static let title: LocalizedStringResource = "Use a widget"
  static let isDiscoverable = false

  @Parameter(title: "App") var app: String
  @Parameter(title: "Size") var family: String
  @Parameter(title: "Button") var act: String

  init() {}
  init(app: String, family: String, act: String) {
    self.app = app
    self.family = family
    self.act = act
  }

  func perform() async throws -> some IntentResult {
    if act != "stay", let data = WidgetFiles.data(app),
       let done = WidgetEngine.press(app: data, changes: WidgetFiles.taps(), place: WidgetPlace.get(app, family), act: act, at: .now) {
      for op in done.ops { WidgetFiles.add(key: op.key, text: op.text) }
      WidgetPlace.set(done.place, app, family)
    }
    return .result()
  }
}

extension HomeApp {
  /// Shown while choosing a widget.
  static let sample = HomeApp(id: "sample", name: "Shopping")
  static let sampleData = """
  {"app":{"id":"sample","name":"Shopping","currency":"$","tables":[{"name":"items","fields":[{"name":"item","type":"text"},{"name":"shop","type":"choice","options":["Bakery","Market"]},{"name":"number","type":"number"},{"name":"bought","type":"yesno"}]}],"widgets":[{"kind":"total","table":"items","how":"count","when":"all"},{"kind":"list","table":"items"}]},"rows":{"items":[{"id":"1","at":3,"item":"Bread","shop":"Bakery","number":1,"bought":false},{"id":"2","at":2,"item":"Apples","shop":"Market","number":6,"bought":false},{"id":"3","at":1,"item":"Milk","shop":null,"number":2,"bought":true}]},"kept":{},"older":{},"marks":[",","."]}
  """
}
