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
    <div className="h-screen flex flex-col bg-[var(--background)] overflow-hidden text-[var(--text)]">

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
          <div className="bg-[color:rgb(31_41_55/0.90)] backdrop-blur-md rounded-md px-[clamp(0.75rem,2vw,1rem)] py-3 border border-[color:rgb(55_65_81/0.60)] shadow-2xl pointer-events-auto">
            <div className="flex items-center gap-3">
              <div className="h-8 w-8 rounded-md border border-[color:rgb(110_231_183/0.30)] bg-[color:rgb(110_231_183/0.10)] flex items-center justify-center text-[10px] font-semibold text-[var(--primary)]">
                SP
              </div>
              <div>
                <p className="text-xs font-semibold tracking-[0.16em] uppercase text-[var(--muted)]">Walker</p>
                <p className="text-[var(--text)] text-sm font-semibold leading-tight">{user.fullName}</p>
              </div>
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2 pointer-events-auto">
            {hasOpenSession && (
              <button
                onClick={handleEndSession}
                disabled={endSession.isPending}
                className="bg-[color:rgb(239_68_68/0.15)] backdrop-blur-md border border-[color:rgb(239_68_68/0.35)] text-[color:rgb(254_202_202)] hover:bg-[color:rgb(239_68_68/0.25)] hover:text-[var(--text)] disabled:bg-[var(--surface-soft)] disabled:text-[var(--muted)] text-xs font-semibold px-3 py-3 rounded-md transition-colors"
              >
                {endSession.isPending ? 'Ending...' : isPending ? 'Cancel session' : 'End journey'}
              </button>
            )}
            <div className="bg-[color:rgb(31_41_55/0.90)] backdrop-blur-md rounded-md px-3 py-2 border border-[color:rgb(55_65_81/0.60)]">
              <p className="text-[10px] uppercase tracking-[0.16em] text-[var(--muted)]">Trust</p>
              <p className="text-[var(--primary)] text-sm font-semibold">{user.trustScore}/10</p>
            </div>
            <button
              onClick={logout}
              className="bg-[color:rgb(31_41_55/0.90)] backdrop-blur-md border border-[color:rgb(55_65_81/0.60)] text-[color:rgb(249_250_251/0.78)] hover:text-[var(--text)] hover:border-[var(--muted)] text-xs font-semibold px-3 py-3 rounded-md transition-colors"
            >
              Sign out
            </button>
            <button
              onClick={() => setContactsOpen(true)}
              className="bg-[color:rgb(31_41_55/0.90)] backdrop-blur-md border border-[color:rgb(55_65_81/0.60)] text-[color:rgb(249_250_251/0.78)] hover:text-[var(--text)] hover:border-[var(--muted)] text-xs font-semibold px-3 py-3 rounded-md transition-colors"
            >
              Contacts
            </button>
          </div>
        </div>

        {/* Anomaly alerts */}
        {alerts.length > 0 && (
          <div className="absolute top-[clamp(5.5rem,14vh,7rem)] left-4 right-4 z-[1000] mx-auto max-w-2xl space-y-2">
            {alerts.map((alert, i) => (
              <div key={i} className="bg-[color:rgb(239_68_68/0.18)] backdrop-blur-md rounded-md p-4 flex items-start gap-3 shadow-2xl border border-[color:rgb(239_68_68/0.30)]">
                <span className="mt-1 h-2.5 w-2.5 rounded-full bg-[var(--danger)] shrink-0" />
                <div>
                  <p className="text-[var(--text)] font-semibold text-sm">{alert.type.replace('_', ' ')}</p>
                  <p className="text-[color:rgb(254_226_226/0.80)] text-xs mt-0.5">{alert.message}</p>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Privacy mask overlay */}
        {masked && (
          <div className="absolute inset-0 z-[2000] flex items-end justify-center pb-8 bg-[color:rgb(31_41_55/0.70)] backdrop-blur-sm">
            <div className="bg-[var(--surface)] rounded-md p-8 text-center mx-6 shadow-2xl border border-[color:rgb(55_65_81/0.70)] w-full max-w-sm">
              <div className="w-16 h-1 bg-[var(--primary)] mx-auto mb-6 rounded-full" />
              <p className="text-[var(--text)] font-bold text-lg">Almost home</p>
              <p className="text-[var(--muted)] text-sm mt-2 leading-relaxed">
                Tracking stopped 100m before your destination to protect your privacy.
              </p>
              <button
                onClick={handleEndSession}
                className="mt-6 w-full bg-[var(--primary)] hover:bg-[var(--primary-strong)] text-[var(--background)] font-semibold rounded-md py-3.5 text-sm transition-colors"
              >
                End journey
              </button>
            </div>
          </div>
        )}

        {completedSession?.shadow && !masked && (
          <div className="absolute inset-0 z-[2000] flex items-end justify-center pb-8 bg-[color:rgb(31_41_55/0.70)] backdrop-blur-sm">
            <div className="bg-[var(--surface)] rounded-md p-6 mx-6 shadow-2xl border border-[color:rgb(55_65_81/0.70)] w-full max-w-sm">
              <p className="text-[var(--text)] font-bold text-lg">Rate your Shadow</p>
              <p className="text-[var(--muted)] text-sm mt-1">
                How safe did {completedSession.shadow.fullName} make this journey feel?
              </p>

              <div className="mt-5">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-[var(--muted)] text-xs">Trust score</span>
                  <span className="text-[var(--primary)] text-sm font-semibold">{ratingScore}/10</span>
                </div>
                <input
                  type="range"
                  min="1"
                  max="10"
                  value={ratingScore}
                  onChange={(e) => setRatingScore(Number(e.target.value))}
                  className="w-full accent-[var(--primary-strong)]"
                />
              </div>

              <textarea
                value={ratingFeedback}
                onChange={(e) => setRatingFeedback(e.target.value)}
                placeholder="Optional feedback"
                className="mt-4 w-full h-24 bg-[var(--surface-soft)] border border-[var(--border)] rounded-md px-4 py-3 text-sm text-[var(--text)] placeholder-[var(--muted)] focus:outline-none focus:border-[var(--primary)] resize-none"
              />

              <button
                onClick={handleRateShadow}
                disabled={rateShadow.isPending}
                className="mt-4 w-full bg-[var(--primary)] hover:bg-[var(--primary-strong)] disabled:bg-[var(--surface-soft)] disabled:text-[var(--muted)] text-[var(--background)] font-semibold rounded-md py-3.5 text-sm transition-colors"
              >
                {rateShadow.isPending ? 'Saving rating...' : 'Submit rating'}
              </button>
            </div>
          </div>
        )}

        {contactsOpen && (
          <div className="absolute inset-0 z-[2100] flex items-end justify-center bg-[color:rgb(31_41_55/0.70)] backdrop-blur-sm p-5">
            <div className="w-full max-w-lg rounded-md border border-[var(--border)] bg-[var(--surface)] p-5 shadow-2xl">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-lg font-semibold text-[var(--text)]">Emergency contacts</p>
                  <p className="text-xs text-[var(--muted)] mt-1">Saved contacts are listed for SOS escalation.</p>
                </div>
                <button onClick={() => setContactsOpen(false)} className="text-xs text-[var(--muted)] hover:text-[var(--text)]">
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
                      className="rounded-md border border-[var(--border)] bg-[var(--surface-soft)] px-3 py-2 text-sm text-[var(--text)] outline-none focus:border-[var(--primary)]"
                    />
                    <input
                      value={contact.phone}
                      onChange={(event) => setContactDrafts((items) => items.map((item, i) => i === index ? { ...item, phone: event.target.value } : item))}
                      placeholder="Phone"
                      className="rounded-md border border-[var(--border)] bg-[var(--surface-soft)] px-3 py-2 text-sm text-[var(--text)] outline-none focus:border-[var(--primary)]"
                    />
                    <input
                      value={contact.email ?? ''}
                      onChange={(event) => setContactDrafts((items) => items.map((item, i) => i === index ? { ...item, email: event.target.value } : item))}
                      placeholder="Email"
                      className="rounded-md border border-[var(--border)] bg-[var(--surface-soft)] px-3 py-2 text-sm text-[var(--text)] outline-none focus:border-[var(--primary)]"
                    />
                  </div>
                ))}
              </div>
              <div className="mt-4 flex gap-2">
                <button
                  onClick={() => setContactDrafts((items) => [...items, { name: '', phone: '', email: '' }].slice(0, 3))}
                  className="rounded-md border border-[var(--border)] px-3 py-2 text-xs font-semibold text-[color:rgb(249_250_251/0.78)]"
                >
                  Add contact
                </button>
                <button
                  onClick={handleSaveContacts}
                  disabled={saveEmergencyContacts.isPending}
                  className="rounded-md bg-[var(--primary)] px-3 py-2 text-xs font-semibold text-[var(--background)] disabled:bg-[var(--surface-soft)] disabled:text-[var(--muted)]"
                >
                  Save contacts
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Bottom action panel */}
      <div className="bg-[var(--surface)] border-t border-[color:rgb(55_65_81/0.90)] px-[clamp(1rem,3vw,1.5rem)] py-[clamp(0.75rem,2vw,1rem)] safe-area-bottom">

        {/* Planning mode */}
        {!sessionId && !masked && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <p className="text-[var(--muted)] text-xs">
                {!route.start && !route.destination
                  ? 'Search your start and destination above'
                  : !route.start
                  ? 'Now set your starting point'
                  : !route.destination
                  ? 'Now set your destination'
                  : 'Route ready — request a Shadow'}
              </p>
              {route.start && route.destination && (
                <span className="text-[var(--primary)] text-xs font-semibold">Ready</span>
              )}
            </div>
            <button
              onClick={handleCreateSession}
              disabled={createSession.isPending || !route.start || !route.destination}
              className="w-full bg-[var(--primary)] hover:bg-[var(--primary-strong)] active:scale-[0.99] disabled:bg-[var(--surface-soft)] disabled:text-[var(--muted)] text-[var(--background)] font-semibold rounded-md py-4 text-sm transition-all"
            >
              {createSession.isPending ? (
                <span className="flex items-center justify-center gap-2">
                  <div className="w-4 h-4 border-2 border-[color:rgb(249_250_251/0.30)] border-t-[var(--text)] rounded-full animate-spin" />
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
            <div className="w-11 h-11 rounded-md bg-[color:rgb(251_191_36/0.10)] border border-[color:rgb(251_191_36/0.20)] flex items-center justify-center shrink-0">
              <div className="h-2.5 w-2.5 rounded-full bg-[var(--warning)] animate-pulse" />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-[var(--text)] text-sm font-semibold">Waiting for a Shadow</p>
              <p className="text-[var(--muted)] text-xs truncate mt-0.5">
                {visibleSession.plannedRoute?.start} → {visibleSession.plannedRoute?.end}
              </p>
            </div>
            <button
              onClick={handleEndSession}
              disabled={endSession.isPending}
              className="shrink-0 bg-[color:rgb(239_68_68/0.10)] border border-[color:rgb(239_68_68/0.20)] text-[color:rgb(248_113_113)] hover:text-[color:rgb(254_202_202)] text-xs font-semibold px-3 py-2 rounded-md transition-colors"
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
                <div className="w-11 h-11 rounded-md bg-[color:rgb(110_231_183/0.10)] border border-[color:rgb(110_231_183/0.20)] flex items-center justify-center shrink-0">
                  <div className="h-2.5 w-2.5 rounded-full bg-[var(--primary)] animate-pulse" />
                </div>
                <div>
                  <p className="text-[var(--text)] text-sm font-semibold">
                    {visibleSession.shadow?.fullName ?? 'Shadow'} is watching
                  </p>
                  <p className="text-[var(--muted)] text-xs mt-0.5">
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
                <div className="w-2.5 h-2.5 rounded-full bg-[var(--primary)] animate-pulse" />
              )}
            </div>
            {gpsError && (
              <div className="bg-[color:rgb(251_191_36/0.10)] border border-[color:rgb(251_191_36/0.20)] rounded-md px-3 py-2">
                <p className="text-[var(--warning)] text-xs">GPS issue: {gpsError}</p>
              </div>
            )}
            {messages && messages.length > 0 && (
              <div className="rounded-md border border-[var(--border)] bg-[color:rgb(39_52_73/0.70)] px-3 py-2">
                <p className="text-xs text-[var(--muted)] mb-1">Shadow messages</p>
                <p className="text-sm text-[var(--text)]">{messages.at(-1)?.message}</p>
              </div>
            )}
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_1fr]">
              <button
                onClick={handleSos}
                disabled={sosSent}
                className="w-full bg-[var(--danger)] hover:bg-[var(--accent)] active:scale-[0.99] disabled:bg-[color:rgb(239_68_68/0.18)] disabled:text-[color:rgb(248_113_113)] border border-[color:rgb(239_68_68/0.35)] text-[var(--text)] font-semibold rounded-md py-3.5 text-sm transition-all"
              >
                {sosSent ? 'SOS sent' : 'Trigger SOS'}
              </button>
              <button
                onClick={handleEndSession}
                disabled={endSession.isPending}
                className="w-full bg-[color:rgb(239_68_68/0.10)] hover:bg-[color:rgb(239_68_68/0.20)] active:scale-[0.99] border border-[color:rgb(239_68_68/0.25)] text-[color:rgb(248_113_113)] font-semibold rounded-md py-3.5 text-sm transition-all"
              >
                {endSession.isPending ? 'Ending journey...' : 'End journey'}
              </button>
            </div>
          </div>
        )}

        {!sessionId && !masked && sessionHistory.length > 0 && (
          <div className="mt-3 max-h-28 overflow-auto rounded-md border border-[var(--border)] bg-[color:rgb(39_52_73/0.60)] px-3 py-2">
            <p className="text-[10px] uppercase tracking-[0.16em] text-[var(--muted)]">Recent journeys</p>
            {sessionHistory.slice(0, 3).map((session) => (
              <p key={session.id} className="mt-1 truncate text-xs text-[color:rgb(249_250_251/0.78)]">
                {session.plannedRoute?.start} → {session.plannedRoute?.end} · {session.status}
              </p>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
