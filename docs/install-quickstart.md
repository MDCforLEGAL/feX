## Download

| File | What it is |
| --- | --- |
| `feX-Agent-Setup-<version>.exe` | Windows installer. Run it, then start **feX Agent** from the Start menu. |
| `feX-Agent-Portable-<version>.exe` | Windows single file. No install. Double-click to run. |
| `feX-Assistant-<version>.apk` | Android app. Copy it to the phone and tap it to install. |

The files are not signed with a paid certificate, so Windows SmartScreen and
Android may show a warning. Choose **More info → Run anyway** on Windows, and
allow the install from your browser on Android.

Note: the first build of this version was shipped without files. If the release
shows no downloads, the artifact jobs are still running — they take about four
minutes after the notes appear.

## Install

1. **Windows:** run `feX-Agent-Setup-<version>.exe`, or `feX-Agent-Portable-<version>.exe`. The agent prints its address, MAC and 6-digit pair code in the dashboard at `http://localhost:47800`.
2. **Wake-on-LAN:** run `windows/scripts/Setup-feX-WoL.ps1 -FixAdapter -OpenFirewall` as Administrator once, then check the printed BIOS steps.
3. **Android:** install `feX-Assistant-<version>.apk`.
4. **Pair:** in the app open Settings, press **Find my PC**, type the 6-digit code, press **Pair**.
5. **Assistant:** set feX as the default assistant, turn on the accessibility service, allow the battery exemption.
6. **AI (optional):** add a free Gemini or Groq key in Settings.
7. **Voice (optional):** put a 10-30 s sample at `assets/voices/custom_voice.wav`, run `scripts/Install-feX-Voice.ps1 -Start`, then choose Coqui XTTS v2 in the dashboard voice settings.

Full guides are in [README.md](https://github.com/MDCforLEGAL/feX/blob/main/README.md).
