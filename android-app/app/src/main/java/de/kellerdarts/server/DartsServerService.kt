package de.kellerdarts.server

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkRequest
import android.net.wifi.WifiManager
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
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
    private var boundIp: String? = null
    private var connectivityManager: ConnectivityManager? = null
    private var networkCallback: ConnectivityManager.NetworkCallback? = null
    private val mainHandler = Handler(Looper.getMainLooper())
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
            ACTION_START -> {
                val port = intent.getIntExtra(EXTRA_PORT, activePort)
                startServer(port)
            }
            ACTION_STOP, null -> {
                stopServerAndSelf()
            }
            else -> {
                stopServerAndSelf()
            }
        }
        return START_NOT_STICKY
    }

    override fun onTaskRemoved(rootIntent: Intent?) {
        stopServerAndSelf()
        super.onTaskRemoved(rootIntent)
    }

    private fun startServer(port: Int) {
        if (httpServer?.isRunning() == true && activePort == port) {
            broadcastState(true, activeUrl, null)
            return
        }
        unregisterNetworkWatch()
        stopHttpOnly()
        val binding = NetworkUtils.getLocalNetworkBinding()
        if (binding == null) {
            isServerRunning = false
            activeUrl = ""
            boundIp = null
            broadcastState(false, "", "No local Wi-Fi or LAN network connected.")
            stopSelf()
            return
        }
        try {
            val server = DartsHttpServer(assets, repository, port, binding.address, binding.prefixLength)
            server.start()
            httpServer = server
            activePort = port
            boundIp = binding.ip
            activeUrl = "http://${binding.ip}:$port"
            isServerRunning = true

            acquireLocks()
            registerNetworkWatch()
            startForeground(NOTIFICATION_ID, buildNotification(activeUrl))
            broadcastState(true, activeUrl, null)
        } catch (e: Exception) {
            unregisterNetworkWatch()
            isServerRunning = false
            activeUrl = ""
            boundIp = null
            broadcastState(false, "", e.message ?: "Server failed to start")
            stopSelf()
        }
    }

    private fun registerNetworkWatch() {
        unregisterNetworkWatch()
        try {
            val cm = getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
            val callback = object : ConnectivityManager.NetworkCallback() {
                override fun onLost(network: Network) {
                    mainHandler.post {
                        val ip = boundIp
                        if (isServerRunning && ip != null && !NetworkUtils.isIpv4AddressActive(ip)) {
                            stopServerAndSelf()
                        }
                    }
                }
            }
            cm.registerNetworkCallback(NetworkRequest.Builder().build(), callback)
            connectivityManager = cm
            networkCallback = callback
        } catch (_: Exception) {
        }
    }

    private fun unregisterNetworkWatch() {
        val cm = connectivityManager
        val cb = networkCallback
        if (cm != null && cb != null) {
            try {
                cm.unregisterNetworkCallback(cb)
            } catch (_: Exception) {
            }
        }
        networkCallback = null
        connectivityManager = null
    }

    private fun stopHttpOnly() {
        httpServer?.stop()
        httpServer = null
    }

    private fun stopServerAndSelf() {
        unregisterNetworkWatch()
        stopHttpOnly()
        releaseLocks()
        isServerRunning = false
        activeUrl = ""
        boundIp = null
        broadcastState(false, "", null)
        try {
            stopForeground(STOP_FOREGROUND_REMOVE)
        } catch (_: Exception) {
        }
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
            description = "Shows when the Darts WebApp is reachable on your local network."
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
        unregisterNetworkWatch()
        stopHttpOnly()
        releaseLocks()
        isServerRunning = false
        activeUrl = ""
        boundIp = null
        try {
            stopForeground(STOP_FOREGROUND_REMOVE)
        } catch (_: Exception) {
        }
        broadcastState(false, "", null)
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null
}
