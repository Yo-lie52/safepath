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

export const useMySessionss = () =>
  useQuery({
    queryKey: ['sessions', 'mine'],
    queryFn: async () => {
      const res = await api.get('/sessions/mine')
      return res.data
    },
  })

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
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['sessions'] })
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
