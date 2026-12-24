// Draws the iPhone widget to a picture, in each size, light and dark (macOS, for the build).
import SwiftUI

@main
struct Draw {
  @MainActor static func main() throws {
    let spending = HomeApp(
      id: "spending", name: "Spending", icon: "💸", from: "2026-01-01",
      numbers: [.init(label: "Amount this month", values: ["$69.60"]), .init(label: "Amount today", values: ["$12.50"])],
      list: .init(table: "expenses", tick: nil, rows: [
        .init(id: "1", title: "Lunch", sub: "Food · Dec 24", value: "$12.50", done: false),
        .init(id: "2", title: "Train ticket", sub: "Travel · Dec 23", value: "$27.10", done: false),
        .init(id: "3", title: "Cinema", sub: "Fun · Dec 20", value: "$30.00", done: false),
      ], more: 0))
    let sizes: [(WidgetSize, CGFloat, CGFloat)] = [(.small, 158, 158), (.medium, 338, 158), (.large, 338, 354)]
    let sheet = HStack(spacing: 0) {
      ForEach([ColorScheme.light, .dark], id: \.self) { scheme in
        VStack(spacing: 16) {
          ForEach([HomeApp.sample, spending, nil], id: \.self) { app in
            HStack(alignment: .top, spacing: 16) {
              ForEach(0..<3) { i in
                HomeAppView(app: app, day: .now, size: sizes[i].0)
                  .padding(16)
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
