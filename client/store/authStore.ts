import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import Cookies from 'js-cookie'
import { isAxiosError } from 'axios'
import api from '@/lib/api'

interface User {
  id: string
  fullName: string
  email: string
  role: 'WALKER' | 'SHADOW' | 'ADMIN'
  trustScore: number
  verified: boolean
}

interface AuthState {
  user: User | null
  token: string | null
  isLoading: boolean
  error: string | null
  register: (data: {
    fullName: string
    email: string
    password: string
    role: 'WALKER' | 'SHADOW'
  }) => Promise<void>
  login: (email: string, password: string) => Promise<void>
  logout: () => void
  clearError: () => void
}

const errorMessage = (err: unknown, fallback: string) => {
  if (isAxiosError<{ message?: string }>(err)) {
    return err.response?.data?.message ?? fallback
  }
  return fallback
}

// Cookie-based storage so middleware can read it
const cookieStorage = {
  getItem: (name: string) => {
    const val = Cookies.get(name)
    return val ? decodeURIComponent(val) : null
  },
  setItem: (name: string, value: string) => {
    Cookies.set(name, encodeURIComponent(value), { expires: 7, sameSite: 'lax' })
  },
  removeItem: (name: string) => {
    Cookies.remove(name)
  },
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set) => ({
      user: null,
      token: null,
      isLoading: false,
      error: null,

      register: async (data) => {
        set({ isLoading: true, error: null })
        try {
          const res = await api.post('/auth/register', data)
          localStorage.setItem('token', res.data.token)
          set({ user: res.data.user, token: res.data.token, isLoading: false })
        } catch (err: unknown) {
          set({
            error: errorMessage(err, 'Registration failed'),
            isLoading: false,
          })
        }
      },

      login: async (email, password) => {
        set({ isLoading: true, error: null })
        try {
          const res = await api.post('/auth/login', { email, password })
          localStorage.setItem('token', res.data.token)
          set({ user: res.data.user, token: res.data.token, isLoading: false })
        } catch (err: unknown) {
          set({
            error: errorMessage(err, 'Login failed'),
            isLoading: false,
          })
        }
      },

      logout: () => {
        localStorage.removeItem('token')
        set({ user: null, token: null })
        window.location.href = '/login'
      },

      clearError: () => set({ error: null }),
    }),
    {
      name: 'auth-storage',
      storage: createJSONStorage(() => cookieStorage),
      partialize: (state) => ({ user: state.user, token: state.token }),
    },
  ),
)
