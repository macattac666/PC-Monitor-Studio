using System;
using System.Collections.Generic;
using System.IO;
using System.IO.MemoryMappedFiles;
using System.Linq;
using System.Text;
using System.Threading;
using System.Threading.Tasks;

namespace PCMonitorStudio;

/// <summary>Current FPS numbers for the game RTSS is hooked into.</summary>
public sealed record FpsStats(string App, double? Current, double? Avg, double? Low1, double? Low01, double? FrameTimeMs, int Samples);

/// <summary>
/// Reads RivaTuner Statistics Server's shared memory ("RTSSSharedMemoryV2").
/// Layout follows RTSS SDK\Include\RTSSSharedMemory.h (v2.x, default 8-byte packing).
/// Every frame time RTSS records is collected, and AVG / 1% low / 0.1% low are
/// computed over a rolling window (FpsWindowSeconds, 0 = since the game started).
/// </summary>
public sealed class RtssReader : IDisposable
{
    // header
    private const uint Signature = 0x52545353; // 'RTSS'
    private const int HdrVersion = 4, HdrAppEntrySize = 8, HdrAppArrOffset = 12, HdrAppArrSize = 16;
    private const int HdrLastForegroundAppPid = 68; // v2.16+

    // application entry
    private const int AppPid = 0, AppName = 4, AppTime0 = 268, AppTime1 = 272, AppFrames = 276, AppFrameTime = 280;
    private const int AppFrameTimeBuf = 924, AppFrameTimeBufPos = 5020; // v2.5+, 1024 entries in µs
    private const int FrameTimeBufLen = 1024;

    private readonly CancellationTokenSource _cts = new();
    private readonly object _lock = new();
    private readonly Queue<(long t, uint us)> _frames = new();
    private uint[] _sorted = Array.Empty<uint>(); // reused: the statistics are computed four times a second
    private MemoryMappedFile? _mmf;
    private MemoryMappedViewAccessor? _view;

    private uint _pid;
    private uint _lastBufPos = uint.MaxValue;
    private uint _lastFrameTime;
    private long _lastBufMoveTicks;
    private FpsStats? _stats;

    public int FpsWindowSeconds { get; set; } = 60;
    public bool Online { get; private set; }
    public FpsStats? Stats { get { lock (_lock) return _stats; } }

    public void Start() => Task.Run(LoopAsync);

    public void ResetStats()
    {
        lock (_lock) _frames.Clear();
    }

    private async Task LoopAsync()
    {
        long lastCompute = 0;
        while (!_cts.IsCancellationRequested)
        {
            try
            {
                Poll();
                long now = Environment.TickCount64;
                if (now - lastCompute >= 250)
                {
                    Compute();
                    lastCompute = now;
                }
            }
            catch
            {
                Close();
                Online = false;
                lock (_lock) _stats = null;
            }
            try { await Task.Delay(50, _cts.Token); } catch { }
        }
    }

    private bool Open()
    {
        if (_view != null) return true;
        try
        {
            _mmf = MemoryMappedFile.OpenExisting("RTSSSharedMemoryV2", MemoryMappedFileRights.Read);
            _view = _mmf.CreateViewAccessor(0, 0, MemoryMappedFileAccess.Read);
            return true;
        }
        catch
        {
            Close();
            return false;
        }
    }

    private void Close()
    {
        _view?.Dispose(); _view = null;
        _mmf?.Dispose(); _mmf = null;
    }

    private void Poll()
    {
        if (!Open()) { Online = false; SetNoGame(); return; }
        var v = _view!;
        if (v.ReadUInt32(0) != Signature) { Close(); Online = false; SetNoGame(); return; }
        Online = true;

        uint version = v.ReadUInt32(HdrVersion);
        uint entrySize = v.ReadUInt32(HdrAppEntrySize);
        uint arrOffset = v.ReadUInt32(HdrAppArrOffset);
        uint arrSize = v.ReadUInt32(HdrAppArrSize);
        uint minor = version & 0xFFFF;

        long entry = FindEntry(v, version, entrySize, arrOffset, arrSize);
        if (entry < 0) { SetNoGame(); return; }

        uint pid = v.ReadUInt32(entry + AppPid);
        if (pid != _pid)
        {
            _pid = pid;
            _lastBufPos = uint.MaxValue;
            _lastFrameTime = 0;
            lock (_lock) _frames.Clear();
        }

        long now = Environment.TickCount64;
        bool collectedFromBuffer = false;
        if (minor >= 5)
        {
            uint pos = v.ReadUInt32(entry + AppFrameTimeBufPos) % FrameTimeBufLen;
            if (_lastBufPos == uint.MaxValue)
            {
                _lastBufPos = pos;
            }
            else if (pos != _lastBufPos)
            {
                int n = (int)((pos - _lastBufPos + FrameTimeBufLen) % FrameTimeBufLen);
                lock (_lock)
                {
                    for (int i = 0; i < n; i++)
                    {
                        uint idx = (_lastBufPos + (uint)i) % FrameTimeBufLen;
                        uint us = v.ReadUInt32(entry + AppFrameTimeBuf + idx * 4);
                        if (us > 0 && us < 5_000_000) _frames.Enqueue((now, us));
                    }
                }
                _lastBufPos = pos;
                _lastBufMoveTicks = now;
                collectedFromBuffer = true;
            }
        }

        // Fallback for when RTSS doesn't fill the frame time buffer: sample the last frame time.
        if (!collectedFromBuffer && now - _lastBufMoveTicks > 1500)
        {
            uint ft = v.ReadUInt32(entry + AppFrameTime);
            if (ft > 0 && ft != _lastFrameTime)
            {
                _lastFrameTime = ft;
                lock (_lock) _frames.Enqueue((now, ft));
            }
        }

        string name = ReadName(v, entry);
        uint t0 = v.ReadUInt32(entry + AppTime0), t1 = v.ReadUInt32(entry + AppTime1), frames = v.ReadUInt32(entry + AppFrames);
        double? current = t1 > t0 && frames > 0 ? 1000.0 * frames / (t1 - t0) : null;
        uint frameTime = v.ReadUInt32(entry + AppFrameTime);
        _currentName = name;
        _current = current;
        _frameTimeMs = frameTime > 0 ? frameTime / 1000.0 : null;
    }

