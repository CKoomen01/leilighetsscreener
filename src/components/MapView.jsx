import { useEffect, useRef } from "react";
import L from "leaflet";
import { useApp } from "../lib/data.js";
import { LEVEL, perSqm } from "../lib/logic.js";
import { mill, num, pct } from "../lib/format.js";

const COLOR = { billig: "--billig", normal: "--normal", dyr: "--dyr" };
const el = (tag, text, cls) => { const n = document.createElement(tag); n.textContent = text; if (cls) n.className = cls; return n; };

export default function MapView({ items }) {
  const { open, theme } = useApp();
  const box = useRef(null), map = useRef(null), layer = useRef(null);
  useEffect(() => {
    map.current = L.map(box.current, { preferCanvas: true }).setView([58.9, 5.7], 11);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }).addTo(map.current);
    layer.current = L.layerGroup().addTo(map.current);
    return () => map.current.remove();
  }, []);
  useEffect(() => {
    const css = getComputedStyle(document.documentElement);
    layer.current.clearLayers();
    const pts = [];
    const order = { billig: 3, dyr: 2, normal: 1 };
    for (const h of [...items].sort((a, b) => (order[a.level?.lvl] || 0) - (order[b.level?.lvl] || 0))) {
      if (!h.lat || !h.lon) continue;
      const lvl = h.level?.lvl;
      const m = L.circleMarker([h.lat, h.lon], { radius: lvl === "billig" ? 8 : 6, color: "#fff", weight: 2, fillColor: css.getPropertyValue(COLOR[lvl] || "--graa-2").trim(), fillOpacity: 1 });
      m.bindPopup(() => {
        const p = el("div", "", "kartboks");
        p.append(el("b", h.addr), el("span", `${h.sub} · ${num(h.sqm)} m²`), el("span", `${mill(h.total)} · ${num(perSqm(h))} kr/m²`), el("span", lvl ? `${LEVEL[lvl]} (${pct(h.level.diff)})` : "For få å sammenligne med"));
        const b = el("button", "Åpne boligen", "lenke");
        b.onclick = () => open(h.id);
        p.append(b);
        return p;
      });
      m.addTo(layer.current);
      pts.push([h.lat, h.lon]);
    }
    if (pts.length) map.current.fitBounds(pts, { padding: [30, 30], maxZoom: 14 });
  }, [items, theme]);
  const missing = items.filter(h => !h.lat || !h.lon).length;
  return (
    <>
      <ul className="forklaring"><li><i className="billig" />Billig</li><li><i className="normal" />Normal</li><li><i className="dyr" />Dyr</li><li><i />For få å sammenligne med</li>{missing > 0 && <li>{num(missing)} uten kartposisjon vises ikke</li>}</ul>
      <div ref={box} className="kart" />
    </>
  );
}
