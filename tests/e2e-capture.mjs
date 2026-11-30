import { execFileSync } from "node:child_process";

// End-to-end: capture the primary screen and verify the PNG base64 + dimensions.
const out = execFileSync(
  "node",
  ["dist/cli.js"],
  { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
);
if (!out.includes("winshot: captured")) {
  throw new Error(`unexpected output: ${out}`);
}

const m = /captured (\d+)x(\d+) png:(\d+) chars/.exec(out.trim());
if (!m) {
  throw new Error(`could not parse capture output: ${out}`);
}
const width = Number(m[1]);
const height = Number(m[2]);
const pngLen = Number(m[3]);
if (width < 1 || height < 1 || pngLen < 8) {
  throw new Error(`bad capture: ${out}`);
}

console.log(`E2E OK: winshot captured ${width}x${height} png (${pngLen} chars base64)`);
