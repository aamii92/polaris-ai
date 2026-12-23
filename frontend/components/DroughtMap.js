"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import L from "leaflet";
import { MapContainer, TileLayer, GeoJSON, CircleMarker, Marker, Tooltip, Polyline, useMap } from "react-leaflet";
import "leaflet/dist/leaflet.css";
import { classInfo } from "../lib/format";
import useNetStatus from "../lib/useNetStatus";

const MONGOLIA_BOUNDS = [[41.5, 87.7], [52.2, 119.9]];
let GEO_CACHE = null;

/** Газрын зураг устсан/дахин үүсч байх үед (hot reload г.м.) хөдөлгөөн алдаа өгөхгүй */
function safe(map, fn) {
  try {
    if (map && map._loaded && map.getPane && map.getPane("mapPane")) fn();
  } catch (e) {
    /* газрын зураг бэлэн биш — алгасна */
  }
}

function MapController({ focusTarget }) {
  const map = useMap();
  const initialized = useRef(false);

  const userMoved = useRef(false);

  useEffect(() => {
    if (!initialized.current) {
      safe(map, () => map.fitBounds(MONGOLIA_BOUNDS, { padding: [10, 10], animate: false }));
      initialized.current = true;
    }
    // Утсан дээр газрын зургийн хэмжээ ачааллын дараа өөрчлөгддөг — хэрэглэгч хөдөлгөөгүй бол Монголд дахин тааруулна
    const onDrag = () => { userMoved.current = true; };
    map.on("dragstart", onDrag);
    let ro = null;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(() => {
        safe(map, () => {
          map.invalidateSize({ animate: false, pan: false });
          if (!userMoved.current) map.fitBounds(MONGOLIA_BOUNDS, { padding: [10, 10], animate: false });
        });
      });
      ro.observe(map.getContainer());
    }
    return () => { map.off("dragstart", onDrag); if (ro) ro.disconnect(); safe(map, () => map.stop()); };
  }, [map]);

  useEffect(() => {
    if (!focusTarget) return;
    userMoved.current = focusTarget.type !== "reset";
    if (focusTarget.type === "reset") {
      safe(map, () => map.fitBounds(MONGOLIA_BOUNDS, { padding: [10, 10], animate: false }));
    } else if (focusTarget.type === "soum" && focusTarget.lat != null && focusTarget.lon != null) {
      safe(map, () => map.setView([focusTarget.lat, focusTarget.lon], Math.max(map.getZoom(), 7.5), { animate: false }));
    } else if (focusTarget.type === "aimag" && focusTarget.bounds) {
      safe(map, () => map.fitBounds(focusTarget.bounds, { padding: [36, 36], maxZoom: 7.5, animate: false }));
    }
  }, [map, focusTarget]);

  return null;
}

function recIcon(num) {
  return L.divIcon({
    className: "rec-pin",
    html: `<span>${num}</span>`,
    iconSize: [24, 24],
    iconAnchor: [12, 12],
  });
}

function aimagIcon(name, active) {
  return L.divIcon({
    className: "aimag-label" + (active ? " active" : ""),
    html: `<span>${name}</span>`,
    iconSize: null,
  });
}

/**
 * soums: /api/map-ийн жагсаалт; view: "forecast" | "now"
 * Сумын хил (public/soums.geojson) байвал полигоноор (canvas дээр нэг удаа mount хийж style шинэчилнэ).
 */
