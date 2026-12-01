import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { WINSHOT_PS } from "./native.js";

export interface CaptureResult {
  base64: string;
  width: number;
  height: number;
  /** How the frame was obtained: screen, region, printwindow or screen-fallback. */
  mode: string;
  /** True when every sampled pixel is identical (RDP/VM driver or protected content). */
  blank: boolean;
  /** Temp PNG path; deleted unless `keepFile` was requested. */
  path?: string;
}

export interface MonitorInfo {
  index: number;
  device: string;
  primary: boolean;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface VirtualScreen {
  monitors: MonitorInfo[];
  virtualScreen: { x: number; y: number; width: number; height: number };
}

const SCREEN_TIMEOUT_MS = 20_000;
const WINDOW_TIMEOUT_MS = 8_000;

let scriptPath: string | null = null;

async function ensureScript(): Promise<string> {
  if (scriptPath) return scriptPath;
  const dir = await mkdtemp(join(tmpdir(), "winshot-"));
  const file = join(dir, "winshot.ps1");
  await writeFile(file, WINSHOT_PS, "utf8");
  scriptPath = file;
  return file;
}

interface RunResult {
  stdout: string;
  stderr: string;
  exitCode: number;
  timedOut: boolean;
}

function killTree(pid: number | undefined): void {
  if (!pid) return;
  try {
    spawn("taskkill", ["/PID", String(pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
  } catch {
    /* best effort */
  }
}

function run(args: string[], timeoutMs: number): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", args[0], ...args.slice(1)],
      { stdio: ["ignore", "pipe", "pipe"], windowsHide: true },
    );
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      killTree(child.pid);
      child.kill();
    }, timeoutMs);
    child.stdout.on("data", (d) => (stdout += d.toString()));
    child.stderr.on("data", (d) => (stderr += d.toString()));
    child.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ stdout, stderr, exitCode: code ?? -1, timedOut });
    });
  });
}

interface CaptureArgs {
  action: "screen" | "region" | "window";
  monitor?: number;
  handle?: number;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  timeoutMs?: number;
  keepFile?: boolean;
}

async function capture(args: CaptureArgs): Promise<CaptureResult> {
  const script = await ensureScript();
  const dir = await mkdtemp(join(tmpdir(), "winshot-out-"));
  const out = join(dir, "capture.png");
  const cli = [script, "-Action", args.action, "-Out", out];

  if (args.action === "screen" && args.monitor !== undefined) cli.push("-Monitor", String(args.monitor));
  if (args.action === "screen" && args.monitor === undefined) cli.push("-Monitor", "-1");
  if (args.action === "region") {
    cli.push("-X", String(Math.round(args.x ?? 0)), "-Y", String(Math.round(args.y ?? 0)));
    cli.push("-Width", String(Math.round(args.width ?? 0)), "-Height", String(Math.round(args.height ?? 0)));
  }
  if (args.action === "window") cli.push("-Handle", String(args.handle ?? 0));

  const timeoutMs = args.timeoutMs ?? (args.action === "window" ? WINDOW_TIMEOUT_MS : SCREEN_TIMEOUT_MS);

  let res: RunResult;
  try {
    res = await run(cli, timeoutMs);
  } catch (err) {
    await rm(dir, { recursive: true, force: true });
    throw err;
  }

  if (res.timedOut) {
    await rm(dir, { recursive: true, force: true });
    // PrintWindow blocks inside the target's message loop; only killing the
    // helper process gets the caller back.
    throw new Error(
      `winshot: ${args.action} capture timed out after ${timeoutMs}ms` +
        (args.action === "window" ? " (app is not pumping messages; the window may be hung)" : ""),
    );
  }
  if (res.exitCode !== 0) {
    await rm(dir, { recursive: true, force: true });
    throw new Error(`winshot: capture failed: ${(res.stderr || res.stdout).trim()}`);
  }

  const metaLine = res.stdout
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.startsWith("{") && l.endsWith("}"))
    .pop();
  if (!metaLine) {
    await rm(dir, { recursive: true, force: true });
    throw new Error(`winshot: unexpected capture output: ${res.stdout.trim().slice(0, 200)}`);
  }
  const meta = JSON.parse(metaLine) as { width: number; height: number; mode: string; blank: boolean };

  let bytes: Buffer;
  try {
    bytes = await readFile(out);
  } catch {
    await rm(dir, { recursive: true, force: true });
    throw new Error("winshot: capture did not produce a PNG");
  }

  const result: CaptureResult = {
    base64: bytes.toString("base64"),
    width: meta.width,
    height: meta.height,
    mode: meta.mode,
    blank: meta.blank,
  };
  if (args.keepFile) {
    result.path = out;
  } else {
    await rm(dir, { recursive: true, force: true });
  }
  return result;
}

/**
 * Capture the whole virtual desktop (all monitors, negative origins included)
 * or a single monitor. Coordinates are physical pixels because the capture
 * process runs per-monitor DPI aware.
 */
export async function captureScreen(options: { monitor?: number; timeoutMs?: number; keepFile?: boolean } = {}): Promise<CaptureResult> {
  return capture({ action: "screen", ...options });
}

/** Capture an arbitrary rectangle in virtual-screen coordinates (negative x/y allowed). */
export async function captureRegion(
  x: number,
  y: number,
  width: number,
  height: number,
  options: { timeoutMs?: number; keepFile?: boolean } = {},
): Promise<CaptureResult> {
  return capture({ action: "region", x, y, width, height, ...options });
}

/**
 * Capture one window with PrintWindow(PW_RENDERFULLCONTENT), which works even
 * when the window is occluded and for UWP frames. Falls back to a screen grab of
 * the window rect if PrintWindow fails. Killed after `timeoutMs` so a hung app
 * cannot block the caller.
 */
export async function captureWindow(handle: number, options: { timeoutMs?: number; keepFile?: boolean } = {}): Promise<CaptureResult> {
  return capture({ action: "window", handle, ...options });
}

export async function listMonitors(): Promise<VirtualScreen> {
  const script = await ensureScript();
  const res = await run([script, "-Action", "monitors"], SCREEN_TIMEOUT_MS);
  if (res.exitCode !== 0) throw new Error(`winshot: monitors failed: ${(res.stderr || res.stdout).trim()}`);
  const line = res.stdout.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.startsWith("{")).pop();
  if (!line) throw new Error("winshot: monitors returned no output");
  return JSON.parse(line) as VirtualScreen;
}
