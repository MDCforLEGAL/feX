# feX LAN Protocol (v1)

The mobile app and the Windows agent talk over a direct local network link.
No cloud server is involved. The same message format is used everywhere so both
clients can be written independently.

## Transport

| Layer | Value |
| --- | --- |
| Discovery | UDP broadcast on port `41234` |
| Control channel | WebSocket on TCP port `47800`, path `/ws` |
| Encoding | UTF-8 JSON text frames |
| Pairing | 6-digit code shown by the Windows agent |

The agent also serves its local dashboard over HTTP on the same port.

## Discovery (UDP, port 41234)

Mobile sends a discover datagram (broadcast or unicast):

```json
{ "fex": "discover", "v": 1 }
```

Every agent on the LAN answers with a unicast advertisement:

```json
{
  "fex": "advertise",
  "v": 1,
  "name": "DESKTOP-ABC",
  "host": "192.168.1.20",
  "port": 47800,
  "mac": "AA:BB:CC:DD:EE:FF",
  "paired": true,
  "app": "0.1.0",
  "os": "Windows 11"
}
```

Agents also broadcast the same advertisement every 15 seconds, so a phone that
is already listening finds the PC without asking.

## Envelope

Every WebSocket message uses one envelope:

```json
{
  "v": 1,
  "id": "8f14e45f-ceea-467f-a123-9a1c2a5f0a11",
  "type": "task.run",
  "ts": 1765526400000,
  "from": "mobile",
  "token": "<pairing token, optional on the handshake message>",
  "payload": { }
}
```

`v` protocol version, `id` unique message id used to match replies, `ts` Unix
time in milliseconds.

## Message types

| Type | Direction | Purpose |
| --- | --- | --- |
| `hello` | mobile → PC | First frame. Sends device name, app version and optional token. |
| `hello.ok` | PC → mobile | Accepts the client. Includes PC name, MAC, OS and capability list. |
| `hello.err` | PC → mobile | Rejects the client (bad token). Payload has `reason`. |
| `pair.request` | mobile → PC | Sends the 6-digit code shown on the PC. |
| `pair.ok` | PC → mobile | Pairing accepted. Payload has `token`. |
| `pair.err` | PC → mobile | Wrong or expired code. |
| `ping` / `pong` | both | Keeps the link alive and measures round trip time. |
| `state.get` / `state` | mobile → PC | Asks for PC status (power state, volume, foreground app, uptime). |
| `task.run` | mobile → PC | Runs one whitelisted action. |
| `task.result` | PC → mobile | Result of the action. `ok` plus `output` or `error`. |
| `history.append` | both | Adds one chat message to the shared history. |
| `history.sync` | mobile → PC | Asks for messages newer than `since`. |
| `history.page` | PC → mobile | Page of history messages. |
| `chat.send` | mobile → PC | Sends typed text. The PC matches it against local intents. |
| `chat.reply` | PC → mobile | Spoken-style answer plus the action that ran, if any. `fallback` says why local commands answered (`no_key`, `rate_limit`, `auth`, `disabled`). |
| `voice.tts` | mobile → PC | Asks the PC to render speech with its voice engine. |
| `voice.audio` | PC → mobile | Rendered WAV as base64, plus `id`, `text`, `engine` and `cached`. |
| `settings.push` | both | Sends AI and voice settings over the LAN. Includes `key` only when the user chose to send it. |
| `settings.ok` | both | Confirms stored settings. |
| `voice.say` | mobile → PC | Asks the PC to speak text with its local TTS. |
| `error.report` | both | Shares a sanitized crash record for the log file. |

## Task actions

Only these actions are accepted. Anything else returns `unsupported_action`.
`shell.run` stays disabled unless `allowShell` is `true` in the agent config.

| Action | Payload | Notes |
| --- | --- | --- |
| `app.launch` | `{ "target": "notepad" }` | Launches an app or a file path. |
| `url.open` | `{ "url": "https://…" }` | Opens a URL in the default browser. |
| `system.lock` | `{}` | Locks the session. |
| `system.sleep` | `{}` | Suspends the PC. |
| `system.shutdown` | `{}` | Shuts the PC down. |
| `system.restart` | `{}` | Restarts the PC. |
| `system.volume` | `{ "level": 30 }` | Sets master volume, 0–100. |
| `media.playpause` | `{}` | Sends the play/pause media key. |
| `process.list` | `{}` | Returns the top 20 processes by memory. |
| `power.status` | `{}` | Returns uptime and power state. |
| `shell.run` | `{ "command": "…" }` | Only when `allowShell` is `true`. |

## Voice offloading

The phone picks where a sentence is spoken:

1. A cached clip for a common phrase plays at once.
2. With the PC reachable, `voice.tts` asks the PC for the cloned voice. The PC
   answers with `voice.audio` (base64 WAV, up to 4 MB) or `task.result` with
   `ok: false` when the engine is not ready.
3. Otherwise the phone speaks with its on-device voice.

The phone reads `tts.ready.ok` from any `state` frame to know whether offloading
can work.

## Wake-on-LAN

WoL is not part of the WebSocket protocol, because the PC is off. The phone
sends a magic packet directly:

- 6 bytes of `0xFF`, then the 6-byte MAC repeated 16 times (102 bytes total).
- UDP datagram to port `9` (also sent to `7` as a fallback).
- Destination: `255.255.255.255` and the subnet broadcast address.
