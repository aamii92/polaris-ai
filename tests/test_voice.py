"""Voice endpoint tests with a mocked Gemini HTTP response, no key/network."""
import base64
import io
import json
import os
import sys
import unittest
import urllib.error
import wave
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))
from fastapi import FastAPI
from fastapi.testclient import TestClient
import voice


def wav(rate=16000, seconds=1):
    out = io.BytesIO()
    with wave.open(out, "wb") as f:
        f.setnchannels(1)
        f.setsampwidth(2)
        f.setframerate(rate)
        f.writeframes(b"\x00\x01" * int(rate * seconds))
    return out.getvalue()


class VoiceTest(unittest.TestCase):
    def setUp(self):
        app = FastAPI()
        app.include_router(voice.router)
        self.client = TestClient(app)
        self.env = patch.dict(os.environ, {"GEMINI_API_KEY": "fake-key", "GEMINI_VOICE_ENABLED": "1",
                                            "GEMINI_MODEL": "gemini-flash-latest", "GEMINI_VOICE_STT_MODEL": "",
                                            "GEMINI_VOICE_TTS_MODEL": "gemini-3.8-flash-lite-tts"})
        self.env.start()
        self.addCleanup(self.env.stop)

    def test_transcript(self):
        result = {"candidates": [{"content": {"parts": [{"text": '{"text":"Тариат суманд ган болох уу?"}'}]}}]}
        with patch("voice.urllib.request.urlopen", return_value=io.BytesIO(json.dumps(result).encode())) as call:
            response = self.client.post("/api/voice/transcribe", content=wav(), headers={"Content-Type":"audio/wav"})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["text"], "Тариат суманд ган болох уу?")
        self.assertEqual(response.headers["cache-control"], "no-store")
        req = call.call_args.args[0]
        self.assertIn("gemini-flash-latest:generateContent", req.full_url)
        body = json.loads(req.data)
        self.assertEqual(base64.b64decode(body["contents"][0]["parts"][1]["inlineData"]["data"]), wav())
        self.assertNotIn("fake-key", req.full_url)

    def test_invalid_audio(self):
        with patch("voice.urllib.request.urlopen") as call:
            for data, status in [(b"junk", 422), (wav(rate=8000), 422), (wav(seconds=0.02), 422),
                                 (b"x" * (voice.MAX_WAV+1), 413), (wav(seconds=22.1), 413)]:
                with self.subTest(status=status, size=len(data)):
                    self.assertEqual(self.client.post("/api/voice/transcribe", content=data, headers={"Content-Type":"audio/wav"}).status_code, status)
            self.assertEqual(self.client.post("/api/voice/transcribe", content=wav(), headers={"Content-Type":"text/plain"}).status_code,415)
        call.assert_not_called()

    def test_empty_and_overlong_transcripts(self):
        for text in ["", "a"*501]:
            result = {"candidates":[{"content":{"parts":[{"text":json.dumps({"text":text})}]}}]}
            with patch("voice._call", return_value=result):
                self.assertEqual(self.client.post("/api/voice/transcribe", content=wav(),headers={"Content-Type":"audio/wav"}).status_code,422)

    def test_speech(self):
        audio = wav(rate=24000)
        result = {"steps": [{"type":"model_output","content":[{"type":"audio","data":base64.b64encode(audio).decode()}]}]}
        with patch("voice.urllib.request.urlopen", return_value=io.BytesIO(json.dumps(result).encode())) as call:
            r = self.client.post("/api/voice/speak", json={"text":"-24°C, 12%."})
        self.assertEqual(r.status_code,200)
        self.assertEqual(r.content,audio)
        self.assertEqual(r.headers["content-type"],"audio/wav")
        self.assertEqual(r.headers["cache-control"],"no-store")
        req = call.call_args.args[0]
        body = json.loads(req.data)
        self.assertTrue(req.full_url.endswith("/interactions"))
        self.assertFalse(body["store"])
        self.assertEqual(body["model"],"gemini-3.8-flash-lite-tts")
        self.assertEqual(body["input"][0]["content"][0]["text"],"-24°C, 12%.")

    def test_speech_invalid_and_upstream_failure(self):
        with patch("voice.urllib.request.urlopen") as call:
            for text in ["", "a"*601, 123]:
                self.assertEqual(self.client.post("/api/voice/speak",json={"text":text}).status_code,422)
        call.assert_not_called()
        with patch("voice._call",return_value={"steps":[]}):
            self.assertEqual(self.client.post("/api/voice/speak",json={"text":"Сайн байна уу"}).status_code,502)
        with patch("voice.urllib.request.urlopen",side_effect=urllib.error.HTTPError("https://example.com",429,"quota",{},None)):
            self.assertEqual(self.client.post("/api/voice/speak",json={"text":"Сайн байна уу"}).status_code,429)

    def test_missing_key_and_kill_switch(self):
        for values in [{"GEMINI_API_KEY":""},{"GEMINI_VOICE_ENABLED":"0"}]:
            with patch.dict(os.environ,values), patch("voice.urllib.request.urlopen") as call:
                r=self.client.post("/api/voice/speak",json={"text":"Сайн байна уу"})
                self.assertEqual(r.status_code,503)
                call.assert_not_called()
                self.assertNotIn("fake-key",r.text)


if __name__ == "__main__":
    unittest.main()
