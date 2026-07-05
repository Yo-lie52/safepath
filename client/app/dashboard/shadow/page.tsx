'use client'

import { useState, useEffect, useRef } from 'react'
import { useAuthStore } from '@/store/authStore'
import { useSessionStore, type AnomalyAlert } from '@/store/sessionStore'
import { useActiveSession, usePendingSessions, useAcceptSession, useEndSession } from '@/lib/queries'
import { connectSocket, disconnectSocket } from '@/lib/socket'
import dynamic from 'next/dynamic'

const LiveMap = dynamic(() => import('@/components/LiveMap'), { ssr: false })

interface DashboardSession {
  id: string
  status: 'PENDING' | 'ACTIVE' | 'COMPLETED' | 'FLAGGED'
  createdAt: string
  plannedRoute?: {
    start?: string
    end?: string
  }
  walker?: {
    id?: string
    fullName: string
    trustScore?: number
  }
  messages?: SessionMessage[]
  locationLogs?: { latitude: number; longitude: number; accuracy?: number; recordedAt: string }[]
}

interface LiveLocation {
  latitude: number
  longitude: number
  accuracy?: number
  timestamp: string
}

interface SessionMessage {
  id?: string
  senderId: string
  message: string
  createdAt?: string
  timestamp?: string
}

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

  const [currentSession, setCurrentSession] = useState<DashboardSession | null>(null)
  const attentionIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const [privacyMasked, setPrivacyMasked] = useState(false)
  const [attentionDue, setAttentionDue] = useState(false)
  const [lastAttentionAck, setLastAttentionAck] = useState<string | null>(null)
  const [messages, setMessages] = useState<SessionMessage[]>([])

  const { data: pendingSessions = [] } = usePendingSessions() as { data: DashboardSession[] }
  const { data: activeSession } = useActiveSession() as { data: DashboardSession | null | undefined }
  const acceptSession = useAcceptSession()
  const endSession = useEndSession()

  useEffect(() => {
    if (!currentSession && activeSession?.id) {
      window.setTimeout(() => {
        setCurrentSession(activeSession)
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
  }, [activeSession, currentSession, setLiveLocation])

  useEffect(() => {
    if (currentSession?.status === 'ACTIVE') {
      const socket = connectSocket()
      socket.emit('join_session', { sessionId: currentSession.id })
      if ('Notification' in window && Notification.permission === 'default') {
        void Notification.requestPermission()
      }
      const interval = setInterval(() => {
        setAttentionDue(true)
        socket.emit('attention_check', { sessionId: currentSession.id })
        navigator.vibrate?.([70, 40, 70])
      }, 120000)
      attentionIntervalRef.current = interval

      socket.on('location_update', (data: LiveLocation) => setLiveLocation(data))
      socket.on('attention_ping', () => {
        setAttentionDue(true)
      })
      socket.on('anomaly_alert', (alert: AnomalyAlert) => {
        addAlert(alert)
        navigator.vibrate?.(alert.priority === 'CRITICAL' ? [200, 80, 200, 80, 300] : [90, 50, 90])
        if ('Notification' in window && Notification.permission === 'granted') {
          new Notification(`SafePath ${alert.type.replace('_', ' ')}`, { body: alert.message })
        }
      })
      socket.on('quick_message', (message: SessionMessage) => {
        setMessages((current) => [...current, message].slice(-20))
      })
      socket.on('session_masked', () => {
        setPrivacyMasked(true)
        clearInterval(interval)
        disconnectSocket()
      })

      return () => {
        socket.off('location_update')
        socket.off('attention_ping')
        socket.off('anomaly_alert')
        socket.off('quick_message')
        socket.off('session_masked')
        clearInterval(interval)
        attentionIntervalRef.current = null
      }
    }
  }, [addAlert, currentSession, setLiveLocation])

  const handleAccept = async (sessionId: string) => {
    const session = await acceptSession.mutateAsync(sessionId)
    setPrivacyMasked(false)
    setCurrentSession(session)
    setMessages(session.messages ?? [])
  }

  const handleEndSession = async () => {
    if (!currentSession) return
    if (attentionIntervalRef.current) clearInterval(attentionIntervalRef.current)
    attentionIntervalRef.current = null
    disconnectSocket()
    await endSession.mutateAsync(currentSession.id)
    setCurrentSession(null)
    setMessages([])
    setPrivacyMasked(false)
    clearAlerts()
  }

  const handleAttentionAck = () => {
    if (!currentSession) return
    const socket = connectSocket()
    const timestamp = new Date().toISOString()
    socket.emit('attention_ack', { sessionId: currentSession.id })
    setAttentionDue(false)
    setLastAttentionAck(timestamp)
  }

  const sendQuickMessage = (message: string) => {
    if (!currentSession || !user) return
    const socket = connectSocket()
    socket.emit('quick_message', { sessionId: currentSession.id, message })
    setMessages((current) => [
      ...current,
      {
        senderId: user.id,
        message,
        timestamp: new Date().toISOString(),
      },
    ].slice(-20))
  }

  if (!user) return null

  return (
    <div className="min-h-screen bg-[var(--background)] text-[var(--text)]">
      <header className="border-b border-[color:rgb(55_65_81/0.90)] bg-[color:rgb(31_41_55/0.70)] backdrop-blur px-[clamp(1rem,3vw,1.5rem)] py-4 sticky top-0 z-20">
        <div className="mx-auto max-w-7xl flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 rounded-md border border-[color:rgb(110_231_183/0.30)] bg-[color:rgb(110_231_183/0.10)] flex items-center justify-center text-xs font-semibold text-[var(--primary)]">
              SP
            </div>
            <div>
              <p className="text-sm font-semibold tracking-[0.18em] uppercase">SafePath</p>
              <p className="text-xs text-[var(--muted)]">Shadow operations</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="hidden sm:block rounded-md border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-right">
              <p className="text-xs text-[var(--muted)]">{user.fullName}</p>
              <p className="text-xs font-semibold text-[var(--primary)]">Trust {user.trustScore}/10</p>
            </div>
            <button
              onClick={logout}
              className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-xs font-semibold text-[color:rgb(249_250_251/0.78)] hover:border-[var(--muted)] hover:text-[var(--text)] transition-colors"
            >
              Sign out
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl p-[clamp(1rem,3vw,2rem)]">
        <div className="mb-6 grid gap-3 md:grid-cols-3">
            <div className="rounded-md border border-[var(--border)] bg-[var(--surface)] p-[clamp(0.9rem,2vw,1rem)]">
            <p className="text-xs uppercase tracking-[0.16em] text-[var(--muted)]">Queue</p>
            <p className="mt-2 text-2xl font-semibold">{pendingSessions.length}</p>
            <p className="text-xs text-[var(--muted)]">Pending requests</p>
          </div>
            <div className="rounded-md border border-[var(--border)] bg-[var(--surface)] p-[clamp(0.9rem,2vw,1rem)]">
            <p className="text-xs uppercase tracking-[0.16em] text-[var(--muted)]">Status</p>
            <p className="mt-2 text-2xl font-semibold">{currentSession ? 'Active' : 'Standby'}</p>
            <p className="text-xs text-[var(--muted)]">Monitoring state</p>
          </div>
            <div className="rounded-md border border-[var(--border)] bg-[var(--surface)] p-[clamp(0.9rem,2vw,1rem)]">
            <p className="text-xs uppercase tracking-[0.16em] text-[var(--muted)]">Alerts</p>
            <p className="mt-2 text-2xl font-semibold">{alerts.length}</p>
            <p className="text-xs text-[var(--muted)]">Current session</p>
          </div>
        </div>

        {alerts.length > 0 && (
          <div className="mb-6 grid gap-2">
            {alerts.map((alert, i) => (
              <div key={i} className="rounded-md border border-[color:rgb(239_68_68/0.30)] bg-[color:rgb(239_68_68/0.14)] px-4 py-3 flex items-start gap-3">
                <span className="mt-1 h-2.5 w-2.5 rounded-full bg-[var(--danger)] shrink-0" />
                <div>
                  <p className="text-sm font-semibold text-[color:rgb(254_226_226)]">{alert.type.replace('_', ' ')}</p>
                  <p className="text-xs text-[color:rgb(254_226_226/0.70)] mt-0.5">{alert.message}</p>
                  {alert.deviation && (
                    <p className="text-xs text-[color:rgb(254_226_226/0.70)]">Deviation: {alert.deviation}m</p>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        {currentSession?.status === 'ACTIVE' ? (
          <section className="grid gap-5 lg:grid-cols-[1fr_360px]">
            <div className="rounded-md border border-[var(--border)] bg-[var(--surface)] overflow-hidden">
              <div className="border-b border-[var(--border)] px-4 py-3 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className={`h-2.5 w-2.5 rounded-full ${privacyMasked ? 'bg-[var(--warning)]' : 'bg-[var(--primary)] animate-pulse'}`} />
                  <div>
                    <p className="text-sm font-semibold">
                      {privacyMasked ? 'Live view frozen' : 'Monitoring live'}
                    </p>
                    <p className="text-xs text-[var(--muted)]">Walker: {currentSession.walker?.fullName}</p>
                  </div>
                </div>
                <span className="rounded-md border border-[var(--border)] px-2.5 py-1 text-xs text-[var(--muted)]">
                  {privacyMasked ? 'Masked' : 'Active'}
                </span>
              </div>

              <div className="h-[62vh] min-h-96 relative">
                <LiveMap liveLocation={liveLocation} locationHistory={locationHistory} />
                {privacyMasked && (
                  <div className="absolute inset-x-4 bottom-4 rounded-md border border-[color:rgb(251_191_36/0.30)] bg-[color:rgb(31_41_55/0.92)] backdrop-blur p-4">
                    <p className="text-sm font-semibold text-[var(--warning)]">Destination masked</p>
                    <p className="text-xs text-[var(--muted)] mt-1">
                      Tracking stopped before the final location to protect the Walker.
                    </p>
                  </div>
                )}
                {attentionDue && !privacyMasked && (
                  <div className="absolute inset-x-4 top-4 rounded-md border border-[color:rgb(110_231_183/0.30)] bg-[color:rgb(31_41_55/0.92)] backdrop-blur p-4 shadow-2xl">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                      <div>
                        <p className="text-sm font-semibold text-[color:rgb(110_231_183/0.92)]">Attention check</p>
                        <p className="mt-1 text-xs text-[var(--muted)]">Confirm you are still watching the Walker live map.</p>
                      </div>
                      <button
                        onClick={handleAttentionAck}
                        className="rounded-md bg-[var(--primary)] px-4 py-2.5 text-sm font-semibold text-[var(--background)] hover:bg-[var(--primary-strong)]"
                      >
                        Confirm watching
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>

            <aside className="rounded-md border border-[var(--border)] bg-[var(--surface)] p-5 h-fit">
              <p className="text-xs uppercase tracking-[0.16em] text-[var(--muted)]">Session detail</p>
              <div className="mt-5 space-y-4">
                <div>
                  <p className="text-xs text-[var(--muted)] mb-1">Route</p>
                  <p className="text-sm text-[var(--text)] leading-6">
                    {currentSession.plannedRoute?.start} → {currentSession.plannedRoute?.end}
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="rounded-md border border-[var(--border)] bg-[color:rgb(39_52_73/0.50)] p-3">
                    <p className="text-xs text-[var(--muted)]">Updates</p>
                    <p className="text-lg font-semibold">{locationHistory.length}</p>
                  </div>
                  <div className="rounded-md border border-[var(--border)] bg-[color:rgb(39_52_73/0.50)] p-3">
                    <p className="text-xs text-[var(--muted)]">Last seen</p>
                    <p className="text-sm font-semibold">
                      {liveLocation ? new Date(liveLocation.timestamp).toLocaleTimeString() : 'Waiting'}
                    </p>
                  </div>
                </div>
                <div className="rounded-md border border-[var(--border)] bg-[color:rgb(39_52_73/0.50)] p-3">
                  <p className="text-xs text-[var(--muted)]">Attention</p>
                  <p className="text-sm font-semibold">
                    {attentionDue
                      ? 'Check due'
                      : lastAttentionAck
                      ? `Confirmed ${new Date(lastAttentionAck).toLocaleTimeString()}`
                      : 'Watching'}
                  </p>
                </div>
                <div className="rounded-md border border-[var(--border)] bg-[color:rgb(39_52_73/0.50)] p-3">
                  <p className="text-xs text-[var(--muted)]">Trust scoring</p>
                  <p className="mt-1 text-xs leading-5 text-[var(--muted)]">
                    Post-session rating updates Shadow trust with match weighting, flag history, and alert severity inputs.
                  </p>
                </div>
                <div className="rounded-md border border-[var(--border)] bg-[color:rgb(39_52_73/0.50)] p-3">
                  <p className="text-xs text-[var(--muted)]">Quick actions</p>
                  <div className="mt-2 grid gap-2">
                    {['Are you okay?', 'I am watching live', 'Move back to the route'].map((message) => (
                      <button
                        key={message}
                        onClick={() => sendQuickMessage(message)}
                        className="rounded-md border border-[var(--border)] px-3 py-2 text-left text-xs font-semibold text-[color:rgb(249_250_251/0.88)] hover:border-[color:rgb(110_231_183/0.60)]"
                      >
                        {message}
                      </button>
                    ))}
                  </div>
                </div>
                {messages.length > 0 && (
                  <div className="rounded-md border border-[var(--border)] bg-[color:rgb(39_52_73/0.50)] p-3">
                    <p className="text-xs text-[var(--muted)]">Messages</p>
                    <div className="mt-2 space-y-1">
                      {messages.slice(-3).map((message, index) => (
                        <p key={message.id ?? index} className="text-xs text-[color:rgb(249_250_251/0.78)]">
                          {message.message}
                        </p>
                      ))}
                    </div>
                  </div>
                )}
                <button
                  onClick={handleEndSession}
                  className="w-full rounded-md border border-[color:rgb(239_68_68/0.30)] bg-[color:rgb(239_68_68/0.10)] py-3 text-sm font-semibold text-[color:rgb(254_202_202)] hover:bg-[color:rgb(239_68_68/0.20)] transition-colors"
                >
                  {privacyMasked ? 'Close session' : 'End monitoring'}
                </button>
              </div>
            </aside>
          </section>
        ) : (
          <section className="rounded-md border border-[var(--border)] bg-[var(--surface)]">
            <div className="border-b border-[var(--border)] px-5 py-4 flex items-center justify-between gap-3">
              <div>
                <h1 className="text-lg font-semibold">Available sessions</h1>
                <p className="text-sm text-[var(--muted)] mt-1">Verified Shadows can accept pending Walker requests.</p>
              </div>
              <span className="rounded-md border border-[var(--border)] px-3 py-1.5 text-xs text-[var(--muted)]">
                {pendingSessions.length} waiting
              </span>
            </div>

            {pendingSessions.length === 0 ? (
              <div className="px-5 py-16 text-center">
                <div className="mx-auto mb-5 h-10 w-10 rounded-full border border-[var(--border)] bg-[var(--surface-soft)]" />
                <p className="text-sm font-semibold text-[color:rgb(249_250_251/0.78)]">No pending sessions</p>
                <p className="text-xs text-[var(--muted)] mt-1">The queue refreshes automatically.</p>
              </div>
            ) : (
              <div className="divide-y divide-[var(--border)]">
                {pendingSessions.map((session) => (
                  <div key={session.id} className="px-5 py-4 flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2 mb-2">
                        <span className="text-sm font-semibold text-[var(--text)]">{session.walker?.fullName}</span>
                        <span className="rounded-md bg-[color:rgb(110_231_183/0.10)] border border-[color:rgb(110_231_183/0.20)] px-2 py-0.5 text-xs text-[var(--primary)]">
                          Trust {session.walker?.trustScore}/10
                        </span>
                      </div>
                      <p className="text-sm text-[var(--muted)] truncate">
                        {session.plannedRoute?.start} → {session.plannedRoute?.end}
                      </p>
                      <p className="text-xs text-[color:rgb(156_163_175/0.65)] mt-1">
                        Requested at {new Date(session.createdAt).toLocaleTimeString()}
                      </p>
                    </div>
                    <button
                      onClick={() => handleAccept(session.id)}
                      disabled={acceptSession.isPending}
                      className="rounded-md bg-[var(--primary)] hover:bg-[var(--primary-strong)] disabled:bg-[var(--surface-soft)] disabled:text-[var(--muted)] text-[var(--background)] text-sm font-semibold px-5 py-2.5 transition-colors"
                    >
                      Accept
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}
      </main>
    </div>
  )
}
