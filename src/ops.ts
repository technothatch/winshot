import { spawn } from "node:child_process";

export interface CommandResult {
  stdout: string;
  stderr: string;
  exitCode: number;
}

function run(command: string, args: string[]): Promise<CommandResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => (stdout += d.toString()));
    child.stderr.on("data", (d) => (stderr += d.toString()));
    child.on("error", reject);
    child.on("close", (code) => resolve({ stdout, stderr, exitCode: code ?? -1 }));
  });
}

export interface CaptureResult {
  base64: string;
  width: number;
  height: number;
}

/** Capture the primary screen via GDI (CopyFromScreen) and return a PNG as base64. */
export async function captureScreen(): Promise<CaptureResult> {
  const script = [
    "Add-Type -AssemblyName System.Drawing;",
    "Add-Type -AssemblyName System.Windows.Forms;",
    "$s = [System.Windows.Forms.Screen]::PrimaryScreen;",
    "$b = New-Object System.Drawing.Bitmap($s.Bounds.Width, $s.Bounds.Height);",
    "$g = [System.Drawing.Graphics]::FromImage($b);",
    "$g.CopyFromScreen(0, 0, 0, 0, $b.Size);",
    "$b.Save('C:\\Users\\Public\\winshot-out.png');",
    "$bytes = [System.IO.File]::ReadAllBytes('C:\\Users\\Public\\winshot-out.png');",
    "$base64 = [System.Convert]::ToBase64String($bytes);",
    "Write-Output ($s.Bounds.Width.ToString() + 'x' + $s.Bounds.Height.ToString() + '::' + $base64)",
  ].join(" ");

  const res = await run("powershell.exe", ["-NoProfile", "-Command", script]);
  if (res.exitCode !== 0) {
    throw new Error(`winshot: capture failed: ${res.stderr}`);
  }
  const out = res.stdout.trim();
  const sep = "::";
  const idx = out.lastIndexOf(sep);
  if (idx === -1) {
    throw new Error("winshot: unexpected capture output");
  }
  const dims = out.slice(0, idx);
  const base64 = out.slice(idx + sep.length);
  const [widthStr, heightStr] = dims.split("x");
  const width = Number(widthStr);
  const height = Number(heightStr);
  if (!width || !height) {
    throw new Error("winshot: could not parse capture dimensions");
  }
  return { base64, width, height };
}
