'use client'

import { useEffect, useRef, useState } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import LocationSearch from './LocationSearch'

interface LocationPoint {
  name: string
  lat: number
  lng: number
}

interface LivePoint {
  latitude: number
  longitude: number
  accuracy?: number
  timestamp: string
}

interface Props {
  planningMode?: boolean
  onRouteChange?: (route: { start: LocationPoint | null; destination: LocationPoint | null; routePath?: [number, number][] }) => void
  onRouteReady?: (route: { start: LocationPoint; destination: LocationPoint; routePath?: [number, number][] }) => void
  trackingMode?: boolean
  liveLocation?: LivePoint | null
  locationHistory?: LivePoint[]
  plannedRoute?: {
    start: string
    end: string
    startLat?: number
    startLng?: number
    endLat?: number
    endLng?: number
    routePath?: [number, number][]
  }
}

const walkerIcon = () => L.divIcon({
  className: '',
  html: `
    <div style="position:relative;width:24px;height:24px;">
      <div style="
        position:absolute;inset:0;
        background:rgba(16,185,129,0.3);
        border:2px solid #10b981;
        border-radius:50%;
        animation:ripple 1.5s ease-out infinite;
      "></div>
      <div style="
        position:absolute;top:50%;left:50%;
        transform:translate(-50%,-50%);
        width:12px;height:12px;
        background:#10b981;
        border:2.5px solid white;
        border-radius:50%;
        box-shadow:0 2px 6px rgba(0,0,0,0.4);
      "></div>
    </div>
    <style>
      @keyframes ripple{
        0%{transform:scale(1);opacity:1}
        100%{transform:scale(2.5);opacity:0}
      }
    </style>`,
  iconSize: [24, 24],
  iconAnchor: [12, 12],
})

const pinIcon = (color: string, label: string) => L.divIcon({
  className: '',
  html: `
    <div style="display:flex;flex-direction:column;align-items:center;">
      <div style="
        width:30px;height:30px;
        background:${color};
        border:2px solid white;
        border-radius:8px;
        display:flex;align-items:center;justify-content:center;
        box-shadow:0 3px 10px rgba(0,0,0,0.35);
        color:#273449;
        font-size:11px;
        font-weight:800;
        letter-spacing:0;
      ">
        ${label}
      </div>
    </div>`,
  iconSize: [30, 30],
  iconAnchor: [15, 15],
})

const myLocationIcon = () => L.divIcon({
  className: '',
  html: `
    <div style="position:relative;width:20px;height:20px;">
      <div style="
        position:absolute;inset:0;
        background:rgba(59,130,246,0.25);
        border:2px solid #3b82f6;
        border-radius:50%;
        animation:pulse 2s ease-in-out infinite;
      "></div>
      <div style="
        position:absolute;top:50%;left:50%;
        transform:translate(-50%,-50%);
        width:9px;height:9px;
        background:#3b82f6;
        border:2px solid white;
        border-radius:50%;
        box-shadow:0 1px 4px rgba(0,0,0,0.3);
      "></div>
    </div>
    <style>
      @keyframes pulse{
        0%,100%{transform:scale(1);opacity:1}
        50%{transform:scale(1.6);opacity:0.5}
      }
    </style>`,
  iconSize: [20, 20],
  iconAnchor: [10, 10],
})

