"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { MapContainer, TileLayer, GeoJSON, CircleMarker, Tooltip, Polyline, useMap } from "react-leaflet";
import "leaflet/dist/leaflet.css";
import { classInfo } from "../lib/format";

const MONGOLIA_BOUNDS = [[41.5, 87.7], [52.2, 119.9]];

function FitBounds() {
  const map = useMap();
  useEffect(() => {
    map.fitBounds(MONGOLIA_BOUNDS, { padding: [10, 10] });
  }, [map]);
  return null;
}

/**
 * soums: /api/map-ийн жагсаалт; view: "forecast" | "now"
 * Сумын хил (public/soums.geojson) байвал полигоноор, байхгүй бол төвийн цэгээр зурна.
 */
export default function DroughtMap({ soums, view, selectedId, onSelect, recommendations }) {
  const [geo, setGeo] = useState(null);
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;

  useEffect(() => {
    fetch("/soums.geojson")
      .then((r) => (r.ok ? r.json() : null))
      .then((g) => setGeo(g?.features?.length ? g : null))
      .catch(() => setGeo(null));
  }, []);

  const byId = useMemo(() => Object.fromEntries((soums || []).map((s) => [s.soum_id, s])), [soums]);
  const classOf = (s) => (!s ? undefined : view === "forecast" ? s.pred_class : s.class_now);

  const styleFeature = (f) => {
    const s = byId[f.properties.soum_id];
    const selected = f.properties.soum_id === selectedId;
    return {
      fillColor: classInfo(classOf(s)).color,
      fillOpacity: s?.low_reliability === 1 ? 0.35 : 0.72,
      color: selected ? "#111827" : "#ffffff",
      weight: selected ? 3 : 0.6,
    };
  };

  const onEachFeature = (f, layer) => {
    const s = byId[f.properties.soum_id];
    const name = s?.soum_name || f.properties.soum_name;
    const aimag = s?.aimag_name || f.properties.aimag_name;
    layer.bindTooltip(`<b>${name}</b><br/>${aimag ?? ""}<br/>${classInfo(classOf(s)).name}`, { sticky: true });
    layer.on("click", () => onSelectRef.current(f.properties.soum_id));
  };

  const origin = byId[selectedId];
  const geoKey = `${view}-${selectedId}-${soums?.length}-${soums?.[0]?.target_date}`;

  return (
    <MapContainer bounds={MONGOLIA_BOUNDS} className="map" zoomSnap={0.25} scrollWheelZoom>
      <FitBounds />
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
        url={process.env.NEXT_PUBLIC_TILE_URL || "https://tile.openstreetmap.org/{z}/{x}/{y}.png"}
        opacity={0.55}
      />

      {geo ? (
        <GeoJSON key={geoKey} data={geo} style={styleFeature} onEachFeature={onEachFeature} />
      ) : (
        (soums || []).map((s) =>
          s.center_lat == null ? null : (
            <CircleMarker
              key={s.soum_id}
              center={[s.center_lat, s.center_lon]}
              radius={s.soum_id === selectedId ? 9 : 6}
              pathOptions={{
                fillColor: classInfo(classOf(s)).color,
                fillOpacity: 0.85,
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

      {origin?.center_lat != null &&
        (recommendations || []).map((r, i) => (
          <Polyline
            key={"line-" + r.soum_id}
            positions={[[origin.center_lat, origin.center_lon], [r.center_lat, r.center_lon]]}
            pathOptions={{ color: "#1d4ed8", weight: i === 0 ? 3 : 2, dashArray: "6 6", opacity: 0.85 }}
          />
        ))}
      {(recommendations || []).map((r, i) => (
        <CircleMarker
          key={"rec-" + r.soum_id}
          center={[r.center_lat, r.center_lon]}
          radius={8}
          pathOptions={{ color: "#1d4ed8", fillColor: "#ffffff", fillOpacity: 1, weight: 3 }}
          eventHandlers={{ click: () => onSelect(r.soum_id) }}
        >
          <Tooltip permanent direction="center" className="rec-num">{i + 1}</Tooltip>
          <Tooltip direction="top" offset={[0, -10]}>
            {i + 1}. <b>{r.soum_name}</b> · {r.distance_km} км · эрсдэл {r.risk_pct}%
          </Tooltip>
        </CircleMarker>
      ))}
    </MapContainer>
  );
}
