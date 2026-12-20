package de.kellerdarts.server

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.time.Instant

/**
 * Thread-safe local JSON storage matching the exact schema of windows-server/server.js.
 */
class DataRepository(context: Context) {

    private val dataFile = File(context.filesDir, "darts-data.json")
    private val activeGameFile = File(context.filesDir, "active-game.json")
    private val lock = Any()

    @Volatile
    var onDataChangedListener: ((String) -> Unit)? = null

    init {
        synchronized(lock) {
            if (!dataFile.exists()) {
                writeFileAtomic(dataFile, normalizeData(JSONObject()).toString(2))
            }
        }
    }

    private fun writeFileAtomic(target: File, content: String) {
        val tmp = File(target.parentFile, "${target.name}.tmp")
        tmp.writeText(content, Charsets.UTF_8)
        if (!tmp.renameTo(target)) {
            target.writeText(content, Charsets.UTF_8)
            tmp.delete()
        }
    }

    private fun normalizeData(src: JSONObject): JSONObject {
        val out = JSONObject()
        out.put("version", 1)
        out.put("updatedAt", Instant.now().toString())
        val players = src.optJSONArray("players") ?: JSONArray()
        val matchesSrc = src.optJSONArray("matches") ?: JSONArray()
        val matches = JSONArray()
        val limit = minOf(matchesSrc.length(), 200)
        for (i in 0 until limit) {
            matches.put(matchesSrc.get(i))
        }
        out.put("players", players)
        out.put("matches", matches)
        return out
    }

    private fun loadRawLocked(): JSONObject {
        return try {
            if (!dataFile.exists()) {
                normalizeData(JSONObject())
            } else {
                val text = dataFile.readText(Charsets.UTF_8)
                if (text.isBlank()) normalizeData(JSONObject()) else normalizeData(JSONObject(text))
            }
        } catch (_: Exception) {
            normalizeData(JSONObject())
        }
    }

    private fun saveAndNotifyLocked(data: JSONObject): JSONObject {
        val normalized = normalizeData(data)
        val pretty = normalized.toString(2)
        writeFileAtomic(dataFile, pretty)
        onDataChangedListener?.invoke(pretty)
        return normalized
    }

    fun getData(): JSONObject = synchronized(lock) { loadRawLocked() }

    fun getPrettyJson(): String = synchronized(lock) { loadRawLocked().toString(2) }

    fun putData(newData: JSONObject): JSONObject = synchronized(lock) {
        saveAndNotifyLocked(newData)
    }

    fun getStatsSummary(): Pair<Int, Int> = synchronized(lock) {
        val d = loadRawLocked()
        val p = d.optJSONArray("players")?.length() ?: 0
        val m = d.optJSONArray("matches")?.length() ?: 0
        p to m
    }

    fun createPlayer(body: JSONObject): JSONObject? = synchronized(lock) {
        val name = body.optString("name", "").trim().take(20)
        if (name.isEmpty()) return null
        val current = loadRawLocked()
        val players = current.getJSONArray("players")
        val player = JSONObject().apply {
            val id = body.optString("id", "").ifEmpty {
                "p_${System.currentTimeMillis()}_${(Math.random() * 10000).toInt()}"
            }
            put("id", id)
            put("name", name)
            put("color", body.optString("color", "#10b981"))
            put("createdAt", body.optString("createdAt", Instant.now().toString()))
            put("stats", body.optJSONObject("stats") ?: JSONObject())
        }
        players.put(player)
        current.put("players", players)
        saveAndNotifyLocked(current)
        return player
    }

    fun updatePlayer(id: String, body: JSONObject): JSONObject? = synchronized(lock) {
        val current = loadRawLocked()
        val players = current.getJSONArray("players")
        for (i in 0 until players.length()) {
            val p = players.getJSONObject(i)
            if (p.optString("id") == id) {
                if (body.has("name")) {
                    val clean = body.optString("name", "").trim().take(20)
                    if (clean.isEmpty()) return null
                    p.put("name", clean)
                }
                if (body.has("color")) {
                    p.put("color", body.optString("color", p.optString("color", "#10b981")))
                }
                if (body.has("stats") && body.optJSONObject("stats") != null) {
                    p.put("stats", body.getJSONObject("stats"))
                }
                players.put(i, p)
                saveAndNotifyLocked(current)
                return p
            }
        }
        return null
    }

    fun deletePlayer(id: String): Boolean = synchronized(lock) {
        val current = loadRawLocked()
        val players = current.getJSONArray("players")
        val next = JSONArray()
        var found = false
        for (i in 0 until players.length()) {
            val p = players.getJSONObject(i)
            if (p.optString("id") == id) {
                found = true
            } else {
                next.put(p)
            }
        }
        if (found) {
            current.put("players", next)
            saveAndNotifyLocked(current)
        }
        return found
    }

    fun saveMatch(match: JSONObject, updatedPlayers: JSONArray?): JSONObject = synchronized(lock) {
        val current = loadRawLocked()

        if (updatedPlayers != null) {
            val byId = LinkedHashMap<String, JSONObject>()
            for (i in 0 until updatedPlayers.length()) {
                val up = updatedPlayers.optJSONObject(i) ?: continue
                val pid = up.optString("id", "")
                if (pid.isNotEmpty()) {
                    byId[pid] = up
                }
            }
            val existingPlayers = current.getJSONArray("players")
            val merged = JSONArray()
            for (i in 0 until existingPlayers.length()) {
                val ex = existingPlayers.getJSONObject(i)
                val exId = ex.optString("id", "")
                val replacement = byId.remove(exId)
                merged.put(replacement ?: ex)
            }
            for (extra in byId.values) {
                merged.put(extra)
            }
            current.put("players", merged)
        }

        val matchesOld = current.getJSONArray("matches")
        val matchesNew = JSONArray()
        matchesNew.put(match)
        val maxKeep = minOf(matchesOld.length(), 199)
        for (i in 0 until maxKeep) {
            matchesNew.put(matchesOld.get(i))
        }
        current.put("matches", matchesNew)
        return saveAndNotifyLocked(current)
    }

    fun getActiveGame(): JSONObject = synchronized(lock) {
        try {
            if (!activeGameFile.exists()) {
                JSONObject().put("game", JSONObject.NULL)
            } else {
                val text = activeGameFile.readText(Charsets.UTF_8)
                if (text.isBlank()) JSONObject().put("game", JSONObject.NULL) else JSONObject(text)
            }
        } catch (_: Exception) {
            JSONObject().put("game", JSONObject.NULL)
        }
    }

    fun saveActiveGame(body: JSONObject) = synchronized(lock) {
        val payload = JSONObject().apply {
            val g = if (body.has("game") && !body.isNull("game")) body.get("game") else JSONObject.NULL
            put("game", g)
            put("updatedAt", Instant.now().toString())
        }
        writeFileAtomic(activeGameFile, payload.toString(2))
    }
}
