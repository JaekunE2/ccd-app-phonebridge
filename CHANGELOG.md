# Changelog

## v1.0.1
- **Critical fix:** `cli.js` ended with `return run();`, so it executed at *require* time. The hub loads every plugin's `cli.js` on every `ccd` invocation, so this hijacked almost all commands (`ccd read`, `send`, `gpu run`, …) — they printed the `ccd phonebridge` usage and exited. It now returns `{ commands: { phonebridge: run } }` without running anything at load.
- Fix: POST actions (connect/default/tap/…) always failed with a "required" error. The hub passes the request body as a lazy `body(req)` reader function; the handler treated it as a parsed object, so no fields arrived. It now awaits the reader (still accepts a plain object, for tests).

## v1.0.0
- First release. Connect an Android phone running the PhoneBridge on-phone app to the hub with one click (📱 폰 연결), see its live screen, and tap/swipe/type/keys from the hub.
- One-button `phone-control` MCP registration for Claude, Codex and Antigravity (`ccd phonebridge register-mcp`), exposing screenshot/info/ui/tap/swipe/longpress/text/key/apps/launch/open as tools.
- `ccd phonebridge` CLI (connect, ls, rm, default, screenshot, tap, swipe, text, key, launch, open, register-mcp).
- Phone address and token stay on this PC; a logged-in reverse proxy reaches the phone, nothing is exposed to the internet.
