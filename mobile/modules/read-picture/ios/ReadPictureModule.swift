import ExpoModulesCore
import ImageIO
import Vision

/// Reads the text in a picture, on the device.
public class ReadPictureModule: Module {
  public func definition() -> ModuleDefinition {
    Name("ReadPicture")

    AsyncFunction("read") { (uri: String) -> String in
      guard let url = URL(string: uri), let source = CGImageSourceCreateWithURL(url as CFURL, nil), let image = CGImageSourceCreateImageAtIndex(source, 0, nil) else {
        throw CantRead()
      }
      let request = VNRecognizeTextRequest()
      request.recognitionLevel = .accurate
      request.automaticallyDetectsLanguage = true
      try VNImageRequestHandler(cgImage: image).perform([request])
      // Vision counts from the bottom of the picture.
      let lines = (request.results ?? []).sorted { $0.boundingBox.maxY > $1.boundingBox.maxY }
      return lines.compactMap { $0.topCandidates(1).first?.string }.joined(separator: "\n")
    }
  }
}

final class CantRead: Exception {
  override var reason: String { "The picture can't be read." }
}
