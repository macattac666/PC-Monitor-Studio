using System;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Logging;

namespace PCMonitorStudio;

/// <summary>
/// HTTP server on port 8086 (all interfaces, so the Wi-Fi fallback works too; see IsAllowed):
///   /editor.html, /display.html  – the editor and the phone's display page
///   /api/data       – current values (1 Hz from the phone)
///   /api/sensors    – catalog of everything that can be shown
///   /api/layout     – GET / PUT the layout
///   /api/devices    – the phone list, own sizes and phones that have been connected
///   /api/settings   – PUT the language
///   /api/images/…   – images of the user's own themes
///   /api/background – GET / POST / DELETE the background image
/// </summary>
public static class WebServer
{
    public static int Port { get; set; } = 8086;

    public sealed record DisplayInfo(int W, int H, double Dpr, DateTime Seen, string Name, bool App);

    private static DisplayInfo? _display;

    public static WebApplication Start(LayoutStore store, SensorSource sensors, RtssReader rtss)
    {
        var devices = new DeviceStore(store.Dir);
        var baseDir = AppContext.BaseDirectory;
        var builder = WebApplication.CreateBuilder(new WebApplicationOptions
        {
            ContentRootPath = baseDir,
            WebRootPath = Path.Combine(baseDir, "wwwroot"),
        });
        builder.WebHost.UseUrls($"http://0.0.0.0:{Port}");
        builder.Logging.ClearProviders();

        var app = builder.Build();
        app.Use(async (ctx, next) =>
        {
            if (IsAllowed(ctx)) { await next(); return; }
            ctx.Response.StatusCode = StatusCodes.Status403Forbidden;
            await ctx.Response.WriteAsync("The editor only works on the PC that runs PC Monitor Studio.");
        });
        app.UseStaticFiles(new StaticFileOptions
        {
            OnPrepareResponse = ctx => ctx.Context.Response.Headers.CacheControl = "no-cache",
        });

        var json = new JsonSerializerOptions(JsonSerializerDefaults.Web);

        app.MapGet("/", () => Results.Redirect("/editor.html"));
        app.MapGet("/editor", () => Results.Redirect("/editor.html"));
        app.MapGet("/display", () => Results.Redirect("/display.html"));
        // Over USB the reply also lists this PC's network addresses, so that the phone knows where to go when the cable is unplugged.
        app.MapGet("/api/ping", (HttpContext ctx) => Results.Text(
            ctx.Connection.RemoteIpAddress is { } ip && IPAddress.IsLoopback(ip)
                ? "pcmonitor-studio\n" + string.Join(' ', LanAddresses())
                : "pcmonitor-studio"));

        app.MapGet("/api/data", () =>
        {
            rtss.FpsWindowSeconds = store.FpsWindowSeconds;
            return Results.Json(new
            {
                layoutVersion = store.Version,
                lang = Lang.Current,
                lhm = sensors.Online,
                rtss = rtss.Online,
                values = Metrics.Values(sensors.Sensors, rtss.Stats),
            }, json);
        });

        // A script, so that the editor knows its language before it draws anything.
        app.MapGet("/api/lang.js", (HttpContext ctx) =>
        {
            ctx.Response.Headers.CacheControl = "no-store";
            return Results.Text($"var PCM_LANG = {JsonSerializer.Serialize(new { current = Lang.Current, setting = Lang.Setting })};", "text/javascript");
        });
        app.MapPut("/api/settings", async (HttpRequest req) =>
        {
            try
            {
                var d = await JsonSerializer.DeserializeAsync<JsonElement>(req.Body);
                Lang.Save(d.GetProperty("language").GetString());
                return Results.Ok();
            }
            catch (Exception e)
            {
                return Results.BadRequest(new { error = e.Message });
            }
        });

        app.MapGet("/api/sensors", () => Results.Json(Metrics.Catalog(sensors.Sensors), json));

        app.MapGet("/api/status", () => Results.Json(new
        {
            layoutVersion = store.Version,
            lhm = sensors.Online,
            direct = sensors.Direct,
            rtss = rtss.Online,
            rtssApp = rtss.Stats?.App,
            fpsSamples = rtss.Stats?.Samples ?? 0,
            display = _display == null ? null : new
            {
                w = _display.W,
                h = _display.H,
                dpr = _display.Dpr,
                name = _display.Name,
                app = _display.App,
                secondsAgo = (int)(DateTime.UtcNow - _display.Seen).TotalSeconds,
            },
            dataDir = store.Dir,
        }, json));

        app.MapGet("/api/rtss-debug", () => Results.Json(rtss.Debug(), json));

        app.MapGet("/api/layout", (HttpContext ctx) =>
        {
            if (ctx.Connection.RemoteIpAddress is { } ip && IPAddress.IsLoopback(ip) || JsonNode.Parse(store.Json) is not JsonObject layout)
                return Results.Content(store.Json, "application/json");
            layout.Remove("customThemes"); // the display does not need them, and nobody else on the network should see them
            return Results.Content(layout.ToJsonString(), "application/json");
        });
        app.MapPut("/api/layout", async (HttpRequest req) =>
        {
            using var reader = new StreamReader(req.Body);
            var body = await reader.ReadToEndAsync();
            try
            {
                var version = store.Save(body);
                rtss.FpsWindowSeconds = store.FpsWindowSeconds;
                return Results.Json(new { version }, json);
            }
            catch (Exception e)
            {
                return Results.BadRequest(new { error = e.Message });
            }
        });

        app.MapPost("/api/display", async (HttpRequest req) =>
        {
            try
            {
                var d = await JsonSerializer.DeserializeAsync<JsonElement>(req.Body);
                int w = d.GetProperty("w").GetInt32(), h = d.GetProperty("h").GetInt32();
                string Text(string key) => d.TryGetProperty(key, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString()!.Trim() : "";
                bool fromApp = d.TryGetProperty("app", out var a) && a.ValueKind == JsonValueKind.True;
                // display.html open in a browser on the PC must not pass for the phone.
                var cur = _display;
                if (!fromApp && cur is { App: true } && DateTime.UtcNow - cur.Seen < TimeSpan.FromSeconds(90)) return Results.Ok();
                var name = DeviceStore.DisplayName(Text("maker"), Text("model"));
                _display = new DisplayInfo(w, h, d.TryGetProperty("dpr", out var dpr) ? dpr.GetDouble() : 1, DateTime.UtcNow, name, fromApp);
                if (fromApp && name != "") devices.Remember(name, w, h);
            }
            catch { }
            return Results.Ok();
        });

        app.MapGet("/api/devices", () => Results.Json(devices.Mine(), json));
        app.MapPost("/api/devices", async (HttpRequest req) =>
        {
            try
            {
                var d = await JsonSerializer.DeserializeAsync<JsonElement>(req.Body);
                devices.AddCustom(d.GetProperty("name").GetString() ?? "", d.GetProperty("w").GetInt32(), d.GetProperty("h").GetInt32());
                return Results.Json(devices.Mine(), json);
            }
            catch (Exception e)
            {
                return Results.BadRequest(new { error = e.Message });
            }
        });
        app.MapDelete("/api/devices", (string name) =>
        {
            devices.Remove(name);
            return Results.Json(devices.Mine(), json);
        });

        app.MapPost("/api/fps/reset", () =>
        {
            rtss.ResetStats();
            return Results.Ok();
        });

        app.MapGet("/api/background", () =>
        {
            var path = store.BackgroundPath;
            return path == null ? Results.NotFound() : Image(path);
        });
        // Images that belong to the user's own themes. POST keeps a copy of the current background image.
        app.MapGet("/api/images/{name}", (string name) =>
        {
            var path = store.ImagePath(name);
            return path == null ? Results.NotFound() : Image(path);
        });
        app.MapPost("/api/images", () =>
        {
            var name = store.KeepBackground();
            return name == null ? Results.NotFound() : Results.Json(new { url = "/api/images/" + name }, json);
        });
        app.MapPost("/api/background", async (HttpRequest req) =>
        {
            using var ms = new MemoryStream();
            await req.Body.CopyToAsync(ms);
            if (ms.Length == 0 || ms.Length > 30_000_000) return Results.BadRequest(new { error = Lang.T("The image is empty or larger than 30 MB", "Bilden är tom eller större än 30 MB") });
            try
            {
                store.SaveBackground(ms.ToArray(), (req.ContentType ?? "").Split(';')[0].Trim().ToLowerInvariant());
            }
            catch (Exception e)
            {
                return Results.BadRequest(new { error = e.Message });
            }
            return Results.Json(new { url = $"/api/background?v={DateTime.UtcNow.Ticks}" }, json);
        });
        app.MapDelete("/api/background", () =>
        {
            store.DeleteBackground();
            return Results.Ok();
        });

        _ = app.StartAsync();
        return app;
    }

    /// <summary>Streams the file, and lets it be replaced or deleted meanwhile.</summary>
    private static IResult Image(string path) => Results.Stream(new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete), Path.GetExtension(path) switch
    {
        ".png" => "image/png",
        ".jpg" => "image/jpeg",
        ".webp" => "image/webp",
        _ => "image/gif",
    });

