const BASE = (process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8000").replace(/\/$/, "");

async function request(path, options) {
  const res = await fetch(BASE + path, options);
  if (!res.ok) {
    let msg = `Алдаа ${res.status}`;
    try {
      const body = await res.json();
      if (body?.detail) msg = typeof body.detail === "string" ? body.detail : msg;
    } catch {}
    throw new Error(msg);
  }
  return res.json();
}

export const api = {
  periods: () => request("/api/periods"),
  map: (year, doy) => request(`/api/map?year=${year}&doy=${doy}`),
  soum: (id, year, doy, radiusKm) =>
    request(`/api/soum/${encodeURIComponent(id)}?year=${year}&doy=${doy}&radius_km=${radiusKm}`),
  chat: (body) =>
    request("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  advice: (body) =>
    request("/api/advice", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
};
