'use client'

import { useState, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { useAuthStore } from '@/store/authStore'
import { useSessionStore } from '@/store/sessionStore'
import { useCreateSession, useSession, useEndSession } from '@/lib/queries'
import { connectSocket, disconnectSocket } from '@/lib/socket'

export default function WalkerDashboard() {
  const router = useRouter()
  const { user, logout } = useAuthStore()
  const {
    alerts,
    addAlert,
    setLiveLocation,
    clearAlerts,
  } = useSessionStore()

  const [sessionId, setSessionId] = useState<string | null>(null)
  const [watchId, setWatchId] = useState<number | null>(null)
  const [gpsError, setGpsError] = useState<string | null>(null)
  const [masked, setMasked] = useState(false)
  const [shadowActive, setShadowActive] = useState(false)
  const [route, setRoute] = useState({ start: '', end: '' })

  const { data: currentSession } = useSession(sessionId)
  const createSession = useCreateSession()
  const endSession = useEndSession()

  // Connect socket when ACTIVE
  useEffect(() => {
    if (currentSession?.status === 'ACTIVE') {
      const socket = connectSocket()
      socket.emit('join_session', { sessionId: currentSession.id })
      socket.on('shadow_active', () => setShadowActive(true))
      socket.on('session_masked', () => {
        setMasked(true)
        stopGps()
        disconnectSocket()
      })
      socket.on('anomaly_alert', (alert) => addAlert(alert))

      if (navigator.geolocation) {
        const id = navigator.geolocation.watchPosition(
          (pos) => {
            const location = {
              latitude: pos.coords.latitude,
              longitude: pos.coords.longitude,
              accuracy: pos.coords.accuracy,
              timestamp: new Date().toISOString(),
            }
            setLiveLocation(location)
            socket.emit('location_update', {
              sessionId: currentSession.id,
              ...location,
            })
          },
          (err) => setGpsError(err.message),
          { enableHighAccuracy: true, maximumAge: 3000 },
        )
        setWatchId(id)
      } else {
        setGpsError('Geolocation not supported on this device')
      }

      return () => {
        socket.off('shadow_active')
        socket.off('session_masked')
        socket.off('anomaly_alert')
      }
    }
  }, [currentSession?.status])

  const stopGps = () => {
    if (watchId !== null) {
      navigator.geolocation.clearWatch(watchId)
      setWatchId(null)
    }
  }

  const handleCreateSession = async () => {
    if (!route.start || !route.end) return
    const session = await createSession.mutateAsync({
      start: route.start,
      end: route.end,
    })
    setSessionId(session.id)
  }

  const handleEndSession = async () => {
    if (!sessionId) return
    stopGps()
    disconnectSocket()
    await endSession.mutateAsync(sessionId)
    clearAlerts()
    setSessionId(null)
    setMasked(false)
    setShadowActive(false)
  }

  if (!user) return null

  return (
    <div className="min-h-screen p-6">
      <div className="max-w-2xl mx-auto">

        {/* Header */}
        <div className="flex items-center justify-between mb-8">
          <div>
            <h1 className="text-2xl font-bold text-white">Walker Dashboard</h1>
            <p className="text-gray-400 text-sm mt-1">
              {user.fullName} · Trust score{' '}
              <span className="text-emerald-400">{user.trustScore}/10</span>
            </p>
          </div>
          <button onClick={logout} className="text-sm text-gray-400 hover:text-white transition-colors">
            Sign out
          </button>
        </div>

        {/* Alerts */}
        {alerts.length > 0 && (
          <div className="mb-6 space-y-2">
            {alerts.map((alert, i) => (
              <div key={i} className="bg-red-500/10 border border-red-500/30 rounded-xl p-4 flex items-start gap-3">
                <span className="text-xl">⚠️</span>
                <div>
                  <p className="text-red-400 font-medium text-sm">{alert.type.replace('_', ' ')}</p>
                  <p className="text-red-300 text-xs mt-0.5">{alert.message}</p>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Destination masked */}
        {masked && (
          <div className="bg-emerald-500/10 border border-emerald-500/30 rounded-xl p-6 text-center mb-6">
            <span className="text-4xl">🏠</span>
            <p className="text-emerald-400 font-medium mt-3">Approaching destination</p>
            <p className="text-gray-400 text-sm mt-1">Tracking stopped to protect your privacy</p>
            <button
              onClick={handleEndSession}
              className="mt-4 text-sm text-gray-400 hover:text-white transition-colors"
            >
              Return to dashboard
            </button>
          </div>
        )}

        {/* No session */}
        {!sessionId && !masked && (
          <div className="bg-gray-900 border border-gray-800 rounded-2xl p-8">
            <h2 className="text-lg font-semibold text-white mb-2">Start a monitored journey</h2>
            <p className="text-gray-400 text-sm mb-6">
              A verified Shadow from your community will monitor your route in real time.
            </p>
            <div className="space-y-4">
              <div>
                <label className="block text-sm text-gray-400 mb-1.5">Starting point</label>
                <input
                  type="text"
                  value={route.start}
                  onChange={e => setRoute({ ...route, start: e.target.value })}
                  className="w-full bg-gray-800 border border-gray-700 rounded-lg px-4 py-2.5 text-white text-sm placeholder-gray-500 focus:outline-none focus:border-emerald-500 transition-colors"
                  placeholder="e.g. Eldoret Town Centre"
                />
              </div>
              <div>
                <label className="block text-sm text-gray-400 mb-1.5">Destination</label>
                <input
                  type="text"
                  value={route.end}
                  onChange={e => setRoute({ ...route, end: e.target.value })}
                  className="w-full bg-gray-800 border border-gray-700 rounded-lg px-4 py-2.5 text-white text-sm placeholder-gray-500 focus:outline-none focus:border-emerald-500 transition-colors"
                  placeholder="e.g. Moi University Main Gate"
                />
              </div>
              <button
                onClick={handleCreateSession}
                disabled={createSession.isPending || !route.start || !route.end}
                className="w-full bg-emerald-500 hover:bg-emerald-400 disabled:bg-emerald-500/40 text-white font-medium rounded-lg py-3 text-sm transition-colors"
              >
                {createSession.isPending ? 'Creating session...' : 'Request a Shadow'}
              </button>
            </div>
          </div>
        )}

        {/* Pending */}
        {currentSession?.status === 'PENDING' && (
          <div className="bg-gray-900 border border-gray-800 rounded-2xl p-8 text-center">
            <div className="inline-flex items-center justify-center w-16 h-16 rounded-full bg-yellow-500/10 border border-yellow-500/20 mb-4">
              <span className="text-3xl animate-pulse">⏳</span>
            </div>
            <h2 className="text-lg font-semibold text-white">Waiting for a Shadow</h2>
            <p className="text-gray-400 text-sm mt-2">
              Your session is visible to verified community members.
            </p>
            <div className="mt-4 bg-gray-800 rounded-lg p-3 text-left">
              <p className="text-xs text-gray-500">Route</p>
              <p className="text-xs text-gray-300 mt-0.5">
                {currentSession.plannedRoute?.start} → {currentSession.plannedRoute?.end}
              </p>
            </div>
            <button
              onClick={handleEndSession}
              className="mt-6 text-sm text-red-400 hover:text-red-300 transition-colors"
            >
              Cancel session
            </button>
          </div>
        )}

        {/* Active */}
        {currentSession?.status === 'ACTIVE' && !masked && (
          <div className="bg-gray-900 border border-gray-800 rounded-2xl p-8">
            <div className="flex items-center justify-between mb-6">
              <div className="flex items-center gap-3">
                <div className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse" />
                <span className="text-white font-medium">Journey active</span>
              </div>
              {shadowActive && (
                <span className="text-xs text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 px-3 py-1 rounded-full">
                  👁️ Shadow watching
                </span>
              )}
            </div>
            <div className="space-y-3 mb-6">
              <div className="bg-gray-800 rounded-lg p-3">
                <p className="text-xs text-gray-500">Shadow</p>
                <p className="text-sm text-white mt-0.5">
                  {currentSession.shadow?.fullName ?? 'Connected'}
                </p>
              </div>
              <div className="bg-gray-800 rounded-lg p-3">
                <p className="text-xs text-gray-500">Route</p>
                <p className="text-sm text-white mt-0.5">
                  {currentSession.plannedRoute?.start} → {currentSession.plannedRoute?.end}
                </p>
              </div>
              {gpsError && (
                <div className="bg-red-500/10 border border-red-500/20 rounded-lg p-3">
                  <p className="text-xs text-red-400">GPS: {gpsError}</p>
                </div>
              )}
            </div>
            <button
              onClick={handleEndSession}
              className="w-full bg-red-500/10 hover:bg-red-500/20 border border-red-500/30 text-red-400 font-medium rounded-lg py-3 text-sm transition-colors"
            >
              End journey
            </button>
          </div>
        )}

      </div>
    </div>
  )
}