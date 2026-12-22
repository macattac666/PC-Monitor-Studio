using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.Json;

namespace PCMonitorStudio;

/// <summary>
/// The user's own phones, in %APPDATA%\PCMonitor\devices.json: sizes typed in by hand and phones that have
/// been connected (with the area the app really can use). The built-in list is wwwroot/devices.json.
/// Sizes are stored portrait: W is the short side.
/// </summary>
public sealed class DeviceStore
{
    public sealed record Device(string Name, int W, int H, bool Seen);

    private const int MaxDevices = 200;
    private static readonly JsonSerializerOptions Options = new(JsonSerializerDefaults.Web) { WriteIndented = true };

    private readonly object _lock = new();
    private readonly string _path;
    private List<Device> _devices = new();

    public DeviceStore(string dir)
    {
        _path = Path.Combine(dir, "devices.json");
        try
        {
            if (File.Exists(_path)) _devices = JsonSerializer.Deserialize<List<Device>>(File.ReadAllText(_path), Options) ?? new();
        }
        catch { /* broken file: start empty */ }
    }

    public IReadOnlyList<Device> Mine() { lock (_lock) return _devices.ToArray(); }

    public void AddCustom(string name, int w, int h)
    {
        name = name.Trim();
        if (name.Length is 0 or > 80) throw new ArgumentException(Lang.T("Enter a name of at most 80 characters", "Skriv ett namn på högst 80 tecken"));
        if (Math.Min(w, h) < 200 || Math.Max(w, h) > 8000) throw new ArgumentException(Lang.T("The size must be between 200 and 8000 pixels", "Storleken måste vara mellan 200 och 8000 pixlar"));
        Put(new Device(name, Math.Min(w, h), Math.Max(w, h), false));
    }

    /// <summary>Called for every report from the app; only writes the file when something changed.</summary>
    public void Remember(string name, int w, int h)
    {
        if (Math.Min(w, h) < 200 || Math.Max(w, h) > 8000 || name.Length > 80) return;
        Put(new Device(name, Math.Min(w, h), Math.Max(w, h), true));
    }

    public void Remove(string name)
    {
        lock (_lock)
        {
            if (_devices.RemoveAll(d => d.Name == name) > 0) Write();
        }
    }

    private void Put(Device device)
    {
        lock (_lock)
        {
            if (_devices.Contains(device)) return;
            // A foldable reports one size per screen, so connected phones are kept per name and size.
            if (!device.Seen) _devices.RemoveAll(d => d.Name == device.Name && !d.Seen);
            if (_devices.Count >= MaxDevices) return;
            _devices.Add(device);
            Write();
        }
    }

    private void Write()
    {
        var tmp = _path + ".tmp";
        File.WriteAllText(tmp, JsonSerializer.Serialize(_devices, Options));
        File.Move(tmp, _path, true);
    }

    /// <summary>"samsung" + "SM-S928B" -> "Samsung SM-S928B"; the maker is not repeated when the model already has it.</summary>
    public static string DisplayName(string maker, string model)
    {
        if (model == "") return "";
        if (maker == "" || model.StartsWith(maker, StringComparison.OrdinalIgnoreCase)) return model;
        return char.ToUpperInvariant(maker[0]) + maker[1..] + " " + model;
    }
}