    private string _currentName = "";
    private double? _current, _frameTimeMs;

    /// <summary>Foreground app if RTSS reports one, else the app that rendered most recently.</summary>
    private static long FindEntry(MemoryMappedViewAccessor v, uint version, uint entrySize, uint arrOffset, uint arrSize)
    {
        uint tickNow = (uint)Environment.TickCount;
        uint fgPid = (version & 0xFFFF) >= 16 ? v.ReadUInt32(HdrLastForegroundAppPid) : 0;
        long best = -1;
        uint bestTime = 0;
        for (uint i = 0; i < arrSize; i++)
        {
            long e = arrOffset + (long)i * entrySize;
            uint pid = v.ReadUInt32(e + AppPid);
            if (pid == 0) continue;
            uint t1 = v.ReadUInt32(e + AppTime1);
            if (t1 == 0 || unchecked(tickNow - t1) > 3000) continue; // not rendering right now
            if (pid == fgPid) return e;
            if (best < 0 || unchecked(t1 - bestTime) < 0x80000000) { best = e; bestTime = t1; }
        }
        return best;
    }

    private static string ReadName(MemoryMappedViewAccessor v, long entry)
    {
        var buf = new byte[260];
        v.ReadArray(entry + AppName, buf, 0, buf.Length);
        int len = Array.IndexOf(buf, (byte)0);
        var path = Encoding.Latin1.GetString(buf, 0, len < 0 ? buf.Length : len);
        return Path.GetFileName(path);
    }

    private void SetNoGame()
    {
        _currentName = "";
        _current = null;
        _frameTimeMs = null;
        if (_pid != 0)
        {
            _pid = 0;
            lock (_lock)
            {
                // A long game can leave millions of frame times behind.
                _frames.Clear();
                _frames.TrimExcess();
                _sorted = Array.Empty<uint>();
            }
        }
    }

    private void Compute()
    {
        lock (_lock)
        {
            if (_currentName.Length == 0)
            {
                _stats = null;
                return;
            }
            if (FpsWindowSeconds > 0)
            {
                long cutoff = Environment.TickCount64 - FpsWindowSeconds * 1000L;
                while (_frames.Count > 0 && _frames.Peek().t < cutoff) _frames.Dequeue();
            }
            while (_frames.Count > 2_000_000) _frames.Dequeue();

            double? avg = null, low1 = null, low01 = null;
            int n = _frames.Count;
            if (n >= 10)
            {
                if (_sorted.Length < n) _sorted = new uint[Math.Max(n, 2 * _sorted.Length)];
                var ft = _sorted.AsSpan(0, n);
                int at = 0;
                foreach (var (_, us) in _frames) ft[at++] = us;
                double sum = 0;
                foreach (var us in ft) sum += us;
                avg = 1e6 * n / sum;
                ft.Sort();
                // 1% low = FPS at the 99th percentile frame time (0.1% low: 99.9th).
                if (n >= 100) low1 = 1e6 / ft[(int)Math.Min(n - 1, Math.Floor(n * 0.99))];
                if (n >= 1000) low01 = 1e6 / ft[(int)Math.Min(n - 1, Math.Floor(n * 0.999))];
            }
            _stats = new FpsStats(_currentName, _current, avg, low1, low01, _frameTimeMs, n);
        }
    }

    /// <summary>Raw header values, for checking the reader against a running game.</summary>
    public object Debug()
    {
        if (_view == null) return new { online = false };
        var v = _view;
        uint version = v.ReadUInt32(HdrVersion);
        return new
        {
            online = true,
            version = $"{version >> 16}.{version & 0xFFFF}",
            entrySize = v.ReadUInt32(HdrAppEntrySize),
            arrOffset = v.ReadUInt32(HdrAppArrOffset),
            arrSize = v.ReadUInt32(HdrAppArrSize),
            pid = _pid,
            app = _currentName,
            bufPos = _lastBufPos,
            samples = _frames.Count,
        };
    }

    public void Dispose()
    {
        _cts.Cancel();
        Close();
    }
}
