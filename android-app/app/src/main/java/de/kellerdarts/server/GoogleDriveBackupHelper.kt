package de.kellerdarts.server

import android.content.Context
import android.content.Intent
import android.net.Uri
import java.io.OutputStreamWriter
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * Google Drive / Cloud backup helper using Android Storage Access Framework (SAF).
 * Works directly with the Google Drive provider installed on Android devices
 * without requiring API keys or a Google Cloud Console project.
 */
object GoogleDriveBackupHelper {

    private const val PREFS_NAME = "kellerdarts_backup_prefs"
    private const val KEY_AUTO_ENABLED = "auto_backup_enabled"
    private const val KEY_BACKUP_URI = "backup_file_uri"
    private const val KEY_LAST_BACKUP = "last_backup_label"

    fun suggestedFilename(): String {
        val fmt = SimpleDateFormat("yyyy-MM-dd", Locale.US)
        return "kellerdarts-backup-${fmt.format(Date())}.json"
    }

    fun isAutoBackupEnabled(context: Context): Boolean {
        return context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .getBoolean(KEY_AUTO_ENABLED, false)
    }

    fun setAutoBackupEnabled(context: Context, enabled: Boolean) {
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .putBoolean(KEY_AUTO_ENABLED, enabled)
            .apply()
    }

    fun getBoundUri(context: Context): Uri? {
        val raw = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .getString(KEY_BACKUP_URI, null) ?: return null
        return try {
            Uri.parse(raw)
        } catch (_: Exception) {
            null
        }
    }

    fun getLastBackupLabel(context: Context): String {
        return context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .getString(KEY_LAST_BACKUP, "No backup yet") ?: "No backup yet"
    }

    fun bindBackupUri(context: Context, uri: Uri) {
        try {
            val flags = Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION
            context.contentResolver.takePersistableUriPermission(uri, flags)
        } catch (_: Exception) {
            // Some cloud providers grant temporary write only; still save the URI
        }
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .putString(KEY_BACKUP_URI, uri.toString())
            .apply()
    }

    fun writeBackup(context: Context, uri: Uri, jsonContent: String): Result<Unit> {
        return try {
            val stream = context.contentResolver.openOutputStream(uri, "wt")
                ?: return Result.failure(IllegalStateException("Could not open output stream"))
            stream.use { out ->
                OutputStreamWriter(out, Charsets.UTF_8).use { writer ->
                    writer.write(jsonContent)
                    writer.flush()
                }
            }
            val label = SimpleDateFormat("yyyy-MM-dd HH:mm", Locale.US).format(Date())
            context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                .edit()
                .putString(KEY_LAST_BACKUP, "Backed up $label")
                .apply()
            Result.success(Unit)
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    fun readBackup(context: Context, uri: Uri): Result<String> {
        return try {
            val stream = context.contentResolver.openInputStream(uri)
                ?: return Result.failure(IllegalStateException("Could not read file"))
            val text = stream.use { it.bufferedReader(Charsets.UTF_8).readText() }
            Result.success(text)
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    fun performAutoBackupIfEnabled(context: Context, jsonContent: String) {
        if (!isAutoBackupEnabled(context)) return
        val uri = getBoundUri(context) ?: return
        writeBackup(context, uri, jsonContent)
    }
}
