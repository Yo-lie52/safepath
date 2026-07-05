'use client'

import { useEffect, useRef } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'

interface Props {
  liveLocation: {
    latitude: number
    longitude: number
    accuracy?: number
    timestamp: string
  } | null
  locationHistory: {
    latitude: number
    longitude: number
    timestamp: string
  }[]
}

export default function LiveMap({ liveLocation, locationHistory }: Props) {
  const mapRef = useRef<L.Map | null>(null)
  const markerRef = useRef<L.Marker | null>(null)
  const polylineRef = useRef<L.Polyline | null>(null)
  const containerRef = useRef<HTMLDivElement>(null)

  // Initialize map
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return

    mapRef.current = L.map(containerRef.current, {
      center: [-1.2921, 36.8219], // Nairobi default
      zoom: 15,
      zoomControl: true,
    })

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: 'OpenStreetMap',
    }).addTo(mapRef.current)

    return () => {
      mapRef.current?.remove()
      mapRef.current = null
    }
  }, [])

  // Update marker and polyline when location changes
  useEffect(() => {
    if (!mapRef.current || !liveLocation) return

    const latlng: L.LatLngExpression = [liveLocation.latitude, liveLocation.longitude]

    // Update or create marker
    if (markerRef.current) {
      markerRef.current.setLatLng(latlng)
    } else {
      const icon = L.divIcon({
        className: '',
        html: `<div style="
          width: 16px; height: 16px;
          background: #6ee7b7;
          border: 3px solid white;
          border-radius: 50%;
          box-shadow: 0 0 0 3px rgba(103,232,249,0.25);
        "></div>`,
        iconSize: [16, 16],
        iconAnchor: [8, 8],
      })
      markerRef.current = L.marker(latlng, { icon }).addTo(mapRef.current)
    }

    // Update polyline trail
    const points: L.LatLngExpression[] = locationHistory.map(p => [p.latitude, p.longitude])
    if (polylineRef.current) {
      polylineRef.current.setLatLngs(points)
    } else if (points.length > 1) {
      polylineRef.current = L.polyline(points, {
        color: '#10b981',
        weight: 3,
        opacity: 0.7,
      }).addTo(mapRef.current)
    }

    // Pan map to follow walker
    mapRef.current.panTo(latlng)
  }, [liveLocation, locationHistory])

  return (
    <div className="relative h-full w-full">
      <div ref={containerRef} className="h-full w-full" />
      {!liveLocation ? (
        <div className="absolute inset-0 z-[500] flex items-center justify-center bg-[var(--surface)]">
          <div className="text-center">
            <div className="mx-auto mb-4 h-9 w-9 rounded-full border border-[color:rgb(110_231_183/0.40)] bg-[color:rgb(110_231_183/0.10)] animate-pulse" />
            <p className="text-[var(--muted)] text-sm">Waiting for Walker location...</p>
          </div>
        </div>
      ) : (
        <div className="absolute bottom-4 left-4 right-4 z-[500] rounded-md border border-[color:rgb(55_65_81/0.60)] bg-[color:rgb(31_41_55/0.90)] px-4 py-3 backdrop-blur">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="h-2 w-2 rounded-full bg-[var(--primary)] animate-pulse" />
              <span className="text-sm font-semibold text-[var(--text)]">Live map shadow view</span>
            </div>
            <span className="text-xs text-[var(--muted)]">
              {new Date(liveLocation.timestamp).toLocaleTimeString()}
              {liveLocation.accuracy ? ` - ${Math.round(liveLocation.accuracy)}m GPS` : ''}
            </span>
          </div>
        </div>
      )}
    </div>
  )
}
