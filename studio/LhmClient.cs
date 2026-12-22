using System;
using System.Collections.Generic;
using System.Globalization;
using System.Net.Http;
using System.Text.Json;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;

namespace PCMonitorStudio;

/// <summary>One LibreHardwareMonitor reading.</summary>
public sealed record Sensor(string Id, string Hardware, string Kind, string Group, string Name, double Value, string Unit);

/// <summary>Polls LibreHardwareMonitor's web server (/data.json) once a second.</summary>
public sealed class LhmClient : IDisposable
{
    private readonly HttpClient _http = new() { Timeout = TimeSpan.FromSeconds(2) };
    private readonly string _url;
    private readonly CancellationTokenSource _cts = new();
    private volatile IReadOnlyList<Sensor> _sensors = Array.Empty<Sensor>();
    private long _lastOkTicks;

    public LhmClient(string url = "http://127.0.0.1:8085/data.json") => _url = url;

    public IReadOnlyList<Sensor> Sensors => Online ? _sensors : Array.Empty<Sensor>();
    public bool Online => DateTime.UtcNow.Ticks - Interlocked.Read(ref _lastOkTicks) < TimeSpan.FromSeconds(4).Ticks;

    public void Start() => Task.Run(LoopAsync);

    private async Task LoopAsync()
    {
        while (!_cts.IsCancellationRequested)
        {
            try
            {
                var json = await _http.GetStringAsync(_url, _cts.Token);
                _sensors = Parse(json);
                Interlocked.Exchange(ref _lastOkTicks, DateTime.UtcNow.Ticks);
            }
            catch { /* LHM not running / web server off: Online turns false */ }
            try { await Task.Delay(1000, _cts.Token); } catch { }
        }
    }

    public static List<Sensor> Parse(string json)
    {
        using var doc = JsonDocument.Parse(json);
        var list = new List<Sensor>();
        var ids = new HashSet<string>();
        Walk(doc.RootElement, 0, null, null, null, list, ids);
        return list;
    }

    // depth 0 = "Sensor" root, 1 = computer, 2 = hardware, deeper = groups / sub-hardware / sensors
    private static void Walk(JsonElement node, int depth, string? hw, string? kind, string? parentText,
                             List<Sensor> output, HashSet<string> ids)
    {
        string text = Str(node, "Text");
        if (depth == 2)
        {
            hw = text;
            kind = KindOf(Str(node, "ImageURL"));
        }

        bool hasChildren = node.TryGetProperty("Children", out var children)
                           && children.ValueKind == JsonValueKind.Array && children.GetArrayLength() > 0;
        if (!hasChildren)
        {
            if (hw != null && ParseValue(Str(node, "Value")) is { } pv)
            {
                string sid = Str(node, "SensorId");
                string id = "lhm:" + (sid.Length > 0 ? sid : $"{hw}/{parentText}/{text}");
                for (int n = 2; !ids.Add(id); n++) id = $"{id}#{n}";
                output.Add(new Sensor(id, hw, kind ?? "other", parentText ?? "", text, pv.value, pv.unit));
            }
            return;
        }
        foreach (var child in children.EnumerateArray())
            Walk(child, depth + 1, hw, kind, text, output, ids);
    }

    private static string Str(JsonElement e, string name) =>
        e.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() ?? "" : "";

    private static string KindOf(string imageUrl)
    {
        var img = imageUrl[(imageUrl.LastIndexOf('/') + 1)..].ToLowerInvariant();
        if (img.StartsWith("cpu")) return "cpu";
        if (img.StartsWith("nvidia") || img.StartsWith("ati") || img.StartsWith("amd") || img.StartsWith("intelgpu") || img.StartsWith("gpu")) return "gpu";
        if (img.StartsWith("ram")) return "ram";
        if (img.StartsWith("hdd") || img.StartsWith("ssd") || img.StartsWith("nvme")) return "storage";
        if (img.StartsWith("mainboard")) return "mainboard";
        if (img.StartsWith("nic") || img.StartsWith("ethernet") || img.StartsWith("wifi")) return "network";
        return "other";
    }

    private static readonly Regex GroupSep = new(@"(?<=\d)[   ](?=\d{3}\b)", RegexOptions.Compiled);
    private static readonly Regex Number = new(@"-?\d+(?:[.,]\d+)?", RegexOptions.Compiled);

    /// <summary>"4 512,3 MHz" → (4512.3, "MHz"). Works for '.' and ',' decimal separators.</summary>
    public static (double value, string unit)? ParseValue(string raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return null;
        var s = GroupSep.Replace(raw.Trim(), "");
        var m = Number.Match(s);
        if (!m.Success) return null;
        if (!double.TryParse(m.Value.Replace(',', '.'), NumberStyles.Float, CultureInfo.InvariantCulture, out var v)) return null;
        return (v, s[(m.Index + m.Length)..].Trim());
    }

    public void Dispose()
    {
        _cts.Cancel();
        _http.Dispose();
    }
}
