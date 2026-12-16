# Changelog

## v1.0.2
- **Fix: the 📱 폰 연결 view did not render and actions (연결/탭/입력/MCP 등록) did nothing.** Same two UI bugs as the SSH remote-desktop app: (1) `viewPhonebridge()` returned an HTML string and read device data from `window.state` (never populated), but hub plugin views must set `#view` themselves and fetch their own data — it now `await api('/api/plugins/phonebridge')` and writes `#view`; (2) `pbPost` called `api(path, body)`, but the hub's front-end `api(path, opts)` reads the body from `opts.body`, so POST actions sent no body — it now calls `api(path, { method: 'POST', body })`. (Fixed by analogy with the SSH app, which was verified end to end in a real browser.)

## v1.0.1
- **Critical fix:** `cli.js` ended with `return run();`, so it executed at *require* time. The hub loads every plugin's `cli.js` on every `ccd` invocation, so this hijacked almost all commands (`ccd read`, `send`, `gpu run`, …) — they printed the `ccd phonebridge` usage and exited. It now returns `{ commands: { phonebridge: run } }` without running anything at load.
- Fix: POST actions (connect/default/tap/…) always failed with a "required" error. The hub passes the request body as a lazy `body(req)` reader function; the handler treated it as a parsed object, so no fields arrived. It now awaits the reader (still accepts a plain object, for tests).

## v1.0.0
- First release. Connect an Android phone running the PhoneBridge on-phone app to the hub with one click (📱 폰 연결), see its live screen, and tap/swipe/type/keys from the hub.
- One-button `phone-control` MCP registration for Claude, Codex and Antigravity (`ccd phonebridge register-mcp`), exposing screenshot/info/ui/tap/swipe/longpress/text/key/apps/launch/open as tools.
- `ccd phonebridge` CLI (connect, ls, rm, default, screenshot, tap, swipe, text, key, launch, open, register-mcp).
- Phone address and token stay on this PC; a logged-in reverse proxy reaches the phone, nothing is exposed to the internet.
