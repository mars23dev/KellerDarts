package de.kellerdarts.server

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.net.wifi.WifiManager
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import androidx.core.app.NotificationCompat

class DartsServerService : Service() {

    companion object {
        const val ACTION_START = "de.kellerdarts.server.ACTION_START"
        const val ACTION_STOP = "de.kellerdarts.server.ACTION_STOP"
        const val ACTION_STATE_CHANGED = "de.kellerdarts.server.ACTION_STATE_CHANGED"
        const val EXTRA_PORT = "extra_port"
        const val EXTRA_RUNNING = "extra_running"
        const val EXTRA_URL = "extra_url"
        const val EXTRA_ERROR = "extra_error"

        private const val CHANNEL_ID = "kellerdarts_server_channel"
        private const val NOTIFICATION_ID = 1001

        @Volatile
        var isServerRunning: Boolean = false
            private set

        @Volatile
        var activeUrl: String = ""
            private set

        @Volatile
        var activePort: Int = 8080
            private set
    }

    private var httpServer: DartsHttpServer? = null
    private var wakeLock: PowerManager.WakeLock? = null
    private var wifiLock: WifiManager.WifiLock? = null
    private lateinit var repository: DataRepository

    override fun onCreate() {
        super.onCreate()
        repository = DataRepository(applicationContext)
        repository.onDataChangedListener = { json ->
            // Automatic background backup to bound Google Drive / cloud file when enabled
            GoogleDriveBackupHelper.performAutoBackupIfEnabled(applicationContext, json)
        }
        createNotificationChannel()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_STOP -> {
                stopServerAndSelf()
                return START_NOT_STICKY
            }
            ACTION_START, null -> {
                val port = intent?.getIntExtra(EXTRA_PORT, activePort) ?: activePort
                startServer(port)
                return START_STICKY
            }
        }
        return START_NOT_STICKY
    }

    private fun startServer(port: Int) {
        if (httpServer?.isRunning() == true && activePort == port) {
            broadcastState(true, activeUrl, null)
            return
        }
        stopHttpOnly()
        try {
            val server = DartsHttpServer(assets, repository, port)
            server.start()
            httpServer = server
            activePort = port
            activeUrl = NetworkUtils.buildServerUrl(port)
            isServerRunning = true

            acquireLocks()
            startForeground(NOTIFICATION_ID, buildNotification(activeUrl))
            broadcastState(true, activeUrl, null)
        } catch (e: Exception) {
            isServerRunning = false
            activeUrl = ""
            broadcastState(false, "", e.message ?: "Server failed to start")
            stopSelf()
        }
    }

    private fun stopHttpOnly() {
        httpServer?.stop()
        httpServer = null
    }

    private fun stopServerAndSelf() {
        stopHttpOnly()
        releaseLocks()
        isServerRunning = false
        activeUrl = ""
        broadcastState(false, "", null)
        stopForeground(STOP_FOREGROUND_REMOVE)
        stopSelf()
    }

    private fun acquireLocks() {
        val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
        if (wakeLock == null) {
            wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "KellerDarts::ServerWakeLock")
            wakeLock?.setReferenceCounted(false)
        }
        wakeLock?.acquire(6 * 60 * 60 * 1000L) // up to 6 hours darts evening

        val wm = applicationContext.getSystemService(Context.WIFI_SERVICE) as WifiManager
        if (wifiLock == null) {
            val lockMode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                WifiManager.WIFI_MODE_FULL_LOW_LATENCY
            } else {
                @Suppress("DEPRECATION")
                WifiManager.WIFI_MODE_FULL_HIGH_PERF
            }
            wifiLock = wm.createWifiLock(lockMode, "KellerDarts::WifiLock")
            wifiLock?.setReferenceCounted(false)
        }
        wifiLock?.acquire()
    }

    private fun releaseLocks() {
        try {
            if (wakeLock?.isHeld == true) wakeLock?.release()
        } catch (_: Exception) {
        }
        try {
            if (wifiLock?.isHeld == true) wifiLock?.release()
        } catch (_: Exception) {
        }
    }

    private fun createNotificationChannel() {
        val channel = NotificationChannel(
            CHANNEL_ID,
            "KellerDarts Server",
            NotificationManager.IMPORTANCE_LOW
        ).apply {
            description = "Shows when the Darts WebApp is reachable on local Wi-Fi."
        }
        val manager = getSystemService(NotificationManager::class.java)
        manager.createNotificationChannel(channel)
    }

    private fun buildNotification(url: String): Notification {
        val openIntent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP
        }
        val openPending = PendingIntent.getActivity(
            this,
            0,
            openIntent,
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )

        val stopIntent = Intent(this, DartsServerService::class.java).apply {
            action = ACTION_STOP
        }
        val stopPending = PendingIntent.getService(
            this,
            1,
            stopIntent,
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )

        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_dartboard)
            .setContentTitle("KellerDarts Server running")
            .setContentText("URL: $url")
            .setContentIntent(openPending)
            .setOngoing(true)
            .addAction(android.R.drawable.ic_menu_close_clear_cancel, "Stop", stopPending)
            .build()
    }

    private fun broadcastState(running: Boolean, url: String, error: String?) {
        val intent = Intent(ACTION_STATE_CHANGED).apply {
            setPackage(packageName)
            putExtra(EXTRA_RUNNING, running)
            putExtra(EXTRA_URL, url)
            putExtra(EXTRA_PORT, activePort)
            if (error != null) putExtra(EXTRA_ERROR, error)
        }
        sendBroadcast(intent)
    }

    override fun onDestroy() {
        stopHttpOnly()
        releaseLocks()
        isServerRunning = false
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null
}
