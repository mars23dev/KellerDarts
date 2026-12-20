package de.kellerdarts.server

import android.Manifest
import android.content.BroadcastReceiver
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.view.View
import android.widget.Button
import android.widget.ImageButton
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat

class MainActivity : AppCompatActivity() {

    private lateinit var tvStatus: TextView
    private lateinit var btnPlayLocal: Button
    private lateinit var btnToggleServer: Button
    private lateinit var runningActions: LinearLayout
    private lateinit var btnCopyUrl: Button
    private lateinit var btnOpenBrowser: Button

    private val requestNotifPermission = registerForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { /* Server works regardless of notification permission */ }

    private val stateReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            val running = intent?.getBooleanExtra(DartsServerService.EXTRA_RUNNING, false) ?: false
            val err = intent?.getStringExtra(DartsServerService.EXTRA_ERROR)
            if (!err.isNullOrEmpty()) {
                Toast.makeText(this@MainActivity, err, Toast.LENGTH_LONG).show()
            }
            updateServerUi(running)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)

        tvStatus = findViewById(R.id.tv_status)
        btnPlayLocal = findViewById(R.id.btn_play_local)
        btnToggleServer = findViewById(R.id.btn_toggle_server)
        runningActions = findViewById(R.id.layout_running_actions)
        btnCopyUrl = findViewById(R.id.btn_copy_url)
        btnOpenBrowser = findViewById(R.id.btn_open_browser)
        val btnSettings: ImageButton = findViewById(R.id.btn_settings)

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            val granted = ContextCompat.checkSelfPermission(
                this,
                Manifest.permission.POST_NOTIFICATIONS
            ) == PackageManager.PERMISSION_GRANTED
            if (!granted) {
                requestNotifPermission.launch(Manifest.permission.POST_NOTIFICATIONS)
            }
        }

        btnSettings.setOnClickListener {
            startActivity(Intent(this, SettingsActivity::class.java))
        }

        btnPlayLocal.setOnClickListener {
            startActivity(Intent(this, LocalPlayActivity::class.java))
        }

        btnToggleServer.setOnClickListener {
            if (DartsServerService.isServerRunning) {
                val stop = Intent(this, DartsServerService::class.java).apply {
                    action = DartsServerService.ACTION_STOP
                }
                startService(stop)
            } else {
                val prefs = getSharedPreferences(SettingsActivity.PREFS_SERVER, Context.MODE_PRIVATE)
                val port = prefs.getInt(SettingsActivity.KEY_PORT, 8080)
                val start = Intent(this, DartsServerService::class.java).apply {
                    action = DartsServerService.ACTION_START
                    putExtra(DartsServerService.EXTRA_PORT, port)
                }
                ContextCompat.startForegroundService(this, start)
            }
        }

        btnCopyUrl.setOnClickListener {
            val url = currentServerUrl()
            if (url.startsWith("http://")) {
                val clipboard = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                clipboard.setPrimaryClip(ClipData.newPlainText("KellerDarts URL", url))
                Toast.makeText(this, "URL copied", Toast.LENGTH_SHORT).show()
            }
        }

        btnOpenBrowser.setOnClickListener {
            val url = currentServerUrl()
            if (url.startsWith("http://")) {
                startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
            }
        }
    }

    private fun currentServerUrl(): String {
        val active = DartsServerService.activeUrl
        return if (active.isNotEmpty()) active else NetworkUtils.buildServerUrl(DartsServerService.activePort)
    }

    override fun onResume() {
        super.onResume()
        val filter = IntentFilter(DartsServerService.ACTION_STATE_CHANGED)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            registerReceiver(stateReceiver, filter, RECEIVER_NOT_EXPORTED)
        } else {
            @Suppress("DEPRECATION")
            registerReceiver(stateReceiver, filter)
        }
        updateServerUi(DartsServerService.isServerRunning)
    }

    override fun onPause() {
        super.onPause()
        try {
            unregisterReceiver(stateReceiver)
        } catch (_: Exception) {
        }
    }

    override fun onDestroy() {
        if (isFinishing && !isChangingConfigurations && DartsServerService.isServerRunning) {
            val stop = Intent(this, DartsServerService::class.java).apply {
                action = DartsServerService.ACTION_STOP
            }
            startService(stop)
        }
        super.onDestroy()
    }

    private fun updateServerUi(running: Boolean) {
        if (running) {
            tvStatus.text = "● Server Running"
            tvStatus.setTextColor(ContextCompat.getColor(this, R.color.darts_green))
            btnToggleServer.text = "Stop Server"
            btnToggleServer.setBackgroundColor(ContextCompat.getColor(this, R.color.darts_red))
            btnToggleServer.setTextColor(0xFFFFFFFF.toInt())
            runningActions.visibility = View.VISIBLE
        } else {
            tvStatus.text = "● Server Off"
            tvStatus.setTextColor(ContextCompat.getColor(this, R.color.darts_amber))
            btnToggleServer.text = "Start Server"
            btnToggleServer.setBackgroundColor(ContextCompat.getColor(this, R.color.darts_green))
            btnToggleServer.setTextColor(ContextCompat.getColor(this, R.color.darts_green_dark))
            runningActions.visibility = View.GONE
        }
    }
}
