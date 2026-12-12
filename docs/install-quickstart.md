## Install

1. **Windows:** install Node.js 22+, then in `windows/` run `npm install` and `npm start`. The agent prints its address, MAC and 6-digit pair code.
2. **Wake-on-LAN:** run `windows/scripts/Setup-feX-WoL.ps1 -FixAdapter -OpenFirewall` as Administrator once, then check the printed BIOS steps.
3. **Android:** build with `cd mobile && ./gradlew assembleDebug`, then install `app-debug.apk`.
4. **Pair:** in the app open Settings, press **Find my PC**, type the 6-digit code, press **Pair**.
5. **Assistant:** set feX as the default assistant, turn on the accessibility service, allow the battery exemption.
6. **AI (optional):** add a free Gemini or Groq key in Settings.
7. **Voice (optional):** put a 10-30 s sample at `assets/voices/custom_voice.wav`, run `scripts/Install-feX-Voice.ps1 -Start`, then choose Coqui XTTS v2 in the dashboard voice settings.

Full guides are in [README.md](https://github.com/MDCforLEGAL/feX/blob/main/README.md).
