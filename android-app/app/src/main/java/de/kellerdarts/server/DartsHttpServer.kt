package de.kellerdarts.server

import android.content.res.AssetManager
import org.json.JSONObject
import java.io.BufferedInputStream
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.net.Inet4Address
import java.net.ServerSocket
import java.net.Socket
import java.net.URLDecoder
import java.time.Instant
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors

/**
 * Lightweight embedded HTTP/1.1 server hosting assets/webapp/ and the /api/ endpoints.
 * Binds strictly to a local private IPv4 interface (Wi-Fi/LAN) and rejects clients outside its subnet.
 */
class DartsHttpServer(
    private val assets: AssetManager,
    private val repository: DataRepository,
    val port: Int,
    private val bindAddress: Inet4Address,
    private val subnetPrefixLength: Int
) {
    private var serverSocket: ServerSocket? = null
    private var executor: ExecutorService? = null
    @Volatile
    private var running = false

    fun isRunning(): Boolean = running

    @Throws(IOException::class)
    fun start() {
        if (running) return
        val socket = ServerSocket(port, 50, bindAddress)
        socket.reuseAddress = true
        serverSocket = socket
        running = true
        val pool = Executors.newFixedThreadPool(16)
        executor = pool

        pool.execute {
            while (running) {
                try {
                    val client = socket.accept()
                    if (!NetworkUtils.isClientAllowed(client.inetAddress, bindAddress, subnetPrefixLength)) {
                        try {
                            client.close()
                        } catch (_: Exception) {
                        }
                        continue
                    }
                    pool.execute { handleClient(client) }
                } catch (_: IOException) {
                    if (running) {
                        running = false
                    }
                }
            }
        }
    }

    fun stop() {
        running = false
        try {
            serverSocket?.close()
        } catch (_: Exception) {
        }
        serverSocket = null
        executor?.shutdownNow()
        executor = null
    }

    private fun handleClient(socket: Socket) {
        socket.use { sock ->
            sock.soTimeout = 10000
            try {
                val input = BufferedInputStream(sock.getInputStream())
                val output = sock.getOutputStream()

                val requestLine = readAsciiLine(input) ?: return
                val parts = requestLine.split(" ")
                if (parts.size < 2) {
                    sendJson(output, 400, "Bad Request", JSONObject().put("error", "Invalid request"))
                    return
                }
                val method = parts[0].uppercase()
                val rawTarget = parts[1]
                val rawPath = rawTarget.substringBefore("?")
                val pathname = URLDecoder.decode(rawPath, "UTF-8")

                val headers = HashMap<String, String>()
                while (true) {
                    val line = readAsciiLine(input) ?: break
                    if (line.isEmpty()) break
                    val colon = line.indexOf(':')
                    if (colon > 0) {
                        val key = line.substring(0, colon).trim().lowercase()
                        val value = line.substring(colon + 1).trim()
                        headers[key] = value
                    }
                }

                val contentLength = headers["content-length"]?.toIntOrNull() ?: 0
                val bodyBytes = if (contentLength > 0 && contentLength <= 10 * 1024 * 1024) {
                    readExactBytes(input, contentLength)
                } else {
                    ByteArray(0)
                }

                if (method == "OPTIONS") {
                    sendEmpty(output, 204, "No Content")
                    return
                }

                if (pathname.startsWith("/api/")) {
                    handleApi(method, pathname, bodyBytes, output)
                } else {
                    handleStatic(pathname, output)
                }
            } catch (_: Exception) {
                // Ignore abruptly closed client connections from mobile browsers
            }
        }
    }

    private fun handleApi(method: String, pathname: String, bodyBytes: ByteArray, output: OutputStream) {
        val bodyText = if (bodyBytes.isNotEmpty()) String(bodyBytes, Charsets.UTF_8) else "{}"

        try {
            when {
                pathname == "/api/health" && method == "GET" -> {
                    val (playersCount, matchesCount) = repository.getStatsSummary()
                    val obj = JSONObject().apply {
                        put("ok", true)
                        put("app", "KellerDarts")
                        put("hostType", "Android")
                        put("time", Instant.now().toString())
                        put("playersCount", playersCount)
                        put("matchesCount", matchesCount)
                    }
                    sendJson(output, 200, "OK", obj)
                }

                pathname == "/api/data" && method == "GET" -> {
                    sendJson(output, 200, "OK", repository.getData())
                }

                pathname == "/api/data" && method == "PUT" -> {
                    val json = JSONObject(bodyText)
                    if (!json.has("players") || json.optJSONArray("players") == null) {
                        sendJson(output, 400, "Bad Request", JSONObject().put("error", "players array is missing"))
                        return
                    }
                    sendJson(output, 200, "OK", repository.putData(json))
                }

                pathname == "/api/players" && method == "POST" -> {
                    val json = JSONObject(bodyText)
                    val created = repository.createPlayer(json)
                    if (created == null) {
                        sendJson(output, 400, "Bad Request", JSONObject().put("error", "Player name cannot be empty"))
                    } else {
                        sendJson(output, 201, "Created", created)
                    }
                }

                pathname.startsWith("/api/players/") && method == "PUT" -> {
                    val id = pathname.removePrefix("/api/players/")
                    val json = JSONObject(bodyText)
                    val updated = repository.updatePlayer(id, json)
                    if (updated == null) {
                        sendJson(output, 404, "Not Found", JSONObject().put("error", "Player not found"))
                    } else {
                        sendJson(output, 200, "OK", updated)
                    }
                }

                pathname.startsWith("/api/players/") && method == "DELETE" -> {
                    val id = pathname.removePrefix("/api/players/")
                    val ok = repository.deletePlayer(id)
                    if (!ok) {
                        sendJson(output, 404, "Not Found", JSONObject().put("error", "Player not found"))
                    } else {
                        sendJson(output, 200, "OK", JSONObject().put("ok", true).put("id", id))
                    }
                }

                pathname == "/api/matches" && method == "POST" -> {
                    val json = JSONObject(bodyText)
                    val match = json.optJSONObject("match")
                    if (match == null) {
                        sendJson(output, 400, "Bad Request", JSONObject().put("error", "match object is missing"))
                        return
                    }
                    val updatedPlayers = json.optJSONArray("updatedPlayers")
                    sendJson(output, 200, "OK", repository.saveMatch(match, updatedPlayers))
                }

                pathname == "/api/active-game" && method == "GET" -> {
                    sendJson(output, 200, "OK", repository.getActiveGame())
                }

                pathname == "/api/active-game" && method == "PUT" -> {
                    val json = JSONObject(bodyText)
                    repository.saveActiveGame(json)
                    sendJson(output, 200, "OK", JSONObject().put("ok", true))
                }

                else -> {
                    sendJson(output, 404, "Not Found", JSONObject().put("error", "API endpoint not found"))
                }
            }
        } catch (e: Exception) {
            sendJson(output, 500, "Internal Server Error", JSONObject().put("error", e.message ?: "Error"))
        }
    }

    private fun handleStatic(pathname: String, output: OutputStream) {
        val clean = if (pathname == "/" || pathname.isEmpty()) "index.html" else pathname.trimStart('/')
        if (clean.contains("..") || clean.startsWith("/")) {
            sendJson(output, 403, "Forbidden", JSONObject().put("error", "Access denied"))
            return
        }

        val assetPath = "webapp/$clean"
        try {
            assets.open(assetPath).use { stream ->
                val data = stream.readBytes()
                val contentType = guessMimeType(clean)
                sendBytes(output, 200, "OK", contentType, data)
            }
        } catch (_: IOException) {
            sendJson(output, 404, "Not Found", JSONObject().put("error", "File not found: $clean"))
        }
    }

    private fun guessMimeType(filename: String): String {
        val lower = filename.lowercase()
        return when {
            lower.endsWith(".html") -> "text/html; charset=utf-8"
            lower.endsWith(".css") -> "text/css; charset=utf-8"
            lower.endsWith(".js") -> "application/javascript; charset=utf-8"
            lower.endsWith(".json") -> "application/json; charset=utf-8"
            lower.endsWith(".svg") -> "image/svg+xml"
            lower.endsWith(".png") -> "image/png"
            lower.endsWith(".jpg") || lower.endsWith(".jpeg") -> "image/jpeg"
            lower.endsWith(".ico") -> "image/x-icon"
            else -> "application/octet-stream"
        }
    }

    private fun sendJson(output: OutputStream, code: Int, reason: String, obj: JSONObject) {
        val bytes = obj.toString().toByteArray(Charsets.UTF_8)
        sendBytes(output, code, reason, "application/json; charset=utf-8", bytes)
    }

    private fun sendBytes(output: OutputStream, code: Int, reason: String, contentType: String, bytes: ByteArray) {
        val header = buildString {
            append("HTTP/1.1 $code $reason\r\n")
            append("Content-Type: $contentType\r\n")
            append("Content-Length: ${bytes.size}\r\n")
            append("Cache-Control: no-cache, no-store, must-revalidate\r\n")
            append("Connection: close\r\n\r\n")
        }
        output.write(header.toByteArray(Charsets.US_ASCII))
        output.write(bytes)
        output.flush()
    }

    private fun sendEmpty(output: OutputStream, code: Int, reason: String) {
        val header = buildString {
            append("HTTP/1.1 $code $reason\r\n")
            append("Content-Length: 0\r\n")
            append("Connection: close\r\n\r\n")
        }
        output.write(header.toByteArray(Charsets.US_ASCII))
        output.flush()
    }

    private fun readAsciiLine(input: InputStream): String? {
        val buf = ByteArrayOutputStream()
        while (true) {
            val b = input.read()
            if (b == -1) {
                return if (buf.size() == 0) null else buf.toString("ISO-8859-1")
            }
            if (b == '\n'.code) {
                break
            }
            if (b != '\r'.code) {
                buf.write(b)
            }
            if (buf.size() > 8192) break
        }
        return buf.toString("ISO-8859-1")
    }

    private fun readExactBytes(input: InputStream, count: Int): ByteArray {
        val buffer = ByteArray(count)
        var offset = 0
        while (offset < count) {
            val read = input.read(buffer, offset, count - offset)
            if (read == -1) break
            offset += read
        }
        return if (offset == count) buffer else buffer.copyOf(offset)
    }
}
