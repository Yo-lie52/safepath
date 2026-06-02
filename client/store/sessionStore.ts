import { create } from 'zustand'
import { isAxiosError } from 'axios'
import api from '@/lib/api'

interface LocationPoint {
  latitude: number
  longitude: number
  accuracy?: number
  timestamp: string
}

interface PlannedRoute {
  start?: string
  end?: string
  startLat?: number
  startLng?: number
  endLat?: number
  endLng?: number
}

interface Session {
  id: string
  walkerId: string
  shadowId: string | null
  status: 'PENDING' | 'ACTIVE' | 'COMPLETED' | 'FLAGGED'
  plannedRoute: PlannedRoute
  startedAt: string | null
  createdAt: string
  walker: { id: string; fullName: string; trustScore: number }
  shadow?: { id: string; fullName: string; trustScore: number } | null
}

export type AlertType =
  | 'ROUTE_DEVIATION'
  | 'PROLONGED_STOP'
  | 'SIGNAL_LOSS'
  | 'LOW_BATTERY'
  | 'SOS_TRIGGER'
  | 'ATTENTION_PING'

export interface AnomalyAlert {
  type: AlertType
  message: string
  timestamp: string
  deviation?: number
  batteryLevel?: number
  priority?: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL'
}

const errorMessage = (err: unknown, fallback: string) => {
  if (isAxiosError<{ message?: string }>(err)) {
    return err.response?.data?.message ?? fallback
  }
  return fallback
}

interface SessionState {
  currentSession: Session | null
  pendingSessions: Session[]
  liveLocation: LocationPoint | null
  locationHistory: LocationPoint[]
  alerts: AnomalyAlert[]
  isLoading: boolean
  error: string | null
  createSession: (plannedRoute?: PlannedRoute) => Promise<Session | null>
  fetchPendingSessions: () => Promise<void>
  acceptSession: (sessionId: string) => Promise<void>
  endSession: (sessionId: string) => Promise<void>
  refreshSession: (sessionId: string) => Promise<void>
  setLiveLocation: (location: LocationPoint) => void
  addAlert: (alert: AnomalyAlert) => void
  clearAlerts: () => void
  setCurrentSession: (session: Session | null) => void
}

export const useSessionStore = create<SessionState>((set) => ({
  currentSession: null,
  pendingSessions: [],
  liveLocation: null,
  locationHistory: [],
  alerts: [],
  isLoading: false,
  error: null,

  createSession: async (plannedRoute) => {
    set({ isLoading: true, error: null })
    try {
      const res = await api.post('/sessions', { plannedRoute })
      set({ currentSession: res.data, isLoading: false })
      return res.data
    } catch (err: unknown) {
      set({ error: errorMessage(err, 'Failed to create session'), isLoading: false })
      return null
    }
  },

  fetchPendingSessions: async () => {
    try {
      const res = await api.get('/sessions/pending')
      set({ pendingSessions: res.data })
    } catch {
      // silent fail — polling will retry
    }
  },

  acceptSession: async (sessionId) => {
    set({ isLoading: true, error: null })
    try {
      const res = await api.patch(`/sessions/${sessionId}/accept`)
      set({
        currentSession: res.data,
        pendingSessions: [],
        isLoading: false,
      })
    } catch (err: unknown) {
      set({ error: errorMessage(err, 'Failed to accept session'), isLoading: false })
    }
  },

  endSession: async (sessionId) => {
    set({ isLoading: true })
    try {
      await api.patch(`/sessions/${sessionId}/end`)
      set({
        currentSession: null,
        locationHistory: [],
        liveLocation: null,
        isLoading: false,
      })
    } catch {
      set({ isLoading: false })
    }
  },

  refreshSession: async (sessionId) => {
    try {
      const res = await api.get(`/sessions/${sessionId}`)
      set({ currentSession: res.data })
    } catch {
      // silent fail
    }
  },

  setLiveLocation: (location) =>
    set((state) => ({
      liveLocation: location,
      locationHistory: [...state.locationHistory, location].slice(-200),
    })),

  addAlert: (alert) =>
    set((state) => ({ alerts: [alert, ...state.alerts] })),

  clearAlerts: () => set({ alerts: [] }),

  setCurrentSession: (session) => set({ currentSession: session }),
}))
