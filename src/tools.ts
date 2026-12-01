import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { captureRegion, captureScreen, captureWindow, listMonitors } from "./ops.js";

function imageContent(capture: { base64: string; width: number; height: number; mode: string; blank: boolean }) {
  return [
    { type: "image" as const, data: capture.base64, mimeType: "image/png" },
    {
      type: "text" as const,
      text: `winshot: ${capture.width}x${capture.height} mode=${capture.mode}${capture.blank ? " (blank frame: RDP/VM driver or protected content)" : ""}`,
    },
  ];
}

export function registerCaptureTools(server: McpServer): void {
  server.tool(
    "capture_screen",
    "Capture all monitors (virtual desktop, negative origins included) or a single monitor. Physical pixels, per-monitor DPI aware. Returns a base64 PNG image block.",
    { monitor: z.number().optional().describe("Monitor index from list_monitors; omit for the whole virtual desktop.") },
    async ({ monitor }) => {
      const capture = await captureScreen({ monitor });
      return { content: imageContent(capture) };
    },
  );

  server.tool(
    "capture_region",
    "Capture a rectangle in virtual-screen coordinates. Negative x/y are valid on monitors left of or above the primary one.",
    { x: z.number(), y: z.number(), width: z.number(), height: z.number() },
    async ({ x, y, width, height }) => {
      const capture = await captureRegion(x, y, width, height);
      return { content: imageContent(capture) };
    },
  );

  server.tool(
    "capture_window",
    "Capture one window by handle via PrintWindow(PW_RENDERFULLCONTENT): works when occluded and for UWP windows. Times out (default 8s) instead of blocking on hung apps; falls back to a screen grab if PrintWindow fails.",
    { handle: z.number(), timeoutMs: z.number().optional() },
    async ({ handle, timeoutMs }) => {
      const capture = await captureWindow(handle, { timeoutMs });
      return { content: imageContent(capture) };
    },
  );

  server.tool("list_monitors", "List monitors and the virtual-screen bounds in physical pixels.", async () => {
    const info = await listMonitors();
    return { content: [{ type: "text", text: JSON.stringify(info, null, 2) }] };
  });
}
