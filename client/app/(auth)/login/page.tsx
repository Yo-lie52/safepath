'use client'

import { useState, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { useAuthStore } from '@/store/authStore'

export default function LoginPage() {
  const router = useRouter()
  const { login, isLoading, error, user, clearError } = useAuthStore()
  const [form, setForm] = useState({ email: '', password: '' })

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
    await login(form.email, form.password)
  }

  return (
    <main className="min-h-screen bg-[var(--background)] text-[var(--text)] grid lg:grid-cols-[1.05fr_0.95fr]">
      <section className="hidden lg:flex flex-col justify-between border-r border-[color:rgb(55_65_81/0.80)] px-12 py-10 bg-[linear-gradient(135deg,#1f2937_0%,#273449_52%,var(--background)_100%)]">
        <div className="flex items-center gap-3">
          <div className="h-9 w-9 rounded-md border border-[color:rgb(110_231_183/0.30)] bg-[color:rgb(110_231_183/0.10)] flex items-center justify-center text-xs font-semibold text-[var(--primary)]">
            SP
          </div>
          <span className="text-sm font-semibold tracking-[0.18em] uppercase">SafePath</span>
        </div>

        <div className="max-w-xl">
          <p className="text-xs font-semibold tracking-[0.22em] uppercase text-[var(--primary)] mb-5">
            Community safety monitoring
          </p>
          <h1 className="text-5xl font-semibold tracking-tight leading-tight">
            Technical safeguards for human trust.
          </h1>
          <p className="mt-6 text-[var(--muted)] leading-7">
            Verified community Shadows monitor active walks while privacy masking
            prevents exposure of the final destination.
          </p>
        </div>

        <div className="grid grid-cols-3 gap-3 max-w-xl">
          {['Verified Shadows', 'Masked destination', 'Trust scoring'].map((item) => (
            <div key={item} className="rounded-md border border-[var(--border)] bg-[color:rgb(31_41_55/0.40)] px-4 py-3">
              <p className="text-xs text-[var(--muted)]">{item}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="flex items-center justify-center px-5 py-10">
        <div className="w-full max-w-md">
          <div className="lg:hidden flex items-center gap-3 mb-10">
            <div className="h-9 w-9 rounded-md border border-[color:rgb(110_231_183/0.30)] bg-[color:rgb(110_231_183/0.10)] flex items-center justify-center text-xs font-semibold text-[var(--primary)]">
              SP
            </div>
            <span className="text-sm font-semibold tracking-[0.18em] uppercase">SafePath</span>
          </div>

          <div className="mb-8">
            <p className="text-xs font-semibold tracking-[0.18em] uppercase text-[var(--primary)] mb-3">
              Secure access
            </p>
            <h2 className="text-3xl font-semibold tracking-tight">Sign in</h2>
            <p className="text-sm text-[var(--muted)] mt-2">
              Continue to your Walker or Shadow dashboard.
            </p>
          </div>

          {error && (
            <div className="mb-5 rounded-md border border-[color:rgb(239_68_68/0.30)] bg-[color:rgb(239_68_68/0.10)] px-4 py-3 text-sm text-[color:rgb(254_202_202)] flex items-start justify-between gap-3">
              <span>{error}</span>
              <button onClick={clearError} className="text-[color:rgb(254_202_202/0.70)] hover:text-[color:rgb(254_226_226)]">
                Close
              </button>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <label className="block">
              <span className="block text-xs font-medium text-[var(--muted)] mb-2">Email</span>
              <input
                type="email"
                required
                value={form.email}
                onChange={e => setForm({ ...form, email: e.target.value })}
                className="w-full rounded-md bg-[var(--surface)] border border-[var(--border)] px-4 py-3 text-sm text-[var(--text)] placeholder-[color:rgb(156_163_175/0.65)] outline-none focus:border-[color:rgb(110_231_183/0.70)] focus:ring-2 focus:ring-[color:rgb(110_231_183/0.10)] transition-colors"
                placeholder="you@example.com"
              />
            </label>

            <label className="block">
              <span className="block text-xs font-medium text-[var(--muted)] mb-2">Password</span>
              <input
                type="password"
                required
                value={form.password}
                onChange={e => setForm({ ...form, password: e.target.value })}
                className="w-full rounded-md bg-[var(--surface)] border border-[var(--border)] px-4 py-3 text-sm text-[var(--text)] placeholder-[color:rgb(156_163_175/0.65)] outline-none focus:border-[color:rgb(110_231_183/0.70)] focus:ring-2 focus:ring-[color:rgb(110_231_183/0.10)] transition-colors"
                placeholder="Enter your password"
              />
            </label>

            <button
              type="submit"
              disabled={isLoading}
              className="w-full rounded-md bg-[var(--primary)] hover:bg-[var(--primary-strong)] disabled:bg-[var(--surface-soft)] disabled:text-[var(--muted)] text-[var(--background)] font-semibold py-3 text-sm transition-colors"
            >
              {isLoading ? 'Signing in...' : 'Sign in'}
            </button>
          </form>

          <p className="text-sm text-[var(--muted)] mt-6">
            New to SafePath?{' '}
            <Link href="/register" className="text-[var(--primary)] hover:text-[color:rgb(110_231_183/0.92)] font-medium">
              Create an account
            </Link>
          </p>
        </div>
      </section>
    </main>
  )
}
