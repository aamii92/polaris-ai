"use client";
import { useEffect, useRef, useState } from "react";
import { api } from "../lib/api";
import { miniMarkdown } from "../lib/format";
import useNetStatus from "../lib/useNetStatus";
import useVoice from "../lib/useVoice";

const SOUM_SUGGESTIONS = {
  herder: ["Хаашаа нүүвэл дээр вэ?", "Цасан шуурга, хүйтрэл болох уу?", "Өнөөдрийн цаг агаар ямар байна?", "Ирэх сард бэлчээр ямар байх вэ?", "Энэ сард юу хийх вэ?", "Өвс тэжээлээ одооноос бэлдэх үү?", "Манай сум улсад эрсдэлийн хувьд хэд дэх вэ?"],
  farmer: ["Ирэх сард ган болох уу?", "Усалгаагаа яаж төлөвлөх вэ?", "Ойрын хоногт бороо, цас орох уу?", "Хөрсний чийг ямар байна?", "Энэ сард юу хийх вэ?", "Ургацын эрсдэл ямар байна?"],
};
const GENERAL_SUGGESTIONS = {
  herder: ["Энэ сард аль аймгуудад ган их байна?", "Бэлчээр сайтай бүс нутаг хаана байна?", "Говь-Алтай аймагт байдал ямар байна?"],
  farmer: ["Сэлэнгэ аймагт ган болох уу?", "Ирэх сард ган хаана их байх вэ?", "Төв аймагт байдал ямар байна?"],
};

/**
 * soum өгвөл тэр сумын өгөгдлөөр, өгөөгүй бол (period-оор) улсын ерөнхий горимоор хариулна.
 * Сум/үе/үүрэг солигдоход эцэг компонент key-ээр шинэчилнэ.
 */
export default function ChatBox({ soum, period, role, radiusKm, compactHead = false }) {
  const general = !soum;
  const SUGGESTIONS = general ? GENERAL_SUGGESTIONS : SOUM_SUGGESTIONS;
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const endRef = useRef(null);
  const inputRef = useRef(null);
  const online = useNetStatus();
  const voice = useVoice(online, (transcript) => {
    const next = [input.trim(), transcript].filter(Boolean).join(" ");
    if (next.length > 500) throw new Error("Асуулт 500 тэмдэгтээс хэтэрлээ. Бичвэрээ богиносгоод дахин оролдоорой.");
    setInput(next);
    // Input becomes editable after transcription.
    requestAnimationFrame(() => inputRef.current?.focus());
  });
  const recording = voice.mode === "recording";
  const processing = voice.mode === "permission" || voice.mode === "transcribing";
  const voiceBusy = recording || processing;
  const awaitingMic = voice.mode === "permission";
  const micLabel = recording ? "Дуу бичиж дуусгах" : processing ? "Дуу бичихийг цуцлах" : "Дуугаар асуух";

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [messages, loading]);

  async function send(text) {
    const q = (text ?? input).trim();
    if (!q || loading || voiceBusy) return;
    voice.stop();
    const history = messages.map((m) => ({ role: m.role, text: m.text }));
    setMessages((m) => [...m, { role: "user", text: q }]);
    setInput("");
    setLoading(true);
    try {
      const p = general ? period : soum;
      if (!p) throw new Error("Өгөгдөл ачаалагдаагүй байна");
      const res = await api.chat({
        soum_id: general ? null : soum.soum_id, year: p.year, doy: p.doy, role, radius_km: radiusKm, question: q, history,
      });
      setMessages((m) => [...m, { role: "assistant", text: res.text, check: res.check, source: res.source }]);
    } catch (e) {
      setMessages((m) => [...m, { role: "assistant", text: "Уучлаарай, хариу авахад алдаа гарлаа: " + e.message, error: true }]);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="chat">
      {!compactHead && (
        <div className="chat-head">
          <b>💬 Полярисаас асуух</b>
          <span className="muted small">
            {general ? "Аймаг, сумын нэрээр асууж болно" : `${soum.soum_name} сумын өгөгдөлд тулгуурлан хариулна`}
          </span>
        </div>
      )}

      <div className="chat-log">
        {messages.length === 0 && (
          <div className="chips">
            {SUGGESTIONS[role].map((s) => (
              <button key={s} className="chip" onClick={() => send(s)} disabled={voiceBusy || loading}>{s}</button>
            ))}
          </div>
        )}
        {messages.map((m, i) =>
          m.role === "user" ? (
            <div key={i} className="msg user">{m.text}</div>
          ) : (
            <div key={i} className={"msg bot" + (m.error ? " err" : "")}>
              <div dangerouslySetInnerHTML={{ __html: miniMarkdown(m.text) }} />
              {!m.error && m.text && (
                <button type="button" className={"chat-speak" + (voice.index === i ? " active" : "")}
                  disabled={!online || !voice.canPlay || voiceBusy}
                  title={!online ? "Интернэт хэрэгтэй" : undefined}
                  onClick={() => voice.speak(m.text, i)}>
                  <span aria-hidden="true">{voice.index === i ? "■" : "🔊"}</span>
                  {voice.index === i ? (voice.mode === "generating" ? "Цуцлах" : "Зогсоох") : "Хариултыг сонсох"}
                </button>
              )}
              {m.check && (
                <div className="msg-meta">
                  {m.check.ok ? <span className="ok">✓ Тоонууд өгөгдөлтэй таарсан</span> : <span />}
                  <span>Polaris AI</span>
                </div>
              )}
            </div>
          )
        )}
        {loading && <div className="msg bot typing"><span /><span /><span /></div>}
        <div ref={endRef} />
      </div>

      {messages.length > 0 && !loading && (
        <div className="chips compact">
          {SUGGESTIONS[role].filter((s) => !messages.some((m) => m.text === s)).slice(0, 3).map((s) => (
            <button key={s} className="chip" onClick={() => send(s)} disabled={voiceBusy || loading}>{s}</button>
          ))}
        </div>
      )}

      {voice.message && <div className={"chat-voice-status" + (voice.error ? " err" : "")} role={voice.error ? "alert" : "status"}>{voice.message}</div>}
      <form className="chat-input" onSubmit={(e) => { e.preventDefault(); send(); }}>
        <input
          ref={inputRef}
          aria-label="Асуулт"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={general ? "Жишээ: Архангайн Тариат суманд ган болох уу?"
            : role === "herder" ? "Жишээ: Отор хаашаа гарах вэ?" : "Жишээ: Хэзээ усалбал дээр вэ?"}
          maxLength={500}
          disabled={loading || voiceBusy}
        />
        <button type="button" className={"chat-mic" + (recording ? " recording" : "")}
          aria-label={micLabel} aria-pressed={recording}
          title={!online ? "Дуугаар асуухад интернэт хэрэгтэй" : !voice.canRecord ? "Энэ төхөөрөмж микрофон дэмжихгүй байна" : micLabel}
          disabled={!online || !voice.canRecord || loading || ["playing", "generating"].includes(voice.mode)}
          onClick={() => processing ? voice.stop() : voice.record()}>
          <span aria-hidden="true">{recording ? "■" : awaitingMic || voice.mode === "transcribing" ? "×" : "🎙"}</span>
        </button>
        <button type="submit" className="primary" disabled={loading || voiceBusy || !input.trim()}>Илгээх</button>
      </form>
      {voiceBusy && <p className="chat-voice-privacy">Дууг бичвэр болгохын тулд Gemini-д дамжуулна.</p>}
    </div>
  );
}
