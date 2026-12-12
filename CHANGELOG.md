# Changelog

All notable changes to feX are listed here.
The format follows the four fixed sections: **Added**, **Changed**, **Fixed**, **Removed**.

## [0.2.0] — 2026-12-12

Your own AI key, a cloned assistant voice, voice offloading and an audio cache.

### Added

- **BYOK AI:** provider, model, endpoint and key settings in the Windows dashboard and the Android app (Google Gemini, OpenAI, Groq, local Ollama).
- **Native key storage:** Windows DPAPI on the PC, Android Keystore AES-GCM on the phone. Keys never enter `config.json`, logs or commits.
- **AI over the LAN:** `settings.push` / `settings.ok` sync AI and voice settings between the paired phone and the PC, including the key when the user sends it on purpose.
- **Graceful AI fallback:** no key, rate limit or refused key falls back to local commands with one short prompt to open Settings.
- **Voice cloning on Windows:** Coqui XTTS v2 and F5-TTS engines plus the system voice, a reference sample at `assets/voices/custom_voice.wav`, `scripts/voice_server.py`, `scripts/Install-feX-Voice.ps1`, and a dashboard Voice panel with test playback, phrase pre-render and cache clearing.
- **Mobile voice offloading:** `VoiceRouter` uses a cached clip, then the PC clone over the LAN, then the on-device voice.
- **Audio cache:** rendered clips are stored per text on both devices, and common phrases are pre-rendered after pairing, so greetings and confirmations are instant.
- **Phone-side AI:** the app asks the provider directly when the PC is offline and a key is saved on the phone.
- **Guides:** AI key onboarding in `README.md`, `assets/voices/README.md` for recording a sample, and protocol notes for the new messages.

### Changed

- `chat.send` and `state` carry AI and voice status, so both clients show the same state.
- Dashboard chat shows why local commands answered instead of the provider.
- README and architecture notes list the new modules and scripts.

### Fixed

- `state.get` returns the full agent state, including voice readiness, which the phone reads before offloading speech.

### Removed

- Nothing.

## [0.1.0] — 2026-12-12

First working version of the feX ecosystem: Android assistant + Windows desktop agent over the local network.

### Added

- **Repository essentials:** beginner-friendly `README.md` with step-by-step setup, `LICENSE` (MIT) and a `.gitignore` for Android, Node/Electron, logs, databases, secrets and OS files.
- **Shared LAN protocol v1:** `shared/protocol/PROTOCOL.md` and `shared/protocol/feX-protocol.json` define discovery, the WebSocket envelope, message types, task actions and the Wake-on-LAN packet.
- **Windows agent core:** config store, protocol helpers, task runner, chat history in SQLite, structured error logger with secret removal, GitHub issue reporter with rate limiting, and a local HTTP + WebSocket server on port 47800.
- **Windows dashboard:** single-page dark UI with Status, Chat, History, Settings and Logs pages, pair-code rotation, Wake-on-LAN test and quick actions.
- **Windows tray shell:** optional Electron window and tray menu with open, pair code, report and quit.
- **LAN discovery:** UDP broadcast advertisement and responder on port 41234, so the phone finds the PC without typing an address.
- **Wake-on-LAN:** magic packet sender on the PC side and on the phone side, plus `Setup-feX-WoL.ps1` to enable Wake on Magic Packet, disable Fast Startup, open firewall ports and print the MAC/IP.
- **Auto-start:** `Install-feX-Autostart.ps1` (Run key or Task Scheduler), registry helpers in the agent, and a "Start with Windows" switch in the dashboard.
- **Diagnostics:** `Diagnose-feX.ps1` reports ports, auto-start state, data folder and recent log lines.
- **Android app (Kotlin, platform APIs only):** chat screen, local SQLite history with search-ready storage, WebSocket client (RFC 6455), UDP discovery, WoL sender, settings and onboarding screen.
- **Two-way voice:** on-device Android TTS with barge-in, speech recognition for commands, and continuous "hey feX" wake word detection in a foreground service.
- **UI sound cues:** quiet synthesized WAV files in `assets/sounds/` and `res/raw` for listening, done, error and wake.
- **Default assistant:** `VoiceInteractionService`, session service, recognition service and `ACTION_ASSIST` activity, with an in-app role request.
- **Accessibility control:** accessibility service for tap, scroll, back/home/recents and screen reading, with guided onboarding and a status hint in the app.
- **Boot auto-start:** boot receiver plus battery-optimisation exemption flow.
- **Error reporting on Android:** global crash handler with local `.log` files, sanitized records and one-click or token-based GitHub issue submission.
- **Command engine:** local intent matching for power, apps, URLs, volume, media and status, shared by voice, phone text and dashboard chat.
- **Tests:** 37 `node:test` checks for protocol, WoL, history, logger, commands and the live server/pairing flow.

### Changed

- Nothing yet. This is the first release.

### Fixed

- Nothing yet. This is the first release.

### Removed

- Nothing yet. This is the first release.