export default function DroughtMap({
  soums,
  view,
  selectedId,
  selectedAimag,
  onSelect,
  recommendations,
  showAimagLabels = true,
  focusTarget,
}) {
  const [geo, setGeo] = useState(GEO_CACHE);
  const online = useNetStatus(); // интернэтгүй үед OSM tile-ийг нууж, зөвхөн локал хил (GeoJSON) харуулна
  const geoLayerRef = useRef(null);
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;

  useEffect(() => {
    if (GEO_CACHE) return;
    let alive = true;
    fetch("/soums.geojson")
      .then((r) => (r.ok ? r.json() : null))
      .then((g) => {
        if (g?.features?.length) {
          GEO_CACHE = g;
          if (alive) setGeo(g);
        }
      })
      .catch(() => {});
    return () => { alive = false; };
  }, []);

  const byId = useMemo(() => {
    const m = {};
    for (const s of soums || []) m[s.soum_id] = s;
    return m;
  }, [soums]);

  const byIdRef = useRef(byId);
  byIdRef.current = byId;
  const viewRef = useRef(view);
  viewRef.current = view;

  const classOf = (s, v = view) => (!s ? undefined : v === "forecast" ? s.pred_class : s.class_now);

  // Аймаг бүрийн төвийн цэг (газрын зураг дээр аймгийн нэр харуулахад)
  const aimagCentroids = useMemo(() => {
    const groups = new Map();
    for (const s of soums || []) {
      if (!s.aimag_name || s.center_lat == null || s.center_lon == null) continue;
      let g = groups.get(s.aimag_name);
      if (!g) {
        g = { name: s.aimag_name, latSum: 0, lonSum: 0, count: 0 };
        groups.set(s.aimag_name, g);
      }
      g.latSum += s.center_lat;
      g.lonSum += s.center_lon;
      g.count += 1;
    }
    return [...groups.values()].map((g) => ({
      name: g.name,
      lat: g.latSum / g.count,
      lon: g.lonSum / g.count,
    }));
  }, [soums]);

  // Давхардсан soum_id-аас хамгаална
  const uniqueRecs = useMemo(() => {
    const seen = new Set();
    const out = [];
    for (const r of recommendations || []) {
      if (!r?.soum_id || seen.has(r.soum_id) || r.center_lat == null) continue;
      seen.add(r.soum_id);
      out.push(r);
    }
    return out;
  }, [recommendations]);

  const styleForFeature = (f, currentById, currentView, currentSelectedId, currentAimag) => {
    const sid = f.properties.soum_id;
    const s = currentById[sid];
    const selected = sid === currentSelectedId;
    const aimagName = s?.aimag_name || f.properties.aimag_name;
    const dimmed = currentAimag && aimagName !== currentAimag && !selected;
    return {
      fillColor: classInfo(classOf(s, currentView)).color,
      fillOpacity: dimmed ? 0.18 : s?.low_reliability === 1 ? 0.35 : 0.72,
      color: selected ? "#111827" : currentAimag && aimagName === currentAimag ? "#1d4ed8" : "#ffffff",
      weight: selected ? 3 : currentAimag && aimagName === currentAimag ? 1.2 : 0.6,
    };
  };

  const tooltipHtml = (f, currentById, currentView) => {
    const s = currentById[f.properties.soum_id];
    const name = s?.soum_name || f.properties.soum_name;
    const aimag = s?.aimag_name || f.properties.aimag_name;
    return `<b>${name}</b><br/>${aimag ?? ""}<br/>${classInfo(classOf(s, currentView)).name}`;
  };

  // GeoJSON-ийг дахин mount хийхгүйгээр style болон tooltip-ийг шууд шинэчилнэ (хурд 10x сайжирна)
  useEffect(() => {
    const layerGroup = geoLayerRef.current;
    if (!layerGroup) return;
    layerGroup.eachLayer((layer) => {
      const f = layer.feature;
      if (!f) return;
      layer.setStyle(styleForFeature(f, byId, view, selectedId, selectedAimag));
      const tt = layer.getTooltip();
      if (tt) tt.setContent(tooltipHtml(f, byId, view));
    });
  }, [geo, byId, view, selectedId, selectedAimag]);

  const onEachFeature = (f, layer) => {
    layer.bindTooltip(tooltipHtml(f, byIdRef.current, viewRef.current), { sticky: true });
    layer.on("click", () => onSelectRef.current(f.properties.soum_id));
  };

  const initialStyle = (f) => styleForFeature(f, byIdRef.current, viewRef.current, selectedId, selectedAimag);

  const origin = byId[selectedId];

  return (
    <MapContainer bounds={MONGOLIA_BOUNDS} className="map" zoomSnap={0.25} scrollWheelZoom preferCanvas>
      <MapController focusTarget={focusTarget} />
      {online && (
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
          url={process.env.NEXT_PUBLIC_TILE_URL || "https://tile.openstreetmap.org/{z}/{x}/{y}.png"}
          opacity={0.55}
        />
      )}

      {geo ? (
        <GeoJSON ref={geoLayerRef} data={geo} style={initialStyle} onEachFeature={onEachFeature} />
      ) : (
        (soums || []).map((s) =>
          s.center_lat == null ? null : (
            <CircleMarker
              key={s.soum_id}
              center={[s.center_lat, s.center_lon]}
              radius={s.soum_id === selectedId ? 9 : 6}
              pathOptions={{
                fillColor: classInfo(classOf(s)).color,
                fillOpacity: selectedAimag && s.aimag_name !== selectedAimag ? 0.25 : 0.85,
                color: s.soum_id === selectedId ? "#111827" : "#fff",
                weight: s.soum_id === selectedId ? 3 : 1,
              }}
              eventHandlers={{ click: () => onSelect(s.soum_id) }}
            >
              <Tooltip>
                <b>{s.soum_name}</b> · {s.aimag_name}
                <br />
                {classInfo(classOf(s)).name}
              </Tooltip>
            </CircleMarker>
          )
        )
      )}

      {showAimagLabels &&
        aimagCentroids.map((a) => (
          <Marker
            key={"aimag-" + a.name}
            position={[a.lat, a.lon]}
            icon={aimagIcon(a.name, selectedAimag === a.name)}
            interactive={false}
          />
        ))}

      {origin?.center_lat != null &&
        uniqueRecs.map((r, i) => (
          <Polyline
            key={"line-" + r.soum_id}
            positions={[[origin.center_lat, origin.center_lon], [r.center_lat, r.center_lon]]}
            pathOptions={{ color: "#1d4ed8", weight: i === 0 ? 3 : 2, dashArray: "6 6", opacity: 0.85 }}
          />
        ))}

      {uniqueRecs.map((r, i) => (
        <Marker
          key={"rec-" + r.soum_id}
          position={[r.center_lat, r.center_lon]}
          icon={recIcon(i + 1)}
          zIndexOffset={600 - i * 10}
          eventHandlers={{ click: () => onSelect(r.soum_id) }}
        >
          <Tooltip direction="top" offset={[0, -14]}>
            {i + 1}. <b>{r.soum_name}</b> ({r.aimag_name}) · {r.distance_km} км · эрсдэл {r.risk_pct}%
          </Tooltip>
        </Marker>
      ))}
    </MapContainer>
  );
}
