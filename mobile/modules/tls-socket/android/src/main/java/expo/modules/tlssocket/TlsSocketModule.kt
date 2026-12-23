package expo.modules.tlssocket

import android.util.Base64
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.net.InetSocketAddress
import java.net.Socket
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicInteger
import javax.net.ssl.SSLSocket
import javax.net.ssl.SSLSocketFactory

/** Encrypted connections to mail servers. The server's certificate must match its name. */
class TlsSocketModule : Module() {
  private val sockets = ConcurrentHashMap<Int, SSLSocket>()
  private val ids = AtomicInteger()
  private val workers = Executors.newCachedThreadPool()

  /** Networking blocks, so each step runs on a worker thread. */
  private fun work(promise: Promise, step: () -> Any?) {
    workers.execute {
      try {
        promise.resolve(step())
      } catch (e: Exception) {
        promise.reject(CodedException("ERR_TLS_SOCKET", e.message ?: e.javaClass.simpleName, e))
      }
    }
  }

  private fun socket(id: Int) = sockets[id] ?: throw IllegalStateException("The connection is closed")

  override fun definition() = ModuleDefinition {
    Name("TlsSocket")

    AsyncFunction("connect") { host: String, port: Int, promise: Promise ->
      work(promise) {
        val plain = Socket()
        try {
          plain.connect(InetSocketAddress(host, port), 15_000)
          val tls = (SSLSocketFactory.getDefault() as SSLSocketFactory).createSocket(plain, host, port, true) as SSLSocket
          tls.sslParameters = tls.sslParameters.apply { endpointIdentificationAlgorithm = "HTTPS" }
          tls.soTimeout = 30_000
          tls.startHandshake()
          ids.incrementAndGet().also { sockets[it] = tls }
        } catch (e: Exception) {
          plain.close()
          throw e
        }
      }
    }

    AsyncFunction("write") { id: Int, base64: String, promise: Promise ->
      work(promise) {
        socket(id).outputStream.apply {
          write(Base64.decode(base64, Base64.NO_WRAP))
          flush()
        }
        null
      }
    }

    /** The next bytes, or null once the server has hung up. */
    AsyncFunction("read") { id: Int, promise: Promise ->
      work(promise) {
        val buffer = ByteArray(32 * 1024)
        val n = socket(id).inputStream.read(buffer)
        if (n < 0) null else Base64.encodeToString(buffer, 0, n, Base64.NO_WRAP)
      }
    }

    AsyncFunction("close") { id: Int, promise: Promise ->
      work(promise) {
        sockets.remove(id)?.close()
        null
      }
    }

    OnDestroy {
      workers.execute { sockets.values.forEach { runCatching { it.close() } } }
      workers.shutdown()
    }
  }
}
