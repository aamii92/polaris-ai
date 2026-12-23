"use client";

import { useEffect, useRef } from "react";
import NotifySettings from "./NotifySettings";

export default function NotificationDialog({ open, onClose, ...settings }) {
  const dialog = useRef(null);

  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  }, [open]);

  return (
    <dialog className="notify-dialog" ref={dialog} aria-labelledby="notification-title"
      onClose={onClose} onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="dialog-inner">
        <div className="dialog-head">
          <div>
            <h2 id="notification-title">Мэдэгдлийн тохиргоо</h2>
            <p>Сонгосон нутгийнхаа сэрэмжлүүлгийг утсандаа аваарай.</p>
          </div>
          <button type="button" className="dialog-close" aria-label="Мэдэгдлийн тохиргоог хаах" onClick={onClose}>×</button>
        </div>
        {open && <NotifySettings {...settings} />}
      </div>
    </dialog>
  );
}