export default function RouteMap({
  planningMode = false,
  onRouteChange,
  onRouteReady,
  trackingMode = false,
  liveLocation,
  locationHistory = [],
  plannedRoute,
}: Props) {
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<L.Map | null>(null)
  const startMarkerRef = useRef<L.Marker | null>(null)
  const destMarkerRef = useRef<L.Marker | null>(null)
  const walkerMarkerRef = useRef<L.Marker | null>(null)
  const routeLineRef = useRef<L.Polyline | null>(null)
  const trailRef = useRef<L.Polyline | null>(null)
  const myLocationRef = useRef<L.Marker | null>(null)

  const [start, setStart] = useState<LocationPoint | null>(null)
  const [destination, setDestination] = useState<LocationPoint | null>(null)
  const [myLocation, setMyLocation] = useState<{ lat: number; lng: number } | null>(null)
  const [locationStatus, setLocationStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle')
  const [locationMessage, setLocationMessage] = useState('Use phone GPS for your start point')
  const [routePath, setRoutePath] = useState<[number, number][]>([])

  const setCurrentLocation = async (lat: number, lng: number) => {
    const fallbackName = 'My current location'
    let name = fallbackName
    try {
      const res = await fetch(
        `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}&zoom=18&addressdetails=1`,
        { headers: { 'Accept-Language': 'en' } },
      )
      const data = await res.json()
      const displayName = typeof data?.display_name === 'string' ? data.display_name : ''
      name = displayName.split(',').slice(0, 3).join(',').trim() || fallbackName
    } catch {
      name = fallbackName
    }

    const next = { name, lat, lng }
    setMyLocation({ lat, lng })
    setStart(next)
    setLocationStatus('ready')
    setLocationMessage('Current location set as start')
    mapRef.current?.setView([lat, lng], 16)
    if (myLocationRef.current) {
      myLocationRef.current.setLatLng([lat, lng])
    } else if (mapRef.current) {
      myLocationRef.current = L.marker([lat, lng], { icon: myLocationIcon() })
        .addTo(mapRef.current)
        .bindPopup('You are here')
    }
  }

  const requestCurrentLocation = () => {
    if (!navigator.geolocation) {
      setLocationStatus('error')
      setLocationMessage('GPS is not supported on this device')
      return
    }
    setLocationStatus('loading')
    setLocationMessage('Getting GPS fix...')
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const { latitude: lat, longitude: lng } = pos.coords
        void setCurrentLocation(lat, lng)
      },
      (error) => {
        setLocationStatus('error')
        setLocationMessage(`GPS: ${error.message}`)
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 3000 },
    )
  }

  // Init map
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return

    mapRef.current = L.map(containerRef.current, {
      center: [-1.2921, 36.8219],
      zoom: 14,
      zoomControl: false,
    })

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: 'OpenStreetMap',
      maxZoom: 19,
    }).addTo(mapRef.current)

    L.control.zoom({ position: 'bottomright' }).addTo(mapRef.current)

    return () => {
      mapRef.current?.remove()
      mapRef.current = null
    }
  }, [])

  // Start marker
  useEffect(() => {
    if (!mapRef.current) return
    if (!start) {
      startMarkerRef.current?.remove()
      startMarkerRef.current = null
      return
    }
    const ll: L.LatLngExpression = [start.lat, start.lng]
    if (startMarkerRef.current) {
      startMarkerRef.current.setLatLng(ll)
    } else {
      startMarkerRef.current = L.marker(ll, { icon: pinIcon('#6ee7b7', 'S') })
        .addTo(mapRef.current)
        .bindPopup(`<b>Start</b><br/>${start.name}`)
        .openPopup()
    }
    if (!destination) mapRef.current.panTo(ll, { animate: true })
  }, [start, destination])

  // Destination marker
  useEffect(() => {
    if (!mapRef.current) return
    if (!destination) {
      destMarkerRef.current?.remove()
      destMarkerRef.current = null
      return
    }
    const ll: L.LatLngExpression = [destination.lat, destination.lng]
    if (destMarkerRef.current) {
      destMarkerRef.current.setLatLng(ll)
    } else {
      destMarkerRef.current = L.marker(ll, { icon: pinIcon('#fb7185', 'D') })
        .addTo(mapRef.current)
        .bindPopup(`<b>Destination</b><br/>${destination.name}`)
        .openPopup()
    }
  }, [destination])

  // Fetch a walkable route when planning. Falls back to a straight line.
  useEffect(() => {
    if (!start || !destination) {
      window.setTimeout(() => setRoutePath([]), 0)
      return
    }

    const controller = new AbortController()
    const fetchRoute = async () => {
      try {
        const url = `https://routing.openstreetmap.de/routed-foot/route/v1/foot/${start.lng},${start.lat};${destination.lng},${destination.lat}?overview=full&geometries=geojson`
        const res = await fetch(url, { signal: controller.signal })
        const data = await res.json()
        const coordinates = data?.routes?.[0]?.geometry?.coordinates
        if (Array.isArray(coordinates)) {
          setRoutePath(coordinates.map(([lng, lat]: [number, number]) => [lat, lng]))
        } else {
          setRoutePath([])
        }
      } catch {
        if (!controller.signal.aborted) setRoutePath([])
      }
    }

    void fetchRoute()
    return () => controller.abort()
  }, [start, destination])

  // Route line between start and destination
  useEffect(() => {
    onRouteChange?.({ start, destination, routePath })
    if (!mapRef.current) return
    if (!start || !destination) {
      routeLineRef.current?.remove()
      routeLineRef.current = null
      return
    }
    const points: L.LatLngExpression[] = routePath.length > 1 ? routePath : [
      [start.lat, start.lng],
      [destination.lat, destination.lng],
    ]
    if (routeLineRef.current) {
      routeLineRef.current.setLatLngs(points)
    } else {
      routeLineRef.current = L.polyline(points, {
        color: '#10b981',
        weight: 4,
        dashArray: '10 8',
        opacity: 0.85,
      }).addTo(mapRef.current)
    }
    mapRef.current.fitBounds(L.latLngBounds(points), { padding: [90, 90] })
    onRouteReady?.({ start, destination, routePath })
  }, [start, destination, routePath, onRouteChange, onRouteReady])

  // Live walker marker (tracking mode)
  useEffect(() => {
    if (!mapRef.current || !liveLocation) return
    const ll: L.LatLngExpression = [liveLocation.latitude, liveLocation.longitude]
    if (walkerMarkerRef.current) {
      walkerMarkerRef.current.setLatLng(ll)
    } else {
      walkerMarkerRef.current = L.marker(ll, { icon: walkerIcon() })
        .addTo(mapRef.current)
        .bindPopup('Walker')
    }
    mapRef.current.panTo(ll, { animate: true, duration: 0.8 })
  }, [liveLocation])

  // Trail polyline
  useEffect(() => {
    if (!mapRef.current || locationHistory.length < 2) return
    const points: L.LatLngExpression[] = locationHistory.map(p => [p.latitude, p.longitude])
    if (trailRef.current) {
      trailRef.current.setLatLngs(points)
    } else {
      trailRef.current = L.polyline(points, {
        color: '#10b981',
        weight: 4,
        opacity: 0.65,
      }).addTo(mapRef.current)
    }
  }, [locationHistory])

  // Planned route markers in tracking mode
  useEffect(() => {
    if (!mapRef.current || !plannedRoute?.startLat) return
    const plannedPoints = plannedRoute.routePath?.length
      ? plannedRoute.routePath
      : plannedRoute.endLat && plannedRoute.endLng
      ? [
          [plannedRoute.startLat, plannedRoute.startLng!],
          [plannedRoute.endLat, plannedRoute.endLng],
        ] as [number, number][]
      : []

    if (plannedPoints.length > 1) {
      L.polyline(plannedPoints, {
        color: '#10b981',
        weight: 4,
        dashArray: '10 8',
        opacity: 0.8,
      }).addTo(mapRef.current)
      mapRef.current.fitBounds(L.latLngBounds(plannedPoints), { padding: [80, 80] })
    }

    L.marker([plannedRoute.startLat!, plannedRoute.startLng!], {
      icon: pinIcon('#6ee7b7', 'S'),
    }).addTo(mapRef.current).bindPopup(`Start: ${plannedRoute.start}`)
    L.marker([plannedRoute.endLat!, plannedRoute.endLng!], {
      icon: pinIcon('#fb7185', 'D'),
    }).addTo(mapRef.current).bindPopup(`End: ${plannedRoute.end}`)
  }, [plannedRoute])

  return (
    <div className="relative w-full h-full">
      <div ref={containerRef} className="w-full h-full" />

      {/* Floating search bars — planning mode */}
      {planningMode && (
        <div className="absolute top-4 left-4 right-4 z-[1000] mx-auto w-[min(100%-2rem,44rem)] space-y-2">
          <LocationSearch
            key={`start-${start?.name ?? 'empty'}`}
            label="Starting point"
            placeholder="Where are you starting from?"
            value={start?.name ?? ''}
            onSelect={(loc) => setStart(loc)}
            onClear={() => setStart(null)}
            action={{
              label: locationStatus === 'loading' ? 'Getting...' : 'GPS',
              message: locationMessage,
              status: locationStatus,
              disabled: locationStatus === 'loading',
              onClick: () => {
                if (myLocation) {
                  void setCurrentLocation(myLocation.lat, myLocation.lng)
                } else {
                  requestCurrentLocation()
                }
              },
            }}
          />
          <LocationSearch
            key={`destination-${destination?.name ?? 'empty'}`}
            label="Destination"
            placeholder="Where are you going?"
            value={destination?.name ?? ''}
            onSelect={(loc) => setDestination(loc)}
            onClear={() => setDestination(null)}
          />
        </div>
      )}

      {/* Live tracking status bar */}
      {trackingMode && liveLocation && (
        <div className="absolute bottom-4 left-4 right-4 z-[1000]">
          <div className="bg-[color:rgb(31_41_55/0.90)] backdrop-blur-md rounded-md px-4 py-3 flex flex-wrap items-center justify-between gap-2 border border-[color:rgb(55_65_81/0.60)]">
            <div className="flex items-center gap-2">
              <div className="w-2 h-2 bg-[var(--primary)] rounded-full animate-pulse" />
              <span className="text-[var(--text)] text-sm font-medium">Live tracking</span>
            </div>
            <span className="text-[var(--muted)] text-xs font-mono">
              {new Date(liveLocation.timestamp).toLocaleTimeString()}
            </span>
          </div>
        </div>
      )}

      {/* Waiting for walker */}
      {trackingMode && !liveLocation && (
        <div className="absolute inset-0 flex items-center justify-center z-[500] pointer-events-none">
          <div className="bg-[color:rgb(31_41_55/0.90)] backdrop-blur-md rounded-md px-8 py-6 text-center border border-[color:rgb(55_65_81/0.60)]">
            <div className="mx-auto mb-4 h-9 w-9 rounded-full border border-[color:rgb(110_231_183/0.40)] bg-[color:rgb(110_231_183/0.10)]" />
            <p className="text-[var(--text)] text-sm font-medium">Waiting for Walker</p>
            <p className="text-[var(--muted)] text-xs mt-1">Location appears when journey starts</p>
          </div>
        </div>
      )}
    </div>
  )
}
