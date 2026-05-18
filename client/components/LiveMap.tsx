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
      attribution: '© OpenStreetMap contributors',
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
          background: #10b981;
          border: 3px solid white;
          border-radius: 50%;
          box-shadow: 0 0 0 3px rgba(16,185,129,0.3);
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

  if (!liveLocation) {
    return (
      <div className="h-full flex items-center justify-center bg-gray-800">
        <div className="text-center">
          <div className="text-3xl mb-2">📍</div>
          <p className="text-gray-400 text-sm">Waiting for Walker's location...</p>
        </div>
      </div>
    )
  }

  return <div ref={containerRef} className="h-full w-full" />
}