    /// <summary>What a phone on Wi-Fi needs in order to show the layout. Everything else is for this PC only.</summary>
    private static readonly string[] RemotePaths =
    {
        "/display", "/display.html", "/render.js", "/render.css",
        "/api/ping", "/api/data", "/api/layout", "/api/background",
    };

    /// <summary>IPv4 addresses on networks with a router. Virtual networks for VMs and VPNs normally have none.</summary>
    private static string[] LanAddresses()
    {
        try
        {
            return NetworkInterface.GetAllNetworkInterfaces()
                .Where(n => n.OperationalStatus == OperationalStatus.Up && n.NetworkInterfaceType != NetworkInterfaceType.Loopback)
                .Select(n => n.GetIPProperties())
                .Where(p => p.GatewayAddresses.Any(g => g.Address.AddressFamily == AddressFamily.InterNetwork && !g.Address.Equals(IPAddress.Any)))
                .SelectMany(p => p.UnicastAddresses)
                .Where(a => a.Address.AddressFamily == AddressFamily.InterNetwork)
                .Select(a => a.Address.ToString())
                .Where(a => !a.StartsWith("169.254."))
                .Distinct().Take(3).ToArray();
        }
        catch (NetworkInformationException) { return Array.Empty<string>(); }
    }

    /// <summary>
    /// This PC (and a phone over adb reverse, which also arrives from loopback) may do everything.
    /// Other computers may only look. Requests that a web page in the user's browser makes behind
    /// their back are refused: a foreign Origin, or a foreign host name pointed at 127.0.0.1.
    /// </summary>
    private static bool IsAllowed(HttpContext ctx)
    {
        var req = ctx.Request;
        bool read = HttpMethods.IsGet(req.Method) || HttpMethods.IsHead(req.Method);
        var origin = req.Headers.Origin.ToString();
        if (!read && origin != "" && !origin.Equals($"http://{req.Host}", StringComparison.OrdinalIgnoreCase)) return false;

        var ip = ctx.Connection.RemoteIpAddress;
        if (ip != null && IPAddress.IsLoopback(ip)) return req.Host.Host is "localhost" or "127.0.0.1";

        var path = req.Path.Value ?? "";
        return read ? RemotePaths.Contains(path, StringComparer.OrdinalIgnoreCase) || path.StartsWith("/backgrounds/", StringComparison.OrdinalIgnoreCase)
                      || path.StartsWith("/api/images/", StringComparison.OrdinalIgnoreCase)
                    : HttpMethods.IsPost(req.Method) && path.Equals("/api/display", StringComparison.OrdinalIgnoreCase);
    }
}
