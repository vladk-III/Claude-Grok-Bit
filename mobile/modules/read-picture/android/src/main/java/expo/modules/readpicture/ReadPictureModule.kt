package expo.modules.readpicture

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.pdf.PdfRenderer
import android.net.Uri
import com.google.android.gms.tasks.Tasks
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.Text
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.util.concurrent.TimeUnit

/** Pages of a document that are read; a letter or a bill has what matters in front. */
private const val PAGES = 10

/** Reads the text in a picture or a PDF, on the phone. */
class ReadPictureModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("ReadPicture")

    AsyncFunction("read") { uri: String, promise: Promise ->
      val context = requireNotNull(appContext.reactContext) { "React Application Context is null" }
      val image = InputImage.fromFilePath(context, Uri.parse(uri))
      val reader = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS)
      reader.process(image)
        .addOnSuccessListener { found -> promise.resolve(lines(found)) }
        .addOnFailureListener { promise.reject("ERR_READ", it.message ?: "The picture can't be read.", it) }
        .addOnCompleteListener { reader.close() }
    }

    AsyncFunction("readPdf") { uri: String, promise: Promise ->
      val context = requireNotNull(appContext.reactContext) { "React Application Context is null" }
      // Page by page, which takes a moment: not on the thread other modules wait for.
      Thread {
        try {
          promise.resolve(pages(context, Uri.parse(uri)))
        } catch (e: SecurityException) {
          promise.reject("ERR_LOCKED", "This PDF has a password, or can't be opened.", e)
        } catch (e: Throwable) {
          promise.reject("ERR_READ", "This PDF can't be read.", e)
        }
      }.start()
    }
  }

  private fun lines(found: Text) = found.textBlocks.sortedBy { it.boundingBox?.top ?: 0 }.joinToString("\n") { it.text }

  /** Each page is drawn and read like a picture, so scanned ones work as well. */
  private fun pages(context: Context, uri: Uri): String {
    val file = requireNotNull(context.contentResolver.openFileDescriptor(uri, "r")) { "No such file" }
    val reader = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS)
    try {
      return file.use {
        PdfRenderer(it).use { pdf ->
          (0 until minOf(pdf.pageCount, PAGES)).joinToString("\n") { n ->
            pdf.openPage(n).use { page ->
              // Sharp enough for small print, and never too big for the phone's memory.
              val scale = 2000f / maxOf(page.width, page.height, 1)
              val picture = Bitmap.createBitmap(maxOf(32, (page.width * scale).toInt()), maxOf(32, (page.height * scale).toInt()), Bitmap.Config.ARGB_8888)
              picture.eraseColor(Color.WHITE)
              page.render(picture, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
              val text = lines(Tasks.await(reader.process(InputImage.fromBitmap(picture, 0)), 60, TimeUnit.SECONDS))
              picture.recycle()
              text
            }
          }
        }
      }
    } finally {
      reader.close()
    }
  }
}
