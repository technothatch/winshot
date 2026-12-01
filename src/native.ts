/**
 * PowerShell script for winshot.
 *
 * Kept as a string so the published package only needs `dist/`. Node writes it
 * to a temp file and runs it in a child process: PrintWindow blocks inside the
 * target's message loop when an app hangs, and a hung call cannot be cancelled
 * from the same process — so the caller kills the child instead.
 */
export const WINSHOT_PS = String.raw`param(
  [string]$Action = "screen",
  [int]$Monitor = -1,
  [long]$Handle = 0,
  [int]$X = 0,
  [int]$Y = 0,
  [int]$Width = 0,
  [int]$Height = 0,
  [string]$Out = ""
)

$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName System.Windows.Forms

$cs = @'
using System;
using System.Runtime.InteropServices;

public class WinshotNative {
  [StructLayout(LayoutKind.Sequential)]
  public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }

  [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr h, IntPtr hdc, uint flags);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr h);
  [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr h, int attr, out RECT r, int size);
  [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr ctx);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();

  static WinshotNative() {
    try { SetProcessDpiAwarenessContext(new IntPtr(-4)); }
    catch { try { SetProcessDPIAware(); } catch { } }
  }

  public static bool TryExtendedBounds(long handle, out int x, out int y, out int w, out int h) {
    RECT r;
    int hr = DwmGetWindowAttribute(new IntPtr(handle), 9, out r, Marshal.SizeOf(typeof(RECT)));
    if (hr == 0 && r.Right > r.Left && r.Bottom > r.Top) {
      x = r.Left; y = r.Top; w = r.Right - r.Left; h = r.Bottom - r.Top;
      return true;
    }
    if (!GetWindowRect(new IntPtr(handle), out r)) { x = 0; y = 0; w = 0; h = 0; return false; }
    x = r.Left; y = r.Top; w = r.Right - r.Left; h = r.Bottom - r.Top;
    return true;
  }
}
'@

try { Add-Type -TypeDefinition $cs -Language CSharp } catch { if (-not ("WinshotNative" -as [type])) { throw } }

function Save-Bitmap([System.Drawing.Bitmap]$bmp, [string]$path, [string]$mode) {
  # A capture that returns a single flat colour is a failure mode on RDP/VM and
  # for minimized windows: report it instead of handing back a black image.
  $first = $bmp.GetPixel(0, 0)
  $blank = $true
  foreach ($px in @(0, [int]($bmp.Width / 2), ($bmp.Width - 1))) {
    foreach ($py in @(0, [int]($bmp.Height / 2), ($bmp.Height - 1))) {
      $c = $bmp.GetPixel($px, $py)
      if ($c.ToArgb() -ne $first.ToArgb()) { $blank = $false; break }
    }
    if (-not $blank) { break }
  }
  $bmp.Save($path, [System.Drawing.Imaging.ImageFormat]::Png)
  Write-Output ("{""ok"":true,""width"":" + $bmp.Width + ",""height"":" + $bmp.Height + ",""mode"":""" + $mode + """,""blank"":" + ($(if ($blank) { "true" } else { "false" })) + "}")
}

switch ($Action) {
  "screen" {
    $bounds = if ($Monitor -ge 0) {
      $screens = [System.Windows.Forms.Screen]::AllScreens
      if ($Monitor -ge $screens.Count) { throw "monitor $Monitor does not exist ($($screens.Count) screens)" }
      $screens[$Monitor].Bounds
    } else {
      [System.Windows.Forms.SystemInformation]::VirtualScreen
    }
    $bmp = New-Object System.Drawing.Bitmap($bounds.Width, $bounds.Height)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    try {
      # Virtual-screen origin is negative when a monitor sits left of/above primary.
      $g.CopyFromScreen($bounds.Left, $bounds.Top, 0, 0, $bmp.Size)
    } finally { $g.Dispose() }
    try { Save-Bitmap $bmp $Out "screen" } finally { $bmp.Dispose() }
  }
  "region" {
    if ($Width -le 0 -or $Height -le 0) { throw "region needs positive width/height" }
    $bmp = New-Object System.Drawing.Bitmap($Width, $Height)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    try { $g.CopyFromScreen($X, $Y, 0, 0, $bmp.Size) } finally { $g.Dispose() }
    try { Save-Bitmap $bmp $Out "region" } finally { $bmp.Dispose() }
  }
  "window" {
    $h = [IntPtr]$Handle
    if (-not [WinshotNative]::IsWindow($h)) { throw "invalid window handle $Handle" }
    $wx = 0; $wy = 0; $ww = 0; $wh = 0
    if (-not [WinshotNative]::TryExtendedBounds($Handle, [ref]$wx, [ref]$wy, [ref]$ww, [ref]$wh)) { throw "could not read window bounds" }
    if ($ww -le 0 -or $wh -le 0) { throw "window has no drawable area (w=$ww h=$wh)" }
    $minimized = [WinshotNative]::IsIconic($h)
    $bmp = New-Object System.Drawing.Bitmap($ww, $wh)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    try {
      $hdc = $g.GetHdc()
      try { $ok = [WinshotNative]::PrintWindow($h, $hdc, 2) } finally { $g.ReleaseHdc($hdc) }
    } finally { $g.Dispose() }
    if (-not $ok) {
      $g2 = [System.Drawing.Graphics]::FromImage($bmp)
      try { $g2.CopyFromScreen($wx, $wy, 0, 0, $bmp.Size) } finally { $g2.Dispose() }
      try { Save-Bitmap $bmp $Out "screen-fallback" } finally { $bmp.Dispose() }
    } else {
      try {
        $probe = $bmp.GetPixel(0, 0)
        if ($minimized -and $probe.ToArgb() -eq 0) { throw "minimized window rendered blank; restore it first" }
        Save-Bitmap $bmp $Out "printwindow"
      } finally { $bmp.Dispose() }
    }
  }
  "monitors" {
    $items = @()
    $screens = [System.Windows.Forms.Screen]::AllScreens
    for ($i = 0; $i -lt $screens.Count; $i++) {
      $s = $screens[$i]
      $items += [pscustomobject]@{
        index = $i
        device = $s.DeviceName
        primary = $s.Primary
        x = $s.Bounds.Left
        y = $s.Bounds.Top
        width = $s.Bounds.Width
        height = $s.Bounds.Height
      }
    }
    $vs = [System.Windows.Forms.SystemInformation]::VirtualScreen
    [pscustomobject]@{ monitors = $items; virtualScreen = @{ x = $vs.Left; y = $vs.Top; width = $vs.Width; height = $vs.Height } } | ConvertTo-Json -Depth 5 -Compress
  }
  default { throw "unknown action: $Action" }
}
`;
