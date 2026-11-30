import { describe, it, expect, vi, beforeEach } from "vitest";

const spawnMock = vi.fn();

vi.mock("node:child_process", () => ({
  spawn: (...args: unknown[]) => spawnMock(...args),
}));

import { captureScreen } from "../src/ops.js";

function makeFakeChild(opts: { stdout: string; stderr: string; exitCode: number }) {
  const listeners: Record<string, (...args: unknown[]) => void> = {};
  const child: unknown = {
    stdout: {
      on: (_ev: string, cb: (d: Buffer) => void) => cb(Buffer.from(opts.stdout, "utf8")),
    },
    stderr: {
      on: (_ev: string, cb: (d: Buffer) => void) => cb(Buffer.from(opts.stderr, "utf8")),
    },
    on: (ev: string, cb: (...args: unknown[]) => void) => {
      listeners[ev] = cb;
    },
    stdin: { write: vi.fn(), end: vi.fn() },
  };
  queueMicrotask(() => {
    listeners["close"]?.(opts.exitCode);
  });
  return child;
}

describe("winshot ops", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("captureScreen returns base64 png and dimensions", async () => {
    spawnMock.mockImplementation(() =>
      makeFakeChild({ stdout: "1920x1080::" + "iVBORw0KGgoAAAANSUhEUg", stderr: "", exitCode: 0 }),
    );
    const res = await captureScreen();
    expect(res.width).toBe(1920);
    expect(res.height).toBe(1080);
    expect(res.base64).toBe("iVBORw0KGgoAAAANSUhEUg");
    expect(spawnMock).toHaveBeenCalledWith(
      "powershell.exe",
      expect.arrayContaining(["-NoProfile", "-Command"]),
      expect.anything(),
    );
  });

  it("captureScreen throws on non-zero exit", async () => {
    spawnMock.mockImplementation(() => makeFakeChild({ stdout: "", stderr: "boom", exitCode: 1 }));
    await expect(captureScreen()).rejects.toThrow(/capture failed/);
  });
});
