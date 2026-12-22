using System;
using System.Collections.Generic;
using System.Linq;

namespace PCMonitorStudio;

public sealed record CatalogEntry(string Id, string Label, string Group, string Unit, bool Text = false);

/// <summary>
/// Builds the value map the display reads: friendly ids (cpu.temp, fps.avg …) plus every
/// raw LibreHardwareMonitor sensor (lhm:…), and a catalog of them for the editor.
/// </summary>
public static class Metrics
{
    private static CatalogEntry[] Quick => new CatalogEntry[]
    {
        new("fps.current", "FPS", "FPS (RTSS)", "FPS"),
        new("fps.avg", "FPS AVG", "FPS (RTSS)", "FPS"),
        new("fps.low1", "FPS 1% Low", "FPS (RTSS)", "FPS"),
        new("fps.low01", "FPS 0.1% Low", "FPS (RTSS)", "FPS"),
        new("fps.frametime", "Frametime", "FPS (RTSS)", "ms"),
        new("fps.app", Lang.T("Game / app", "Spel / app"), "FPS (RTSS)", "", true),

        new("cpu.load", Lang.T("CPU load", "CPU-last"), "CPU", "%"),
        new("cpu.temp", Lang.T("CPU temp", "CPU-temp"), "CPU", "°C"),
        new("cpu.clock", Lang.T("CPU clock", "CPU-klock"), "CPU", "GHz"),
        new("cpu.power", Lang.T("CPU power", "CPU-effekt"), "CPU", "W"),
        new("cpu.name", Lang.T("CPU name", "CPU-namn"), "CPU", "", true),

        new("gpu.load", Lang.T("GPU load", "GPU-last"), "GPU", "%"),
        new("gpu.temp", Lang.T("GPU temp", "GPU-temp"), "GPU", "°C"),
        new("gpu.hotspot", "GPU hotspot", "GPU", "°C"),
        new("gpu.clock", Lang.T("GPU clock", "GPU-klock"), "GPU", "MHz"),
        new("gpu.memclock", Lang.T("VRAM clock", "VRAM-klock"), "GPU", "MHz"),
        new("gpu.power", Lang.T("GPU power", "GPU-effekt"), "GPU", "W"),
        new("gpu.fan", Lang.T("GPU fan", "GPU-fläkt"), "GPU", "RPM"),
        new("gpu.vram.used", Lang.T("VRAM used", "VRAM använt"), "GPU", "GB"),
        new("gpu.vram.total", Lang.T("VRAM total", "VRAM totalt"), "GPU", "GB"),
        new("gpu.vram.load", Lang.T("VRAM load", "VRAM-last"), "GPU", "%"),
        new("gpu.name", Lang.T("GPU name", "GPU-namn"), "GPU", "", true),

        new("ram.load", Lang.T("RAM load", "RAM-last"), "RAM", "%"),
        new("ram.used", Lang.T("RAM used", "RAM använt"), "RAM", "GB"),
        new("ram.free", Lang.T("RAM free", "RAM ledigt"), "RAM", "GB"),
        new("ram.total", Lang.T("RAM total", "RAM totalt"), "RAM", "GB"),
    };

