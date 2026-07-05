'use client'

import { useAuthStore } from '@/store/authStore'
import { useAdminUsers, useVerifyUser } from '@/lib/queries'

interface AdminUser {
  id: string
  fullName: string
  email: string
  role: 'WALKER' | 'SHADOW' | 'ADMIN'
  verified: boolean
  trustScore: number
  createdAt: string
}

export default function AdminDashboard() {
  const { user, logout } = useAuthStore()
  const { data: users = [], isLoading, error } = useAdminUsers() as {
    data: AdminUser[]
    isLoading: boolean
    error: unknown
  }
  const verifyUser = useVerifyUser()

  if (!user) return null

  return (
    <main className="min-h-screen bg-[var(--background)] text-[var(--text)]">
      <header className="border-b border-[var(--border)] bg-[var(--surface)] px-5 py-4">
        <div className="mx-auto max-w-6xl flex items-center justify-between gap-4">
          <div>
            <p className="text-xs uppercase tracking-[0.18em] text-[var(--primary)]">SafePath Admin</p>
            <h1 className="text-xl font-semibold mt-1">Verification console</h1>
          </div>
          <button
            onClick={logout}
            className="rounded-md border border-[var(--border)] px-3 py-2 text-xs font-semibold text-[color:rgb(249_250_251/0.78)] hover:text-[var(--text)]"
          >
            Sign out
          </button>
        </div>
      </header>

      <section className="mx-auto max-w-6xl p-5">
        {user.role !== 'ADMIN' ? (
          <div className="rounded-md border border-[color:rgb(239_68_68/0.30)] bg-[color:rgb(239_68_68/0.10)] p-5 text-sm text-[color:rgb(254_226_226)]">
            Admin access required.
          </div>
        ) : (
          <div className="rounded-md border border-[var(--border)] bg-[var(--surface)]">
            <div className="border-b border-[var(--border)] px-5 py-4 flex items-center justify-between">
              <div>
                <p className="text-sm font-semibold">Users</p>
                <p className="text-xs text-[var(--muted)] mt-1">Approve Shadows and review trust scores.</p>
              </div>
              <span className="text-xs text-[var(--muted)]">{users.length} accounts</span>
            </div>

            {isLoading && <p className="p-5 text-sm text-[var(--muted)]">Loading users...</p>}
            {Boolean(error) && <p className="p-5 text-sm text-[color:rgb(254_202_202)]">Could not load admin users.</p>}

            <div className="divide-y divide-[var(--border)]">
              {users.map((account) => (
                <div key={account.id} className="px-5 py-4 grid gap-3 md:grid-cols-[1fr_auto] md:items-center">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-semibold text-[var(--text)]">{account.fullName}</p>
                      <span className="rounded-md border border-[var(--border)] px-2 py-0.5 text-xs text-[var(--muted)]">
                        {account.role}
                      </span>
                      <span className={`rounded-md border px-2 py-0.5 text-xs ${
                        account.verified
                          ? 'border-[color:rgb(110_231_183/0.30)] text-[var(--primary)]'
                          : 'border-[color:rgb(251_191_36/0.30)] text-[var(--warning)]'
                      }`}>
                        {account.verified ? 'Verified' : 'Pending'}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-[var(--muted)]">
                      {account.email} · Trust {account.trustScore}/10 · Joined {new Date(account.createdAt).toLocaleDateString()}
                    </p>
                  </div>
                  <button
                    onClick={() => verifyUser.mutate({ userId: account.id, verified: !account.verified })}
                    disabled={verifyUser.isPending || account.role === 'ADMIN'}
                    className="rounded-md bg-[var(--primary)] px-4 py-2 text-sm font-semibold text-[var(--background)] hover:bg-[var(--primary-strong)] disabled:bg-[var(--surface-soft)] disabled:text-[var(--muted)]"
                  >
                    {account.verified ? 'Revoke' : 'Verify'}
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>
    </main>
  )
}
