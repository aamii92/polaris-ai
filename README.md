# Polaris AI — Өгөгдөл татах ба загвар сургах заавар

Нийт хугацаа: таны хийх ажил ~40 минут, GEE-ийн экспорт өөрөө 1–4 цаг ажиллана (тэр зуур бусад ажлаа хийнэ).

---

## Алхам 1. Google Earth Engine-д бүртгүүлэх (10 мин)

1. https://code.earthengine.google.com руу Google акаунтаараа нэвтэрнэ.
2. Cloud project-гүй бол бүртгүүлэх цонх гарна. **Unpaid usage → Academia & Research** (оюутан) сонгоно.
3. **Create a new Google Cloud Project** → нэр нь жишээ нь `polaris-ai-2026`. Энэ ID-г тэмдэглэж ав.
4. Асуултуудад хариулаад баталгаажуулна. Ихэвчлэн хэдхэн минутын дотор идэвхждэг.
5. Багийн гишүүд нэг project-ийг хуваалцаж болно (Cloud Console → IAM хэсгээс хүн нэмнэ).

## Алхам 2. Сумын хилийг HDX-ээс татах (5 мин)

1. https://data.humdata.org/dataset/cod-ab-mng руу орно (*Mongolia – Subnational Administrative Boundaries*).
2. **Shapefile (SHP) zip**-ийг татаж аваад задлана.
3. Дотроос нь нэрэндээ **adm2** гэсэн 4–5 файлыг олно: `.shp`, `.shx`, `.dbf`, `.prj` (`.cpg` байвал мөн).
   adm0 (улс) болон adm1 (аймаг)-ийг бүү ашигла.

## Алхам 3. Хилийг GEE руу upload хийх (5 мин)

1. Code Editor-ийн зүүн талын **Assets** таб → **NEW** → **Shape files** (Table upload).
2. adm2-ийн `.shp .shx .dbf .prj` файлуудыг **хамтад нь** сонгоно.
3. Asset ID: `mng_adm2` → **UPLOAD**.
4. Баруун талын **Tasks** табаас явцыг харна (2–5 мин). Дууссаны дараа Assets-ээс `mng_adm2` дээр дарж
   **Table ID**-г хуулна. Жишээ нь `projects/polaris-ai-2026/assets/mng_adm2`.

> Upload амжилтгүй болбол скриптэд `USE_GAUL = true` гэж тохируулаад FAO GAUL-ийн хилийг түр ашиглаарай.

## Алхам 4. Туршилтаар ажиллуулах (5 мин)

1. Code Editor → **Scripts → NEW → File** → `polaris_export` нэртэй файл үүсгэнэ.
2. `gee/01_gee_export.js`-ийн агуулгыг бүтнээр нь хуулж тавина.
3. Дээд хэсэгт `SOUMS_ASSET`-ийн утгыг өөрийн Table ID-гаар солино. `TEST_MODE = true` хэвээр байна.
4. **Run** дарна. **Console** дээр дараах зүйлсийг шалгана:
   - **Сумын тоо** 330–340 орчим гарах
   - **Эхний сумын талбарууд** дотор `ADM2_PCODE`, `ADM2_EN` (эсвэл `ADM2_MN`) байх
   - **Туршилтын үр дүн**-д `ndvi` 0.05–0.7 хооронд, `p30` нь мм-ээр (жишээ нь 10–80), `t2m` нь 7-р сард 15–25°C орчим байх
   - **Хэдэн үе** гэсэн мөрөнд 12 гарах
   - Газрын зураг дээр NDVI давхарга харагдах

## Алхам 5. Бүх оны экспортыг эхлүүлэх (5 мин + 1–4 цаг хүлээх)

1. `TEST_MODE = false` болгоод **Run** дарна.
2. **Tasks** таб дээр `polaris_2001` … `polaris_2026` гэсэн 26 task гарна. Тус бүрийн **RUN** товчийг дараад гарч ирсэн цонхонд **Run** дарна.
3. Task-ууд дараалал үүсгэж зэрэг ажиллана. Нэг task 10–60 минут үргэлжилнэ.
4. Task алдаа өгвөл (жишээ нь `Computation timed out` эсвэл `memory limit`) скриптэд `SCALE = 1000` гэж тохируулаад зөвхөн тэр оныг дахин ажиллуулна.
   Тухайлбал давталтыг түр `for (var y = 2007; y <= 2007; y++)` болгож болно.

