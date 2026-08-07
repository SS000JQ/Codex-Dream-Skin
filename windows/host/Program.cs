using System.Windows.Forms;

namespace CodexDashboardHost;

internal static class Program
{
    [STAThread]
    private static void Main()
    {
        WriteBootstrapLog("Program started");
        Application.SetHighDpiMode(HighDpiMode.PerMonitorV2);
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        try
        {
            Application.Run(new DashboardHostForm());
            WriteBootstrapLog("Application loop ended");
        }
        catch (Exception error)
        {
            WriteBootstrapLog($"Program failed: {error}");
            MessageBox.Show(
                $"Codex Dashboard 无法启动。\n\n{error.Message}\n\n请确认已安装 Microsoft Edge WebView2 Runtime。",
                "Codex Dashboard",
                MessageBoxButtons.OK,
                MessageBoxIcon.Error);
        }
    }

    private static void WriteBootstrapLog(string message)
    {
        try
        {
            File.AppendAllText(Path.Combine(Path.GetTempPath(), "codex-dashboard-host.log"), $"{DateTimeOffset.UtcNow:O} {message}{Environment.NewLine}");
        }
        catch { }
    }
}
