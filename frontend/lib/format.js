export const CLASSES = {
  0: { name: "Хэвийн", color: "#2f9e5b", soft: "#e3f4ea" },
  1: { name: "Дунд ган", color: "#e9a722", soft: "#fdf1d8" },
  2: { name: "Хүнд ган", color: "#d1433f", soft: "#fbe3e2" },
};
export const NO_DATA = { name: "Мэдээлэл хангалтгүй", color: "#c4c7cc", soft: "#f0f1f3" };

export function classInfo(c) {
  return CLASSES[c] ?? NO_DATA;
}

export function fmtDate(iso) {
  if (!iso) return "—";
  const [, m, d] = iso.split("-").map(Number);
  return `${m}-р сарын ${d}`;
}

export function fmtPeriod(p) {
  return p ? `${p.year} он · ${fmtDate(p.date)}` : "";
}

export function pct(v) {
  return v === null || v === undefined ? "—" : `${Math.round(v)}%`;
}

const CYR = {
  а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ё: "yo", ж: "j", з: "z", и: "i",
  й: "i", к: "k", л: "l", м: "m", н: "n", о: "u", ө: "u", п: "p", р: "r", с: "s",
  т: "t", у: "u", ү: "u", ф: "f", х: "h", ц: "ts", ч: "ch", ш: "sh", щ: "sh", ъ: "",
  ы: "i", ь: "i", э: "e", ю: "yu", я: "ya",
};

/** Кирилл болон латин хайлтыг ижил хэлбэрт оруулж харьцуулах */
export function normalizeSearch(text) {
  let t = (text || "").toLowerCase();
  t = [...t].map((ch) => CYR[ch] ?? ch).join("");
  t = t.replace(/kh/g, "h").replace(/zh/g, "j").replace(/w/g, "v").replace(/q/g, "k");
  t = t.replace(/[öüo]/g, "u").replace(/gubi/g, "guvi");
  return t.replace(/[^a-z0-9]/g, "").replace(/(.)\1+/g, "$1");
}

function escapeHtml(s) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

/** Gemini-ийн энгийн markdown (**тод**, жагсаалт, догол мөр) → аюулгүй HTML */
export function miniMarkdown(text) {
  const blocks = escapeHtml(text || "").trim().split(/\n{2,}/);
  return blocks
    .map((block) => {
      const lines = block.split("\n").map((l) => l.trim()).filter(Boolean);
      const bold = (s) => s.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
      if (lines.length && lines.every((l) => /^([-*•]|\d+[.)])\s+/.test(l))) {
        return "<ul>" + lines.map((l) => `<li>${bold(l.replace(/^([-*•]|\d+[.)])\s+/, ""))}</li>`).join("") + "</ul>";
      }
      const listStart = lines.findIndex((l) => /^([-*•]|\d+[.)])\s+/.test(l));
      if (listStart > 0) {
        const head = lines.slice(0, listStart).join(" ");
        const items = lines.slice(listStart).map((l) => `<li>${bold(l.replace(/^([-*•]|\d+[.)])\s+/, ""))}</li>`);
        return `<p>${bold(head)}</p><ul>${items.join("")}</ul>`;
      }
      return `<p>${bold(lines.join(" "))}</p>`;
    })
    .join("");
}
