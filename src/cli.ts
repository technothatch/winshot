import { captureScreen } from "./ops.js";

async function main(): Promise<void> {
  const capture = await captureScreen();
  process.stdout.write(`winshot: captured ${capture.width}x${capture.height} png:${capture.base64.length} chars\n`);
}

main().catch((err) => {
  console.error("winshot:", err);
  process.exit(1);
});
