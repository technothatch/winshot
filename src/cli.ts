import { writeFile } from "node:fs/promises";
import { captureRegion, captureScreen, captureWindow, listMonitors } from "./ops.js";

function usage(): never {
  console.error(
    [
      "usage: winshot <command> [args]",
      "",
      "  screen [--monitor N] [--out file.png]        all monitors, or one",
      "  region <x> <y> <w> <h> [--out file.png]      rectangle (negative x/y ok)",
      "  window <handle> [--timeout ms] [--out f.png] window capture via PrintWindow",
      "  monitors                                     monitors + virtual screen (JSON)",
      "",
      "Without --out the PNG is written next to the capture and the path is printed.",
    ].join("\n"),
  );
  process.exit(2);
}

function arg(name: string): string | undefined {
  const args = process.argv.slice(2);
  const i = args.indexOf(name);
  return i === -1 ? undefined : args[i + 1];
}

function requireNumber(value: string | undefined, label: string): number {
  const n = Number(value);
  if (!Number.isFinite(n)) {
    console.error(`winshot: ${label} must be a number (got ${value ?? "nothing"})`);
    process.exit(2);
  }
  return n;
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const cmd = args[0];
  if (!cmd) usage();
  const keepFile = true;

  let capture;
  let label = cmd;
  if (cmd === "screen") {
    const monitor = arg("--monitor");
    capture = await captureScreen({ monitor: monitor === undefined ? undefined : requireNumber(monitor, "--monitor"), keepFile });
  } else if (cmd === "region") {
    capture = await captureRegion(
      requireNumber(args[1], "x"),
      requireNumber(args[2], "y"),
      requireNumber(args[3], "width"),
      requireNumber(args[4], "height"),
      { keepFile },
    );
    label = `region ${args.slice(1, 5).join(",")}`;
  } else if (cmd === "window") {
    const timeout = arg("--timeout");
    capture = await captureWindow(requireNumber(args[1], "handle"), {
      timeoutMs: timeout ? requireNumber(timeout, "--timeout") : undefined,
      keepFile,
    });
    label = `window ${args[1]}`;
  } else if (cmd === "monitors") {
    const info = await listMonitors();
    process.stdout.write(JSON.stringify(info, null, 2) + "\n");
    return;
  } else {
    usage();
  }

  const out = arg("--out");
  if (out) {
    await writeFile(out, Buffer.from(capture.base64, "base64"));
    process.stdout.write(`winshot: ${label} ${capture.width}x${capture.height} mode=${capture.mode}${capture.blank ? " blank=true" : ""} -> ${out}\n`);
  } else {
    process.stdout.write(
      `winshot: ${label} ${capture.width}x${capture.height} mode=${capture.mode}${capture.blank ? " blank=true" : ""} -> ${capture.path}\n`,
    );
  }
}

main().catch((err) => {
  console.error("winshot:", err instanceof Error ? err.message : err);
  process.exit(1);
});
