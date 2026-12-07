"use client";
import { useEffect, useRef, useState } from "react";
import { api } from "../lib/api";
import { miniMarkdown } from "../lib/format";

const SUGGESTIONS = {
  herder: ["Манайх хаашаа нүүвэл дээр вэ?", "Ирэх сард бэлчээр ямар байх вэ?", "Өвс тэжээлээ одооноос бэлдэх үү?"],
  farmer: ["Ирэх сард ган болох уу?", "Усалгаагаа яаж төлөвлөх вэ?", "Хөрсний чийг ямар байна?"],
};

/** Сонгосон сумын өгөгдөлд тулгуурласан чат. Сум/үе/үүрэг солигдоход эцэг компонент key-ээр шинэчилнэ. */
export default function ChatBox({ soum, role, radiusKm }) {
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const endRef = useRef(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [messages, loading]);

  async function send(text) {
    const q = (text ?? input).trim();
    if (!q || loading) return;
    const history = messages.map((m) => ({ role: m.role, text: m.text }));
    setMessages((m) => [...m, { role: "user", text: q }]);
    setInput("");
    setLoading(true);
    try {
      const res = await api.chat({
        soum_id: soum.soum_id, year: soum.year, doy: soum.doy, role, radius_km: radiusKm, question: q, history,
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
      <div className="chat-head">
        <b>💬 Полярисаас асуух</b>
        <span className="muted small">{soum.soum_name} сумын өгөгдөлд тулгуурлан хариулна</span>
      </div>

      <div className="chat-log">
        {messages.length === 0 && (
          <div className="chips">
            {SUGGESTIONS[role].map((s) => (
              <button key={s} className="chip" onClick={() => send(s)}>{s}</button>
            ))}
          </div>
        )}
        {messages.map((m, i) =>
          m.role === "user" ? (
            <div key={i} className="msg user">{m.text}</div>
          ) : (
            <div key={i} className={"msg bot" + (m.error ? " err" : "")}>
              <div dangerouslySetInnerHTML={{ __html: miniMarkdown(m.text) }} />
              {m.check && (
                <div className="msg-meta">
                  <span className={m.check.ok ? "ok" : "bad"}>
                    {m.check.ok ? "✓ Тоонууд загварын өгөгдөлтэй таарсан" : "⚠ Тоо шалгагдаагүй"}
                  </span>
                  <span>{m.source?.startsWith("gemini") ? "Gemini AI" : "Загварт суурилсан"}</span>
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
          {SUGGESTIONS[role].filter((s) => !messages.some((m) => m.text === s)).slice(0, 2).map((s) => (
            <button key={s} className="chip" onClick={() => send(s)}>{s}</button>
          ))}
        </div>
      )}

      <form className="chat-input" onSubmit={(e) => { e.preventDefault(); send(); }}>
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={role === "herder" ? "Жишээ: Отор хаашаа гарах вэ?" : "Жишээ: Хэзээ усалбал дээр вэ?"}
          maxLength={500}
          disabled={loading}
        />
        <button type="submit" className="primary" disabled={loading || !input.trim()}>Илгээх</button>
      </form>
    </div>
  );
}
