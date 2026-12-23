// Preview-only relay. The backend's protection secret never leaves the server.
// Fixed paths, fixed configured backend, no redirects, no cookies, no caching.
const limits = { transcribe: 44 + 16000 * 2 * 22, speak: 12000 };
const error = (status, detail) => Response.json({ detail }, {
  status, headers: { "Cache-Control": "no-store" },
});

export async function relayVoice(request, action, env = process.env, fetcher = fetch) {
  if (!Object.hasOwn(limits, action)) return error(404, "Дуут үйлчилгээний үйлдэл олдсонгүй.");
  if (request.headers.get("sec-fetch-site") === "cross-site")
    return error(403, "Зөвшөөрөгдөөгүй хүсэлт.");
  if (env.VERCEL_ENV && env.VERCEL_ENV !== "preview")
    return error(404, "Энэ нь зөвхөн Preview-д зориулсан үйлчилгээ.");
  const secret = env.VOICE_BACKEND_BYPASS_SECRET;
  let target;
  try {
    target = new URL(env.NEXT_PUBLIC_VOICE_API_URL);
    if (target.protocol !== "https:" || !target.hostname.endsWith(".vercel.app") ||
        target.port || target.username || target.password || target.pathname !== "/" ||
        target.search || target.hash) throw new Error();
  } catch {
    return error(503, "Preview backend-ийн хаягийг зөв тохируулна уу.");
  }
  if (!secret) return error(503, "Preview backend-ийн хамгаалалтын түлхүүр тохируулаагүй байна.");
  const contentType = action === "transcribe" ? "audio/wav" : "application/json";
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== contentType)
    return error(415, "Дуут хүсэлтийн формат буруу байна.");
  if (Number(request.headers.get("content-length")) > limits[action])
    return error(413, "Дуут хүсэлт хэт урт байна.");
  try {
    const chunks = [];
    let size = 0;
    const reader = request.body?.getReader();
    if (!reader) return error(422, "Дуут хүсэлт хоосон байна.");
    while (true) {
      const {done, value} = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limits[action]) {
        await reader.cancel();
        return error(413, "Дуут хүсэлт хэт урт байна.");
      }
      chunks.push(value);
    }
    if (!size) return error(422, "Дуут хүсэлт хоосон байна.");
    const body = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) { body.set(chunk, offset); offset += chunk.byteLength; }
    const upstream = await fetcher(new URL("/api/voice/" + action, target), {
      method: "POST", body,
      headers: { "Content-Type": contentType, "x-vercel-protection-bypass": secret },
      cache: "no-store", redirect: "manual",
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(50_000)]),
    });
    if (upstream.status === 401 || upstream.status === 403 || (upstream.status >= 300 && upstream.status < 400))
      return error(502, "Preview backend-ийн хамгаалалтын түлхүүр зөв эсэхийг шалгана уу.");
    const type = upstream.headers.get("content-type")?.split(";")[0];
    if (!upstream.ok) {
      if (upstream.status === 404) return error(502, "Шинэ backend Preview-д дуут API олдсонгүй.");
      if (type === "application/json") {
        const value = await upstream.json();
        return error(upstream.status, typeof value.detail === "string" ? value.detail : "Дуут үйлчилгээний алдаа гарлаа.");
      }
      return error(502, "Preview backend дуут хүсэлтэд хариулсангүй.");
    }
    const expected = action === "transcribe" ? "application/json" : "audio/wav";
    if (type !== expected) return error(502, "Preview backend-ээс буруу форматтай хариу ирлээ.");
    return new Response(upstream.body, { status: 200, headers: {
      "Content-Type": expected, "Cache-Control": "no-store",
    } });
  } catch {
    return error(502, "Preview backend-тэй холбогдож чадсангүй. Дахин оролдоорой.");
  }
}
