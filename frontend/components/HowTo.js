"use client";
import { useEffect, useState } from "react";

const KEY = "polaris_howto_v1";

/** Анх орж ирсэн хэрэглэгчид 3 алхамт заавар. Хаавал дахин гарахгүй (энэ хөтөч дээр). */
export default function HowTo({ role }) {
  const [show, setShow] = useState(false);

  useEffect(() => {
    try {
      setShow(localStorage.getItem(KEY) !== "closed");
    } catch {
      setShow(true);
    }
  }, []);

  function close() {
    setShow(false);
    try { localStorage.setItem(KEY, "closed"); } catch {}
  }

  if (!show) return null;
  return (
    <section className="howto" aria-label="Хэрхэн ашиглах вэ">
      <div className="howto-steps">
        <div className="howto-step">
          <span className="howto-num">1</span>
          <div>
            <div className="howto-title">Нутгаа олох</div>
            Дээрх хайлтад сум, аймгийн нэрээ бичих, эсвэл газрын зураг дээр дарна. «📍» товч хамгийн ойр сумыг олно. «☆ Миний нутаг болгох» дарвал дараа нээхэд шууд гарна.
          </div>
        </div>
        <div className="howto-step">
          <span className="howto-num">2</span>
          <div>
            <div className="howto-title">Өнгийг унших</div>
            {role === "farmer" ? "🟢 хэвийн · 🟡 дунд ган · 🔴 хүнд ган. Сумаа сонгоод ургамлын төлөв, хөрсний чийг, хур тунадас, 1 сарын таамгийг харна." : "🟢 бэлчээр хэвийн · 🟡 дунд ган · 🔴 хүнд ган. «1 сарын дараах таамаг» нь ирэх сарын байдлыг, сум дээр дарахад цаг агаар, сэрэмжлүүлэг гарна."}
          </div>
        </div>
        <div className="howto-step">
          <span className="howto-num">3</span>
          <div>
            <div className="howto-title">Туслахаас асуух</div>
            «💬 AI Туслах»-аас {role === "herder" ? "«Хаашаа нүүвэл дээр вэ?», «Цасан шуурга болох уу?»" : "«Усалгаагаа яаж төлөвлөх вэ?», «Ирэх сард ган болох уу?»"} гэх мэтээр энгийн үгээр асууна.
          </div>
        </div>
      </div>
      <button type="button" className="howto-x" onClick={close}>Ойлголоо ✓</button>
    </section>
  );
}
