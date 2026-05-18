'use client'

import { useState, useEffect } from 'react'
import { useAuthStore } from '@/store/authStore'
import { useSessionStore } from '@/store/sessionStore'
import { usePendingSessions, useAcceptSession, useEndSession } from '@/lib/queries'
import { connectSocket, disconnectSocket } from '@/lib/socket'
import dynamic from 'next/dynamic'

const LiveMap = dynamic(() => import('@/components/LiveMap'), { ssr: false })

export default function ShadowDashboard() {
  const { user, logout } = useAuthStore()
  const {
    alerts,
    addAlert,
    liveLocation,
    setLiveLocation,
    locationHistory,
    clearAlerts,
  } = useSessionStore()

  const [currentSession, setCurrentSession] = useState<any>(null)
  const [attentionInterval, setAttentionInterval] = useState<NodeJS.Timeout | null>(null)

  const { data: pendingSessions = [] } = usePendingSessions()
  const acceptSession = useAcceptSession()
  const endSession = useEndSession()

  // Connect socket when session is ACTIVE
  useEffect(() => {
    if (currentSession?.status === 'ACTIVE') {
      const socket = connectSocket()
      socket.emit('join_session', { sessionId: currentSession.id })
      socket.on('location_update', (data) => setLiveLocation(data))
      socket.on('anomaly_alert', (alert) => addAlert(alert))
      socket.on('session_masked', () => handleEndSession())

      const interval = setInterval(() => {
        socket.emit('attention_check', { sessionId: currentSession.id })
      }, 120000)
      setAttentionInterval(interval)

      return () => {
        socket.off('location_update')
        socket.off('anomaly_alert')
        socket.off('session_masked')
        clearInterval(interval)
      }
    }
  }, [currentSession?.status])

  const handleAccept = async (sessionId: string) => {
    const session = await acceptSession.mutateAsync(sessionId)
    setCurrentSession(session)
  }

  const handleEndSession = async () => {
    if (!currentSession) return
    if (attentionInterval) clearInterval(attentionInterval)
    disconnectSocket()
    await endSession.mutateAsync(currentSession.id)
    setCurrentSession(null)
    clearAlerts()
  }

  if (!user) return null

  return (
    <div className="min-h-screen p-6">
      <div className="max-w-3xl mx-auto">

        {/* Header */}
        <div className="flex items-center justify-between mb-8">
          <div>
            <h1 className="text-2xl font-bold text-white">Shadow Dashboard</h1>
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
                  {alert.deviation && (
                    <p className="text-red-300 text-xs">Deviation: {alert.deviation}m</p>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Active session — live map */}
        {currentSession?.status === 'ACTIVE' && (
          <div className="bg-gray-900 border border-gray-800 rounded-2xl overflow-hidden mb-6">
            <div className="p-4 flex items-center justify-between border-b border-gray-800">
              <div className="flex items-center gap-3">
                <div className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse" />
                <span className="text-white font-medium">Monitoring live</span>
              </div>
              <span className="text-xs text-gray-400">
                Walker: {currentSession.walker?.fullName}
              </span>
            </div>

            <div className="h-80">
              <LiveMap
                liveLocation={liveLocation}
                locationHistory={locationHistory}
              />
            </div>

            <div className="p-4 grid grid-cols-2 gap-3">
              <div className="bg-gray-800 rounded-lg p-3">
                <p className="text-xs text-gray-500">Route</p>
                <p className="text-xs text-white mt-0.5">
                  {currentSession.plannedRoute?.start} → {currentSession.plannedRoute?.end}
                </p>
              </div>
              <div className="bg-gray-800 rounded-lg p-3">
                <p className="text-xs text-gray-500">Last update</p>
                <p className="text-xs text-white mt-0.5">
                  {liveLocation
                    ? new Date(liveLocation.timestamp).toLocaleTimeString()
                    : 'Waiting...'}
                </p>
              </div>
            </div>

            <div className="px-4 pb-4">
              <button
                onClick={handleEndSession}
                className="w-full bg-red-500/10 hover:bg-red-500/20 border border-red-500/30 text-red-400 font-medium rounded-lg py-3 text-sm transition-colors"
              >
                End monitoring
              </button>
            </div>
          </div>
        )}

        {/* Pending sessions list */}
        {!currentSession && (
          <div className="bg-gray-900 border border-gray-800 rounded-2xl p-6">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-semibold text-white">Available sessions</h2>
              <span className="text-xs text-gray-500 bg-gray-800 px-3 py-1 rounded-full">
                {pendingSessions.length} waiting
              </span>
            </div>

            {pendingSessions.length === 0 ? (
              <div className="text-center py-12">
                <span className="text-4xl">🔍</span>
                <p className="text-gray-400 text-sm mt-4">No pending sessions right now</p>
                <p className="text-gray-600 text-xs mt-1">Auto-refreshing every 5 seconds...</p>
              </div>
            ) : (
              <div className="space-y-3">
                {pendingSessions.map((session: any) => (
                  <div
                    key={session.id}
                    className="bg-gray-800 border border-gray-700 rounded-xl p-4 flex items-center justify-between"
                  >
                    <div>
                      <div className="flex items-center gap-2 mb-1">
                        <span className="text-white text-sm font-medium">
                          {session.walker?.fullName}
                        </span>
                        <span className="text-xs text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded-full">
                          ⭐ {session.walker?.trustScore}
                        </span>
                      </div>
                      <p className="text-xs text-gray-400">
                        {session.plannedRoute?.start} → {session.plannedRoute?.end}
                      </p>
                      <p className="text-xs text-gray-600 mt-0.5">
                        {new Date(session.createdAt).toLocaleTimeString()}
                      </p>
                    </div>
                    <button
                      onClick={() => handleAccept(session.id)}
                      disabled={acceptSession.isPending}
                      className="bg-emerald-500 hover:bg-emerald-400 disabled:bg-emerald-500/40 text-white text-sm font-medium px-4 py-2 rounded-lg transition-colors"
                    >
                      Accept
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

      </div>
    </div>
  )
}