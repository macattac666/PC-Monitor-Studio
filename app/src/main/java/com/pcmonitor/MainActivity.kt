package com.pcmonitor

import android.annotation.SuppressLint
import android.app.Activity
import android.app.AlertDialog
import android.content.Context
import android.content.pm.ActivityInfo
import android.os.Build
import android.os.Bundle
import android.text.InputType
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import org.json.JSONObject

class MainActivity : Activity() {

    private lateinit var dashboard: DashboardView
    private lateinit var web: WebView
    private lateinit var source: StatsSource

    /** Base URL the WebView currently shows, or null when it must (re)load. */
    private var loadedBase: String? = null

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)

        val prefs = getSharedPreferences("settings", Context.MODE_PRIVATE)
        applyOrientation(prefs.getBoolean(PREF_PORTRAIT, false))
        dashboard = DashboardView(this)
        web = WebView(this).apply {
            setBackgroundColor(0xFF000000.toInt())
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.setSupportZoom(false)
            isVerticalScrollBarEnabled = false
            isHorizontalScrollBarEnabled = false
            overScrollMode = View.OVER_SCROLL_NEVER
            isHapticFeedbackEnabled = false
            webViewClient = WebViewClient()
            addJavascriptInterface(PageBridge(), "PCMonitorApp")
            visibility = View.GONE
        }
        val root = FrameLayout(this)
        val match = ViewGroup.LayoutParams.MATCH_PARENT
        root.addView(dashboard, FrameLayout.LayoutParams(match, match))
        root.addView(web, FrameLayout.LayoutParams(match, match))
        // From Android 15 apps are drawn under the camera cutout. Keep the display clear of it, as on older versions.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            root.setBackgroundColor(0xFF000000.toInt())
            root.setOnApplyWindowInsetsListener { v, insets ->
                val c = insets.displayCutout
                v.setPadding(c?.safeInsetLeft ?: 0, c?.safeInsetTop ?: 0, c?.safeInsetRight ?: 0, c?.safeInsetBottom ?: 0)
                insets
            }
        }
        setContentView(root)

        // Hidden settings: long-press anywhere.
        dashboard.setOnLongClickListener { showSettings(); true }
        web.setOnLongClickListener { showSettings(); true }

        source = StatsSource(prefs) { state ->
            runOnUiThread { if (!isFinishing) show(state) }
        }
    }

    /** Follows the layout: Studio's page asks for portrait when the layout is taller than it is wide. */
    private fun applyOrientation(portrait: Boolean) {
        requestedOrientation = if (portrait) ActivityInfo.SCREEN_ORIENTATION_SENSOR_PORTRAIT
        else ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
    }

    /** What Studio's display page can use, as window.PCMonitorApp. Called on a WebView thread. */
    private inner class PageBridge {
        @JavascriptInterface
        fun device(): String =
            JSONObject().put("maker", Build.MANUFACTURER).put("model", Build.MODEL).toString()

        @JavascriptInterface
        fun setPortrait(portrait: Boolean) {
            runOnUiThread {
                getSharedPreferences("settings", Context.MODE_PRIVATE).edit().putBoolean(PREF_PORTRAIT, portrait).apply()
                applyOrientation(portrait)
            }
        }
    }

    private companion object {
        const val PREF_PORTRAIT = "portrait"
    }

    private fun show(state: StatsSource.State) {
        when (state) {
            is StatsSource.State.Studio -> {
                if (loadedBase != state.baseUrl) {
                    loadedBase = state.baseUrl
                    web.loadUrl(state.baseUrl + "/display.html")
                }
                web.visibility = View.VISIBLE
            }
            else -> {
                // Built-in dashboard (LHM directly) or the "No signal" screen.
                web.visibility = View.GONE
                if (loadedBase != null) {
                    loadedBase = null
                    web.loadUrl("about:blank")
                }
            }
        }
        dashboard.render(state)
    }

    override fun onResume() {
        super.onResume()
        hideSystemBars()
        web.onResume()
        source.start()
    }

    override fun onPause() {
        source.stop()
        web.onPause()
        super.onPause()
    }

    override fun onDestroy() {
        web.destroy()
        super.onDestroy()
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) hideSystemBars()
    }

    @Suppress("DEPRECATION")
    private fun hideSystemBars() {
        window.decorView.systemUiVisibility = (View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
            or View.SYSTEM_UI_FLAG_FULLSCREEN
            or View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
            or View.SYSTEM_UI_FLAG_LAYOUT_STABLE
            or View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
            or View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION)
    }

    private fun showSettings() {
        val prefs = getSharedPreferences("settings", Context.MODE_PRIVATE)
        val pad = (20 * resources.displayMetrics.density).toInt()

        val input = EditText(this).apply {
            hint = "192.168.1.20"
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI
            setSingleLine()
            setText(prefs.getString(StatsSource.PREF_WIFI_HOST, ""))
        }
        val info = TextView(this).apply {
            val learned = StatsSource.learnedHosts(prefs)
            text = "USB is always tried first. When it doesn't answer, the app uses Wi-Fi. It learns the PC's address by " +
                "itself while USB is connected to PC Monitor Studio" +
                (if (learned.isEmpty()) ". " else " (now ${learned.joinToString()}). ") +
                "Type an address only if that isn't enough."
            setPadding(0, 0, 0, pad / 2)
        }
        val box = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(pad, pad / 2, pad, 0)
            addView(info)
            addView(input)
        }

        AlertDialog.Builder(this, android.R.style.Theme_DeviceDefault_Dialog_Alert)
            .setTitle("Wi-Fi fallback address")
            .setView(box)
            .setPositiveButton("Save") { _, _ ->
                prefs.edit().putString(StatsSource.PREF_WIFI_HOST, input.text.toString().trim()).apply()
            }
            .setNeutralButton("Clear") { _, _ ->
                prefs.edit().remove(StatsSource.PREF_WIFI_HOST).apply()
            }
            .setNegativeButton("Cancel", null)
            .setOnDismissListener { hideSystemBars() }
            .show()
    }
}
