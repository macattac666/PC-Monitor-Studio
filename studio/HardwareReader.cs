using System;
using System.Collections.Generic;
using System.Linq;
using System.Net.NetworkInformation;
using LibreHardwareMonitor.Hardware;
using LibreHardwareMonitor.KernelDriver;
using LibreHardwareMonitor.KernelDriver.PawnIo;

namespace PCMonitorStudio;

/// <summary>
/// Reads the sensors with LibreHardwareMonitorLib. Ids, names, groups, units and rounding are the same as in
/// LibreHardwareMonitor's own web server, so a layout works with either of them. Not thread safe.
/// </summary>
public sealed class HardwareReader : IDisposable
{
    /// <summary>Memory modules answer slowly and their temperature changes slowly.</summary>
    private static readonly TimeSpan SlowInterval = TimeSpan.FromSeconds(10);

    private readonly Computer _computer;
    private long _nextSlow = long.MinValue;
    private HashSet<string> _adapters = new();

    /// <summary>
    /// The processor and the motherboard can only be read as administrator and with the PawnIO driver, which
    /// LibreHardwareMonitor installs. Without them its web server is used instead. Nothing is installed from here.
    /// </summary>
    public static bool IsSupported => Environment.IsPrivilegedProcess && PawnIo.IsInstalled;

    public HardwareReader()
    {
        HardwareDriver.Kind = HardwareDriverKind.PawnIo;
        _computer = new Computer
        {
            IsCpuEnabled = true,
            IsGpuEnabled = true,
            IsMemoryEnabled = true,
            IsMotherboardEnabled = true,
            IsStorageEnabled = true,
            IsNetworkEnabled = true,
            IsControllerEnabled = true,
            IsPsuEnabled = true,
            IsBatteryEnabled = true,
            IsPowerMonitorEnabled = true,
        };
        try
        {
            _computer.Open();
        }
        catch
        {
            _computer.Close();
            throw;
        }
    }

    public List<Sensor> Read()
    {
        long now = Environment.TickCount64;
        bool slow = now >= _nextSlow;
        if (slow)
        {
            _nextSlow = now + (long)SlowInterval.TotalMilliseconds;
            _adapters = Adapters();
        }

        var list = new List<Sensor>();
        var ids = new HashSet<string>();
        foreach (var hw in _computer.Hardware.OrderBy(h => h.HardwareType))
        {
            var hwId = hw.Identifier.ToString();
            if (hw.HardwareType == HardwareType.Network && !_adapters.Any(a => hwId.Contains(a, StringComparison.OrdinalIgnoreCase))) continue;
            bool update = slow || !hwId.StartsWith("/memory/dimm", StringComparison.Ordinal);
            Add(hw, hw.Name, KindOf(hw.HardwareType), update, list, ids);
        }
        return list;
    }

    /// <summary>Ids of the network adapters that carry IP traffic. The library also lists Windows' hidden filters.</summary>
    private static HashSet<string> Adapters()
    {
        try
        {
            return NetworkInterface.GetAllNetworkInterfaces()
                .Where(n => n.Supports(NetworkInterfaceComponent.IPv4) || n.Supports(NetworkInterfaceComponent.IPv6))
                .Select(n => n.Id.Trim('{', '}')).ToHashSet();
        }
        catch (NetworkInformationException) { return new HashSet<string>(); }
    }

    private static void Add(IHardware hw, string name, string kind, bool update, List<Sensor> list, HashSet<string> ids)
    {
        if (update) hw.Update();
        foreach (var sub in hw.SubHardware.OrderBy(h => h.HardwareType)) Add(sub, name, kind, update, list, ids);
        foreach (var s in hw.Sensors.OrderBy(s => s.SensorType).ThenBy(s => s.Index))
        {
            // The library otherwise remembers every value for a day.
            if (s.ValuesTimeWindow != TimeSpan.Zero) s.ValuesTimeWindow = TimeSpan.Zero;
            if (s.Value is not { } raw || !float.IsFinite(raw)) continue;
            var (value, unit) = Convert(s, raw);
            string id = "lhm:" + s.Identifier;
            for (int n = 2; !ids.Add(id); n++) id = $"{id}#{n}";
            list.Add(new Sensor(id, name, kind, GroupOf(s.SensorType), s.Name, value, unit));
        }
    }

