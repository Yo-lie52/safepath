'use client'

import { useState, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { useAuthStore } from '@/store/authStore'

export default function RegisterPage() {
  const router = useRouter()
  const { register, isLoading, error, user, clearError } = useAuthStore()
  const [form, setForm] = useState({
    fullName: '',
    email: '',
    password: '',
    role: 'WALKER' as 'WALKER' | 'SHADOW',
  })

  useEffect(() => {
    if (user) {
      router.push(
        user.role === 'ADMIN'
          ? '/dashboard/admin'
          : user.role === 'WALKER'
          ? '/dashboard/walker'
          : '/dashboard/shadow',
      )
    }
  }, [user, router])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    await register(form)
  }

  return (
    <main className="min-h-screen bg-[#080b10] text-slate-50 grid lg:grid-cols-[0.95fr_1.05fr]">
      <section className="flex items-center justify-center px-5 py-10">
        <div className="w-full max-w-md">
          <div className="mb-8">
            <div className="flex items-center gap-3 mb-10">
              <div className="h-9 w-9 rounded-md border border-cyan-300/30 bg-cyan-300/10 flex items-center justify-center text-xs font-semibold text-cyan-200">
                SP
              </div>
              <span className="text-sm font-semibold tracking-[0.18em] uppercase">SafePath</span>
            </div>
            <p className="text-xs font-semibold tracking-[0.18em] uppercase text-cyan-200 mb-3">
              Join the network
            </p>
            <h1 className="text-3xl font-semibold tracking-tight">Create your account</h1>
            <p className="text-sm text-slate-400 mt-2">
              Choose how you will participate in monitored journeys.
            </p>
          </div>

          {error && (
            <div className="mb-5 rounded-md border border-red-400/30 bg-red-500/10 px-4 py-3 text-sm text-red-200 flex items-start justify-between gap-3">
              <span>{error}</span>
              <button onClick={clearError} className="text-red-200/70 hover:text-red-100">
                Close
              </button>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <label className="block">
              <span className="block text-xs font-medium text-slate-400 mb-2">Full name</span>
              <input
                type="text"
                required
                value={form.fullName}
                onChange={e => setForm({ ...form, fullName: e.target.value })}
                className="w-full rounded-md bg-slate-950 border border-slate-800 px-4 py-3 text-sm text-white placeholder-slate-600 outline-none focus:border-cyan-300/70 focus:ring-2 focus:ring-cyan-300/10 transition-colors"
                placeholder="Your full name"
              />
            </label>

            <label className="block">
              <span className="block text-xs font-medium text-slate-400 mb-2">Email</span>
              <input
                type="email"
                required
                value={form.email}
                onChange={e => setForm({ ...form, email: e.target.value })}
                className="w-full rounded-md bg-slate-950 border border-slate-800 px-4 py-3 text-sm text-white placeholder-slate-600 outline-none focus:border-cyan-300/70 focus:ring-2 focus:ring-cyan-300/10 transition-colors"
                placeholder="you@example.com"
              />
            </label>

            <label className="block">
              <span className="block text-xs font-medium text-slate-400 mb-2">Password</span>
              <input
                type="password"
                required
                minLength={6}
                value={form.password}
                onChange={e => setForm({ ...form, password: e.target.value })}
                className="w-full rounded-md bg-slate-950 border border-slate-800 px-4 py-3 text-sm text-white placeholder-slate-600 outline-none focus:border-cyan-300/70 focus:ring-2 focus:ring-cyan-300/10 transition-colors"
                placeholder="Create a password"
              />
            </label>

            <div>
              <span className="block text-xs font-medium text-slate-400 mb-2">Role</span>
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setForm({ ...form, role: 'WALKER' })}
                  className={`rounded-md border p-4 text-left transition-colors ${
                    form.role === 'WALKER'
                      ? 'border-cyan-300/70 bg-cyan-300/10 text-cyan-100'
                      : 'border-slate-800 bg-slate-950 text-slate-400 hover:border-slate-600'
                  }`}
                >
                  <span className="block text-sm font-semibold">Walker</span>
                  <span className="block text-xs mt-1 text-slate-500">Request monitoring</span>
                </button>
                <button
                  type="button"
                  onClick={() => setForm({ ...form, role: 'SHADOW' })}
                  className={`rounded-md border p-4 text-left transition-colors ${
                    form.role === 'SHADOW'
                      ? 'border-cyan-300/70 bg-cyan-300/10 text-cyan-100'
                      : 'border-slate-800 bg-slate-950 text-slate-400 hover:border-slate-600'
                  }`}
                >
                  <span className="block text-sm font-semibold">Shadow</span>
                  <span className="block text-xs mt-1 text-slate-500">Monitor journeys</span>
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={isLoading}
              className="w-full rounded-md bg-cyan-300 hover:bg-cyan-200 disabled:bg-slate-700 disabled:text-slate-400 text-slate-950 font-semibold py-3 text-sm transition-colors"
            >
              {isLoading ? 'Creating account...' : 'Create account'}
            </button>
          </form>

          <p className="text-sm text-slate-500 mt-6">
            Already registered?{' '}
            <Link href="/login" className="text-cyan-200 hover:text-cyan-100 font-medium">
              Sign in
            </Link>
          </p>
        </div>
      </section>

      <section className="hidden lg:flex flex-col justify-between border-l border-slate-800/80 px-12 py-10 bg-[linear-gradient(135deg,#0d1320_0%,#07131b_56%,#080b10_100%)]">
        <div />
        <div className="max-w-xl">
          <p className="text-xs font-semibold tracking-[0.22em] uppercase text-cyan-200 mb-5">
            Trust minimized by design
          </p>
          <h2 className="text-5xl font-semibold tracking-tight leading-tight">
            Safer walks without exposing final destinations.
          </h2>
          <p className="mt-6 text-slate-400 leading-7">
            SafePath combines verified community matching, live route monitoring,
            anomaly detection, and post-session scoring.
          </p>
        </div>
        <div className="grid grid-cols-2 gap-3 max-w-xl">
          {['Secure handshake', 'Route deviation alerts', 'Signal loss alerts', 'Observer rating'].map((item) => (
            <div key={item} className="rounded-md border border-slate-800 bg-slate-950/40 px-4 py-3">
              <p className="text-xs text-slate-400">{item}</p>
            </div>
          ))}
        </div>
      </section>
    </main>
  )
}
