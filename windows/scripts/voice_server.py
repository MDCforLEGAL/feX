"""
Local voice-cloning server for the feX Windows agent.

Loads a reference voice sample and speaks any text in that voice with
Coqui XTTS v2. Speaks English, Turkish and the other XTTS languages.

Start it with:  python voice_server.py --voice "C:\\path\\to\\custom_voice.wav"
The agent calls POST /tts_to_audio/ and gets a WAV file back.
"""

import argparse
import io
import os
import sys
import wave

MODEL_NAME = "tts_models/multilingual/multi-dataset/xtts_v2"
SUPPORTED_LANGUAGES = {
    "en", "es", "fr", "de", "it", "pt", "pl", "tr", "ru",
    "nl", "cs", "ar", "zh-cn", "ja", "hu", "ko", "hi",
}


def to_wav_bytes(samples, sample_rate):
    """Convert float samples (-1..1) to a 16-bit PCM WAV file."""
    buffer = io.BytesIO()
    with wave.open(buffer, "wb") as handle:
        handle.setnchannels(1)
        handle.setsampwidth(2)
        handle.setframerate(sample_rate)
        frames = bytearray()
        for value in samples:
            clipped = max(-1.0, min(1.0, float(value)))
            frames += int(clipped * 32767).to_bytes(2, "little", signed=True)
        handle.writeframes(bytes(frames))
    return buffer.getvalue()


def main():
    parser = argparse.ArgumentParser(description="feX voice server (XTTS v2)")
    parser.add_argument("--voice", default=os.path.join("assets", "voices", "custom_voice.wav"))
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8020)
    parser.add_argument("--language", default="en")
    args = parser.parse_args()

    if not os.path.isfile(args.voice):
        print(f"Reference voice not found: {args.voice}")
        print("Put a 10-30 second clean WAV file there, or pass --voice <path>.")
        sys.exit(1)

    try:
        import torch
        from fastapi import FastAPI, Request
        from fastapi.responses import JSONResponse, Response
        import uvicorn
        from TTS.api import TTS
    except ImportError as error:
        print(f"Missing package: {error}")
        print("Run scripts/Install-feX-Voice.ps1 first, then start the server again.")
        sys.exit(1)

    device = "cuda" if torch.cuda.is_available() else "cpu"
    print(f"Loading {MODEL_NAME} on {device}. The first start downloads the model.")
    model = TTS(MODEL_NAME).to(device)
    sample_rate = getattr(model.synthesizer, "output_sample_rate", 24000)

    app = FastAPI(title="feX voice server")

    @app.get("/health")
    def health():
        return {"ok": True, "model": MODEL_NAME, "voice": args.voice, "device": device}

    @app.post("/tts_to_audio/")
    async def tts(request: Request):
        body = await request.json()
        text = (body.get("text") or "").strip()
        if not text:
            return JSONResponse({"error": "text is required"}, status_code=400)

        language = str(body.get("language") or args.language).lower()
        if language not in SUPPORTED_LANGUAGES:
            language = "en"
        speed = float(body.get("speed") or 1.0)
        speaker = body.get("speaker_wav") or args.voice
        if not os.path.isfile(speaker):
            speaker = args.voice

        try:
            samples = model.tts(text=text, speaker_wav=speaker, language=language, speed=speed)
            audio = to_wav_bytes(samples, sample_rate)
            return Response(content=audio, media_type="audio/wav")
        except Exception as error:  # noqa: BLE001 - the agent needs a plain error
            return JSONResponse({"error": str(error)}, status_code=500)

    print(f"feX voice server ready on http://{args.host}:{args.port}")
    print(f"Reference voice: {args.voice}")
    uvicorn.run(app, host=args.host, port=args.port, log_level="info")


if __name__ == "__main__":
    main()
