// Short, portable mono PCM WAV for Gemini, independent of browser recorder codec.
export const RECORD_SECONDS = 20;
export const SAMPLE_RATE = 16000;
export const SPEECH_CHARS = 600;

export function toWav(buffer) {
  const rate = buffer.sampleRate;
  const frames = Math.min(Math.floor(buffer.length * SAMPLE_RATE / rate), RECORD_SECONDS * SAMPLE_RATE);
  if (frames < SAMPLE_RATE / 10) throw new Error("Дуу хэт богино байна. Дахин бичээрэй.");
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i));
  const data = new ArrayBuffer(44 + frames * 2);
  const d = new DataView(data);
  const tag = (offset, str) => [...str].forEach((c, i) => d.setUint8(offset + i, c.charCodeAt(0)));
  tag(0, "RIFF"); d.setUint32(4, data.byteLength - 8, true); tag(8, "WAVE");
  tag(12, "fmt "); d.setUint32(16, 16, true); d.setUint16(20, 1, true);
  d.setUint16(22, 1, true); d.setUint32(24, SAMPLE_RATE, true);
  d.setUint32(28, SAMPLE_RATE * 2, true); d.setUint16(32, 2, true);
  d.setUint16(34, 16, true); tag(36, "data"); d.setUint32(40, frames * 2, true);
  for (let i = 0; i < frames; i++) {
    const start = Math.floor(i * rate / SAMPLE_RATE);
    const end = Math.min(buffer.length, Math.max(start + 1, Math.floor((i + 1) * rate / SAMPLE_RATE)));
    let sum = 0;
    for (const channel of channels) for (let j = start; j < end; j++) sum += channel[j];
    const sample = Math.max(-1, Math.min(1, sum / ((end - start) * channels.length)));
    d.setInt16(44 + i * 2, Math.round(sample * (sample < 0 ? 32768 : 32767)), true);
  }
  return data;
}

export function speechChunks(text) {
  // Strip only presentation markers. Preserve numbers, units, minus signs and content.
  const clean = text.replace(/\*\*/g, "").replace(/^\s*[-•]\s+/gm, "").trim();
  const chunks = [];
  let rest = clean;
  while (rest.length > SPEECH_CHARS) {
    let split = rest.lastIndexOf("\n", SPEECH_CHARS);
    if (split < SPEECH_CHARS / 2) split = Math.max(rest.lastIndexOf(". ", SPEECH_CHARS - 1) + 1, rest.lastIndexOf("? ", SPEECH_CHARS - 1) + 1, rest.lastIndexOf("! ", SPEECH_CHARS - 1) + 1);
    if (split < SPEECH_CHARS / 2) split = rest.lastIndexOf(" ", SPEECH_CHARS);
    if (split <= 0) split = SPEECH_CHARS;
    chunks.push(rest.slice(0, split).trim());
    rest = rest.slice(split).trimStart();
  }
  if (rest) chunks.push(rest);
  return chunks.filter(Boolean);
}
