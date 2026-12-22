package com.pcmonitor

import org.json.JSONObject

data class CpuStats(val name: String?, val load: Double?, val temp: Double?, val clockMhz: Double?, val powerW: Double?)
data class GpuStats(
    val name: String?, val load: Double?, val temp: Double?, val clockMhz: Double?, val powerW: Double?,
    val memUsedMb: Double?, val memTotalMb: Double?,
)
data class RamStats(val load: Double?, val usedGb: Double?, val availableGb: Double?)
data class PcStats(val cpu: CpuStats?, val gpu: GpuStats?, val ram: RamStats?)

/**
 * Parses LibreHardwareMonitor's /data.json tree.
 *
 * Nodes look like {"Text": "...", "Value": "45.0 °C", "ImageURL": "images_icon/cpu.png", "Children": [...]}.
 * Newer versions also add "SensorId" (e.g. "/amdcpu/0/temperature/2") and "Type".
 * Sensor kinds are told apart by the unit in Value, which works whatever the PC's locale.
 */
object LhmParser {

    enum class Kind { CPU, GPU, RAM }

    private class Hw(val kind: Kind, val name: String) {
        val sensors = mutableListOf<Sensor>()
    }

    private class Sensor(val name: String, val value: Double, val unit: String)

    private val numberRe = Regex("""-?\d+(?:[.,]\d+)?""")

    fun parse(json: String): PcStats {
        val hardware = mutableListOf<Hw>()
        walk(JSONObject(json), null, hardware)

        val cpu = hardware.firstOrNull { it.kind == Kind.CPU }
        val gpus = hardware.filter { it.kind == Kind.GPU }
        // Prefer a discrete GPU over integrated graphics.
        val gpu = gpus.firstOrNull { !it.name.contains("Intel", ignoreCase = true) } ?: gpus.firstOrNull()
        val ram = hardware.firstOrNull { it.kind == Kind.RAM && !it.name.contains("Virtual", true) }
            ?: hardware.firstOrNull { it.kind == Kind.RAM }

        return PcStats(cpu?.let(::cpuStats), gpu?.let(::gpuStats), ram?.let(::ramStats))
    }

    private fun walk(node: JSONObject, current: Hw?, out: MutableList<Hw>) {
        val text = node.optString("Text")
        val children = node.optJSONArray("Children")
        var hw = current

        val kind = kindOf(node.optString("ImageURL"))
        if (kind != null) {
            // Sub-hardware (e.g. a CPU's sub nodes) stays with its parent hardware.
            if (current == null) {
                hw = Hw(kind, text).also { out += it }
            }
        }

        if (children == null || children.length() == 0) {
            val value = node.optString("Value")
            if (hw != null && value.isNotBlank()) {
                parseValue(value)?.let { (v, unit) -> hw.sensors += Sensor(text, v, unit) }
            }
            return
        }
        for (i in 0 until children.length()) {
            children.optJSONObject(i)?.let { walk(it, hw, out) }
        }
    }

    private fun kindOf(imageUrl: String): Kind? {
        val img = imageUrl.substringAfterLast('/').lowercase()
        return when {
            img.isEmpty() -> null
            img.startsWith("cpu") -> Kind.CPU
            img.startsWith("nvidia") || img.startsWith("ati") || img.startsWith("amd") ||
                img.startsWith("intelgpu") || img.startsWith("gpu") -> Kind.GPU
            img.startsWith("ram") -> Kind.RAM
            else -> null
        }
    }

    /** "4 512,3 MHz" -> (4512.3, "MHz"). Returns null for "-" or other non-numbers. */
    internal fun parseValue(raw: String): Pair<Double, String>? {
        val compact = raw.replace(' ', ' ').trim()
        val noGroupSep = compact.replace(Regex("""(?<=\d) (?=\d{3}\b)"""), "")
        val m = numberRe.find(noGroupSep) ?: return null
        val v = m.value.replace(',', '.').toDoubleOrNull() ?: return null
        val unit = noGroupSep.substring(m.range.last + 1).trim()
        return v to unit
    }

    // --- picking ----------------------------------------------------------------

    private fun List<Sensor>.unit(vararg units: String) = filter { s -> units.any { s.unit.equals(it, true) } }

    private fun List<Sensor>.named(vararg names: String): Sensor? {
        for (n in names) firstOrNull { it.name.equals(n, true) }?.let { return it }
        return null
    }

    private fun cpuStats(hw: Hw): CpuStats {
        val s = hw.sensors
        val temps = s.unit("°C")
        val clocks = s.unit("MHz").filterNot { it.name.contains("Bus", true) }
        val coreClocks = clocks.filter { it.name.startsWith("Core #", true) || it.name.startsWith("P-Core", true) || it.name.startsWith("E-Core", true) }
        val loads = s.unit("%")
        return CpuStats(
            name = hw.name,
            load = loads.named("CPU Total")?.value ?: loads.maxOfOrNull { it.value },
            temp = temps.named("Core (Tctl/Tdie)", "CPU Package", "Core Max", "Tctl/Tdie", "Tdie", "Tctl", "Core Average")?.value
                ?: temps.maxOfOrNull { it.value },
            clockMhz = clocks.firstOrNull { it.name.contains("Average", true) }?.value
                ?: coreClocks.takeIf { it.isNotEmpty() }?.map { it.value }?.average()
                ?: clocks.maxOfOrNull { it.value },
            powerW = s.unit("W").named("Package", "CPU Package")?.value,
        )
    }

    private fun gpuStats(hw: Hw): GpuStats {
        val s = hw.sensors
        val temps = s.unit("°C")
        val power = s.unit("W")
        val mb = s.unit("MB")
        val gb = s.unit("GB")
        fun mem(name: String) = mb.named(name)?.value ?: gb.named(name)?.value?.times(1024)
        return GpuStats(
            name = hw.name,
            load = s.unit("%").named("GPU Core")?.value,
            temp = temps.named("GPU Core", "GPU Hot Spot")?.value ?: temps.maxOfOrNull { it.value },
            clockMhz = s.unit("MHz").named("GPU Core")?.value,
            powerW = power.named("GPU Package", "GPU Power", "GPU Board Power", "GPU Core")?.value
                ?: power.maxOfOrNull { it.value },
            memUsedMb = mem("GPU Memory Used") ?: mem("D3D Dedicated Memory Used"),
            memTotalMb = mem("GPU Memory Total") ?: mem("D3D Dedicated Memory Total"),
        )
    }

    private fun ramStats(hw: Hw): RamStats {
        val s = hw.sensors
        return RamStats(
            load = s.unit("%").named("Memory", "Physical Memory")?.value,
            usedGb = s.unit("GB").named("Memory Used", "Physical Memory Used", "Used Memory")?.value,
            availableGb = s.unit("GB").named("Memory Available", "Physical Memory Available", "Available Memory")?.value,
        )
    }
}
