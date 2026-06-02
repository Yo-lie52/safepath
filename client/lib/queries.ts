import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import api from '@/lib/api'

// ─── Session Queries ───────────────────────────────────────

export const usePendingSessions = () =>
  useQuery({
    queryKey: ['sessions', 'pending'],
    queryFn: async () => {
      const res = await api.get('/sessions/pending')
      return res.data
    },
    refetchInterval: 5000, // replaces the setInterval polling
  })

export const useSession = (sessionId: string | null) =>
  useQuery({
    queryKey: ['sessions', sessionId],
    queryFn: async () => {
      const res = await api.get(`/sessions/${sessionId}`)
      return res.data
    },
    enabled: !!sessionId,
    refetchInterval: (query) => {
      // Poll every 3s while PENDING, stop when ACTIVE
      return query.state.data?.status === 'PENDING' ? 3000 : false
    },
  })

export const useActiveSession = () =>
  useQuery({
    queryKey: ['sessions', 'active'],
    queryFn: async () => {
      const res = await api.get('/sessions/active')
      return res.data
    },
    refetchInterval: 5000,
  })

export const useMySessions = () =>
  useQuery({
    queryKey: ['sessions', 'mine'],
    queryFn: async () => {
      const res = await api.get('/sessions/mine')
      return res.data
    },
  })

export const useEmergencyContacts = () =>
  useQuery({
    queryKey: ['sessions', 'contacts', 'emergency'],
    queryFn: async () => {
      const res = await api.get('/sessions/contacts/emergency')
      return res.data
    },
  })

export const useSaveEmergencyContacts = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (contacts: { id?: string; name: string; phone: string; email?: string }[]) => {
      const res = await api.post('/sessions/contacts/emergency', { contacts })
      return res.data
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['sessions', 'contacts', 'emergency'] })
    },
  })
}

export const useAdminUsers = () =>
  useQuery({
    queryKey: ['sessions', 'admin', 'users'],
    queryFn: async () => {
      const res = await api.get('/sessions/admin/users')
      return res.data
    },
  })

export const useVerifyUser = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({ userId, verified }: { userId: string; verified: boolean }) => {
      const res = await api.patch(`/sessions/admin/users/${userId}/verify`, { verified })
      return res.data
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['sessions', 'admin', 'users'] })
    },
  })
}

// ─── Session Mutations ─────────────────────────────────────

export const useCreateSession = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (plannedRoute: object) => {
      const res = await api.post('/sessions', { plannedRoute })
      return res.data
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['sessions'] })
    },
  })
}

export const useAcceptSession = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (sessionId: string) => {
      const res = await api.patch(`/sessions/${sessionId}/accept`)
      return res.data
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['sessions'] })
    },
  })
}

export const useEndSession = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (sessionId: string) => {
      const res = await api.patch(`/sessions/${sessionId}/end`)
      return res.data
    },
    onSuccess: (endedSession, sessionId) => {
      queryClient.setQueryData(['sessions', 'active'], null)
      queryClient.setQueryData(['sessions', sessionId], endedSession)
      queryClient.invalidateQueries({ queryKey: ['sessions', 'mine'] })
      queryClient.invalidateQueries({ queryKey: ['sessions', 'pending'] })
    },
  })
}

export const useRateShadow = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({
      sessionId,
      score,
      feedback,
    }: {
      sessionId: string
      score: number
      feedback?: string
    }) => {
      const res = await api.post(`/sessions/${sessionId}/rate-shadow`, { score, feedback })
      return res.data
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['sessions'] })
    },
  })
}