    public static Dictionary<string, object?> Values(IReadOnlyList<Sensor> sensors, FpsStats? fps)
    {
        var d = new Dictionary<string, object?>();

        d["fps.current"] = Round(fps?.Current);
        d["fps.avg"] = Round(fps?.Avg);
        d["fps.low1"] = Round(fps?.Low1);
        d["fps.low01"] = Round(fps?.Low01);
        d["fps.frametime"] = Round(fps?.FrameTimeMs, 2);
        d["fps.app"] = fps?.App;

        var cpu = Pick(sensors, "cpu", _ => true);
        var gpus = sensors.Where(s => s.Kind == "gpu").Select(s => s.Hardware).Distinct().ToList();
        string? gpuName = gpus.FirstOrDefault(n => !n.Contains("Intel", StringComparison.OrdinalIgnoreCase)) ?? gpus.FirstOrDefault();
        var gpu = sensors.Where(s => s.Kind == "gpu" && s.Hardware == gpuName).ToList();
        var ramHw = sensors.Where(s => s.Kind == "ram").Select(s => s.Hardware).Distinct()
            .OrderBy(n => n.Contains("Virtual", StringComparison.OrdinalIgnoreCase) ? 1 : 0).FirstOrDefault();
        var ram = sensors.Where(s => s.Kind == "ram" && s.Hardware == ramHw).ToList();

        // CPU
        var cpuLoads = cpu.Where(s => s.Unit == "%").ToList();
        d["cpu.load"] = Round(Named(cpuLoads, "CPU Total")?.Value ?? Max(cpuLoads));
        var cpuTemps = cpu.Where(s => s.Unit == "°C").ToList();
        d["cpu.temp"] = Round(Named(cpuTemps, "Core (Tctl/Tdie)", "CPU Package", "Core Max", "Tctl/Tdie", "Tdie", "Tctl", "Core Average")?.Value ?? Max(cpuTemps));
        var clocks = cpu.Where(s => s.Unit == "MHz" && !s.Name.Contains("Bus", StringComparison.OrdinalIgnoreCase)).ToList();
        var coreClocks = clocks.Where(s => s.Name.StartsWith("Core #") || s.Name.StartsWith("P-Core") || s.Name.StartsWith("E-Core")).ToList();
        double? mhz = clocks.FirstOrDefault(s => s.Name.Contains("Average", StringComparison.OrdinalIgnoreCase))?.Value
                      ?? (coreClocks.Count > 0 ? coreClocks.Average(s => s.Value) : Max(clocks));
        d["cpu.clock"] = Round(mhz / 1000, 2);
        d["cpu.power"] = Round(Named(cpu.Where(s => s.Unit == "W").ToList(), "Package", "CPU Package")?.Value);
        d["cpu.name"] = cpu.FirstOrDefault()?.Hardware;

        // GPU
        d["gpu.load"] = Round(Named(gpu.Where(s => s.Unit == "%").ToList(), "GPU Core")?.Value);
        var gpuTemps = gpu.Where(s => s.Unit == "°C").ToList();
        d["gpu.temp"] = Round(Named(gpuTemps, "GPU Core")?.Value ?? Max(gpuTemps));
        d["gpu.hotspot"] = Round(Named(gpuTemps, "GPU Hot Spot")?.Value);
        var gpuClocks = gpu.Where(s => s.Unit == "MHz").ToList();
        d["gpu.clock"] = Round(Named(gpuClocks, "GPU Core")?.Value);
        d["gpu.memclock"] = Round(Named(gpuClocks, "GPU Memory")?.Value);
        var gpuPower = gpu.Where(s => s.Unit == "W").ToList();
        d["gpu.power"] = Round(Named(gpuPower, "GPU Package", "GPU Power", "GPU Board Power", "GPU Core")?.Value ?? Max(gpuPower));
        d["gpu.fan"] = Round(gpu.FirstOrDefault(s => s.Unit == "RPM")?.Value);
        d["gpu.vram.used"] = Round(MemGb(gpu, "GPU Memory Used") ?? MemGb(gpu, "D3D Dedicated Memory Used"), 1);
        d["gpu.vram.total"] = Round(MemGb(gpu, "GPU Memory Total") ?? MemGb(gpu, "D3D Dedicated Memory Total"), 1);
        d["gpu.vram.load"] = Round(Named(gpu.Where(s => s.Unit == "%").ToList(), "GPU Memory")?.Value);
        d["gpu.name"] = gpuName;

        // RAM
        d["ram.load"] = Round(Named(ram.Where(s => s.Unit == "%").ToList(), "Memory", "Physical Memory")?.Value);
        var ramGb = ram.Where(s => s.Unit == "GB").ToList();
        double? used = Named(ramGb, "Memory Used", "Physical Memory Used", "Used Memory")?.Value;
        double? free = Named(ramGb, "Memory Available", "Physical Memory Available", "Available Memory")?.Value;
        d["ram.used"] = Round(used, 1);
        d["ram.free"] = Round(free, 1);
        d["ram.total"] = used != null && free != null ? Math.Round(used.Value + free.Value) : null;

        foreach (var s in sensors) d[s.Id] = s.Value;
        return d;
    }

    public static List<CatalogEntry> Catalog(IReadOnlyList<Sensor> sensors)
    {
        var list = new List<CatalogEntry>(Quick);
        foreach (var s in sensors)
            list.Add(new CatalogEntry(s.Id, $"{s.Name} ({s.Group})", s.Hardware, s.Unit));
        return list;
    }

    private static List<Sensor> Pick(IReadOnlyList<Sensor> sensors, string kind, Func<Sensor, bool> filter)
    {
        var hw = sensors.FirstOrDefault(s => s.Kind == kind)?.Hardware;
        return sensors.Where(s => s.Kind == kind && s.Hardware == hw && filter(s)).ToList();
    }

    private static Sensor? Named(List<Sensor> list, params string[] names)
    {
        foreach (var n in names)
        {
            var s = list.FirstOrDefault(x => x.Name.Equals(n, StringComparison.OrdinalIgnoreCase));
            if (s != null) return s;
        }
        return null;
    }

    private static double? Max(List<Sensor> list) => list.Count > 0 ? list.Max(s => s.Value) : null;

    private static double? MemGb(List<Sensor> gpu, string name)
    {
        var s = gpu.FirstOrDefault(x => x.Name.Equals(name, StringComparison.OrdinalIgnoreCase));
        if (s == null) return null;
        return s.Unit == "MB" ? s.Value / 1024 : s.Unit == "GB" ? s.Value : null;
    }

    private static double? Round(double? v, int decimals = 1) => v is { } x && double.IsFinite(x) ? Math.Round(x, decimals) : null;
}
