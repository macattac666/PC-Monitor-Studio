using System;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Text.Json;

namespace PCMonitorStudio;

/// <summary>
/// Language of Studio: English, or Swedish. "auto" follows Windows (display language or region).
/// Saved in settings.json in the data folder. The editor's own texts are in wwwroot/i18n.js.
/// </summary>
public static class Lang
{
    private static readonly string[] Supported = { "en", "sv" };
    private static string _path = "";

    /// <summary>"auto" or a language code.</summary>
    public static string Setting { get; private set; } = "auto";

    public static string Current => Setting != "auto" ? Setting
        : new[] { CultureInfo.InstalledUICulture, CultureInfo.CurrentUICulture, CultureInfo.CurrentCulture }
            .Any(c => c.TwoLetterISOLanguageName == "sv") ? "sv" : "en";

    public static string T(string en, string sv) => Current == "sv" ? sv : en;

    public static void Load(string dir)
    {
        _path = Path.Combine(dir, "settings.json");
        try
        {
            if (!File.Exists(_path)) return;
            using var doc = JsonDocument.Parse(File.ReadAllText(_path));
            var value = doc.RootElement.GetProperty("language").GetString();
            if (IsValid(value)) Setting = value!;
        }
        catch { /* broken file: keep "auto" */ }
    }

    public static void Save(string? value)
    {
        if (!IsValid(value)) throw new ArgumentException("Unknown language");
        File.WriteAllText(_path, JsonSerializer.Serialize(new { language = value }));
        Setting = value!;
    }

    private static bool IsValid(string? value) => value == "auto" || Supported.Contains(value);
}
