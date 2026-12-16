# PhoneBridge — Android phone control for the Agent CLI Hub

Connect an Android phone to the hub and drive it — **no ADB, no tethered PC, no root** — with one click, then let any
agent control it over MCP.

The phone runs the **PhoneBridge on-phone app** ([`github.com/JaekunE2/phonebridge`](https://github.com/JaekunE2/phonebridge)),
which serves a small control API over an AccessibilityService (tap/swipe/text/key) and MediaProjection (screen capture),
gated by a per-session token. This hub app connects to that API, shows the live screen in the hub, and registers a
`phone-control` MCP server so Claude / Codex / Antigravity can call `screenshot`, `tap`, `swipe`, `text`, `key`,
`launch`, `open` and more as tools.

The phone's address and token are stored **only on this PC**. Nothing is exposed to the internet.

## Install

1. On the phone: install the PhoneBridge APK (see the [phonebridge](https://github.com/JaekunE2/phonebridge) repo),
   open it, grant the Accessibility + screen-capture permissions, and start a session. It shows an address
   (`phone-ip:18080`) and an **access token**.
2. In the hub App Store, install **PhoneBridge** and restart the hub. A **📱 폰 연결** entry appears in the sidebar.

## One-click connect

In **📱 폰 연결**: paste the phone IP, port (18080) and token, press **연결**. The hub checks `/api/health`, stores the
device, and shows the live screen — click the screen to tap, use the buttons for back/home/recents/enter and text input.

## MCP (control from any agent)

Press **MCP 등록** (or run `ccd phonebridge register-mcp`). A `phone-control` MCP server is written into:

| Client | File |
| --- | --- |
| Claude | `~/.claude.json` → `mcpServers` |
| Codex | `~/.codex/config.toml` → `[mcp_servers.phone-control]` |
| Antigravity | `~/.gemini/config/mcp_config.json` → `mcpServers` |

The entry runs `node <plugin>/mcp/server.js` with the connected phone's `PHONEBRIDGE_TARGET` and `PHONEBRIDGE_TOKEN`
in its environment. Restart the agent CLI to load it. Tools: `health, info, ui, screenshot, tap, swipe, longpress,
text, key, apps, launch, open`.

## CLI

```
ccd phonebridge ls
ccd phonebridge connect --ip 10.0.0.5 --port 18080 --token <token> [--label 내폰]
ccd phonebridge screenshot [id] [--out shot.png]
ccd phonebridge tap [id] --x 540 --y 1200
ccd phonebridge swipe [id] --x1 500 --y1 1600 --x2 500 --y2 600 --ms 300
ccd phonebridge text [id] --text "hello"
ccd phonebridge key [id] --key back        # back|home|recents|enter|del|tab
ccd phonebridge launch [id] --pkg com.android.chrome
ccd phonebridge open [id] --url https://example.org
ccd phonebridge register-mcp [--device id] [--name phone-control] [--client all|claude|codex|agy]
```

(No `id` = the default device.)

## Notes

- Korean text input may need `ADBKeyBoard` installed on the phone.
- Payments, transfers, account deletion and identity checks: ask the user first.
- Security: the token gates everything but `/api/health`; keep it private. Removing a device (`ccd phonebridge rm`)
  forgets its token. The MCP registration also bakes the token into the agent config files, which are local to this PC.

MIT License.
