import { test } from "node:test";
import assert from "node:assert/strict";
import { SAMPLE_RATE, SPEECH_CHARS, RECORD_SECONDS, speechChunks, toWav } from "../lib/voiceAudio.mjs";

function fakeBuffer(rate, seconds, sample=0.5) {
  const channel = new Float32Array(rate * seconds).fill(sample);
  return { sampleRate: rate, length: channel.length, numberOfChannels: 2, getChannelData: () => channel };
}
test("WAV conversion makes a 16kHz PCM mono header and samples", () => {
  const wav = toWav(fakeBuffer(48000, 1));
  const view = new DataView(wav);
  assert.equal(wav.byteLength, 44 + 32000);
  assert.equal(String.fromCharCode(...new Uint8Array(wav).slice(0,4)),"RIFF");
  assert.equal(view.getUint16(22,true),1);
  assert.equal(view.getUint32(24,true),SAMPLE_RATE);
  assert.equal(view.getUint16(34,true),16);
  assert.equal(view.getUint32(40,true),32000);
  assert.equal(view.getInt16(44,true),16384);
});
test("WAV max duration, negative samples, and too-short input", () => {
  const wav = toWav(fakeBuffer(16000, 21, -1));
  assert.equal(wav.byteLength,44 + SAMPLE_RATE * RECORD_SECONDS * 2);
  assert.equal(new DataView(wav).getInt16(44,true),-32768);
  assert.throws(() => toWav(fakeBuffer(16000,0.05)));
});
test("Read-aloud preserves numeric values and chunks long replies", () => {
  assert.deepEqual(speechChunks("**Өнөөдөр**\n- -24°C, 12.5% чийг.\n- 2026-08-13"),["Өнөөдөр\n-24°C, 12.5% чийг.\n2026-08-13"]);
  const text = "Тариат суманд 25% эрсдэлтэй. ".repeat(80).trim();
  const chunks = speechChunks(text);
  assert.ok(chunks.length > 1 && chunks.every(c => c.length <= SPEECH_CHARS));
  assert.equal(chunks.join(" "),text);
  assert.deepEqual(speechChunks("  "),[]);
});
