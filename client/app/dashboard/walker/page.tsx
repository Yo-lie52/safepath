'use client'

import { useState, useCallback, useEffect, useRef } from 'react'
import { useAuthStore } from '@/store/authStore'
import { useSessionStore } from '@/store/sessionStore'
import {
  useActiveSession,
  useCreateSession,
  useEmergencyContacts,
  useMySessions,
  useSaveEmergencyContacts,
  useSession,
  useEndSession,
  useRateShadow,
} from '@/lib/queries'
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
  createdAt?: string
  plannedRoute?: {
    start: string
    end: string
    startLat?: number
    startLng?: number
    endLat?: number
    endLng?: number
    routePath?: [number, number][]
  }
  shadow?: { id: string; fullName: string } | null
  locationLogs?: { latitude: number; longitude: number; accuracy?: number; recordedAt: string }[]
  messages?: { id: string; senderId: string; message: string; createdAt?: string; timestamp?: string }[]
}

interface EmergencyContact {
  id?: string
  name: string
  phone: string
  email?: string
}

const gpsErrorMessage = (error: GeolocationPositionError) => {
  if (error.code === error.TIMEOUT) {
    return 'GPS timed out. Showing your selected start point until live GPS connects.'
  }
  if (error.code === error.PERMISSION_DENIED) {
    return 'Location permission denied. Allow location access to send live updates.'
  }
  if (error.code === error.POSITION_UNAVAILABLE) {
    return 'GPS position unavailable. Showing your selected start point until live GPS connects.'
  }
  return error.message || 'GPS is not available right now.'
}

