import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { captureScreen } from "./ops.js";

export function registerCaptureTools(server: McpServer): void {
  server.tool(
    "capture_screen",
    "Capture a screenshot of the primary screen via GDI and return it as a base64 PNG image content block.",
    async () => {
      const capture = await captureScreen();
      return {
        content: [
          { type: "image", data: capture.base64, mimeType: "image/png" },
          { type: "text", text: `winshot: captured ${capture.width}x${capture.height}` },
        ],
      };
    },
  );
}
