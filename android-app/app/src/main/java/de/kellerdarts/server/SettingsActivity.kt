package de.kellerdarts.server

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.os.PowerManager
import android.provider.Settings
import android.widget.Button
import android.widget.EditText
import android.widget.TextView
import android.widget.Toast
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.appcompat.widget.SwitchCompat
import org.json.JSONObject

class SettingsActivity : AppCompatActivity() {

    companion object {
        const val PREFS_SERVER = "kellerdarts_server_prefs"
        const val KEY_PORT = "server_port"
    }

    private lateinit var repository: DataRepository
    private lateinit var etPort: EditText
    private lateinit var tvStats: TextView
    private lateinit var tvBackupInfo: TextView
    private lateinit var switchAutoBackup: SwitchCompat

    private val createBackupLauncher = registerForActivityResult(
        ActivityResultContracts.CreateDocument("application/json")
    ) { uri: Uri? ->
        if (uri == null) return@registerForActivityResult
        GoogleDriveBackupHelper.bindBackupUri(this, uri)
        val result = GoogleDriveBackupHelper.writeBackup(this, uri, repository.getPrettyJson())
        if (result.isSuccess) {
            Toast.makeText(this, "Backup saved!", Toast.LENGTH_SHORT).show()
        } else {
            Toast.makeText(this, "Backup error: ${result.exceptionOrNull()?.message}", Toast.LENGTH_LONG).show()
        }
        updateBackupUi()
    }

    private val openBackupLauncher = registerForActivityResult(
        ActivityResultContracts.OpenDocument()
    ) { uri: Uri? ->
        if (uri == null) return@registerForActivityResult
        val result = GoogleDriveBackupHelper.readBackup(this, uri)
        result.onSuccess { raw ->
            try {
                val parsed = JSONObject(raw)
                if (!parsed.has("players") || parsed.optJSONArray("players") == null) {
                    Toast.makeText(this, "Invalid backup file", Toast.LENGTH_LONG).show()
                    return@onSuccess
                }
                repository.putData(parsed)
                GoogleDriveBackupHelper.bindBackupUri(this, uri)
                Toast.makeText(this, "Backup restored!", Toast.LENGTH_SHORT).show()
                updateStatsUi()
                updateBackupUi()
            } catch (e: Exception) {
                Toast.makeText(this, "JSON error: ${e.message}", Toast.LENGTH_LONG).show()
            }
        }.onFailure { err ->
            Toast.makeText(this, "Read error: ${err.message}", Toast.LENGTH_LONG).show()
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_settings)

        repository = DataRepository(applicationContext)

        val btnBack: Button = findViewById(R.id.btn_settings_back)
        etPort = findViewById(R.id.et_port)
        val btnSavePort: Button = findViewById(R.id.btn_save_port)
        tvStats = findViewById(R.id.tv_stats)
        tvBackupInfo = findViewById(R.id.tv_backup_info)
        val btnBackupSave: Button = findViewById(R.id.btn_backup_save)
        val btnBackupLoad: Button = findViewById(R.id.btn_backup_load)
        switchAutoBackup = findViewById(R.id.switch_auto_backup)
        val btnBatteryOpt: Button = findViewById(R.id.btn_battery_opt)

        val prefs = getSharedPreferences(PREFS_SERVER, Context.MODE_PRIVATE)
        val savedPort = prefs.getInt(KEY_PORT, DartsServerService.activePort)
        etPort.setText(savedPort.toString())
        etPort.isEnabled = !DartsServerService.isServerRunning
        btnSavePort.isEnabled = !DartsServerService.isServerRunning

        btnBack.setOnClickListener { finish() }

        btnSavePort.setOnClickListener {
            val port = etPort.text.toString().toIntOrNull()?.coerceIn(1024, 65535) ?: 8080
            etPort.setText(port.toString())
            prefs.edit().putInt(KEY_PORT, port).apply()
            Toast.makeText(this, "Port saved", Toast.LENGTH_SHORT).show()
        }

        btnBackupSave.setOnClickListener {
            createBackupLauncher.launch(GoogleDriveBackupHelper.suggestedFilename())
        }

        btnBackupLoad.setOnClickListener {
            openBackupLauncher.launch(arrayOf("application/json", "text/plain", "*/*"))
        }

        switchAutoBackup.isChecked = GoogleDriveBackupHelper.isAutoBackupEnabled(this)
        switchAutoBackup.setOnCheckedChangeListener { _, checked ->
            if (checked && GoogleDriveBackupHelper.getBoundUri(this) == null) {
                Toast.makeText(
                    this,
                    "Pick a backup file first using 'Save to Google Drive'.",
                    Toast.LENGTH_LONG
                ).show()
                switchAutoBackup.isChecked = false
                return@setOnCheckedChangeListener
            }
            GoogleDriveBackupHelper.setAutoBackupEnabled(this, checked)
        }

        btnBatteryOpt.setOnClickListener {
            requestIgnoreBatteryOptimizations()
        }

        updateStatsUi()
        updateBackupUi()
    }

    private fun updateStatsUi() {
        val (players, matches) = repository.getStatsSummary()
        tvStats.text = "$players players · $matches matches"
    }

    private fun updateBackupUi() {
        val hasBound = GoogleDriveBackupHelper.getBoundUri(this) != null
        val autoTxt = if (GoogleDriveBackupHelper.isAutoBackupEnabled(this) && hasBound) "ON" else "OFF"
        tvBackupInfo.text = "${GoogleDriveBackupHelper.getLastBackupLabel(this)} · Auto-backup: $autoTxt"
    }

    private fun requestIgnoreBatteryOptimizations() {
        val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
        if (pm.isIgnoringBatteryOptimizations(packageName)) {
            Toast.makeText(this, "Battery optimization is already disabled.", Toast.LENGTH_SHORT).show()
            return
        }
        try {
            val intent = Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS).apply {
                data = Uri.parse("package:$packageName")
            }
            startActivity(intent)
        } catch (_: Exception) {
            startActivity(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS))
        }
    }
}
