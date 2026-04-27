"use client";

import { MapContainer, TileLayer, Marker, Popup } from "react-leaflet";

export default function Map() {
  const position: [number, number] = [0.5143, 35.2698]; // Eldoret-ish

  return (
    <MapContainer
      center={position}
      zoom={13}
      scrollWheelZoom
      className="w-full h-full"
    >
      <TileLayer
        attribution="&copy; OpenStreetMap contributors"
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
      />

      <Marker position={position}>
        <Popup>You are here 📍</Popup>
      </Marker>
    </MapContainer>
  );
}