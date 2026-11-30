# winshot

**Screenshot capture for AI agents on Windows.**

When an AI agent needs to see what's on screen — debugging a UI, verifying a rendering, inspecting a layout — there was no first-class way to grab a screenshot from a shell/MCP context on Windows.

`winshot` captures the primary screen via GDI (`CopyFromScreen`) and returns the PNG as base64 image content (MCP) or via CLI.

## Install

```bash
npm install -g @technothatch/winshot
```

## MCP tools

- `capture_screen` — capture primary screen, returns image content block (base64 PNG).

## CLI

```bash
winshot
```

## Development

```bash
npm install
npm run build
npm test
npm run test:e2e
```

## License

MIT
