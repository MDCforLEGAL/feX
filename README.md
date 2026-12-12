# feX

feX is a hands-free assistant for your own devices. It has two parts:

- **feX Mobile** (Android): voice and text chat, wake word, accessibility control, boot auto-start.
- **feX Desktop Agent** (Windows): runs tasks on your PC, answers the phone over your Wi-Fi, and starts the PC with Wake-on-LAN.

Both parts talk **directly on your local network**. No cloud account is needed. Your chat history and logs stay on your devices.

---

## Contents

1. [How it works](#how-it-works)
2. [What you need](#what-you-need)
3. [Step 1: install the Windows agent](#step-1-install-the-windows-agent)
4. [Step 2: set up Wake-on-LAN](#step-2-set-up-wake-on-lan)
5. [Step 3: install the phone app](#step-3-install-the-phone-app)
6. [Step 4: pair the phone and the PC](#step-4-pair-the-phone-and-the-pc)
7. [Step 5: make feX your default assistant](#step-5-make-fex-your-default-assistant)
8. [Step 6: allow accessibility control](#step-6-allow-accessibility-control)
9. [Auto-start on boot](#auto-start-on-boot)
10. [Use your own AI key](#use-your-own-ai-key)
11. [Set up the cloned assistant voice](#set-up-the-cloned-assistant-voice)
12. [Voice offloading and the audio cache](#voice-offloading-and-the-audio-cache)
13. [What you can say or type](#what-you-can-say-or-type)
14. [Error logs and GitHub reports](#error-logs-and-github-reports)
15. [Build from source](#build-from-source)
16. [Project layout](#project-layout)
17. [Troubleshooting](#troubleshooting)
18. [License](#license)

---

## How it works

```
  Phone (feX Mobile)                 Your Wi-Fi                 Windows PC (feX Agent)
  ┌──────────────────┐        UDP discovery :41234        ┌────────────────────────┐
  │ chat + voice UI  │  ───────────────────────────────▶   │ dashboard + task runner│
  │ wake word        │        WebSocket :47800/ws        │ tray / background agent│
  │ local history    │  ◀──────────────────────────────▶   │ local history + logs   │
  │ accessibility    │                                   │ TTS, power control     │
  └──────────────────┘        Wake-on-LAN UDP :9          └────────────────────────┘
                                      ▲
                                      └── magic packet when the PC is off
```

The protocol is documented in [`shared/protocol/PROTOCOL.md`](shared/protocol/PROTOCOL.md) and in `shared/protocol/feX-protocol.json`.

![feX dashboard](docs/screenshots/dashboard.png)

## What you need

| Part | Requirement |
| --- | --- |
| Windows agent | Windows 10 or 11, [Node.js 22 or newer](https://nodejs.org) |
| Phone app | Android 8.0 (API 26) or newer |
| Network | Phone and PC on the same Wi-Fi or LAN. Ethernet on the PC is best for Wake-on-LAN. |

## Step 1: install the Windows agent

1. Install Node.js 22 or newer.
2. Open PowerShell in the `windows` folder.
3. Install the dependency and start the agent:

   ```powershell
   cd windows
   npm install
   npm start
   ```

4. The agent prints a short summary:

   ```
   Dashboard : http://127.0.0.1:3000   (or 47800)
   LAN host  : 192.168.1.20:47800
   MAC       : AA:BB:CC:DD:EE:FF
   Pair code : 623016
   ```

   Keep this window open, or use the tray app (see below).

**Optional desktop window and tray icon:**

```powershell
npm run desktop
```

**Optional: start automatically with Windows**

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\Install-feX-Autostart.ps1 -Mode Run
```

Use `-Mode Task` for a Task Scheduler entry. Remove it with `-Remove`.

You can also switch auto-start on in the dashboard: **Settings → Start with Windows**, or toggle `launchAtLogin` in `%APPDATA%\feX\config.json`.

## Step 2: set up Wake-on-LAN

Wake-on-LAN lets the phone start the PC when it is fully shut down.

1. Open PowerShell **as Administrator**:

   ```powershell
   cd windows
   powershell -ExecutionPolicy Bypass -File .\scripts\Setup-feX-WoL.ps1 -FixAdapter -OpenFirewall
   ```

   This script reports your MAC and IP, enables *Wake on Magic Packet*, turns off Fast Startup, and opens the two local ports. Run it once more without the flags at any time to see the state.

2. Check the BIOS/UEFI settings it lists:
   - Enable **Wake on LAN** / **Power On by PCI-E**.
   - Disable **ErP** / **Deep Sleep** if the network card loses power.
   - Use an Ethernet cable. Wi-Fi wake rarely works.
3. Set a DHCP reservation for the PC in your router, so the phone always finds it.
4. Copy the **MAC address** from the script output into the phone app (Settings → PC MAC).
5. Test it: shut the PC down, then press **Wake PC** in the app.

## Step 3: install the phone app

Build the app (see [Build from source](#build-from-source)) and install it:

```bash
adb install mobile/app/build/outputs/apk/debug/app-debug.apk
```

Or copy the APK to the phone and open it (allow "install unknown apps" for your file manager).

## Step 4: pair the phone and the PC

1. Start the Windows agent. The dashboard shows a 6-digit **pair code**.
2. On the phone open **feX → Settings**.
3. Tap **Find my PC**. The app fills in the address and MAC.
4. Type the 6-digit code and tap **Pair**.
5. Both devices show "paired". The token is stored locally on each side.

If discovery does not work (for example, the router blocks broadcast):

- Type the PC address by hand in **Settings → PC address** (for example `192.168.1.20`).
- Allow the agent through Windows Firewall: `Setup-feX-WoL.ps1 -OpenFirewall`.

## Step 5: make feX your default assistant

1. Phone **Settings → Apps → Default apps → Digital assistant app**.
2. Choose **feX**.
3. Or use the in-app button: **Settings → Set feX as default assistant**.

Now a long press of the home button, the assistant gesture, or the headset button opens feX and starts listening.

## Step 6: allow accessibility control

Hands-free phone actions (tap, scroll, back, read the screen) need the accessibility service:

1. Open **feX → Settings → Open accessibility settings**.
2. Turn on **feX hands-free control**.
3. Come back to feX. The status line shows "Accessibility on".

feX only acts when you give a command, such as "tap Save" or "scroll down". It does not read the screen on its own.

## Auto-start on boot

**Phone:** turn on **Start feX when the phone boots** in Settings, and accept the battery optimisation exemption. Some phone makers (Xiaomi, Huawei, Samsung) also need "Autostart" enabled in their own security settings.

**Windows:** `Install-feX-Autostart.ps1` adds a login entry, or use **Settings → Start with Windows** in the dashboard.

## Use your own AI key

feX works without a key: local commands such as "lock the pc" always run. A
key gives natural answers to open questions, for example "why is my build
slow?" or "summarise this note".

### Get a free key (one option is enough)

| Provider | Free option | Where to get the key |
| --- | --- | --- |
| Google Gemini | Free tier with a daily limit | [aistudio.google.com/apikey](https://aistudio.google.com/apikey) → **Create API key** |
| Groq | Free tier, very fast answers | [console.groq.com/keys](https://console.groq.com/keys) → **Create API Key** |
| OpenAI | Paid, no free tier | [platform.openai.com/api-keys](https://platform.openai.com/api-keys) |
| Ollama | Free and fully local, no key | Install [Ollama](https://ollama.com), then run `ollama pull llama3.1` |

For Gemini: sign in with a Google account, open **Get API key**, create one,
and copy the text that starts with `AIza`.

### Enter the key

1. **Windows:** open the dashboard → **Settings → AI provider**. Pick the
   provider, keep or change the model, paste the key, press **Save key**, then
   **Test**.
2. **Android:** open **feX → Settings → AI provider**. Pick the provider, paste
   the key, press **Save key**, then **Test**.

You can use one device only, or both.

### Sync between phone and PC

- **From the PC:** dashboard → **Settings → Send settings to phone**. The phone
  gets provider, model and endpoint. The key stays on the PC: this button never
  includes it.
- **From the phone:** **Settings → Send to PC** sends provider, model, endpoint
  and the key over your own Wi-Fi to the paired PC.

### How keys are stored

| Device | Storage | What is written |
| --- | --- | --- |
| Windows | DPAPI, user scope (the same protection behind Credential Manager) | `%APPDATA%\feX\secrets.json`, encrypted blob only |
| Android | Android Keystore AES-GCM key | ciphertext in the app's private preferences |

Keys are removed from any log or issue report. `config.json` holds provider,
model and endpoint, never the key.

### When no key exists or the limit is reached

feX does not stop. It answers with the local command engine and adds one short
line to the chat: *Add your own AI key in Settings for smart replies.* The same
happens for a refused key or a provider rate limit. No dialog blocks the chat.

## Set up the cloned assistant voice

The PC can speak with a realistic voice built from one sample of your own
speech. This is zero-shot cloning, so no training is needed.

1. Record 10–30 seconds of calm, clean speech. See
   [`assets/voices/README.md`](assets/voices/README.md) for the rules and an
   ffmpeg command.
2. Save it as `assets/voices/custom_voice.wav`.
3. In PowerShell:

   ```powershell
   cd windows
   powershell -ExecutionPolicy Bypass -File .\scripts\Install-feX-Voice.ps1 -Start -Test
   ```

   The script creates a private Python environment, installs Coqui XTTS v2,
   checks the sample length, starts the local server on port 8020 and plays a
   test sentence. The first start downloads the model (about 2 GB). A GPU is
   faster; a modern CPU works too.
4. In the dashboard open **Settings → Voice**:
   - Engine: **Coqui XTTS v2 (voice cloning)**
   - Voice server: `http://127.0.0.1:8020`
   - Reference sample: the full path to `custom_voice.wav`
   - Press **Save voice**, then **Speak test**.
5. Press **Cache common phrases** so greetings and confirmations are instant.

Languages: XTTS v2 covers English, Turkish, Spanish, French, German, Italian,
Portuguese, Polish, Russian, Dutch, Czech, Arabic, Chinese, Japanese, Hungarian,
Korean and Hindi. Set the language in the request; `tr` gives Turkish.

No cloning engine? Keep the engine on **Windows system voice**. It always
works and needs no download.

## Voice offloading and the audio cache

The phone decides how to speak each answer:

1. **Cached clip** — a common phrase ("Done.", "Listening.") plays from disk
   with no delay.
2. **PC voice** — when the phone is connected and *Use the PC voice when
   connected* is on, the phone asks the PC to render the sentence. The WAV
   comes back over your Wi-Fi and plays at once.
3. **On-device voice** — when the PC is off, unreachable, or the engine is not
   ready, the phone speaks with its own voice. Speech never fails.

Both sides cache rendered clips by text. To remove the phone cache: **Settings
→ Clear cached voice clips**. To remove the PC cache: dashboard → **Settings →
Voice → Clear cache**.

## What you can say or type

| Say or type | What happens |
| --- | --- |
| "hey feX" | Wake word. The listening cue plays. |
| "lock the pc" | Locks the Windows session. |
| "sleep", "shut down", "restart" | Power actions on the PC. |
| "open notepad" | Starts an app on the PC. |
| "open https://example.com" | Opens a page on the PC. |
| "volume 30" | Sets the PC volume. |
| "play pause" | Media key on the PC. |
| "power status" | Uptime and state of the PC. |
| "tasks" / "processes" | Top 20 processes by memory. |
| "help" | List of commands. |

Phone-only commands (need accessibility): `tap <label>`, `scroll down`, `scroll up`, `back`, `home`, `recents`, `read screen`.

Every message, voice or text, is stored in the local history on both devices. On the PC, the dashboard has **Chat** and **History** pages with search.

## Error logs and GitHub reports

- **Windows:** logs go to `%APPDATA%\feX\logs\fex-YYYY-MM-DD.log`. The dashboard has a **Logs** page with **Report to GitHub**.
- **Android:** logs go to the app's external files folder, `logs/fex-YYYY-MM-DD.log`. **Settings → Send last error report** opens or creates a GitHub issue.

Both clients remove tokens, passwords and home paths before writing or sending a report. To let feX open issues for you, add a GitHub token in the settings. Without a token, feX opens a pre-filled issue page in the browser instead.

## Build from source

**Windows agent**

```powershell
cd windows
npm install
npm test        # 68 unit and integration checks
npm start
```

**Android app** (needs JDK 17 and the Android SDK with platform 34)

```bash
cd mobile
./gradlew assembleDebug
```

The APK lands in `mobile/app/build/outputs/apk/debug/`.

## Project layout

```
feX/
├── assets/sounds/        quiet UI cues (WAV): listening, done, error, wake
├── assets/voices/        your reference voice sample (ignored by Git) + guide
├── shared/protocol/      LAN protocol: PROTOCOL.md + feX-protocol.json
├── windows/
│   ├── src/core/         config, protocol, WoL, discovery, tasks, history, logger,
│   │                     server, ai (BYOK), tts (voice engines), securestore
│   ├── src/main/         agent entry point, Electron tray shell
│   ├── src/ui/           dashboard (dark, one page)
│   ├── scripts/          WoL setup, auto-start, diagnostics, voice setup, XTTS server
│   └── test/             node:test checks
├── mobile/
│   └── app/src/main/     Kotlin app: core (ai, securestore), voice (router, cache),
│                         service, assistant, ui, res
├── CHANGELOG.md
└── LICENSE
```

## Troubleshooting

| Problem | Try this |
| --- | --- |
| Phone cannot find the PC | Same Wi-Fi? Guest networks block device-to-device traffic. Type the IP by hand. |
| "not paired" | Copy the current pair code from the dashboard. It changes after each pairing. |
| PC does not wake | Run `Setup-feX-WoL.ps1` again. Check BIOS Wake on LAN and ErP. Use Ethernet. |
| Wake word stops | Allow the battery optimisation exemption. Keep the notification visible. |
| Voice answers are silent | Install a TTS voice in Android settings, or turn off "Speak answers aloud" and read the chat. |
| Task fails | Open the dashboard Logs page. `shell.run` stays blocked unless you allow it in Settings. |
| AI answers say "Add your own AI key" | Save a key in Settings and press Test. Check the model name for the provider. |
| AI stops after many questions | The free tier limit is reached. feX uses local commands until the limit resets. |
| Voice test says "not ready" | Check the sample is 10–30 s WAV, that the voice server runs on 8020, and press Save voice again. |
| Voice server is slow | The first sentence loads the model. Keep the server running; later sentences use the cache. |
| Phone speaks with the system voice | The PC is offline or its voice engine is not ready. Offloading falls back on purpose. |

## License

MIT. See [LICENSE](LICENSE).
