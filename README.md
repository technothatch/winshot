# winshot

**Screenshot capture CLI/MCP for Windows — whole desktop, one monitor, a region, or a single window.**

Returns a PNG (base64 for MCP image blocks) plus the frame's dimensions, how it was captured, and whether the frame is blank.

## Install

```bash
npm install -g @technothatch/winshot
```

## MCP tools

- `capture_screen` — all monitors (`virtualScreen`, negative origins included) or one `monitor` index.
- `capture_region` — rectangle in virtual-screen coordinates; negative x/y are valid.
- `capture_window` — one window by handle via `PrintWindow(PW_RENDERFULLCONTENT)`; works when occluded and for UWP frames.
- `list_monitors` — monitors plus the virtual-screen bounds.

## CLI

```bash
winshot screen [--monitor N] [--out shot.png]
winshot region <x> <y> <w> <h> [--out shot.png]
winshot window <handle> [--timeout ms] [--out shot.png]
winshot monitors
```

Without `--out`, the PNG is written to a temp path and printed.

## How the sharp edges are handled

| Problem | What winshot does |
| --- | --- |
| Monitor left of/above the primary one | Captures the **virtual screen** (`SystemInformation.VirtualScreen`) so negative origins are included, or a specific monitor by index. `capture_region` passes negative coordinates straight through. |
| Mixed display scaling | The capture process is per-monitor DPI aware v2, so sizes and origins are physical pixels; `list_monitors` reports each monitor's rect. |
| Per-window capture of occluded windows | `PrintWindow(hwnd, hdc, PW_RENDERFULLCONTENT)` renders the window itself; falls back to a screen grab of the window rect if `PrintWindow` returns false (`mode=screen-fallback`). Uses DWM extended frame bounds so the invisible resize border is excluded. |
| Store (UWP) apps | Pass the `ApplicationFrameWindow` handle from `winwm list_windows`; `PrintWindow` renders the frame with the hosted app. |
| A hung app blocking the capture | `PrintWindow` blocks inside the target's message loop and cannot be cancelled in-process, so the capture runs in a child PowerShell and is **killed after a timeout** (default 8s for windows, 20s for screens) — you get an error, not a wedged agent. |
| Minimized windows | Reported explicitly: if the rendered frame is blank for a minimized window you get `minimized window rendered blank; restore it first` instead of a black PNG. |
| RDP / VM display drivers returning empty frames | Every capture samples pixels and sets `blank: true` when the frame is a single flat colour, so a caller can tell "no signal" apart from "dark UI". |

Still not covered: DRM/protected content (returns black or blank by design), windows on the secure desktop (UAC prompt), and true per-monitor `bitblt` on adapters without a real framebuffer (use a physical display for reliable frames).

## Development

```bash
npm install
npm run build
npm test
npm run test:e2e   # screen + region + PrintWindow capture of Notepad
```

The native layer is a PowerShell script embedded in `src/native.ts`, so the published package only needs `dist/`.

## License

MIT
