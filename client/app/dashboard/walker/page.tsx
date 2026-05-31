'use client'

import { useState, useCallback, useEffect, useRef } from 'react'
import { useAuthStore } from '@/store/authStore'
import { useSessionStore } from '@/store/sessionStore'
import { useCreateSession, useSession, useEndSession, useRateShadow } from '@/lib/queries'
import { connectSocket, disconnectSocket } from '@/lib/socket'
import dynamic from 'next/dynamic'

const RouteMap = dynamic(() => import('@/components/RouteMap'), { ssr: false })

interface RouteLocation {
  name: string
  lat: number
  lng: number
}

interface BatteryManager extends EventTarget {
  level: number
}

interface DashboardSession {
  id: string
  status: 'PENDING' | 'ACTIVE' | 'COMPLETED' | 'FLAGGED'
  plannedRoute?: {
    start: string
    end: string
    startLat?: number
    startLng?: number
    endLat?: number
    endLng?: number
  }
  shadow?: { id: string; fullName: string } | null
}

export default function WalkerDashboard() {
  const { user, logout } = useAuthStore()
  const { alerts, addAlert, setLiveLocation, clearAlerts } = useSessionStore()

  const [sessionId, setSessionId] = useState<string | null>(null)
  const [gpsError, setGpsError] = useState<string | null>(null)
  const [masked, setMasked] = useState(false)
  const [shadowActive, setShadowActive] = useState(false)
  const [completedSession, setCompletedSession] = useState<DashboardSession | null>(null)
  const [ratingScore, setRatingScore] = useState(5)
  const [ratingFeedback, setRatingFeedback] = useState('')
  const [lastShadowPing, setLastShadowPing] = useState<string | null>(null)
  const [sosSent, setSosSent] = useState(false)
  const [route, setRoute] = useState<{
    start: RouteLocation | null
    destination: RouteLocation | null
  }>({ start: null, destination: null })
  const batteryLevelRef = useRef<number | undefined>(undefined)
  const socketRef = useRef<ReturnType<typeof connectSocket> | null>(null)
  const lastLocationRef = useRef<{ latitude: number; longitude: number } | null>(null)
  const watchIdRef = useRef<number | null>(null)

  const { data: currentSession } = useSession(sessionId) as { data: DashboardSession | undefined }
  const createSession = useCreateSession()
  const endSession = useEndSession()
  const rateShadow = useRateShadow()

  const stopGps = useCallback(() => {
    if (watchIdRef.current === null) return
    navigator.geolocation.clearWatch(watchIdRef.current)
    watchIdRef.current = null
  }, [])

  const handleRouteChange = useCallback((nextRoute: {
    start: RouteLocation | null
    destination: RouteLocation | null
  }) => {
    setRoute(nextRoute)
  }, [])

  useEffect(() => {
    if (currentSession?.status !== 'ACTIVE') return
    const socket = connectSocket()
    socketRef.current = socket
    socket.emit('join_session', { sessionId: currentSession.id })
    if ('Notification' in window && Notification.permission === 'default') {
      void Notification.requestPermission()
    }
    socket.on('shadow_active', (data) => {
      setShadowActive(true)
      setLastShadowPing(data?.timestamp ?? new Date().toISOString())
    })
    socket.on('session_masked', () => {
      setMasked(true)
      if (currentSession.shadow) setCompletedSession(currentSession)
      stopGps()
      disconnectSocket()
    })
    socket.on('attention_ping', (alert) => {
      addAlert(alert)
      navigator.vibrate?.([80, 40, 80])
    })
    socket.on('anomaly_alert', (alert) => {
      addAlert(alert)
      navigator.vibrate?.(alert.priority === 'CRITICAL' ? [180, 80, 180, 80, 260] : [90, 50, 90])
      if ('Notification' in window && Notification.permission === 'granted') {
        new Notification(`SafePath ${alert.type.replace('_', ' ')}`, { body: alert.message })
      }
    })

    const batteryApi = navigator as Navigator & {
      getBattery?: () => Promise<BatteryManager>
    }
    batteryApi.getBattery?.().then((battery) => {
      batteryLevelRef.current = Math.round(battery.level * 100)
      socket.emit('device_status', {
        sessionId: currentSession.id,
        batteryLevel: batteryLevelRef.current,
      })
      battery.addEventListener('levelchange', () => {
        batteryLevelRef.current = Math.round(battery.level * 100)
        socket.emit('device_status', {
          sessionId: currentSession.id,
          batteryLevel: batteryLevelRef.current,
        })
      })
    }).catch(() => {})

    if (navigator.geolocation) {
      const id = navigator.geolocation.watchPosition(
        (pos) => {
          const location = {
            latitude: pos.coords.latitude,
            longitude: pos.coords.longitude,
            accuracy: pos.coords.accuracy,
            timestamp: new Date().toISOString(),
          }
          setGpsError(null)
          setLiveLocation(location)
          lastLocationRef.current = {
            latitude: location.latitude,
            longitude: location.longitude,
          }
          socket.emit('location_update', {
            sessionId: currentSession.id,
            ...location,
            batteryLevel: batteryLevelRef.current,
          })
        },
        (err) => setGpsError(err.message),
        { enableHighAccuracy: true, maximumAge: 3000, timeout: 10000 },
      )
      watchIdRef.current = id
    } else {
      window.setTimeout(() => setGpsError('Geolocation not supported'), 0)
    }

    return () => {
      socket.off('shadow_active')
      socket.off('session_masked')
      socket.off('attention_ping')
      socket.off('anomaly_alert')
      stopGps()
      socketRef.current = null
    }
  }, [addAlert, currentSession, setLiveLocation, stopGps])

  const handleCreateSession = async () => {
    if (!route.start || !route.destination) return
    const session = await createSession.mutateAsync({
      start: route.start.name,
      end: route.destination.name,
      startLat: route.start.lat,
      startLng: route.start.lng,
      endLat: route.destination.lat,
      endLng: route.destination.lng,
    })
    setSessionId(session.id)
  }

  const handleEndSession = async () => {
    if (!sessionId) return
    const sessionToRate = currentSession
    stopGps()
    disconnectSocket()
    await endSession.mutateAsync(sessionId)
    clearAlerts()
    setSessionId(null)
    setMasked(false)
    setShadowActive(false)
    setSosSent(false)
    if (sessionToRate?.shadow) setCompletedSession(sessionToRate)
  }

  const handleSos = () => {
    if (!sessionId || !socketRef.current) return
    setSosSent(true)
    navigator.vibrate?.([220, 80, 220, 80, 320])
    socketRef.current.emit('sos_trigger', {
      sessionId,
      latitude: lastLocationRef.current?.latitude,
      longitude: lastLocationRef.current?.longitude,
    })
    addAlert({
      type: 'SOS_TRIGGER',
      message: 'SOS sent to your Shadow. Dispatch escalation is now flagged.',
      priority: 'CRITICAL',
      timestamp: new Date().toISOString(),
    })
  }

  const handleRateShadow = async () => {
    if (!completedSession) return
    await rateShadow.mutateAsync({
      sessionId: completedSession.id,
      score: ratingScore,
      feedback: ratingFeedback.trim() || undefined,
    })
    setCompletedSession(null)
    setRatingScore(5)
    setRatingFeedback('')
  }

  if (!user) return null

  const isPending = currentSession?.status === 'PENDING'
  const isActive = currentSession?.status === 'ACTIVE'

  return (
    <div className="h-screen flex flex-col bg-[#080b10] overflow-hidden text-slate-50">

      {/* Map — always fullscreen */}
      <div className="flex-1 relative">
        <RouteMap
          planningMode={!sessionId && !masked}
          onRouteChange={handleRouteChange}
          onRouteReady={handleRouteChange}
          trackingMode={isActive}
          plannedRoute={currentSession?.plannedRoute}
        />

        {/* Top right — user badge */}
        <div className="absolute top-4 left-4 right-4 z-[1000] flex flex-wrap items-start justify-between gap-3 pointer-events-none">
          <div className="bg-slate-950/90 backdrop-blur-md rounded-md px-[clamp(0.75rem,2vw,1rem)] py-3 border border-slate-700/60 shadow-2xl pointer-events-auto">
            <div className="flex items-center gap-3">
              <div className="h-8 w-8 rounded-md border border-cyan-300/30 bg-cyan-300/10 flex items-center justify-center text-[10px] font-semibold text-cyan-200">
                SP
              </div>
              <div>
                <p className="text-xs font-semibold tracking-[0.16em] uppercase text-slate-400">Walker</p>
                <p className="text-white text-sm font-semibold leading-tight">{user.fullName}</p>
              </div>
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2 pointer-events-auto">
            <div className="bg-slate-950/90 backdrop-blur-md rounded-md px-3 py-2 border border-slate-700/60">
              <p className="text-[10px] uppercase tracking-[0.16em] text-slate-500">Trust</p>
              <p className="text-cyan-200 text-sm font-semibold">{user.trustScore}/10</p>
            </div>
            <button
              onClick={logout}
              className="bg-slate-950/90 backdrop-blur-md border border-slate-700/60 text-slate-300 hover:text-white hover:border-slate-500 text-xs font-semibold px-3 py-3 rounded-md transition-colors"
            >
              Sign out
            </button>
          </div>
        </div>

        {/* Anomaly alerts */}
        {alerts.length > 0 && (
          <div className="absolute top-[clamp(5.5rem,14vh,7rem)] left-4 right-4 z-[1000] mx-auto max-w-2xl space-y-2">
            {alerts.map((alert, i) => (
              <div key={i} className="bg-red-950/92 backdrop-blur-md rounded-md p-4 flex items-start gap-3 shadow-2xl border border-red-400/30">
                <span className="mt-1 h-2.5 w-2.5 rounded-full bg-red-300 shrink-0" />
                <div>
                  <p className="text-white font-semibold text-sm">{alert.type.replace('_', ' ')}</p>
                  <p className="text-red-100/80 text-xs mt-0.5">{alert.message}</p>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Privacy mask overlay */}
        {masked && (
          <div className="absolute inset-0 z-[2000] flex items-end justify-center pb-8 bg-slate-950/70 backdrop-blur-sm">
            <div className="bg-slate-950 rounded-md p-8 text-center mx-6 shadow-2xl border border-slate-700/70 w-full max-w-sm">
              <div className="w-16 h-1 bg-cyan-300 mx-auto mb-6 rounded-full" />
              <p className="text-white font-bold text-lg">Almost home</p>
              <p className="text-slate-400 text-sm mt-2 leading-relaxed">
                Tracking stopped 100m before your destination to protect your privacy.
              </p>
              <button
                onClick={handleEndSession}
                className="mt-6 w-full bg-cyan-300 hover:bg-cyan-200 text-slate-950 font-semibold rounded-md py-3.5 text-sm transition-colors"
              >
                End journey
              </button>
            </div>
          </div>
        )}

        {completedSession?.shadow && !masked && (
          <div className="absolute inset-0 z-[2000] flex items-end justify-center pb-8 bg-slate-950/70 backdrop-blur-sm">
            <div className="bg-slate-950 rounded-md p-6 mx-6 shadow-2xl border border-slate-700/70 w-full max-w-sm">
              <p className="text-white font-bold text-lg">Rate your Shadow</p>
              <p className="text-slate-400 text-sm mt-1">
                How safe did {completedSession.shadow.fullName} make this journey feel?
              </p>

              <div className="mt-5">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-slate-400 text-xs">Trust score</span>
                  <span className="text-cyan-200 text-sm font-semibold">{ratingScore}/10</span>
                </div>
                <input
                  type="range"
                  min="1"
                  max="10"
                  value={ratingScore}
                  onChange={(e) => setRatingScore(Number(e.target.value))}
                  className="w-full accent-cyan-300"
                />
              </div>

              <textarea
                value={ratingFeedback}
                onChange={(e) => setRatingFeedback(e.target.value)}
                placeholder="Optional feedback"
                className="mt-4 w-full h-24 bg-slate-900 border border-slate-700 rounded-md px-4 py-3 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-cyan-300 resize-none"
              />

              <button
                onClick={handleRateShadow}
                disabled={rateShadow.isPending}
                className="mt-4 w-full bg-cyan-300 hover:bg-cyan-200 disabled:bg-slate-700 disabled:text-slate-400 text-slate-950 font-semibold rounded-md py-3.5 text-sm transition-colors"
              >
                {rateShadow.isPending ? 'Saving rating...' : 'Submit rating'}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Bottom action panel */}
      <div className="bg-slate-950 border-t border-slate-800/90 px-[clamp(1rem,3vw,1.5rem)] py-[clamp(0.75rem,2vw,1rem)] safe-area-bottom">

        {/* Planning mode */}
        {!sessionId && !masked && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <p className="text-slate-400 text-xs">
                {!route.start && !route.destination
                  ? 'Search your start and destination above'
                  : !route.start
                  ? 'Now set your starting point'
                  : !route.destination
                  ? 'Now set your destination'
                  : 'Route ready — request a Shadow'}
              </p>
              {route.start && route.destination && (
                <span className="text-cyan-200 text-xs font-semibold">Ready</span>
              )}
            </div>
            <button
              onClick={handleCreateSession}
              disabled={createSession.isPending || !route.start || !route.destination}
              className="w-full bg-cyan-300 hover:bg-cyan-200 active:scale-[0.99] disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 font-semibold rounded-md py-4 text-sm transition-all"
            >
              {createSession.isPending ? (
                <span className="flex items-center justify-center gap-2">
                  <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  Finding a Shadow...
                </span>
              ) : (
                'Request a Shadow'
              )}
            </button>
          </div>
        )}

        {/* Pending */}
        {isPending && (
          <div className="flex items-center gap-4">
            <div className="w-11 h-11 rounded-md bg-amber-300/10 border border-amber-300/20 flex items-center justify-center shrink-0">
              <div className="h-2.5 w-2.5 rounded-full bg-amber-300 animate-pulse" />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-white text-sm font-semibold">Waiting for a Shadow</p>
              <p className="text-slate-400 text-xs truncate mt-0.5">
                {currentSession.plannedRoute?.start} → {currentSession.plannedRoute?.end}
              </p>
            </div>
            <button
              onClick={handleEndSession}
              className="shrink-0 bg-red-500/10 border border-red-500/20 text-red-300 hover:text-red-200 text-xs font-semibold px-3 py-2 rounded-md transition-colors"
            >
              Cancel
            </button>
          </div>
        )}

        {/* Active */}
        {isActive && !masked && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-md bg-cyan-300/10 border border-cyan-300/20 flex items-center justify-center shrink-0">
                  <div className="h-2.5 w-2.5 rounded-full bg-cyan-300 animate-pulse" />
                </div>
                <div>
                  <p className="text-white text-sm font-semibold">
                    {currentSession.shadow?.fullName ?? 'Shadow'} is watching
                  </p>
                  <p className="text-gray-400 text-xs mt-0.5">
                    {shadowActive
                      ? `Active now${lastShadowPing ? ` - ${new Date(lastShadowPing).toLocaleTimeString()}` : ''}`
                      : 'Connected'}
                  </p>
                </div>
              </div>
              {shadowActive && (
                <div className="w-2.5 h-2.5 rounded-full bg-cyan-300 animate-pulse" />
              )}
            </div>
            {gpsError && (
              <div className="bg-red-500/10 border border-red-500/20 rounded-md px-3 py-2">
                <p className="text-red-300 text-xs">GPS issue: {gpsError}</p>
              </div>
            )}
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_1fr]">
              <button
                onClick={handleSos}
                disabled={sosSent}
                className="w-full bg-red-500 hover:bg-red-400 active:scale-[0.99] disabled:bg-red-950 disabled:text-red-300 border border-red-300/35 text-white font-semibold rounded-md py-3.5 text-sm transition-all"
              >
                {sosSent ? 'SOS sent' : 'Trigger SOS'}
              </button>
              <button
                onClick={handleEndSession}
                className="w-full bg-red-500/10 hover:bg-red-500/20 active:scale-[0.99] border border-red-500/25 text-red-300 font-semibold rounded-md py-3.5 text-sm transition-all"
              >
                End journey
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