## Алхам 6. CSV-г компьютер руугаа татах

Google Drive → `polaris_gee` хавтас → 26 CSV-г бүгдийг нь татаж аваад төслийн **`data/raw/`** хавтсанд хуулна.
Нийт ~100,000 мөр гарна (339 сум × 12 үе × 26 жил).

## Алхам 7. Шошго, feature үүсгэж, загвар сургах

```bash
python -m venv .venv
# Windows: .venv\Scripts\activate    Mac/Linux: source .venv/bin/activate
pip install -r requirements.txt

python src/build_dataset.py   # → data/processed/dataset.csv (VCI, шошго, feature)
python src/train.py           # → reports/metrics.md, models/best_model.joblib, data/processed/predictions.csv
```

`build_dataset.py` ажиллахад дараах зүйлсийг хэвлэнэ. Эдгээрийг заавал шалгаарай:
- **Хуваалт × ангилал хүснэгт.** Хүнд ган ойролцоогоор 10–25% байх нь хэвийн.
- **Жил бүрийн Хүнд гангийн хувь.** Монголд ган ихтэй байсан гэж мэдэгдсэн жилүүд (жишээ нь 2002, 2007, 2015, 2017) өндөр гарч байвал өгөгдөл зөв гэсэн сайн шинж.
- **Найдвартай бус (говийн) сумын тоо.**

`reports/metrics.md` нь CP2-ийн үнэлгээний тайланд шууд орох материал: baseline-тай харьцуулалт, confusion matrix, хамгийн нөлөөтэй хүчин зүйлс.

---

## Файлууд

| Файл | Үүрэг |
|---|---|
| `gee/01_gee_export.js` | GEE: NDVI (QA + газрын бүрхэвчийн маск), ERA5-Land хур тунадас 30/60/90 хоног, температур, хөрсний чийгийг сумаар дундажлаж Drive руу экспортлох |
| `src/build_dataset.py` | VCI (p5/p95 зөвхөн 2001–2019 оноор), z-score аномали, lag 1–3, t+2 шошго, хугацааны хуваалт |
| `src/train.py` | Persistence baseline, RF, XGBoost (classifier + regressor), Хүнд гангийн босгыг val дээр тааруулах, test/2026 дээр үнэлэх |
| `CLAUDE.md` | Claude-д (VS Code) зориулсан төслийн дүрэм |

---

# Backend (FastAPI + Supabase + Gemini)

## Алхам 8. Supabase тохируулах (10 мин)
1. https://supabase.com → GitHub-аараа нэвтэрч **New project** үүсгэнэ (нэр: `polaris-ai`, бүс: Singapore эсвэл Tokyo, нууц үгээ хадгал).
2. Зүүн цэс **SQL Editor → New query** → `supabase/schema.sql`-ийн агуулгыг тавиад **Run**.
3. **Project Settings → API** хэсгээс 3 утгыг хуулна: `Project URL`, `anon public` key, `service_role` key.

## Алхам 9. Gemini API key авах (3 мин)
https://aistudio.google.com/apikey → **Create API key**. Үнэгүй түвшин хангалттай.

## Алхам 10. `.env` файл бөглөх
`backend/.env.example`-ийг `backend/.env` нэртэй хуулж, дээрх утгуудаа бичнэ. **`.env`-ийг хэзээ ч GitHub руу push хийхгүй** (`.gitignore`-д орсон).

## Алхам 11. Таамаглалыг Supabase руу оруулах
```bash
python scripts/upload_supabase.py
```

## Алхам 12. Backend-ийг локал ажиллуулах
```bash
pip install -r backend/requirements.txt
cd backend
uvicorn main:app --reload
```
http://127.0.0.1:8000/docs нээгдэж, бүх API-г хөтөч дээрээс туршиж болно:

| Endpoint | Үүрэг |
|---|---|
| `GET /api/periods` | Сонгох боломжтой (он, үе)-ийн жагсаалт |
| `GET /api/map?year=2025&doy=193` | Тухайн үеийн бүх сумын одоогийн ба таамагласан ангилал |
| `GET /api/soum/{soum_id}?year=&doy=` | Сумын дэлгэрэнгүй, тухайн оны VCI-ийн түүх, нүүж болох 5 хөрш сум |
| `POST /api/advice` | Gemini-ийн монгол хэлээр бичсэн товч зөвлөгөө + hallucination шалгалтын дүн |
| `POST /api/chat` | Чат. `soum_id` өгвөл тэр сумын өгөгдлөөр, өгөөгүй бол улсын/аймгийн тойм + асуултад гарсан аймаг, сумын нэрийг (кирилл, латин) таньж хариулна. Тоог шалгаж, зөрвөл нэг удаа засуулна |

