using System.Diagnostics;
using System.Drawing.Drawing2D;
using System.Net;
using System.Text.Json;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace CodexDashboardHost;

internal sealed class DashboardHostForm : Form
{
    private readonly WebView2 browser = new() { Dock = DockStyle.Fill };
    private Process? service;
    private string? profileDirectory;
    private Uri? dashboardUri;
    private bool closing;

    internal DashboardHostForm()
    {
        Text = "Codex Dashboard";
        FormBorderStyle = FormBorderStyle.None;
        StartPosition = FormStartPosition.CenterScreen;
        ClientSize = new Size(1280, 780);
        MinimumSize = new Size(920, 600);
        BackColor = Color.FromArgb(8, 16, 28);
        Padding = new Padding(1);
        DoubleBuffered = true;
        Controls.Add(browser);
        Load += async (_, _) => await StartAsync();
        FormClosed += (_, _) => StopService();
        Resize += (_, _) => ApplyRoundedRegion();
    }

    protected override void OnHandleCreated(EventArgs e)
    {
        base.OnHandleCreated(e);
        NativeMethods.PreferRoundedCorners(Handle);
        ApplyRoundedRegion();
    }

    protected override void WndProc(ref Message message)
    {
        if (message.Msg == NativeMethods.WmNcHitTest)
        {
            var point = PointToClient(Cursor.Position);
            message.Result = (nint)NativeMethods.HitTest(point.X, point.Y, ClientSize.Width, ClientSize.Height);
            if ((int)message.Result != NativeMethods.HtClient) return;
        }
        base.WndProc(ref message);
    }

    private async Task StartAsync()
    {
        try
        {
            Log("Starting dashboard service.");
            service = StartServerProcess();
            var output = await ReadServerUrlAsync(service);
            dashboardUri = ParseLoopbackUri(output);
            Log($"Dashboard service reported {dashboardUri}.");
            profileDirectory = Path.Combine(Path.GetTempPath(), $"codex-dashboard-webview2-{Guid.NewGuid():N}");
            Directory.CreateDirectory(profileDirectory);
            var environment = await CoreWebView2Environment.CreateAsync(userDataFolder: profileDirectory);
            await browser.EnsureCoreWebView2Async(environment);
            Log("WebView2 initialized.");
            browser.DefaultBackgroundColor = Color.Transparent;
            browser.CoreWebView2.Settings.AreDefaultContextMenusEnabled = false;
            browser.CoreWebView2.Settings.AreDevToolsEnabled = false;
            browser.CoreWebView2.NavigationStarting += OnNavigationStarting;
            browser.CoreWebView2.WebMessageReceived += OnWebMessageReceived;
            browser.Source = dashboardUri;
        }
        catch (Exception error)
        {
            Log($"Startup failed: {error}");
            ShowStartupError(error);
            BeginInvoke(new Action(Close));
        }
    }

    private Process StartServerProcess()
    {
        var path = Path.Combine(AppContext.BaseDirectory, "Codex Dashboard Server.exe");
        if (!File.Exists(path)) throw new FileNotFoundException("Dashboard service executable is missing.", path);
        var process = new Process
        {
            StartInfo = new ProcessStartInfo
            {
                FileName = path,
                WorkingDirectory = AppContext.BaseDirectory,
                UseShellExecute = false,
                CreateNoWindow = true,
                RedirectStandardOutput = true,
                RedirectStandardError = true,
            },
            EnableRaisingEvents = true,
        };
        process.Exited += (_, _) =>
        {
            if (!closing && IsHandleCreated) BeginInvoke(new Action(Close));
        };
        if (!process.Start()) throw new InvalidOperationException("Dashboard service could not be started.");
        _ = process.StandardError.ReadToEndAsync();
        return process;
    }

    private static async Task<string> ReadServerUrlAsync(Process process)
    {
        var read = process.StandardOutput.ReadLineAsync();
        var completed = await Task.WhenAny(read, Task.Delay(TimeSpan.FromSeconds(10)));
        if (completed != read) throw new TimeoutException("Dashboard service did not report a listening URL.");
        var line = await read;
        if (string.IsNullOrWhiteSpace(line)) throw new InvalidOperationException("Dashboard service returned an empty URL.");
        return line;
    }

    private static Uri ParseLoopbackUri(string line)
    {
        using var document = JsonDocument.Parse(line);
        var raw = document.RootElement.GetProperty("url").GetString();
        if (!Uri.TryCreate(raw, UriKind.Absolute, out var uri) || !IsAllowedLoopbackUri(uri))
            throw new InvalidOperationException("Dashboard service returned an unsafe URL.");
        return uri;
    }

    private void OnNavigationStarting(object? sender, CoreWebView2NavigationStartingEventArgs args)
    {
        args.Cancel = dashboardUri is null || !Uri.TryCreate(args.Uri, UriKind.Absolute, out var uri) || !IsAllowedLoopbackUri(uri);
    }

    private static bool IsAllowedLoopbackUri(Uri uri)
    {
        if (uri.Scheme != Uri.UriSchemeHttp || uri.Port is < 1 or > 65535) return false;
        if (string.Equals(uri.Host, "localhost", StringComparison.OrdinalIgnoreCase)) return true;
        return IPAddress.TryParse(uri.Host, out var address) && IPAddress.IsLoopback(address);
    }

    private void OnWebMessageReceived(object? sender, CoreWebView2WebMessageReceivedEventArgs args)
    {
        try
        {
            using var document = JsonDocument.Parse(args.WebMessageAsJson);
            var type = document.RootElement.GetProperty("type").GetString();
            switch (type)
            {
                case "window.drag": NativeMethods.BeginWindowDrag(Handle); break;
                case "window.minimize": WindowState = FormWindowState.Minimized; break;
                case "window.close": Close(); break;
            }
        }
        catch (JsonException) { }
        catch (KeyNotFoundException) { }
    }

    private void ApplyRoundedRegion()
    {
        if (!IsHandleCreated || ClientSize.Width <= 0 || ClientSize.Height <= 0) return;
        using var path = new GraphicsPath();
        path.AddRoundedRectangle(new Rectangle(0, 0, ClientSize.Width, ClientSize.Height), new Size(18, 18));
        Region = new Region(path);
    }

    private void ShowStartupError(Exception error)
    {
        MessageBox.Show(this, $"无法打开 Codex Dashboard。\n\n{error.Message}\n\n请安装 Microsoft Edge WebView2 Runtime。", "Codex Dashboard", MessageBoxButtons.OK, MessageBoxIcon.Error);
    }

    private static void Log(string message)
    {
        try
        {
            var path = Path.Combine(Path.GetTempPath(), "codex-dashboard-host.log");
            File.AppendAllText(path, $"{DateTimeOffset.UtcNow:O} {message}{Environment.NewLine}");
        }
        catch { }
    }

    private void StopService()
    {
        if (closing) return;
        closing = true;
        try
        {
            if (service is { HasExited: false })
            {
                service.Kill(entireProcessTree: true);
                service.WaitForExit(2000);
            }
        }
        catch { }
        finally
        {
            service?.Dispose();
            if (profileDirectory is not null)
            {
                try { Directory.Delete(profileDirectory, recursive: true); } catch { }
            }
        }
    }
}