export default function WalkerDashboard() {
  const { user, logout } = useAuthStore()
  const { alerts, addAlert, liveLocation, setLiveLocation, locationHistory, clearAlerts } = useSessionStore()

  const [sessionId, setSessionId] = useState<string | null>(null)
  const [gpsError, setGpsError] = useState<string | null>(null)
  const [masked, setMasked] = useState(false)
  const [shadowActive, setShadowActive] = useState(false)
  const [completedSession, setCompletedSession] = useState<DashboardSession | null>(null)
  const [ratingScore, setRatingScore] = useState(5)
  const [ratingFeedback, setRatingFeedback] = useState('')
  const [contactsOpen, setContactsOpen] = useState(false)
  const [contactDrafts, setContactDrafts] = useState<EmergencyContact[]>([
    { name: '', phone: '', email: '' },
  ])
  const [messages, setMessages] = useState<DashboardSession['messages']>([])
  const [lastShadowPing, setLastShadowPing] = useState<string | null>(null)
  const [sosSent, setSosSent] = useState(false)
  const [route, setRoute] = useState<{
    start: RouteLocation | null
    destination: RouteLocation | null
    routePath?: [number, number][]
  }>({ start: null, destination: null })
  const batteryLevelRef = useRef<number | undefined>(undefined)
  const socketRef = useRef<ReturnType<typeof connectSocket> | null>(null)
  const lastLocationRef = useRef<{ latitude: number; longitude: number } | null>(null)
  const watchIdRef = useRef<number | null>(null)
  const endedSessionIdsRef = useRef(new Set<string>())

  const { data: currentSession } = useSession(sessionId) as { data: DashboardSession | undefined }
  const { data: activeSession } = useActiveSession() as { data: DashboardSession | null | undefined }
  const { data: emergencyContacts = [] } = useEmergencyContacts() as { data: EmergencyContact[] }
  const { data: sessionHistory = [] } = useMySessions() as { data: DashboardSession[] }
  const createSession = useCreateSession()
  const endSession = useEndSession()
  const rateShadow = useRateShadow()
  const saveEmergencyContacts = useSaveEmergencyContacts()

  const stopGps = useCallback(() => {
    if (watchIdRef.current === null) return
    navigator.geolocation.clearWatch(watchIdRef.current)
    watchIdRef.current = null
  }, [])

  const handleRouteChange = useCallback((nextRoute: {
    start: RouteLocation | null
    destination: RouteLocation | null
    routePath?: [number, number][]
  }) => {
    setRoute(nextRoute)
  }, [])

  useEffect(() => {
    if (!sessionId && activeSession?.id && !endedSessionIdsRef.current.has(activeSession.id)) {
      window.setTimeout(() => {
        if (endedSessionIdsRef.current.has(activeSession.id)) return
        setSessionId(activeSession.id)
        setMessages(activeSession.messages ?? [])
        const lastLog = activeSession.locationLogs?.at(-1)
        if (lastLog) {
          setLiveLocation({
            latitude: lastLog.latitude,
            longitude: lastLog.longitude,
            accuracy: lastLog.accuracy,
            timestamp: lastLog.recordedAt,
          })
        }
      }, 0)
    }
  }, [activeSession, sessionId, setLiveLocation])

  useEffect(() => {
    if (emergencyContacts.length) {
      window.setTimeout(() => setContactDrafts(emergencyContacts), 0)
    }
  }, [emergencyContacts])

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
    socket.on('quick_message', (message) => {
      setMessages((current) => [...(current ?? []), message].slice(-20))
      addAlert({
        type: 'ATTENTION_PING',
        message: message.message,
        priority: 'MEDIUM',
        timestamp: message.timestamp ?? new Date().toISOString(),
      })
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

    const publishLocation = (location: {
      latitude: number
      longitude: number
      accuracy?: number
      timestamp: string
    }) => {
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
    }

    const startLat = currentSession.plannedRoute?.startLat
    const startLng = currentSession.plannedRoute?.startLng
    if (typeof startLat === 'number' && typeof startLng === 'number') {
      publishLocation({
        latitude: startLat,
        longitude: startLng,
        accuracy: 0,
        timestamp: new Date().toISOString(),
      })
    }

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
          publishLocation(location)
        },
        (err) => setGpsError(gpsErrorMessage(err)),
        { enableHighAccuracy: false, maximumAge: 10000, timeout: 30000 },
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
      socket.off('quick_message')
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
      routePath: route.routePath,
    })
    setSessionId(session.id)
  }

  const handleEndSession = async () => {
    const activeSessionId = sessionId ?? activeSession?.id ?? currentSession?.id
    if (!activeSessionId) return
    const sessionToRate = currentSession ?? activeSession ?? null
    stopGps()
    disconnectSocket()
    await endSession.mutateAsync(activeSessionId)
    endedSessionIdsRef.current.add(activeSessionId)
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

  const handleSaveContacts = async () => {
    await saveEmergencyContacts.mutateAsync(contactDrafts)
    setContactsOpen(false)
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

  const visibleSession = currentSession ?? activeSession ?? null
  const isPending = visibleSession?.status === 'PENDING'
  const isActive = visibleSession?.status === 'ACTIVE'
  const hasOpenSession = isPending || isActive || visibleSession?.status === 'FLAGGED'

  return (
    <div className="h-screen flex flex-col bg-[#080b10] overflow-hidden text-slate-50">

      {/* Map — always fullscreen */}
      <div className="flex-1 relative">
        <RouteMap
          planningMode={!sessionId && !masked}
          onRouteChange={handleRouteChange}
          onRouteReady={handleRouteChange}
          trackingMode={isActive}
          liveLocation={liveLocation}
          locationHistory={locationHistory}
          plannedRoute={visibleSession?.plannedRoute}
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
            {hasOpenSession && (
              <button
                onClick={handleEndSession}
                disabled={endSession.isPending}
                className="bg-red-500/15 backdrop-blur-md border border-red-400/35 text-red-200 hover:bg-red-500/25 hover:text-white disabled:bg-slate-900 disabled:text-slate-500 text-xs font-semibold px-3 py-3 rounded-md transition-colors"
              >
                {endSession.isPending ? 'Ending...' : isPending ? 'Cancel session' : 'End journey'}
              </button>
            )}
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
            <button
              onClick={() => setContactsOpen(true)}
              className="bg-slate-950/90 backdrop-blur-md border border-slate-700/60 text-slate-300 hover:text-white hover:border-slate-500 text-xs font-semibold px-3 py-3 rounded-md transition-colors"
            >
              Contacts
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

        {contactsOpen && (
          <div className="absolute inset-0 z-[2100] flex items-end justify-center bg-slate-950/70 backdrop-blur-sm p-5">
            <div className="w-full max-w-lg rounded-md border border-slate-700 bg-slate-950 p-5 shadow-2xl">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-lg font-semibold text-white">Emergency contacts</p>
                  <p className="text-xs text-slate-500 mt-1">Saved contacts are listed for SOS escalation.</p>
                </div>
                <button onClick={() => setContactsOpen(false)} className="text-xs text-slate-400 hover:text-white">
                  Close
                </button>
              </div>
              <div className="mt-4 space-y-3">
                {contactDrafts.map((contact, index) => (
                  <div key={index} className="grid gap-2 sm:grid-cols-3">
                    <input
                      value={contact.name}
                      onChange={(event) => setContactDrafts((items) => items.map((item, i) => i === index ? { ...item, name: event.target.value } : item))}
                      placeholder="Name"
                      className="rounded-md border border-slate-800 bg-slate-900 px-3 py-2 text-sm text-white outline-none focus:border-cyan-300"
                    />
                    <input
                      value={contact.phone}
                      onChange={(event) => setContactDrafts((items) => items.map((item, i) => i === index ? { ...item, phone: event.target.value } : item))}
                      placeholder="Phone"
                      className="rounded-md border border-slate-800 bg-slate-900 px-3 py-2 text-sm text-white outline-none focus:border-cyan-300"
                    />
                    <input
                      value={contact.email ?? ''}
                      onChange={(event) => setContactDrafts((items) => items.map((item, i) => i === index ? { ...item, email: event.target.value } : item))}
                      placeholder="Email"
                      className="rounded-md border border-slate-800 bg-slate-900 px-3 py-2 text-sm text-white outline-none focus:border-cyan-300"
                    />
                  </div>
                ))}
              </div>
              <div className="mt-4 flex gap-2">
                <button
                  onClick={() => setContactDrafts((items) => [...items, { name: '', phone: '', email: '' }].slice(0, 3))}
                  className="rounded-md border border-slate-700 px-3 py-2 text-xs font-semibold text-slate-300"
                >
                  Add contact
                </button>
                <button
                  onClick={handleSaveContacts}
                  disabled={saveEmergencyContacts.isPending}
                  className="rounded-md bg-cyan-300 px-3 py-2 text-xs font-semibold text-slate-950 disabled:bg-slate-700 disabled:text-slate-400"
                >
                  Save contacts
                </button>
              </div>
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
                {visibleSession.plannedRoute?.start} → {visibleSession.plannedRoute?.end}
              </p>
            </div>
            <button
              onClick={handleEndSession}
              disabled={endSession.isPending}
              className="shrink-0 bg-red-500/10 border border-red-500/20 text-red-300 hover:text-red-200 text-xs font-semibold px-3 py-2 rounded-md transition-colors"
            >
              {endSession.isPending ? 'Cancelling...' : 'Cancel'}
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
                    {visibleSession.shadow?.fullName ?? 'Shadow'} is watching
                  </p>
                  <p className="text-gray-400 text-xs mt-0.5">
                    {gpsError
                      ? 'Using selected start point until GPS connects'
                      : liveLocation
                      ? 'Live GPS connected'
                      : 'Waiting for first location'}
                    {' · '}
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
              <div className="bg-amber-500/10 border border-amber-500/20 rounded-md px-3 py-2">
                <p className="text-amber-200 text-xs">GPS issue: {gpsError}</p>
              </div>
            )}
            {messages && messages.length > 0 && (
              <div className="rounded-md border border-slate-800 bg-slate-900/70 px-3 py-2">
                <p className="text-xs text-slate-500 mb-1">Shadow messages</p>
                <p className="text-sm text-white">{messages.at(-1)?.message}</p>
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
                disabled={endSession.isPending}
                className="w-full bg-red-500/10 hover:bg-red-500/20 active:scale-[0.99] border border-red-500/25 text-red-300 font-semibold rounded-md py-3.5 text-sm transition-all"
              >
                {endSession.isPending ? 'Ending journey...' : 'End journey'}
              </button>
            </div>
          </div>
        )}

        {!sessionId && !masked && sessionHistory.length > 0 && (
          <div className="mt-3 max-h-28 overflow-auto rounded-md border border-slate-800 bg-slate-900/60 px-3 py-2">
            <p className="text-[10px] uppercase tracking-[0.16em] text-slate-500">Recent journeys</p>
            {sessionHistory.slice(0, 3).map((session) => (
              <p key={session.id} className="mt-1 truncate text-xs text-slate-300">
                {session.plannedRoute?.start} → {session.plannedRoute?.end} · {session.status}
              </p>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
