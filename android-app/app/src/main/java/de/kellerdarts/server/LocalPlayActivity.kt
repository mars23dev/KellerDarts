package de.kellerdarts.server

import android.annotation.SuppressLint
import android.os.Bundle
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.OnBackPressedCallback
import androidx.appcompat.app.AppCompatActivity
import org.json.JSONObject

/**
 * Hosts the KellerDarts WebApp locally inside a full-screen WebView with NO LAN server running.
 * Uses KellerNativeBridge backed directly by DataRepository so all profiles and matches are shared.
 */
class LocalPlayActivity : AppCompatActivity() {

    private lateinit var webView: WebView
    private lateinit var repository: DataRepository

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        repository = DataRepository(applicationContext)
        repository.onDataChangedListener = { json ->
            GoogleDriveBackupHelper.performAutoBackupIfEnabled(applicationContext, json)
        }

        webView = WebView(this)
        webView.setBackgroundColor(0xFF0E1319.toInt())
        val settings = webView.settings
        settings.javaScriptEnabled = true
        settings.domStorageEnabled = true
        settings.allowFileAccess = true
        settings.cacheMode = WebSettings.LOAD_NO_CACHE
        settings.useWideViewPort = true
        settings.loadWithOverviewMode = true

        webView.webChromeClient = WebChromeClient()
        webView.webViewClient = WebViewClient()
        webView.addJavascriptInterface(NativeBridge(), "KellerNativeBridge")
        setContentView(webView)

        webView.loadUrl("file:///android_asset/webapp/index.html")

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (webView.canGoBack()) {
                    webView.goBack()
                } else {
                    finish()
                }
            }
        })
    }

    override fun onDestroy() {
        webView.removeJavascriptInterface("KellerNativeBridge")
        webView.destroy()
        super.onDestroy()
    }

    inner class NativeBridge {
        @JavascriptInterface
        fun getData(): String = repository.getData().toString()

        @JavascriptInterface
        fun putData(rawJson: String): String {
            return repository.putData(JSONObject(rawJson)).toString()
        }

        @JavascriptInterface
        fun createPlayer(rawJson: String): String {
            val created = repository.createPlayer(JSONObject(rawJson))
            return created?.toString() ?: "{}"
        }

        @JavascriptInterface
        fun updatePlayer(rawJson: String): String {
            val obj = JSONObject(rawJson)
            val id = obj.optString("id", "")
            val patch = obj.optJSONObject("patch") ?: JSONObject()
            val updated = repository.updatePlayer(id, patch)
            return updated?.toString() ?: "{}"
        }

        @JavascriptInterface
        fun deletePlayer(id: String): String {
            val ok = repository.deletePlayer(id)
            return JSONObject().put("ok", ok).put("id", id).toString()
        }

        @JavascriptInterface
        fun saveMatch(rawJson: String): String {
            val obj = JSONObject(rawJson)
            val match = obj.optJSONObject("match") ?: JSONObject()
            val updatedPlayers = obj.optJSONArray("updatedPlayers")
            return repository.saveMatch(match, updatedPlayers).toString()
        }

        @JavascriptInterface
        fun getActiveGame(): String = repository.getActiveGame().toString()

        @JavascriptInterface
        fun saveActiveGame(rawJson: String): String {
            repository.saveActiveGame(JSONObject(rawJson))
            return JSONObject().put("ok", true).toString()
        }
    }
}
