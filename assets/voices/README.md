# feX reference voice

Put **one** clean voice sample here as `custom_voice.wav`. The Windows agent
uses it to clone a calm, natural assistant voice.

## What the file must be

| Item | Value |
| --- | --- |
| Format | WAV, PCM, 16-bit |
| Channels | 1 (mono) |
| Length | 10 to 30 seconds |
| Content | one speaker, quiet room, no music, no noise |
| Language | English or Turkish, or any XTTS language |

Short samples sound flat. Long samples slow down every answer, and the engine
cuts them anyway. Aim for 15–20 seconds of calm speech, for example:

> "Good morning. I am ready when you are. I will keep answers short and clear.
> If you need a task done on the computer, just say what you need."

## How to make the file

1. Record with any voice recorder, or use a phone recording app.
2. Remove silence at the start and end.
3. Convert to mono 16-bit WAV:

   ```powershell
   ffmpeg -i my_recording.m4a -ac 1 -ar 24000 -sample_fmt s16 custom_voice.wav
   ```

   `ffmpeg` is optional. Any audio editor (Audacity, Ocenaudio) works.

4. Save it here as `custom_voice.wav`.
5. In the feX dashboard: **Settings → Voice → Save voice**, then **Speak test**.
   The status line shows the length when the sample is accepted.

## Privacy and repository rules

- Voice samples are personal. `assets/voices/*.wav` is ignored by Git, so your
  sample is never committed.
- Cloning someone else's voice needs that person's permission. Use your own
  voice, or a voice you are allowed to use.