`.env` дотор `SUPABASE_URL` хоосон бол backend `data/processed/predictions.csv`-ээс уншина. Supabase-гүйгээр ч хөгжүүлж болно.

## Алхам 13. Hallucination шалгалт (багшийн шаардлага)
```bash
python scripts/hallucination_check.py --n 20
```
→ `reports/hallucination_check.md`. Хариулт дахь тоо бүр JSON-той таарч байгаа эсэхийг шалгана.
Апп дотор ч энэ шалгалт автоматаар ажилладаг. Gemini JSON-д байхгүй тоо бичвэл тэр хариултыг харуулахгүй, оронд нь загварт суурилсан текстийг харуулна.

## Нүүдлийн оноо
`оноо = 0.4 × (1 − таамагласан эрсдэл) + 0.25 × хур тунадас/хэвийн + 0.15 × ойрын байдал + 0.2 × бэлчээрийн ачаалал бага` (`backend/recommend.py`).
Бэлчээрийн ачаалал = малын тоо хонин толгойгоор (адуу 7, үхэр 6, тэмээ 5, хонь 1, ямаа 0.9) / сумын талбай (км²),
улсын сумдын дунд эзлэх байраар нь 0–1 болгоно. `backend/livestock.json` байхгүй бол анхны томьёо
(`0.5 × аюулгүй + 0.3 × хур тунадас + 0.2 × ойр`) ашиглагдана.
Нүүдэл бэлтгэхэд цаг хугацаа шаардлагатай тул **таамагласан** (t+2) эрсдэлийг ашиглана. Эрсдэл нь одоогийн сумаас өндөр, эсвэл найдвартай бус (говийн) сумдыг санал болгохгүй.

## Сумын хил (frontend-д)
`gee/02_export_soums_geojson.js`-ийг GEE дээр ажиллуулж, гарсан `soums.geojson`-ийг `frontend/public/`-д хуулна.

---

# Frontend (Next.js + Leaflet)

