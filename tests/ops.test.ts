import { describe, it, expect, vi, beforeEach } from "vitest";

const spawnMock = vi.fn();

vi.mock("node:child_process", () => ({
  spawn: (...args: unknown[]) => spawnMock(...args),
}));

vi.mock("node:fs/promises", () => ({
  mkdtemp: async (prefix: string) => `${prefix}test`,
  writeFile: async () => undefined,
  readFile: async () => Buffer.from("fake-png-bytes"),
  rm: async () => undefined,
}));

import { captureRegion, captureScreen, captureWindow, listMonitors } from "../src/ops.js";

function makeFakeChild(opts: { stdout: string; stderr: string; exitCode: number; hang?: boolean }) {
  const listeners: Record<string, (...args: unknown[]) => void> = {};
  const child: unknown = {
    pid: 4242,
    stdout: { on: (_ev: string, cb: (d: Buffer) => void) => cb(Buffer.from(opts.stdout, "utf8")) },
    stderr: { on: (_ev: string, cb: (d: Buffer) => void) => cb(Buffer.from(opts.stderr, "utf8")) },
    kill: () => queueMicrotask(() => listeners["close"]?.(-1)),
    on: (ev: string, cb: (...args: unknown[]) => void) => {
      listeners[ev] = cb;
    },
  };
  if (!opts.hang) {
    queueMicrotask(() => listeners["close"]?.(opts.exitCode));
  }
  return child;
}

function reply(meta: Record<string, unknown>) {
  return makeFakeChild({ stdout: JSON.stringify(meta) + "\n", stderr: "", exitCode: 0 });
}

function lastArgs(): string[] {
  return (spawnMock.mock.calls.at(-1) as unknown[])[1] as string[];
}

const meta = { ok: true, width: 1920, height: 1080, mode: "screen", blank: false };

describe("winshot ops", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("captures the whole virtual desktop by default", async () => {
    spawnMock.mockImplementation(() => reply(meta));
    const res = await captureScreen();
    expect(res.width).toBe(1920);
    expect(res.height).toBe(1080);
    expect(res.mode).toBe("screen");
    expect(res.base64).toBe(Buffer.from("fake-png-bytes").toString("base64"));
    expect(lastArgs()).toEqual(expect.arrayContaining(["-Action", "screen", "-Monitor", "-1"]));
    expect(spawnMock).toHaveBeenCalledWith("powershell.exe", expect.arrayContaining(["-NoProfile", "-File"]), expect.anything());
  });

  it("captures a specific monitor index", async () => {
    spawnMock.mockImplementation(() => reply({ ...meta, mode: "screen" }));
    await captureScreen({ monitor: 1 });
    expect(lastArgs()).toEqual(expect.arrayContaining(["-Monitor", "1"]));
  });

  it("captures a region with negative coordinates", async () => {
    spawnMock.mockImplementation(() => reply({ ...meta, width: 800, height: 600, mode: "region" }));
    const res = await captureRegion(-1900, 100, 800, 600);
    expect(res.width).toBe(800);
    expect(lastArgs()).toEqual(expect.arrayContaining(["-Action", "region", "-X", "-1900", "-Y", "100", "-Width", "800"]));
  });

  it("captures a window by handle via printwindow", async () => {
    spawnMock.mockImplementation(() => reply({ ...meta, mode: "printwindow" }));
    const res = await captureWindow(1234);
    expect(res.mode).toBe("printwindow");
    expect(lastArgs()).toEqual(expect.arrayContaining(["-Action", "window", "-Handle", "1234"]));
  });

  it("passes through the blank-frame flag", async () => {
    spawnMock.mockImplementation(() => reply({ ...meta, blank: true }));
    await expect(captureScreen()).resolves.toMatchObject({ blank: true });
  });

  it("kills a hung PrintWindow and reports a timeout instead of blocking", async () => {
    spawnMock.mockImplementation(() => makeFakeChild({ stdout: "", stderr: "", exitCode: 0, hang: true }));
    await expect(captureWindow(1234, { timeoutMs: 50 })).rejects.toThrow(/timed out after 50ms/);
    expect(spawnMock).toHaveBeenCalledWith("taskkill", expect.arrayContaining(["/T", "/F"]), expect.anything());
  });

  it("throws when powershell exits non-zero", async () => {
    spawnMock.mockImplementation(() => makeFakeChild({ stdout: "", stderr: "boom", exitCode: 1 }));
    await expect(captureScreen()).rejects.toThrow(/capture failed: boom/);
  });

  it("throws when the output has no metadata line", async () => {
    spawnMock.mockImplementation(() => makeFakeChild({ stdout: "nonsense", stderr: "", exitCode: 0 }));
    await expect(captureScreen()).rejects.toThrow(/unexpected capture output/);
  });

  it("lists monitors and the virtual screen", async () => {
    spawnMock.mockImplementation(() =>
      reply({
        monitors: [{ index: 0, device: "\\\\.\\DISPLAY1", primary: true, x: -1920, y: -200, width: 1920, height: 1080 }],
        virtualScreen: { x: -1920, y: -200, width: 3840, height: 1280 },
      }),
    );
    const info = await listMonitors();
    expect(info.monitors[0].x).toBe(-1920);
    expect(info.virtualScreen.width).toBe(3840);
    expect(lastArgs()).toEqual(expect.arrayContaining(["-Action", "monitors"]));
  });
});
