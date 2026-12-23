using System;
using System.IO;
using System.Linq;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace PCMonitorStudio;

/// <summary>
/// Stores the layout (layout.json) and background image in %APPDATA%\PCMonitor.
/// Every save bumps "version"; the phone reloads the layout when it sees a new version.
/// </summary>
public sealed class LayoutStore
{
    private readonly object _lock = new();
    private readonly string _layoutPath;
    private readonly string _imageDir;
    private string? _json;

    public string Dir { get; }
    public long Version { get; private set; }
    public int FpsWindowSeconds { get; private set; } = 60;

    public LayoutStore(string? dir = null)
    {
        Dir = dir ?? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "PCMonitor");
        Directory.CreateDirectory(Dir);
        _layoutPath = Path.Combine(Dir, "layout.json");
        _imageDir = Path.Combine(Dir, "images");
        if (File.Exists(_layoutPath))
        {
            try { Apply(File.ReadAllText(_layoutPath)); } catch { /* broken file: start from the default layout */ }
        }
        try { DeleteUnusedImages(); } catch (IOException) { } catch (UnauthorizedAccessException) { }
    }

    /// <summary>The saved layout JSON, or "null" when none has been saved yet.</summary>
    public string Json { get { lock (_lock) return _json ?? "null"; } }

    public long Save(string json)
    {
        var node = JsonNode.Parse(json) as JsonObject ?? throw new ArgumentException("Layout must be a JSON object");
        if (node["widgets"] is not JsonArray) throw new ArgumentException("Layout has no widgets array");
        lock (_lock)
        {
            BackupIfScreenChanges(node);
            node["version"] = Version + 1;
            var text = node.ToJsonString(new JsonSerializerOptions { WriteIndented = true });
            var tmp = _layoutPath + ".tmp";
            File.WriteAllText(tmp, text);
            File.Move(tmp, _layoutPath, true);
            Apply(text);
            return Version;
        }
    }

    /// <summary>Keeps the old layout in the backups folder when a save changes the screen size.</summary>
    private void BackupIfScreenChanges(JsonObject next)
    {
        if (_json == null) return;
        var old = JsonNode.Parse(_json)?["canvas"];
        if (old == null || old["w"]?.ToString() == next["canvas"]?["w"]?.ToString()
                        && old["h"]?.ToString() == next["canvas"]?["h"]?.ToString()) return;
        var dir = Path.Combine(Dir, "backups");
        Directory.CreateDirectory(dir);
        File.WriteAllText(Path.Combine(dir, $"layout-{DateTime.Now:yyyyMMdd-HHmmss}-v{Version}.json"), _json);
    }

    private void Apply(string text)
    {
        var node = JsonNode.Parse(text) as JsonObject;
        if (node == null) return;
        _json = text;
        Version = node["version"]?.GetValue<long>() ?? 0;
        var window = node["settings"]?["fpsWindow"];
        if (window != null && int.TryParse(window.ToString(), out var w)) FpsWindowSeconds = Math.Max(0, w);
    }

    // --- images of the user's own themes ------------------------------------------

    /// <summary>Copies the background image, so that a theme keeps it when the background is changed. Returns its file name.</summary>
    public string? KeepBackground()
    {
        var path = BackgroundPath;
        if (path == null) return null;
        Directory.CreateDirectory(_imageDir);
        var name = Guid.NewGuid().ToString("N") + Path.GetExtension(path);
        File.Copy(path, Path.Combine(_imageDir, name));
        File.SetLastWriteTimeUtc(Path.Combine(_imageDir, name), DateTime.UtcNow);
        return name;
    }

    public string? ImagePath(string name)
    {
        if (!Guid.TryParseExact(Path.GetFileNameWithoutExtension(name), "N", out _) || !ImageExts.Contains(Path.GetExtension(name))) return null;
        var path = Path.Combine(_imageDir, Path.GetFileName(name));
        return File.Exists(path) ? path : null;
    }

    /// <summary>
    /// Deleting a theme can be undone in the editor, so its image is removed later: at the next start,
    /// when neither the layout nor a backup uses it. New images are left alone, their layout may not be saved yet.
    /// </summary>
    private void DeleteUnusedImages()
    {
        if (!Directory.Exists(_imageDir) || !File.Exists(_layoutPath)) return;
        var backups = Path.Combine(Dir, "backups");
        var used = string.Concat((Directory.Exists(backups) ? Directory.GetFiles(backups, "*.json") : Array.Empty<string>())
            .Append(_layoutPath).Select(File.ReadAllText));
        foreach (var f in Directory.GetFiles(_imageDir))
            if (File.GetLastWriteTimeUtc(f) < DateTime.UtcNow.AddDays(-1) && !used.Contains(Path.GetFileName(f))) File.Delete(f);
    }

    // --- background image ---------------------------------------------------------

    private static readonly string[] ImageExts = { ".png", ".jpg", ".webp", ".gif" };

    public string? BackgroundPath =>
        ImageExts.Select(e => Path.Combine(Dir, "background" + e)).FirstOrDefault(File.Exists);

    public void SaveBackground(byte[] data, string contentType)
    {
        string ext = contentType switch
        {
            "image/png" => ".png",
            "image/jpeg" => ".jpg",
            "image/webp" => ".webp",
            "image/gif" => ".gif",
            _ => throw new ArgumentException(Lang.T("The image must be PNG, JPG, WEBP or GIF", "Bilden måste vara PNG, JPG, WEBP eller GIF")),
        };
        DeleteBackground();
        File.WriteAllBytes(Path.Combine(Dir, "background" + ext), data);
    }

    public void DeleteBackground()
    {
        foreach (var e in ImageExts)
        {
            var p = Path.Combine(Dir, "background" + e);
            if (File.Exists(p)) File.Delete(p);
        }
    }
}
