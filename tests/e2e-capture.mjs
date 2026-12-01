import { execFileSync, spawn } from "node:child_process";

// End-to-end on a real desktop: enumerate monitors, capture the virtual
// desktop, capture a specific region, and capture one window via PrintWindow.
const cli = (args) => execFileSync("node", ["dist/cli.js", ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });

const isPng = (pngPath) => {
  const header = execFileSync(
    "node",
    ["-e", "const b=require('fs').readFileSync(process.argv[1]);process.stdout.write(b.subarray(0,8).toString('hex'))", pngPath],
    { encoding: "utf8" },
  );
  return header === "89504e470d0a1a0a";
};

const monitors = JSON.parse(cli(["monitors"]));
if (!monitors.monitors?.length) throw new Error("E2E FAIL: no monitors reported");
if (typeof monitors.virtualScreen?.width !== "number") throw new Error("E2E FAIL: no virtual screen bounds");

const screenOut = `${process.env.TEMP}\\winshot-e2e-screen.png`;
const screenLine = cli(["screen", "--out", screenOut]);
if (!screenLine.includes("mode=screen")) throw new Error(`E2E FAIL: unexpected screen output ${screenLine}`);
if (!isPng(screenOut)) throw new Error("E2E FAIL: screen capture is not a PNG");

const regionOut = `${process.env.TEMP}\\winshot-e2e-region.png`;
const vs = monitors.virtualScreen;
const regionLine = cli(["region", String(vs.x + 4), String(vs.y + 4), "320", "200", "--out", regionOut]);
if (!regionLine.includes("320x200")) throw new Error(`E2E FAIL: unexpected region output ${regionLine}`);
if (!isPng(regionOut)) throw new Error("E2E FAIL: region capture is not a PNG");

const notepad = spawn("notepad.exe", [], { stdio: "ignore", detached: true });
let handle = 0;
try {
  for (let i = 0; i < 40; i += 1) {
    const out = execFileSync(
      "powershell.exe",
      ["-NoProfile", "-Command", "(Get-Process notepad -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1).MainWindowHandle"],
      { encoding: "utf8" },
    ).trim();
    if (out && out !== "0") {
      handle = Number(out);
      break;
    }
    execFileSync("powershell.exe", ["-NoProfile", "-Command", "Start-Sleep -Milliseconds 250"], { stdio: "ignore" });
  }
  if (!handle) throw new Error("E2E FAIL: could not find a Notepad window for window capture");
  const windowOut = `${process.env.TEMP}\\winshot-e2e-window.png`;
  const windowLine = cli(["window", String(handle), "--out", windowOut]);
  if (!windowLine.includes("mode=printwindow")) throw new Error(`E2E FAIL: window capture did not use PrintWindow: ${windowLine}`);
  if (windowLine.includes("blank=true")) throw new Error(`E2E FAIL: window capture was blank: ${windowLine}`);
  if (!isPng(windowOut)) throw new Error("E2E FAIL: window capture is not a PNG");
  console.log("E2E OK: winshot monitors/screen/region/window(printwindow) verified");
} finally {
  try { process.kill(notepad.pid); } catch { /* already gone */ }
}
