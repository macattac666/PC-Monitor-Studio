using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using Microsoft.Win32;

namespace PCMonitorStudio;

/// <summary>One sensor reading.</summary>
public sealed record Sensor(string Id, string Hardware, string Kind, string Group, string Name, double Value, string Unit);

/// <summary>
/// Reads the sensors once a second: directly when that is possible, otherwise from LibreHardwareMonitor's web server.
/// </summary>
public sealed class SensorSource : IDisposable
{
    private const int MaxFailures = 5;

    private readonly LhmClient _web = new();
    private readonly ManualResetEventSlim _stop = new();
    private readonly Thread _thread;
    private readonly bool _webOnly;
    private volatile IReadOnlyList<Sensor> _sensors = Array.Empty<Sensor>();
    private volatile bool _direct, _woke;
    private long _lastOk = -10_000;

    /// <param name="webOnly">Always use LibreHardwareMonitor's web server.</param>
    public SensorSource(bool webOnly = false)
    {
        _webOnly = webOnly;
        _thread = new Thread(Loop) { IsBackground = true, Name = "Sensors" };
    }

    public IReadOnlyList<Sensor> Sensors => Online ? _sensors : Array.Empty<Sensor>();
    public bool Online => Environment.TickCount64 - Interlocked.Read(ref _lastOk) < 4000;
    /// <summary>True when Studio reads the sensors itself.</summary>
    public bool Direct => _direct;

    public void Start()
    {
        SystemEvents.PowerModeChanged += OnPowerMode;
        _thread.Start();
    }

    private void OnPowerMode(object sender, PowerModeChangedEventArgs e)
    {
        if (e.Mode == PowerModes.Resume) _woke = true;
    }

    private void Loop()
    {
        HardwareReader? reader = _webOnly ? null : Open();
        int failures = 0;
        try
        {
            while (!_stop.IsSet)
            {
                long started = Environment.TickCount64;
                if (_woke)
                {
                    // Hardware has to be found again after sleep.
                    _woke = false;
                    if (reader != null)
                    {
                        reader.Dispose();
                        reader = Open();
                    }
                }
                _direct = reader != null;
                try
                {
                    _sensors = reader != null ? reader.Read() : _web.Read();
                    Interlocked.Exchange(ref _lastOk, Environment.TickCount64);
                    failures = 0;
                }
                catch (Exception) when (reader == null) { /* LibreHardwareMonitor is not running, or its web server is off: Online turns false */ }
                catch (Exception)
                {
                    if (++failures >= MaxFailures)
                    {
                        reader!.Dispose();
                        reader = null;
                    }
                }
                _stop.Wait((int)Math.Clamp(1000 - (Environment.TickCount64 - started), 100, 1000));
            }
        }
        finally
        {
            reader?.Dispose();
        }
    }

    /// <summary>A reader that can see the processor's temperature, or null.</summary>
    private static HardwareReader? Open()
    {
        HardwareReader? reader = null;
        try
        {
            if (!HardwareReader.IsSupported) return null;
            reader = new HardwareReader();
            if (reader.Read().Any(s => s is { Kind: "cpu", Unit: "°C" })) return reader;
        }
        catch (Exception) { /* use the web server */ }
        reader?.Dispose();
        return null;
    }

    public void Dispose()
    {
        SystemEvents.PowerModeChanged -= OnPowerMode;
        _stop.Set();
        if (_thread.IsAlive) _thread.Join(3000);
        _web.Dispose();
    }
}
