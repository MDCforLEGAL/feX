# Changelog

All notable changes to feX are listed here.
Every release lists changes in these four sections: **Added**, **Changed**,
**Fixed**, **Removed**.

## [0.1.0] — 2026-12-12

First public release. feX is a hands-free assistant for an Android phone and a
Windows PC. The two devices talk directly over your own network, with no cloud
account. This release includes local commands, two-way voice, text chat with
history, an optional AI key of your own, a cloned assistant voice, voice
offloading, crash reporting, default-assistant support and boot auto-start.

### Added

**Windows desktop agent**

- Local dashboard and WebSocket control channel on port 47800, plus UDP
  discovery on port 41234, so the phone finds the PC with no typed address.
- 6-digit pairing with a stored token; every task needs the token.
- Whitelisted tasks: `app.launch`, `url.open`, `system.lock`, `system.sleep`,
  `system.shutdown`, `system.restart`, `system.volume`, `media.playpause`,
  `process.list`, `power.status`, and `shell.run` behind a setting.
- SQLite conversation history with sync and search.
- Structured JSON-line logs with secret removal, retention cleanup, and a GitHub
  issue reporter with a 6-hour duplicate window.
- Wake-on-LAN magic packet sender.
- Tray shell with window, pair code, report and quit.
- Login auto-start through the HKCU Run key or Task Scheduler.
- PowerShell scripts: Wake-on-LAN setup and diagnostics, auto-start install and
  agent diagnostics.
- BYOK AI: Google Gemini, OpenAI, Groq and local Ollama. Provider, model,
  endpoint and key in the dashboard, with Test and Remove.
- AI keys protected by Windows DPAPI (the protection behind Credential Manager).
  Keys never enter `config.json`, logs or issue reports.
- Fallback to local commands on a missing key, a rate limit, a refused key or an
  empty answer, with one short line that points to Settings.
- Voice engines: Windows system voice, Coqui XTTS v2 and F5-TTS, all reading a
  reference sample at `assets/voices/custom_voice.wav` (10–30 s, mono WAV) for
  a calm, natural voice in English, Turkish and the other XTTS languages.
- Voice panel with engine choice, server address, reference path, status, test
  playback, phrase pre-render and cache clearing.
- `scripts/voice_server.py`: local XTTS v2 server, and
  `scripts/Install-feX-Voice.ps1` to install it, check the sample, start it and
  render a test sentence.
- Rendered speech cached by text, voice and engine.
- LAN settings sync: `settings.push` and `settings.ok` carry AI and voice
  settings between the paired devices.

**Android assistant**

- Chat screen with voice and text input, and persistent local history in SQLite.
- On-device TTS with barge-in, quiet earcons and speech recognition.
- Continuous "hey feX" wake word in a foreground service.
- Default-assistant role support: interaction service, session service,
  recognition service and an `ACTION_ASSIST` activity, with an in-app request.
- Accessibility service for tap, scroll, back, home, recents and screen reading,
  with guided onboarding.
- Boot auto-start plus a battery-optimisation exemption flow.
- Global crash handler with local `.log` files, secret removal and GitHub issue
  reporting, by API token or a pre-filled issue page.
- Settings screen for discovery, pairing, MAC, permissions, AI and voice.
- BYOK AI on the phone, with the key encrypted by an Android Keystore AES-GCM
  key. The app can answer through the provider while the PC is offline.
- Voice offloading: a cached clip first, then the PC clone over the LAN, then
  the on-device voice, so speech never fails.
- `voice.tts` and `voice.audio` messages stream the rendered WAV from the PC.
- Local audio cache for common phrases, pre-rendered after pairing.

**Repository**

- `README.md` with setup, pairing, Wake-on-LAN, permissions, AI key and voice
  guides, and troubleshooting.
- `LICENSE` (MIT) and a `.gitignore` for both stacks, logs, databases, secrets
  and personal voice samples.
- Shared protocol in `shared/protocol/`: `PROTOCOL.md` and `feX-protocol.json`.
- Release automation: `scripts/release-notes.mjs` and
  `.github/workflows/release.yml` build release notes from this file when a
  `v*` tag is pushed.
- Tests: 68 `node:test` checks for protocol, WoL, history, logger, commands,
  AI, TTS, secret storage, OCR-free server APIs, pairing and frames.

### Changed

- Nothing. This is the first release.

### Fixed

- `state.get` returns the full agent state, including voice readiness, which the
  phone reads before it offloads speech.
- A Wake-on-LAN URL command keeps the full address instead of the verb.

### Removed

- Nothing. This is the first release.