## Алхам 14. Локал ажиллуулах
Node.js 20+ суусан байх шаардлагатай (https://nodejs.org → LTS).
```bash
cd frontend
copy .env.example .env.local      # Mac/Linux: cp .env.example .env.local
npm install
npm run dev
```
http://localhost:3000 нээгдэнэ. Backend (`uvicorn main:app --reload`) зэрэг ажиллаж байх ёстой.

- `soums.geojson`-ийг `frontend/public/`-д хуулбал сумдыг хилээр нь будна. Хуулаагүй үед төвийн цэгээр зурна.
- Апп-д байгаа боломжууд:
  - Малчин / Тариаланч горим
  - Одоогийн байдал болон 1 сарын дараах таамгийг сэлгэх
  - 2001–2026 оны үеүүдийг гулсуураар сонгох
  - Сум дээр дарахад дэлгэрэнгүй мэдээлэл болон VCI-ийн график гарах
  - Нүүж болох 5 сумыг зураг дээр шугамаар харуулах
  - Gemini зөвлөгөө авах (hallucination шалгалтын дүнтэй)

## Алхам 15. Vercel дээр deploy хийх
Нэг GitHub repo-гоос **2 тусдаа Vercel project** үүсгэнэ:

| Project | Root Directory | Environment Variables |
|---|---|---|
| `polaris-api` | `backend` | `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `GEMINI_API_KEY`, `GEMINI_MODEL`, `CORS_ORIGINS` |
| `polaris-ai` | `frontend` | `NEXT_PUBLIC_API_URL` = backend-ийн Vercel URL |

1. vercel.com → GitHub-аар нэвтэрнэ → **Add New → Project** → `polaris-ai` repo → **Root Directory**: `backend` → env-үүдийг оруулаад **Deploy**.
   Ажилласан эсэхийг шалгах: `https://<backend>.vercel.app/api/health` → `{"ok": true}`.
2. Мөн repo-г дахин нэмж, **Root Directory**: `frontend`, `NEXT_PUBLIC_API_URL`-д 1-р алхмын URL-ийг бичээд **Deploy**.
3. Frontend-ийн URL гарсны дараа backend-ийн `CORS_ORIGINS`-д тэр URL-ийг бичээд backend-ийг **Redeploy** хийнэ.

Vercel дээр Python backend асуудал гаргавал backend-ийг render.com дээр байршуулж болно. Render дээр Web Service үүсгэж, Root Directory-г `backend`, Start Command-ийг `uvicorn main:app --host 0.0.0.0 --port $PORT` гэж тохируулна.

---

# Шинэ улирлын таамаг шинэчлэх (2027 оноос хойш)

Апп нь Supabase-д байгаа үеүүдийг харуулдаг тул шинэ өгөгдөл оруулахад он, сар автоматаар нэмэгдэнэ. Ургалтын улирлын турш **16 хоног тутам** дараах алхмуудыг хийнэ (~15 мин):

1. GEE Code Editor дээр `gee/01_gee_export.js`-ийг нээж `START_YEAR = 2027`, `END_YEAR = 2027`, `TEST_MODE = false` гэж тохируулаад **Run** → Tasks → **RUN** дарна.
2. Drive-аас `polaris_2027.csv`-г татаж `data/raw/`-д хуулна. Хуучин файл байвал дарж бичнэ.
3. Өгөгдлийг боловсруулж, таамаг гаргаад Supabase руу оруулна:
   ```bash
   python src/build_dataset.py
   python scripts/update_forecast.py --upload
   ```
   Олон жилийн дунджийг 2001–2019 оноор тооцдог тул загварыг дахин сургах шаардлагагүй. `update_forecast.py` нь хадгалсан загвараар (`models/best_model.joblib`) **хамгийн сүүлийн үеүүдийн бодит "ирэх сарын таамгийг"** гаргана. `train.py`-аас ялгаатай нь ирээдүй нь хараахан болоогүй үеүүдийг ч таамаглана.

MODIS-ийн 16 хоногийн зураг үе дууссанаас хойш ~1–2 долоо хоногийн дараа GEE-д орж ирдэг.

## Утсанд мэдэгдэл (Web Push)

Хэрэглэгч сумаа сонгоод «🔔 Утсандаа мэдэгдэл авах» хэсгээс асаана. Бүртгэл шаардахгүй.
Хоёр төрлийн мэдэгдэл байна: **гангийн эрсдэл нэмэгдэх** (шинэ таамаг муудсан) болон **цаг агаарын аюултай үзэгдэл**
(өнөөдөр/маргааш цасан шуурга, их цас, хүйтний эрч, хүчтэй салхи, халуун, их бороо). Нэг сэрэмжлүүлэг нэг утсанд давтагдахгүй.

Бүтэц: утас → `POST /api/push/subscribe` → Supabase `push_upsert` (anon зөвхөн бичнэ, уншиж чадахгүй)
→ GitHub Actions (`.github/workflows/alerts.yml`, өдөрт 2 удаа) → `scripts/send_alerts.py` → утас.
Secret key зөвхөн GitHub Secrets-д байна, Vercel-д ОРОХГҮЙ.

Нэг удаагийн тохиргоо:
1. Supabase → SQL Editor → `supabase/schema.sql`-ийн «Утасны мэдэгдэл» хэсгийг ажиллуулна.
2. Түлхүүр үүсгэнэ: `npx web-push generate-vapid-keys` (Public ба Private key гарна).
3. Vercel **backend** → Environment Variables: `VAPID_PUBLIC_KEY` = Public key → Redeploy.
   (Локалд `backend/.env`-д мөн нэмнэ.)
4. GitHub → Settings → Secrets and variables → Actions → New repository secret:
   `SUPABASE_URL`, `SUPABASE_SERVICE_KEY`, `VAPID_PRIVATE_KEY` (Private key), `VAPID_SUBJECT` (`mailto:таны@имэйл`),
   `APP_URL` (frontend-ийн хаяг, жишээ нь `https://polaris-ai.vercel.app`).
5. GitHub → Actions → «Polaris alerts» → Run workflow → mode `test` → утсанд туршилтын мэдэгдэл ирнэ.

Тэмдэглэл: Android (Chrome) шууд ажиллана. iPhone дээр iOS 16.4+ ба сайтыг Safari-аас «Add to Home Screen»
хийж нүүр дэлгэцээс нээсэн үед л ажиллана. Мэдэгдэл HTTPS (Vercel) дээр ажиллана, локалд зөвхөн localhost дээр.

## PWA ба интернэтгүй (offline) горим

Апп-ыг утсанд суулгаж болно. Интернэтгүй үед өмнө хадгалсан ган гачгийн таамаг, цаг агаар, зөвлөмжийг харна.

**Хэрхэн ажилладаг вэ**
- `frontend/app/manifest.js` → `/manifest.webmanifest` (нэр, өнгө, `public/icons/` icon-ууд, maskable icon).
- `frontend/public/sw.js` — Service Worker. Хуудас нээхдээ эхлээд сүлжээ, интернэтгүй бол `offline.html`.
  `/api/*`, `/_next/*`, POST, Gemini чат, Open-Meteo/Supabase зэрэг өөр домэйны хүсэлтийг **cache хийхгүй**.
  Шинэ хувилбар гаргахдаа `sw.js` доторх `VERSION`-ийг ахиулна (зөвхөн `polaris-` cache-ууд цэвэрлэгдэнэ).
- `frontend/public/offline-db.js` — IndexedDB `polaris_offline` v1 (`saved_locations`, `weather_data`, `drought_data`, `settings`).
  Next апп `lib/offlineDb.js`-ээр, offline хуудас шууд ашиглана (нэг schema). Хамгийн ихдээ 10 сум.
- `frontend/public/offline-core.js` — огноо, хугацаа дууссан эсэх, улирлын шалгалт (хуучин таамгийг шинэ мэт харуулахгүй).
- Цаг агаар: онлайнаар татсан бүрт IndexedDB-д хадгална. Интернэтгүй үед өнгөрсөн өдрүүдийг хасаж, «Хамгийн сүүлд шинэчилсэн» цагийг
  харуулна, шинэ сэрэмжлүүлэг тооцохгүй. Интернэт эргэж ирэхэд нэг удаа автоматаар шинэчилнэ.
- Ган гачиг: сумын самбарын «📥 Интернэтгүй үед харахаар хадгалах» товч **хамгийн сүүлийн** үеийн таамгийг хадгална
  («🔄 Шинэчлэх», «🗑 Устгах»).
- `frontend/public/offline.html/.css/.js` — Next сервергүй ажиллах самбар: хадгалсан сумд, гангийн төлөв, VCI график, цаг агаар,
  зөвлөмж, локал GeoJSON газрын зураг (OSM tile татахгүй).

**Локал**
```bash
cd frontend
npm test             # offline логикийн автомат тест (Node 20+)
npm run build && npm run start   # PWA-г production горимд шалгах → http://localhost:3000
```
Chrome DevTools → Application → Manifest / Service Workers / IndexedDB. Network → «Offline» сонгоод хуудсаа refresh хийвэл offline самбар гарна.

**Утсан дээр турших** (Vercel-ийн HTTPS хаягаар)
- Android (Chrome): сайт → «📲 Суулгах» товч (эсвэл ⋮ → Install app). Сум сонгоод «📥 … хадгалах» → Нислэгийн горим асаагаад апп-аа нээнэ.
- iPhone (Safari): Хуваалцах ⬆️ → «Add to Home Screen» → нүүр дэлгэцээс нээнэ. Instagram/Facebook доторх хөтөч PWA дэмжихгүй.

## Малын тоо шинэчлэх (жил бүр)

Сум бүрийн адуу, үхэр, тэмээ, хонь, ямаа, сарлагийн тоо ҮСХ-ны нээлттэй API-аас (data.1212.mn, хүснэгт
`DT_NSO_1001_021V1`, `DT_NSO_1001_052V2`) татагдаж `backend/livestock.json`-д хадгалагдана. Мал тооллогын дүн
(12-р сарын тооллого) гарсны дараа:

```bash
python scripts/update_livestock.py --check   # тааруулалтыг шалгах (файл бичихгүй)
python scripts/update_livestock.py           # backend/livestock.json үүсгэнэ (--year 2026 гэж он зааж болно)
python -m unittest tests/test_livestock.py   # тест
```
Тааруулж чадаагүй сум гарвал `scripts/update_livestock.py`-ийн `ALIASES`-д нэмнэ. Дараа нь backend-ийг дахин
эхлүүлж, `backend/livestock.json`-ийг commit/push хийнэ (Vercel backend файлыг өөртэйгөө deploy хийнэ).
Эх сурвалж: Үндэсний статистикийн хороо, www.1212.mn. Тоо нь жилийн эцсийн тооллогынх — зуны отор нүүдлийг тусгахгүй.

## Загварын үнэлгээний самбар шинэчлэх

Аргачлалын «Загварын үнэлгээ, туршилтын үр дүн» хэсэг `reports/metrics.md` сургалтын тайлангаас гаргасан snapshot ашигладаг. Vercel-ийн frontend root тусдаа тул тайланг шинээр үүсгэх бүрд репозиторийн үндсэн хавтаснаас:

```bash
python scripts/export_ui_metrics.py
python scripts/export_ui_metrics.py --check
```

`reports/metrics.md` болон `frontend/lib/modelEvaluation.json`-г хамтад нь commit/push хийнэ. Скрипт нь тайланг л хөрвүүлнэ, загварыг дахин сургахгүй.

## Дуут AI туслах
Чатын микрофоноор 20 секунд хүртэл асуулт бичнэ. Gemini дууг бичвэр болгоно.
Танигдсан бичвэрийг шалгаж/засаад **Илгээх** дарахад одоо байгаа гангийн мэдээлэлд
суурилсан чат хэвээр ажиллана. Ботын хариултын **Хариултыг сонсох** товч нь
Gemini TTS-ээр тухайн бичвэрийг уншина; автоматаар дуугарахгүй. Урт хариултыг
хэсэгчлэн уншина. HTTPS (эсвэл localhost), интернэт, микрофоны зөвшөөрөл шаардлагатай.
Дууны хүсэлтийг PWA cache эсвэл өгөгдлийн санд хадгалахгүй; дуу ба унших бичвэр
Gemini API-д дамжина (Google-ийн [өгөгдөл ашиглалтын нөхцөл](https://ai.google.dev/gemini-api/terms) үйлчилнэ).

- Backend-д өмнөх `GEMINI_API_KEY`-г ашиглана. STT нь `GEMINI_MODEL`-ыг ашиглах ба
  шаардлагатай бол `GEMINI_VOICE_STT_MODEL`-оор тусад нь сонгоно.
- TTS-ийн анхдагч загвар `gemini-3.8-flash-lite-tts`; шаардлагатай бол
  `GEMINI_VOICE_TTS_MODEL`-оор тохируулна (Gemini 3.8 TTS Interactions API-н загвар).
- Vercel-ийн frontend Preview нь хуучин production backend руу холбогддог бол
  frontend-ийн тухайн branch-ийн Preview environment-д `NEXT_PUBLIC_VOICE_API_URL` =
  шинэ backend Preview-ийн хаягийг тохируулан redeploy хийнэ. Backend Preview нь Gemini түлхүүртэй байх ёстой. Vercel Deployment Protection-ийг
  унтраахгүй: backend project → Settings → Deployment Protection → Protection Bypass
  for Automation → Create. Үүссэн secret-ийг **frontend Preview**-ийн
  `VOICE_BACKEND_BYPASS_SECRET` (NEXT_PUBLIC_ prefix-гүй) хувьсагчид оруулна.
  Frontend redeploy хийсний дараа зөвхөн voice хүсэлт same-origin Next серверийн relay-аар
  backend руу дамжина; browser secret-г хэзээ ч хүлээж авахгүй. Production-д энэ хоёр
  Preview env хувьсагч хэрэггүй. Secret-г git, chat, URL эсвэл client кодод оруулахгүй.
- Дууны endpoint-д төлбөрийн квот/нийт хэрэглээг Vercel WAF эсвэл API gateway-д
  хязгаарлахыг зөвлөж байна. Код нь хүсэлтийн хэмжээ, хугацаа, нэг instance-ийн
  зэрэгцээ хүсэлтийг хязгаарладаг; бүх instance-ийн нэгдсэн rate limit биш.
  Шаардлагатай бол backend-д `GEMINI_VOICE_ENABLED=0` тохируулж идэвхгүй болгоно.
- Локал тест: `python -m unittest discover -s tests -p 'test_voice.py'`,
  `cd frontend && npm test && npm run build`. Бодит API-н Монгол хэлний чанар,
  квот, model access-г Vercel Preview дээр өөрийн түлхүүрээр шалгана.
