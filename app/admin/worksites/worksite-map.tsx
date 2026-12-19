"use client";

import { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";

export interface MapSite {
  id: string;
  name: string;
  latitude: number;
  longitude: number;
  radiusMeters: number;
}
export interface MapDraft {
  latitude: number;
  longitude: number;
  radiusMeters: number;
}
export type MapFocus = MapDraft;

export interface WorksiteMapProps {
  sites: MapSite[];
  selectedId: string | null;
  /** Position being created or edited; drawn with a draggable marker. */
  draft: MapDraft | null;
  focus: MapFocus | null;
  onSelect: (id: string) => void;
  /** Present only while the form is open: click or drag sets the position. */
  onPick: ((latitude: number, longitude: number) => void) | null;
}

const THAILAND: L.LatLngTuple = [13.7, 100.9];

function pin(active: boolean) {
  const dot = active ? "size-5 bg-primary" : "size-3.5 bg-slate-500";
  return L.divIcon({
    className: "",
    iconSize: [32, 32],
    iconAnchor: [16, 16],
    html: `<span class="flex size-8 items-center justify-center"><span class="block rounded-full border-2 border-white shadow-md ${dot}"></span></span>`,
  });
}

function circle(at: L.LatLngTuple, radius: number, active: boolean) {
  // CSS classes beat Leaflet's SVG colour attributes, so the theme colour applies.
  return L.circle(at, {
    radius,
    weight: active ? 2 : 1,
    fillOpacity: active ? 0.18 : 0.08,
    interactive: false,
    className: active ? "stroke-primary fill-primary" : "stroke-slate-500 fill-slate-500",
  });
}

export default function WorksiteMap({ sites, selectedId, draft, focus, onSelect, onPick }: WorksiteMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);
  const initialSites = useRef(sites);
  const handlers = useRef({ onSelect, onPick });

  useEffect(() => {
    handlers.current = { onSelect, onPick };
  });

  useEffect(() => {
    const map = L.map(containerRef.current!);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    }).addTo(map);

    const points = initialSites.current.map((s): L.LatLngTuple => [s.latitude, s.longitude]);
    if (points.length > 0) map.fitBounds(L.latLngBounds(points), { padding: [40, 40], maxZoom: 16 });
    else map.setView(THAILAND, 6);

    map.on("click", (event: L.LeafletMouseEvent) => {
      const { lat, lng } = event.latlng.wrap();
      handlers.current.onPick?.(lat, lng);
    });

    layerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    const observer = new ResizeObserver(() => map.invalidateSize());
    observer.observe(containerRef.current!);

    return () => {
      observer.disconnect();
      map.remove();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    const layer = layerRef.current;
    if (!layer) return;
    layer.clearLayers();

    for (const site of sites) {
      const at: L.LatLngTuple = [site.latitude, site.longitude];
      const active = site.id === selectedId;
      const label = document.createElement("span");
      label.textContent = site.name; // never pass user text as an HTML string
      circle(at, site.radiusMeters, active).addTo(layer);
      L.marker(at, { icon: pin(active), title: site.name, zIndexOffset: active ? 500 : 0 })
        .bindTooltip(label)
        .on("click", () => handlers.current.onSelect(site.id))
        .addTo(layer);
    }

    if (draft) {
      const at: L.LatLngTuple = [draft.latitude, draft.longitude];
      const ring = circle(at, draft.radiusMeters, true).addTo(layer);
      const marker = L.marker(at, { icon: pin(true), draggable: true, zIndexOffset: 1000 }).addTo(layer);
      marker.on("drag", () => ring.setLatLng(marker.getLatLng()));
      marker.on("dragend", () => {
        const { lat, lng } = marker.getLatLng().wrap();
        handlers.current.onPick?.(lat, lng);
      });
    }
  }, [sites, selectedId, draft]);

  useEffect(() => {
    if (!focus) return;
    const size = Math.max(focus.radiusMeters * 3, 200);
    mapRef.current?.fitBounds(L.latLng(focus.latitude, focus.longitude).toBounds(size), { maxZoom: 18 });
  }, [focus]);

  // `isolate` keeps Leaflet's z-indexes below dialogs and menus.
  return <div ref={containerRef} className="isolate h-full w-full" aria-label="แผนที่ไซต์งาน" role="region" />;
}
