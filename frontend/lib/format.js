export const CLASSES = {
  0: { name: "Хэвийн", color: "#2f9e5b", soft: "#e3f4ea", desc: "бэлчээр сайн" },
  1: { name: "Дунд ган", color: "#e9a722", soft: "#fdf1d8", desc: "сийрэгжиж эхэлсэн" },
  2: { name: "Хүнд ган", color: "#d1433f", soft: "#fbe3e2", desc: "бэлчээр маш муу" },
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

export function distanceKm(lat1, lon1, lat2, lon2) {
  const rad = Math.PI / 180;
  const dp = (lat2 - lat1) * rad;
  const dl = (lon2 - lon1) * rad;
  const a = Math.sin(dp / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dl / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(a));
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

// ---------------------------------------------------------------------------
// Улаанбаатар нь аймаг биш нийслэл ХОТ, түүний хэсгүүд нь сум биш ДҮҮРЭГ
export const CAPITAL = "Улаанбаатар";
export const isCapital = (aimag) => aimag === CAPITAL;
/** "Архангай аймаг" / "Улаанбаатар хот" */
export const regionLabel = (aimag) => (isCapital(aimag) ? "Улаанбаатар хот" : `${aimag} аймаг`);
/** Жагсаалтад товчоор: "Архангай" / "Улаанбаатар хот" */
export const regionShort = (aimag) => (isCapital(aimag) ? "Улаанбаатар хот" : aimag);
export const unitWord = (aimag) => (isCapital(aimag) ? "дүүрэг" : "сум");

// ---------------------------------------------------------------------------
// Улирал (Монголд): Хавар 3–5, Зун 6–8, Намар 9–11, Өвөл 12–2
export function seasonOfMonth(m) {
  if (m === 12 || m <= 2) return "winter";
  if (m <= 5) return "spring";
  if (m <= 8) return "summer";
  return "autumn";
}

export const SEASONS = {
  spring: {
    name: "Хавар", icon: "🌱", precip: "бороо, цас",
    herder: ["Төл бойжуулах, төллөх үе; цас хайлж өвс ногоо цухуйж эхэлнэ.", "Мал турсан тул өвс тэжээл, хашаа хороогоо анхаарна.", "Салхи, хяруу, хавар хүйтэн ихэсдэг."],
    farmer: ["Хөрс гэсч, тариалалтын бэлтгэл хийх үе.", "Хөрсний чийг, үрийн сорьц, техникээ бэлтгэнэ.", "Хаврын хяруунд болгоомжтой байх."],
  },
  summer: {
    name: "Зун", icon: "☀️", precip: "бороо",
    herder: ["Бороо орж бэлчээр ургах, мал таргалах үе.", "Халуун, ган, ус хомсдол, хээрийн түймэр, аянга цахилгаанаас сэрэмжтэй байна.", "Өвс тэжээлээ бэлтгэж эхэлнэ."],
    farmer: ["Услалт, хөрсний чийгийг хамгийн их анхаарах үе.", "Ган, халуун, мөндөр ургацад аюултай.", "Хогийн ургамлыг цэвэрлэнэ."],
  },
  autumn: {
    name: "Намар", icon: "🍂", precip: "бороо, цас",
    herder: ["Намаржаа руу шилжих, мал таргалуулах үе.", "Өвс тэжээлийн нөөцөө дүгнэж, өвөлжөөнд бэлтгэнэ.", "Сүүлчээр эхний цас орж, хүйтэрнэ."],
    farmer: ["Ургац хураалт, хадгалалтын үе.", "Цаг агаарын цонхыг ашиглан хураалтаа төлөвлөнө.", "Намрын хагалбар хийнэ."],
  },
  winter: {
    name: "Өвөл", icon: "❄️", precip: "цас",
    herder: ["Цас ордог, хүйтэн улирал — мал өвөлжинө.", "Өвс тэжээл, хашаа хороо, ус (худаг, цас хайлуулах)-ны нөөцөө шалгана.", "Энэ систем зудыг таамагладаггүй — ЦУОШГ-ын мэдээг дагана уу."],
    farmer: ["Тариалан амарсан үе; техник засвар, үр, борлуулалтаа төлөвлөнө.", "Цасан бүрхүүл хөрсний чийгт ач холбогдолтой.", "Ирэх оны тариалалтын төлөвлөгөө гаргана."],
  },
};
