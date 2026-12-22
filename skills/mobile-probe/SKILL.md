---
name: mobile-probe
description: Low-token, low-latency UI verification workflow for Android and iOS emulators, simulators, and physical devices using mobile-probe MCP tools or the `mprobe` CLI. Use when checking gestures (swipes, pans, scrolls), taps, animations, or UI state changes on mobile devices without uploading full screenshots.
---

# Mobile Probe Workflow

Prefer local, structured diffs over uploading full-resolution screenshots.

## Standard Sequence

1. **Discover devices:** Call `list_devices` (optionally filtered by `platform`: `"android"` or `"ios"`).
2. **Cache baseline state:** Call `snapshot` (with `includeUi: true`) before interacting so the frame and UI tree stay cached in memory.
3. **Verify gestures:**
   - Call `swipe_and_measure` with `direction` (`up` | `down` | `left` | `right`). Pass `region` to ignore status bars, bottom bars, or floating widgets when testing maps or scrollable containers.
   - Check `frameDiff.changedPct`, `frameDiff.motion` (`dx`, `dy`, `confidence`), `frameDiff.movedExpectedDir`, and `settled` / `settledInMs`.
   - For standard UI interactions, call `tap_and_diff` with `x` and `y` (compact UI diffs are enabled by default).
4. **Visual fallback only when ambiguous:** Call `inspect_region` (cropped & downscaled PNG) only if the structured diff is unclear or you need to see what is on screen.
5. **Local image comparison:** Call `diff_images` when comparing two existing PNG files without a device attached.

## Platform Notes

- **Android (emulator & physical):** Uses `adb` out of the box.
- **iOS Simulator:** Uses `xcrun simctl` for screenshots and `idb` for UI trees and gestures (coordinates are auto-scaled from screenshot pixels to logical points).
- **iOS Physical Device:** Uses WebDriverAgent (`WDA_URL`, default `http://127.0.0.1:8100`).
