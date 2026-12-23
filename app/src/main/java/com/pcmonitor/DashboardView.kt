package com.pcmonitor

import android.content.Context
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.Typeface
import android.text.TextUtils
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import java.util.Locale
import kotlin.math.roundToInt

private const val BG = 0xFF0B0D10.toInt()
private const val PANEL = 0xFF15181D.toInt()
private const val DIM = 0xFF7D8590.toInt()
private const val TEXT = 0xFFE6EDF3.toInt()
private const val GOOD = 0xFF3FB950.toInt()
private const val WARN = 0xFFD29922.toInt()
private const val HOT = 0xFFF85149.toInt()
private const val ACCENT = 0xFF58A6FF.toInt()

/** Full-screen dashboard: CPU | GPU | RAM columns, a status line, and a "No signal" overlay. */
class DashboardView(context: Context) : FrameLayout(context) {

    private val cpu = Panel(context, "CPU")
    private val gpu = Panel(context, "GPU")
    private val ram = Panel(context, "RAM")
    private val status = text(context, 13f, DIM)
    private val noSignal: View

    init {
        setBackgroundColor(BG)
        isLongClickable = true

        val columns = LinearLayout(context).apply {
            orientation = LinearLayout.HORIZONTAL
            for (p in listOf(cpu, gpu, ram)) {
                addView(p, LinearLayout.LayoutParams(0, LayoutParams.MATCH_PARENT, 1f).apply {
                    setMargins(dp(6), dp(6), dp(6), dp(6))
                })
            }
        }
        val root = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(10), dp(10), dp(10), dp(6))
            addView(columns, LinearLayout.LayoutParams(LayoutParams.MATCH_PARENT, 0, 1f))
            addView(status, LinearLayout.LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT).apply {
                setMargins(dp(8), dp(2), dp(8), 0)
            })
        }
        addView(root, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))

        noSignal = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setBackgroundColor(0xF00B0D10.toInt())
            addView(text(context, 48f, HOT, bold = true).apply { text = "No signal"; gravity = Gravity.CENTER })
            addView(text(context, 16f, DIM).apply {
                text = "Waiting for PC Monitor Studio or LibreHardwareMonitor… retrying every second\nConnect USB once and Wi-Fi works by itself. Long-press to type an address"
                gravity = Gravity.CENTER
                setPadding(0, dp(12), 0, 0)
            })
        }
        addView(noSignal, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
        status.text = "Connecting…"
    }

    fun render(state: StatsSource.State) {
        when (state) {
            is StatsSource.State.Studio -> noSignal.visibility = GONE
            is StatsSource.State.NoSignal -> {
                noSignal.visibility = VISIBLE
                status.text = "No signal"
            }
            is StatsSource.State.Ok -> {
                noSignal.visibility = GONE
                show(state.stats)
                status.text = when (state.via) {
                    StatsSource.Via.USB -> "● USB"
                    StatsSource.Via.WIFI -> "● Wi-Fi  ${state.host}"
                }
                status.setTextColor(if (state.via == StatsSource.Via.USB) GOOD else ACCENT)
            }
        }
    }

    private fun show(s: PcStats) {
        val c = s.cpu
        cpu.set(
            name = c?.name, load = c?.load,
            rows = listOf(
                "Temp" to temp(c?.temp),
                "Clock" to ghz(c?.clockMhz),
                "Power" to watts(c?.powerW),
            ),
        )
        val g = s.gpu
        gpu.set(
            name = g?.name, load = g?.load,
            rows = listOf(
                "Temp" to temp(g?.temp),
                "Clock" to mhz(g?.clockMhz),
                "Power" to watts(g?.powerW),
                "VRAM" to vram(g?.memUsedMb, g?.memTotalMb),
            ),
        )
        val r = s.ram
        val total = if (r?.usedGb != null && r.availableGb != null) r.usedGb + r.availableGb else null
        ram.set(
            name = total?.let { "${it.roundToInt()} GB" }, load = r?.load,
            rows = listOf(
                "Used" to plain(r?.usedGb?.let { fmt("%.1f GB", it) }),
                "Free" to plain(r?.availableGb?.let { fmt("%.1f GB", it) }),
            ),
        )
    }

    // --- formatting -----------------------------------------------------------------

    private class Cell(val text: String, val color: Int = TEXT)

    private fun plain(s: String?) = Cell(s ?: "–")
    private fun temp(t: Double?) = if (t == null) plain(null) else Cell("${t.roundToInt()} °C", heat(t, 60.0, 80.0))
    private fun ghz(m: Double?) = plain(m?.let { fmt("%.2f GHz", it / 1000) })
    private fun mhz(m: Double?) = plain(m?.let { "${it.roundToInt()} MHz" })
    private fun watts(w: Double?) = plain(w?.let { "${it.roundToInt()} W" })
    private fun vram(used: Double?, total: Double?) = plain(
        when {
            used != null && total != null && total > 0 -> fmt("%.1f / %.0f GB", used / 1024, total / 1024)
            used != null -> fmt("%.1f GB", used / 1024)
            else -> null
        },
    )

    private fun fmt(f: String, vararg v: Double) = String.format(Locale.US, f, *v.toTypedArray())

    // --- one column -----------------------------------------------------------------

    private inner class Panel(context: Context, label: String) : LinearLayout(context) {
        private val name = text(context, 13f, DIM).apply {
            maxLines = 1; ellipsize = TextUtils.TruncateAt.END
        }
        private val load = text(context, 64f, TEXT, bold = true)
        private val bar = Bar(context)
        private val rowsBox = LinearLayout(context).apply { orientation = VERTICAL }
        private val rowViews = mutableListOf<Pair<TextView, TextView>>()

        init {
            orientation = VERTICAL
            setPadding(dp(16), dp(12), dp(16), dp(12))
            background = android.graphics.drawable.GradientDrawable().apply {
                setColor(PANEL); cornerRadius = dp(14).toFloat()
            }
            addView(text(context, 15f, ACCENT, bold = true).apply { text = label; letterSpacing = 0.15f })
            addView(name)
            addView(load, LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT).apply { topMargin = dp(2) })
            addView(bar, LayoutParams(LayoutParams.MATCH_PARENT, dp(8)).apply { bottomMargin = dp(10) })
            addView(rowsBox)
            load.text = "–"
        }

        fun set(name: String?, load: Double?, rows: List<Pair<String, Cell>>) {
            this.name.text = name ?: ""
            this.load.text = load?.let { "${it.roundToInt()}%" } ?: "–"
            this.load.setTextColor(if (load == null) DIM else TEXT)
            bar.set(load, if (load == null) DIM else heat(load, 70.0, 90.0))
            while (rowViews.size < rows.size) {
                val row = LinearLayout(context).apply { orientation = HORIZONTAL }
                val k = text(context, 18f, DIM)
                val v = text(context, 22f, TEXT, bold = true).apply { gravity = Gravity.END }
                row.addView(k, LayoutParams(0, LayoutParams.WRAP_CONTENT, 1f))
                row.addView(v, LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT))
                rowsBox.addView(row, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT).apply { topMargin = dp(4) })
                rowViews += k to v
            }
            rows.forEachIndexed { i, (k, cell) ->
                rowViews[i].first.text = k
                rowViews[i].second.text = cell.text
                rowViews[i].second.setTextColor(cell.color)
            }
        }
    }

    private inner class Bar(context: Context) : View(context) {
        private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
        private val rect = RectF()
        private var fraction = 0f
        private var color = DIM

        fun set(percent: Double?, color: Int) {
            fraction = ((percent ?: 0.0) / 100.0).coerceIn(0.0, 1.0).toFloat()
            this.color = color
            invalidate()
        }

        override fun onDraw(canvas: Canvas) {
            val r = height / 2f
            rect.set(0f, 0f, width.toFloat(), height.toFloat())
            paint.color = 0xFF262B33.toInt()
            canvas.drawRoundRect(rect, r, r, paint)
            if (fraction > 0f) {
                rect.right = maxOf(width * fraction, height.toFloat())
                paint.color = color
                canvas.drawRoundRect(rect, r, r, paint)
            }
        }
    }

    private fun heat(v: Double, warn: Double, hot: Double) = when {
        v >= hot -> HOT
        v >= warn -> WARN
        else -> GOOD
    }

    private fun dp(v: Int) = (v * resources.displayMetrics.density).roundToInt()
}

private fun text(context: Context, sp: Float, color: Int, bold: Boolean = false) = TextView(context).apply {
    setTextSize(TypedValue.COMPLEX_UNIT_SP, sp)
    setTextColor(color)
    typeface = Typeface.create("sans-serif-condensed", if (bold) Typeface.BOLD else Typeface.NORMAL)
    fontFeatureSettings = "tnum"
    includeFontPadding = false
}
