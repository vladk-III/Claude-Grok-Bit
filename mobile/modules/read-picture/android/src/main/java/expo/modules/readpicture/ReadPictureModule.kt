package expo.modules.readpicture

import android.net.Uri
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** Reads the text in a picture, on the phone. */
class ReadPictureModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("ReadPicture")

    AsyncFunction("read") { uri: String, promise: Promise ->
      val context = requireNotNull(appContext.reactContext) { "React Application Context is null" }
      val image = InputImage.fromFilePath(context, Uri.parse(uri))
      val reader = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS)
      reader.process(image)
        .addOnSuccessListener { found ->
          promise.resolve(found.textBlocks.sortedBy { it.boundingBox?.top ?: 0 }.joinToString("\n") { it.text })
        }
        .addOnFailureListener { promise.reject("ERR_READ", it.message ?: "The picture can't be read.", it) }
        .addOnCompleteListener { reader.close() }
    }
  }
}
