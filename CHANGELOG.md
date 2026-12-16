# Changelog

## v1.0.0
- First release. Connect an Android phone running the PhoneBridge on-phone app to the hub with one click (📱 폰 연결), see its live screen, and tap/swipe/type/keys from the hub.
- One-button `phone-control` MCP registration for Claude, Codex and Antigravity (`ccd phonebridge register-mcp`), exposing screenshot/info/ui/tap/swipe/longpress/text/key/apps/launch/open as tools.
- `ccd phonebridge` CLI (connect, ls, rm, default, screenshot, tap, swipe, text, key, launch, open, register-mcp).
- Phone address and token stay on this PC; a logged-in reverse proxy reaches the phone, nothing is exposed to the internet.
