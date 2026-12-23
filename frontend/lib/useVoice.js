"use client";
import { useEffect, useRef, useState } from "react";
import { api } from "./api";
import { RECORD_SECONDS, speechChunks, toWav } from "./voiceAudio.mjs";

const audioContext = () => window.AudioContext || window.webkitAudioContext;
const initial = { mode: "idle", index: -1, message: "", error: false };

function release(op) {
  if (!op) return;
  clearTimeout(op.timer);
  op.controller.abort();
  if (op.recorder?.state === "recording") {
    op.recorder.onstop = null;
    try { op.recorder.stop(); } catch {}
  }
  op.stream?.getTracks().forEach((t) => t.stop());
  try { op.source?.stop(); } catch {}
  // Resolve a cancelled playback even when browsers defer onended on a closed context.
  op.finishPlayback?.();
  if (op.context && op.context.state !== "closed") op.context.close().catch(() => {});
}

export default function useVoice(online, onTranscript) {
  const [state, setState] = useState(initial);
  const [canRecord, setCanRecord] = useState(false);
  const [canPlay, setCanPlay] = useState(false);
  const current = useRef(null);

  useEffect(() => {
    setCanRecord(!!(window.isSecureContext && navigator.mediaDevices?.getUserMedia && window.MediaRecorder && audioContext()));
    setCanPlay(!!audioContext());
    return () => { const op = current.current; current.current = null; release(op); };
  }, []);

  function stop(message = "", error = false) {
    const op = current.current;
    current.current = null;
    release(op);
    setState({ ...initial, message, error });
  }

  useEffect(() => {
    if (!online && current.current) stop("Дуут үйлчилгээ ашиглахад интернэт хэрэгтэй.", true);
  }, [online]);

  function begin(mode, index, message) {
    const old = current.current;
    current.current = null;
    release(old);
    const op = { controller: new AbortController() };
    current.current = op;
    setState({ mode, index, message, error: false });
    return op;
  }

  function active(op) { return current.current === op; }
  function fail(op, error) {
    if (!active(op)) return;
    let message = error?.message || "Дуут үйлчилгээ ажилласангүй. Дахин оролдоорой.";
    if (error?.name === "NotAllowedError" || error?.name === "SecurityError")
      message = "Микрофоны зөвшөөрөл өгөөд дахин оролдоорой.";
    if (error?.name === "NotFoundError" || error?.name === "NotReadableError")
      message = "Микрофон олдсонгүй эсвэл өөр апп ашиглаж байна.";
    if (/Not Found|Алдаа 404/.test(message))
      message = "Дуут үйлчилгээ энэ серверт хараахан идэвхжээгүй байна.";
    stop(message, true);
  }

  async function record() {
    if (state.mode === "recording") {
      const op = current.current;
      if (op?.recorder?.state === "recording") op.recorder.stop();
      return;
    }
    if (state.mode === "permission") { stop(); return; }
    if (!online || !canRecord || state.mode !== "idle") return;
    const op = begin("permission", -1, "Микрофоны зөвшөөрөл хүлээж байна…");
    try {
      // Create/resume during the user gesture for mobile Safari as well.
      op.context = new (audioContext())();
      await op.context.resume();
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!active(op)) { stream.getTracks().forEach((t) => t.stop()); return; }
      op.stream = stream;
      const recorder = new MediaRecorder(stream);
      op.recorder = recorder;
      const chunks = [];
      recorder.ondataavailable = (e) => { if (e.data.size && active(op)) chunks.push(e.data); };
      recorder.onerror = () => fail(op, new Error("Дуу бичихэд алдаа гарлаа."));
      recorder.onstop = async () => {
        clearTimeout(op.timer);
        stream.getTracks().forEach((t) => t.stop());
        if (!active(op)) return;
        setState({ mode: "transcribing", index: -1, message: "Дууг бичвэр болгож байна…", error: false });
        try {
          const blob = new Blob(chunks, { type: recorder.mimeType });
          const decoded = await op.context.decodeAudioData(await blob.arrayBuffer());
          if (!active(op)) return;
          const wav = toWav(decoded);
          const result = await api.transcribe(wav, op.controller.signal);
          if (!active(op)) return;
          if (typeof result.text !== "string" || !result.text.trim()) throw new Error("Яриа танигдсангүй.");
          onTranscript(result.text.trim());
          stop("Танигдсан бичвэрээ шалгаад илгээнэ үү.");
        } catch (e) { fail(op, e); }
      };
      recorder.start();
      setState({ mode: "recording", index: -1, message: "Бичиж байна · дуусгахад микрофон дээр дарна (20 сек хүртэл).", error: false });
      op.timer = setTimeout(() => { if (active(op) && recorder.state === "recording") recorder.stop(); }, RECORD_SECONDS * 1000);
    } catch (e) { fail(op, e); }
  }

  async function speak(text, index) {
    if (["generating", "playing"].includes(state.mode) && state.index === index) { stop(); return; }
    if (!online || !canPlay || ["permission", "recording", "transcribing"].includes(state.mode)) return;
    const op = begin("generating", index, "Хариултыг дуу болгож байна…");
    try {
      op.context = new (audioContext())();
      await op.context.resume();
      for (const chunk of speechChunks(text)) {
        if (!active(op)) return;
        setState({ mode: "generating", index, message: "Хариултыг дуу болгож байна…", error: false });
        const wav = await api.speak(chunk, op.controller.signal);
        if (!active(op)) return;
        const buffer = await op.context.decodeAudioData(wav);
        if (!active(op)) return;
        setState({ mode: "playing", index, message: "", error: false });
        await new Promise((resolve, reject) => {
          const source = op.context.createBufferSource();
          op.source = source;
          op.finishPlayback = resolve;
          source.buffer = buffer;
          source.connect(op.context.destination);
          source.onended = resolve;
          try { source.start(); } catch (e) { reject(e); }
        });
      }
      if (active(op)) stop();
    } catch (e) { fail(op, e); }
  }

  return { ...state, canRecord, canPlay, record, speak, stop };
}
