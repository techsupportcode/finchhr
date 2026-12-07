"use client";

import "leaflet/dist/leaflet.css";
import type { LatLngExpression, LeafletMouseEvent } from "leaflet";
import { useEffect } from "react";
import { Circle, CircleMarker, MapContainer, TileLayer, useMap, useMapEvents } from "react-leaflet";

const LAGOS: LatLngExpression = [6.5244, 3.3792];

function ClickToPin({ onPick }: { onPick: (lat: number, lng: number) => void }) {
  useMapEvents({
    click(e: LeafletMouseEvent) {
      onPick(Number(e.latlng.lat.toFixed(6)), Number(e.latlng.lng.toFixed(6)));
    },
  });
  return null;
}

function Follow({ lat, lng }: { lat: number | null; lng: number | null }) {
  const map = useMap();
  useEffect(() => {
    if (lat != null && lng != null) map.setView([lat, lng], Math.max(map.getZoom(), 17), { animate: true });
  }, [lat, lng, map]);
  return null;
}

/** Click the map to drop the building's pin. The shaded circle is the clock-in area. */
export default function MapPicker({
  lat,
  lng,
  radius,
  onPick,
}: {
  lat: number | null;
  lng: number | null;
  radius: number;
  onPick: (lat: number, lng: number) => void;
}) {
  const has = lat != null && lng != null;
  return (
    <MapContainer center={has ? [lat, lng] : LAGOS} zoom={has ? 17 : 11} className="h-full w-full" scrollWheelZoom>
      <TileLayer attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" maxZoom={19} />
      <ClickToPin onPick={onPick} />
      <Follow lat={lat} lng={lng} />
      {has ? (
        <>
          <Circle center={[lat, lng]} radius={radius} pathOptions={{ color: "#0B7FC1", weight: 2, fillOpacity: 0.12 }} />
          <CircleMarker center={[lat, lng]} radius={7} pathOptions={{ color: "#ffffff", weight: 2, fillColor: "#0B7FC1", fillOpacity: 1 }} />
        </>
      ) : null}
    </MapContainer>
  );
}
