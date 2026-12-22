# mobile-probe (`mprobe`)

Low-token, low-latency UI diff and motion verification tool for AI agents working with **Android** and **iOS** emulators, simulators, and physical devices.

Instead of uploading two full screenshots to an LLM to check whether a map panned or a button updated, `mobile-probe` computes frame diffs, directional motion vectors (`dx`, `dy`), and compact UI tree diffs **locally** and returns a small JSON summary.

## Why use `mobile-probe`?

| Benefit | Conventional (2 full screenshots) | `mobile-probe` |
| :--- | :--- | :--- |
| **Token usage** | Thousands of vision tokens per check (varies by resolution and model tokenizer) | ~100–150 tokens of compact JSON *(~15–30× fewer tokens per check)* |
| **Payload size** | Multi-megabyte raw PNG pairs (~2–4+ MB) sent to the model | Sub-kilobyte JSON summary *(thousands of times smaller)* |
| **Agent turns & latency** | 2+ turns (capture screenshots, then load/upload and visually compare) | 1 tool call (cached before-frame + gesture + settle wait + local diff) |
| **Opaque canvases & maps** | Relies on the LLM eyeballing nearly identical frames | Local pixel diffs and `(dx, dy)` motion vectors work even when accessibility trees are empty |
| **Precision on subtle changes** | Easy to miss small animations or misread tiny shifts | Exact changed %, `changedBounds` coordinates, and `movedExpectedDir` verification |
| **Animation & scroll settling** | Fixed blind sleeps that either capture too early or wait too long | Multi-frame settle polling reports `settled` and `settledInMs` automatically |
| **UI tree efficiency** | Dumps full verbose XML/JSON hierarchies every turn | Returns compact single-line diffs (only added, removed, and changed nodes) |
| **Visual fallback** | Uploads full-resolution screenshots every time | Opt-in `inspect_region` returns a cropped, downscaled PNG only when needed |
| **Cross-platform** | Separate ad-hoc `adb`/`simctl`/WDA scripts | Unified CLI + MCP interface for Android & iOS emulators, simulators, and physical devices |

## Setup

```bash
npm install
npm run build
npm test
```

## CLI Usage

```bash
# List connected Android (adb) & iOS (simctl) devices
node dist/cli.js devices

# Cache current frame & output compact UI tree
node dist/cli.js snapshot

# Swipe and verify directional motion (e.g. map pan) with settle detection
node dist/cli.js swipe left --region 0,200,1080,1600 --settle-timeout 2000

# Tap and return changed screen region + UI diff
node dist/cli.js tap 540 1200 --no-settle-wait --settle 400

# Compare two local screenshots without any device connected
node dist/cli.js diff before.png after.png --direction left
```

## MCP Server

Start over stdio:

```bash
node dist/cli.js mcp
```

Example MCP client config:

```json
{
  "mcpServers": {
    "mobile-probe": {
      "command": "node",
      "args": ["../MobileProbe/dist/cli.js", "mcp"]
    }
  }
}
```

### Exposed MCP Tools
- `list_devices` — Discover Android emulators/physical devices & iOS simulators
- `snapshot` — Cache frame in memory & return compact UI tree with short handles (`e1`, `e2`, …)
- `swipe_and_measure` — Execute swipe, compute local motion vector & changed pixel %, return compact JSON
- `tap_and_diff` — Tap coordinates, return changed screen region + UI tree diff
- `diff_images` — Compare two local image files without uploading images to the LLM
- `inspect_region` — Opt-in fallback that returns a cropped, downscaled PNG only when structured diffs are ambiguous

## Driver Notes
- **Android (emulator & physical):** Uses `adb` (`screencap`, `uiautomator dump`, `input tap/swipe/text/keyevent`).
- **iOS (simulator):** Uses `xcrun simctl` for screenshots/discovery and optional `idb` for UI trees and gestures.
- **iOS (physical):** Uses `WebDriverAgent` (WDA) HTTP endpoints via [ios-wda.ts](src/drivers/ios-wda.ts). Set `WDA_URL` (default `http://127.0.0.1:8100`, e.g. with `iproxy 8100 8100`) and optionally `WDA_DEVICE_ID`.
