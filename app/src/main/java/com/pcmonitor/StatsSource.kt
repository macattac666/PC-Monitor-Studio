package com.pcmonitor

import android.content.SharedPreferences
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledExecutorService
import java.util.concurrent.TimeUnit

/**
 * Checks once a second where the PC can be reached, in this order:
 *
 * 1. PC Monitor Studio over USB      http://127.0.0.1:8086   (adb reverse tcp:8086 tcp:8086)
 * 2. LibreHardwareMonitor over USB   http://127.0.0.1:8085/data.json
 * 3. Studio over Wi-Fi               http://<host>:8086
 * 4. LibreHardwareMonitor over Wi-Fi http://<host>:8085/data.json
 *
 * The Wi-Fi hosts are the PC's own addresses, which Studio reports while USB is connected (so they
 * stay right when the router gives the PC a new one), and then the address typed in the settings.
 *
 * Studio → [State.Studio] (the activity shows Studio's display page in a WebView).
 * LHM only → [State.Ok] with parsed stats (the built-in dashboard).
 * After [NO_SIGNAL_AFTER] failed checks in a row it reports [State.NoSignal], and keeps retrying.
 */
class StatsSource(
    private val prefs: SharedPreferences,
    private val onState: (State) -> Unit,
) {
    enum class Via { USB, WIFI }

    sealed class State {
        data class Ok(val stats: PcStats, val via: Via, val host: String) : State()
        data class Studio(val baseUrl: String, val via: Via) : State()
        object NoSignal : State()
    }

    private var executor: ScheduledExecutorService? = null
    private var failures = 0

    @Synchronized
    fun start() {
        if (executor != null) return
        failures = 0
        executor = Executors.newSingleThreadScheduledExecutor().also {
            it.scheduleWithFixedDelay({ tick() }, 0, POLL_MS, TimeUnit.MILLISECONDS)
        }
    }

    @Synchronized
    fun stop() {
        executor?.shutdownNow()
        executor = null
    }

    private fun tick() {
        // Never let an exception escape: it would silently cancel the scheduled task.
        val state = try { poll() } catch (t: Throwable) { null }
        if (state != null) {
            failures = 0
            onState(state)
        } else if (++failures >= NO_SIGNAL_AFTER) {
            onState(State.NoSignal)
        }
    }

    private fun poll(): State? {
        // USB first: with no tunnel the connection is refused at once, so this is cheap.
        ping("127.0.0.1", STUDIO_PORT, 800, 1500)?.let {
            learnHosts(it)
            return State.Studio("http://127.0.0.1:$STUDIO_PORT", Via.USB)
        }
        fetch("127.0.0.1", LHM_PORT, "/data.json", connectMs = 800, readMs = 1500)?.let {
            return State.Ok(LhmParser.parse(it), Via.USB, "USB")
        }
        val hosts = (learnedHosts(prefs).map { it to STUDIO_PORT } +
            listOfNotNull(wifiHost(prefs)?.let { (host, port) -> host to (port ?: STUDIO_PORT) })).distinct()
        for ((host, port) in hosts) {
            if (ping(host, port, 1500, 2000) != null) return State.Studio("http://$host:$port", Via.WIFI)
        }
        for (host in hosts.map { it.first }.distinct()) {
            fetch(host, LHM_PORT, "/data.json", connectMs = 1500, readMs = 2000)?.let {
                return State.Ok(LhmParser.parse(it), Via.WIFI, "$host:$LHM_PORT")
            }
        }
        return null
    }

    /** Studio's reply, or null if it isn't Studio that answers. */
    private fun ping(host: String, port: Int, connectMs: Int, readMs: Int): String? =
        fetch(host, port, "/api/ping", connectMs, readMs)?.takeIf { it.startsWith("pcmonitor-studio") }

    /** The second line of the reply over USB has the PC's addresses. It is empty while the PC is offline: keep the old ones. */
    private fun learnHosts(reply: String) {
        val hosts = reply.substringAfter('\n', "").trim()
        if (hosts.isNotEmpty() && hosts != prefs.getString(PREF_LEARNED_HOSTS, null)) {
            prefs.edit().putString(PREF_LEARNED_HOSTS, hosts).apply()
        }
    }

    private fun fetch(host: String, port: Int, path: String, connectMs: Int, readMs: Int): String? {
        val conn = URL("http", host, port, path).openConnection() as HttpURLConnection
        return try {
            conn.connectTimeout = connectMs
            conn.readTimeout = readMs
            conn.useCaches = false
            if (conn.responseCode != 200) return null
            conn.inputStream.bufferedReader(Charsets.UTF_8).use { it.readText() }
        } catch (e: Exception) {
            null
        } finally {
            conn.disconnect()
        }
    }

    companion object {
        const val PREF_WIFI_HOST = "wifi_host"
        private const val PREF_LEARNED_HOSTS = "learned_hosts"
        const val STUDIO_PORT = 8086
        const val LHM_PORT = 8085
        private const val POLL_MS = 1000L
        private const val NO_SIGNAL_AFTER = 3

        /** The PC's addresses as Studio last reported them over USB. */
        fun learnedHosts(prefs: SharedPreferences): List<String> =
            prefs.getString(PREF_LEARNED_HOSTS, null)?.split(' ')?.filter { it.isNotEmpty() } ?: emptyList()

        /**
         * "192.168.1.20", "192.168.1.20:8086" or "http://pc.local:8086/" -> host and the Studio
         * port if one was typed (null = default).
         */
        fun wifiHost(prefs: SharedPreferences): Pair<String, Int?>? {
            val raw = prefs.getString(PREF_WIFI_HOST, null)
                ?.trim()
                ?.removePrefix("http://")
                ?.substringBefore('/')
                ?.takeIf { it.isNotEmpty() } ?: return null
            val host = raw.substringBefore(':')
            val port = raw.substringAfter(':', "").toIntOrNull()
            return if (host.isEmpty()) null else host to port
        }
    }
}