    private static string KindOf(HardwareType type) => type switch
    {
        HardwareType.Cpu => "cpu",
        HardwareType.GpuNvidia or HardwareType.GpuAmd or HardwareType.GpuIntel => "gpu",
        HardwareType.Memory => "ram",
        HardwareType.Storage => "storage",
        HardwareType.Motherboard => "mainboard",
        HardwareType.Network => "network",
        _ => "other",
    };

    private static string GroupOf(SensorType type) => type switch
    {
        SensorType.Voltage => "Voltages",
        SensorType.Current => "Currents",
        SensorType.Energy => "Capacities",
        SensorType.Clock => "Clocks",
        SensorType.Temperature => "Temperatures",
        SensorType.Fan => "Fans",
        SensorType.Flow => "Flows",
        SensorType.Control => "Controls",
        SensorType.Level => "Levels",
        SensorType.Power => "Powers",
        SensorType.Factor => "Factors",
        SensorType.Frequency => "Frequencies",
        SensorType.TimeSpan => "Times",
        SensorType.Timing => "Timings",
        SensorType.Noise => "Noise Levels",
        SensorType.Conductivity => "Conductivities",
        SensorType.Humidity => "Humidity Levels",
        _ => type.ToString(), // Load, Data, Throughput
    };

    private static (double value, string unit) Convert(ISensor s, float v) => s.SensorType switch
    {
        SensorType.Voltage => (Math.Round(v, 3), "V"),
        SensorType.Current => (Math.Round(v, 3), "A"),
        SensorType.Clock => (Math.Round(v, 1), "MHz"),
        SensorType.Temperature => (Math.Round(v, 1), "°C"),
        SensorType.Load or SensorType.Control or SensorType.Level => (Math.Round(v, 1), "%"),
        SensorType.Humidity => (Math.Round(v), "%"),
        SensorType.Fan => (Math.Round(v), "RPM"),
        SensorType.Flow => (Math.Round(v, 1), "L/h"),
        SensorType.Power => (Math.Round(v, 1), "W"),
        SensorType.Data => Bytes(v, "B"),
        SensorType.Throughput => s.Name == "Connection Speed" ? Bits(v) : Bytes(v, "B/s"),
        SensorType.Frequency => (Math.Round(v, 1), "Hz"),
        SensorType.TimeSpan => (Math.Round(v / 3600, 1), "h"),
        SensorType.Timing => (Math.Round(v, 3), "ns"),
        SensorType.Energy => (Math.Round(v), "mWh"),
        SensorType.Noise => (Math.Round(v), "dBA"),
        SensorType.Conductivity => (Math.Round(v, 1), "µS/cm"),
        _ => (Math.Round(v, 3), ""),
    };

    private static (double, string) Bytes(double v, string unit) =>
        v < 1L << 20 ? (Math.Round(v / (1L << 10), 1), "K" + unit)
        : v < 1L << 30 ? (Math.Round(v / (1L << 20), 1), "M" + unit)
        : v < 1L << 40 ? (Math.Round(v / (1L << 30), 1), "G" + unit)
        : (Math.Round(v / (1L << 40), 1), "T" + unit);

    private static (double, string) Bits(double v) =>
        v == 100_000_000 ? (100, "Mbps")
        : v == 1_000_000_000 ? (1, "Gbps")
        : v < 1L << 10 ? (Math.Round(v), "bps")
        : v < 1L << 20 ? (Math.Round(v / (1L << 10), 1), "Kbps")
        : v < 1L << 30 ? (Math.Round(v / (1L << 20), 1), "Mbps")
        : (Math.Round(v / (1L << 30), 1), "Gbps");

    public void Dispose() => _computer.Close();
}
