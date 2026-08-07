using System.Runtime.InteropServices;

namespace CodexDashboardHost;

internal static class NativeMethods
{
    internal const int WmNcHitTest = 0x0084;
    internal const int HtClient = 1;
    internal const int HtCaption = 2;
    internal const int HtLeft = 10;
    internal const int HtRight = 11;
    internal const int HtTop = 12;
    internal const int HtTopLeft = 13;
    internal const int HtTopRight = 14;
    internal const int HtBottom = 15;
    internal const int HtBottomLeft = 16;
    internal const int HtBottomRight = 17;
    internal const int ResizeBorder = 8;

    [DllImport("user32.dll")]
    private static extern bool ReleaseCapture();

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern nint SendMessage(nint hWnd, int msg, nint wParam, nint lParam);

    [DllImport("dwmapi.dll")]
    private static extern int DwmSetWindowAttribute(nint hwnd, int attribute, ref int value, int size);

    internal static void BeginWindowDrag(nint handle)
    {
        ReleaseCapture();
        SendMessage(handle, 0x00A1, HtCaption, 0);
    }

    internal static int HitTest(int x, int y, int width, int height)
    {
        var left = x <= ResizeBorder;
        var right = x >= width - ResizeBorder;
        var top = y <= ResizeBorder;
        var bottom = y >= height - ResizeBorder;
        if (top && left) return HtTopLeft;
        if (top && right) return HtTopRight;
        if (bottom && left) return HtBottomLeft;
        if (bottom && right) return HtBottomRight;
        if (left) return HtLeft;
        if (right) return HtRight;
        if (top) return HtTop;
        if (bottom) return HtBottom;
        return HtClient;
    }

    internal static void PreferRoundedCorners(nint handle)
    {
        const int DwmwaWindowCornerPreference = 33;
        var rounded = 2;
        _ = DwmSetWindowAttribute(handle, DwmwaWindowCornerPreference, ref rounded, sizeof(int));
    }
}
