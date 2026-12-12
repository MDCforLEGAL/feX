# feX architecture

## Goal

One assistant, two devices, no cloud in the path. The phone is the microphone,
the screen and the remote trigger. The PC is the muscle: system tasks, apps,
power and speech output.

## Components

### Windows agent (`/windows`)

| Module | Role |
| --- | --- |
| `core/config.js` | config file in `%APPDATA%\feX`, atomic writes, owner-only permissions |
| `core/protocol.js` | envelope build/parse, action validation, MAC normalisation |
| `core/wol.js` | magic packet build, broadcast discovery, send |
| `core/discovery.js` | UDP responder and 15 s advertisement on port 41234 |
| `core/tasks.js` | whitelisted Windows actions, `shell.run` off by default |
| `core/commands.js` | local intent matching for typed or spoken text |
| `core/history.js` | SQLite store (`node:sqlite`) with search and sync |
| `core/logger.js` | JSON-line logs, secret removal, GitHub issue URL and API, rate limit |
| `core/server.js` | HTTP dashboard + WebSocket control channel, pairing, auth |
| `core/autostart.js` | HKCU Run entry management |
| `core/ai.js` | BYOK provider router: Gemini, OpenAI, Groq, Ollama; error classes |
| `core/tts.js` | voice engines (system, XTTS, F5), reference sample check, clip cache, phrase pre-render |
| `core/securestore.js` | DPAPI-protected secret file, masked hints, no plaintext key on disk |
| `main/agent.js` | headless entry point |
| `main/electron-main.js` | tray and window shell |
| `scripts/*.ps1` | WoL setup, auto-start install, diagnostics |

### Android app (`/mobile`)

| Module | Role |
| --- | --- |
| `core/Protocol.kt` | envelope, constants, action names |
| `core/Prefs.kt` | local settings: host, MAC, token, toggles, GitHub |
| `core/CrashLogger.kt` | crash handler, `.log` files, sanitising, report builder |
| `core/HistoryDb.kt` | SQLite history, search, clear |
| `core/Wol.kt` | magic packet, subnet broadcast discovery, send |
| `core/Discovery.kt` | UDP discover request and advertisement parse |
| `core/WsClient.kt` | minimal RFC 6455 client (no libraries) |
| `core/FexClient.kt` | connection state, pairing, chat, history sync |
| `core/LocalCommands.kt` | phone-side commands through accessibility |
| `core/GitHubReporter.kt` | REST issue creation or pre-filled URL |
| `core/SecureStore.kt` | Android Keystore AES-GCM encryption for the AI key |
| `core/AiClient.kt` | provider calls on the phone when the PC is offline |
| `voice/VoiceRouter.kt` | cached clip → PC clone over LAN → on-device voice |
| `voice/VoiceCache.kt` | rendered clip cache and common phrase list |
| `voice/Tts.kt` | on-device TTS with barge-in |
| `voice/Earcons.kt` | quiet UI cues from `res/raw` |
| `voice/WakeWord.kt` | continuous "hey feX" recognition with restart |
| `service/AgentService.kt` | foreground service: link, wake word, notification |
| `service/FeXAccessibilityService.kt` | tap, scroll, navigation, screen text |
| `service/BootReceiver.kt` | auto-start after boot |
| `assistant/*` | default-assistant role: interaction, session, recognition |
| `ui/*` | chat screen, settings/onboarding, bubble adapter |

## Message flow

1. The phone connects to `ws://<pc>:47800/ws`.
2. The agent sends `hello.ok` and says whether a phone is already paired.
3. The phone sends `hello` with its stored token.
4. Without a token the phone sends `pair.request` with the 6-digit code; the
   agent stores a token and returns `pair.ok`.
5. Chat: phone sends `chat.send`; the agent matches a local intent, runs the
   task and answers with `chat.reply`. Both sides store the messages.
6. Status: `state.get` and `state`, plus pushed `state` frames on changes.
7. History: the phone sends `history.sync` with `since`; the agent returns
   `history.page`.
8. Voice: the phone sends `voice.tts`; the agent renders with the configured
   engine and answers `voice.audio` with base64 WAV. On failure the phone speaks
   with its own voice.
9. Settings: either side sends `settings.push` (AI provider, model, endpoint and
   optionally the key); the receiver saves and confirms with `settings.ok`.

## Security notes

- The link is plain WebSocket on the LAN. Pairing requires the 6-digit code
  shown on the PC, and every task needs the stored token.
- Tasks are whitelisted. Unknown actions return `unsupported_action`.
- `shell.run` is disabled until the user turns it on.
- Logs and issue reports pass through a sanitiser that removes GitHub tokens,
  bearer headers, passwords and the user's home path.
- No cloud service, analytics or telemetry is used. An AI provider is called
  only when the user configures a key, and only with the text the user sends.
- The AI key is encrypted at rest (DPAPI on the PC, Keystore on the phone) and
  appears in no log, config file or issue report.

## Design constraints

- Phone: platform APIs only. No AndroidX, no networking or ORM libraries, so
  the APK stays small and the WebSocket, discovery and WoL code is auditable.
- PC: `ws` for the server; everything else is Node built-ins, including SQLite.
- UI: matte charcoal layers, 1px borders, muted steel accent, no glow.
