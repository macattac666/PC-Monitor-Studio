using System;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.Linq;
using System.Net.Http;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

namespace PCMonitorStudio;

internal static class Program
{
    private static string EditorUrl => $"http://localhost:{WebServer.Port}/editor.html";

    [STAThread]
    private static void Main(string[] args)
    {
        bool trayOnly = args.Contains("--tray");
        // For trying things out next to the normal Studio: --port 8096 --data C:\temp\pcmonitor
        // --sensors web: read LibreHardwareMonitor's web server even when the sensors can be read directly.
        string? Option(string name) => args.SkipWhile(a => a != name).Skip(1).FirstOrDefault();
        if (int.TryParse(Option("--port"), out var port)) WebServer.Port = port;

        using var mutex = new Mutex(true, @"Local\PCMonitorStudio" + (WebServer.Port == 8086 ? "" : WebServer.Port), out bool first);
        if (!first)
        {
            // Already running: just open the editor.
            OpenEditor();
            return;
        }

        Application.SetHighDpiMode(HighDpiMode.PerMonitorV2);
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);

        var store = new LayoutStore(Option("--data"));
        Lang.Load(store.Dir);
        using var sensors = new SensorSource(webOnly: Option("--sensors") == "web");
        using var rtss = new RtssReader { FpsWindowSeconds = store.FpsWindowSeconds };
        sensors.Start();
        rtss.Start();

        Microsoft.AspNetCore.Builder.WebApplication web;
        try
        {
            web = WebServer.Start(store, sensors, rtss);
        }
        catch (Exception e)
        {
            MessageBox.Show(Lang.T("Could not start the server on port", "Kunde inte starta servern på port") + $" {WebServer.Port}:\n{e.Message}", "PC Monitor Studio",
                MessageBoxButtons.OK, MessageBoxIcon.Error);
            return;
        }

        if (!trayOnly) OpenEditor();
        Application.Run(new TrayContext(rtss));
        web.StopAsync().Wait(2000);
    }

    /// <summary>Opens the editor as an app window in Edge, or in the default browser.</summary>
    public static void OpenEditor()
    {
        string[] edges =
        {
            @"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
            @"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
        };
        var edge = edges.FirstOrDefault(File.Exists);
        try
        {
            if (edge != null)
                Process.Start(new ProcessStartInfo(edge, $"--app={EditorUrl} --window-size=1600,940") { UseShellExecute = false });
            else
                Process.Start(new ProcessStartInfo(EditorUrl) { UseShellExecute = true });
        }
        catch (Exception e)
        {
            MessageBox.Show(Lang.T($"Could not open the editor:\n{e.Message}\n\nOpen {EditorUrl} in a web browser.", $"Kunde inte öppna editorn:\n{e.Message}\n\nÖppna {EditorUrl} i en webbläsare."), "PC Monitor Studio");
        }
    }
}

internal sealed class TrayContext : ApplicationContext
{
    private const string RunKey = @"Software\Microsoft\Windows\CurrentVersion\Run";
    private const string RunName = "PCMonitorStudio";

    private readonly NotifyIcon _icon;
    private readonly ToolStripMenuItem _autostart;

    public TrayContext(RtssReader rtss)
    {
        var menu = new ContextMenuStrip();
        var open = new ToolStripMenuItem("", null, (_, _) => Program.OpenEditor()) { Font = new Font(SystemFonts.MenuFont!, FontStyle.Bold) };
        menu.Items.Add(open);
        menu.Items.Add(new ToolStripSeparator());
        var reset = new ToolStripMenuItem("", null, (_, _) => rtss.ResetStats());
        menu.Items.Add(reset);
        _autostart = new ToolStripMenuItem("", null, (_, _) => ToggleAutostart()) { Checked = IsAutostart() };
        menu.Items.Add(_autostart);
        menu.Items.Add(new ToolStripSeparator());
        var exit = new ToolStripMenuItem("", null, (_, _) => ExitThread());
        menu.Items.Add(exit);
        void SetTexts()
        {
            open.Text = Lang.T("Open editor", "Öppna editor");
            reset.Text = Lang.T("Reset FPS statistics", "Nollställ FPS-statistik");
            _autostart.Text = Lang.T("Start with Windows", "Starta med Windows");
            exit.Text = Lang.T("Exit", "Avsluta");
        }
        SetTexts();
        menu.Opening += (_, _) => SetTexts(); // the language can be changed in the editor

        _icon = new NotifyIcon
        {
            Icon = MakeIcon(),
            Text = "PC Monitor Studio",
            ContextMenuStrip = menu,
            Visible = true,
        };
        _icon.DoubleClick += (_, _) => Program.OpenEditor();
    }

    private static bool IsAutostart()
    {
        using var key = Registry.CurrentUser.OpenSubKey(RunKey);
        return key?.GetValue(RunName) != null;
    }

    private void ToggleAutostart()
    {
        using var key = Registry.CurrentUser.CreateSubKey(RunKey);
        if (IsAutostart())
            key.DeleteValue(RunName, false);
        else
            key.SetValue(RunName, $"\"{Environment.ProcessPath}\" --tray");
        _autostart.Checked = IsAutostart();
    }

    protected override void ExitThreadCore()
    {
        _icon.Visible = false;
        _icon.Dispose();
        base.ExitThreadCore();
    }

    [DllImport("user32.dll")]
    private static extern bool DestroyIcon(IntPtr handle);

    /// <summary>Small phone-with-bars icon, drawn so no .ico file is needed.</summary>
    private static Icon MakeIcon()
    {
        using var bmp = new Bitmap(32, 32);
        using (var g = Graphics.FromImage(bmp))
        {
            g.SmoothingMode = SmoothingMode.AntiAlias;
            g.Clear(Color.Transparent);
            using var body = new SolidBrush(Color.FromArgb(21, 24, 29));
            using var border = new Pen(Color.FromArgb(88, 166, 255), 2.5f);
            using var path = RoundRect(new RectangleF(2, 6, 28, 20), 4);
            g.FillPath(body, path);
            g.DrawPath(border, path);
            using var green = new SolidBrush(Color.FromArgb(63, 185, 80));
            using var amber = new SolidBrush(Color.FromArgb(210, 153, 34));
            g.FillRectangle(green, 8, 17, 4, 6);
            g.FillRectangle(green, 14, 13, 4, 10);
            g.FillRectangle(amber, 20, 10, 4, 13);
        }
        var h = bmp.GetHicon();
        var icon = (Icon)Icon.FromHandle(h).Clone();
        DestroyIcon(h);
        return icon;
    }

    private static GraphicsPath RoundRect(RectangleF r, float radius)
    {
        var p = new GraphicsPath();
        float d = radius * 2;
        p.AddArc(r.X, r.Y, d, d, 180, 90);
        p.AddArc(r.Right - d, r.Y, d, d, 270, 90);
        p.AddArc(r.Right - d, r.Bottom - d, d, d, 0, 90);
        p.AddArc(r.X, r.Bottom - d, d, d, 90, 90);
        p.CloseFigure();
        return p;
    }
}
