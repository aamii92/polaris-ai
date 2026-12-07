# Polaris AI — Ургалтын улирлын гангийн таамаглал (Монгол, сумын түвшин)

Хамрах хүрээ: зөвхөн ган, 5–9-р сар, MODIS 16 хоногийн үе. Зуд, LSTM, K-Means, RAG БАЙХГҮЙ.
Stack: GEE Code Editor (gee/01_gee_export.js) → Google Drive CSV → data/raw/ → src/build_dataset.py
→ src/train.py (RandomForest/XGBoost) → Supabase → FastAPI → Next.js + Leaflet → Vercel. LLM: Gemini API.

Шошго: VCI(t+2). >40 Хэвийн (0), 20–40 Дунд ган (1), <20 Хүнд ган (2) — Kogan / UN-SPIDER.

## Дүрэм
- VCI-ийн p5/p95 болон бүх аномалийн дундажийг ЗӨВХӨН 2001–2019 оноор тооцно (leakage)
- Хуваалт: train 2001–2019, val 2020–2022, test 2023–2025, holdout 2026. Random split хориотой
- Test-ийг ганц удаа л үнэлнэ; загвар/босгыг зөвхөн val дээр сонгоно
- Хур тунадас: ERA5-Land (CHIRPS 50°N-ээс хойш хамаардаггүй)
- Persistence baseline-тай заавал харьцуулна. Гол үзүүлэлт: Macro-F1 + Хүнд гангийн Recall
- Таамаглалыг офлайнаар тооцож Supabase-д хадгална; API загвар ачаалахгүй
- Түлхүүрүүд .env-д. UI монгол хэлээр. Нүүдлийн зөвлөмжид disclaimer заавал
- Gemini-д зөвхөн JSON өгнө, хариулт дахь тоо бүр JSON-той таарах ёстой (hallucination check)

## Бүтэц
gee/ (GEE скриптүүд) · src/ (өгөгдөл, сургалт) · backend/ (FastAPI: data.py, recommend.py, advisor.py, main.py)
· scripts/ (Supabase upload, hallucination check) · supabase/schema.sql · frontend/ (Next.js App Router, JS, react-leaflet)
