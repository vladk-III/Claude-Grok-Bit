import ExpoModulesCore
import ImageIO
import PDFKit
import Vision

/// Reads the text in a picture or a PDF, on the device.
public class ReadPictureModule: Module {
  public func definition() -> ModuleDefinition {
    Name("ReadPicture")

    AsyncFunction("read") { (uri: String) -> String in
      guard let url = URL(string: uri), let source = CGImageSourceCreateWithURL(url as CFURL, nil), let image = CGImageSourceCreateImageAtIndex(source, 0, nil) else {
        throw CantRead()
      }
      return try Self.text(in: image)
    }

    AsyncFunction("readPdf") { (uri: String) -> String in
      guard let url = URL(string: uri), let pdf = PDFDocument(url: url) else { throw CantReadPdf() }
      guard !pdf.isLocked else { throw Locked() }
      return try (0..<min(pdf.pageCount, 10)).compactMap { pdf.page(at: $0) }.map { page in
        // Most have their text in them; a scanned page is read like a picture.
        if let text = page.string, text.trimmingCharacters(in: .whitespacesAndNewlines).count > 20 { return text }
        let size = page.bounds(for: .mediaBox).size
        let scale = 2000 / max(size.width, size.height, 1)
        guard let image = page.thumbnail(of: CGSize(width: size.width * scale, height: size.height * scale), for: .mediaBox).cgImage else { return "" }
        return try Self.text(in: image)
      }.joined(separator: "\n")
    }
  }

  private static func text(in image: CGImage) throws -> String {
    let request = VNRecognizeTextRequest()
    request.recognitionLevel = .accurate
    request.automaticallyDetectsLanguage = true
    try VNImageRequestHandler(cgImage: image).perform([request])
    // Vision counts from the bottom of the picture.
    let lines = (request.results ?? []).sorted { $0.boundingBox.maxY > $1.boundingBox.maxY }
    return lines.compactMap { $0.topCandidates(1).first?.string }.joined(separator: "\n")
  }
}

final class CantRead: Exception {
  override var reason: String { "The picture can't be read." }
}

final class CantReadPdf: Exception {
  override var reason: String { "This PDF can't be read." }
}

final class Locked: Exception {
  override var reason: String { "This PDF has a password." }
}
