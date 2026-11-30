import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { registerCaptureTools } from "./tools.js";

const server = new McpServer({ name: "winshot", version: "0.1.0" });

registerCaptureTools(server);

async function main(): Promise<void> {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error("winshot: failed to start MCP server:", err);
  process.exit(1);
});
