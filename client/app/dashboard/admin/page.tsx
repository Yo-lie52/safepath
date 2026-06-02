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
    <main className="min-h-screen bg-[#080b10] text-slate-50">
      <header className="border-b border-slate-800 bg-slate-950 px-5 py-4">
        <div className="mx-auto max-w-6xl flex items-center justify-between gap-4">
          <div>
            <p className="text-xs uppercase tracking-[0.18em] text-cyan-200">SafePath Admin</p>
            <h1 className="text-xl font-semibold mt-1">Verification console</h1>
          </div>
          <button
            onClick={logout}
            className="rounded-md border border-slate-700 px-3 py-2 text-xs font-semibold text-slate-300 hover:text-white"
          >
            Sign out
          </button>
        </div>
      </header>

      <section className="mx-auto max-w-6xl p-5">
        {user.role !== 'ADMIN' ? (
          <div className="rounded-md border border-red-400/30 bg-red-500/10 p-5 text-sm text-red-100">
            Admin access required.
          </div>
        ) : (
          <div className="rounded-md border border-slate-800 bg-slate-950">
            <div className="border-b border-slate-800 px-5 py-4 flex items-center justify-between">
              <div>
                <p className="text-sm font-semibold">Users</p>
                <p className="text-xs text-slate-500 mt-1">Approve Shadows and review trust scores.</p>
              </div>
              <span className="text-xs text-slate-500">{users.length} accounts</span>
            </div>

            {isLoading && <p className="p-5 text-sm text-slate-400">Loading users...</p>}
            {Boolean(error) && <p className="p-5 text-sm text-red-200">Could not load admin users.</p>}

            <div className="divide-y divide-slate-800">
              {users.map((account) => (
                <div key={account.id} className="px-5 py-4 grid gap-3 md:grid-cols-[1fr_auto] md:items-center">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-semibold text-white">{account.fullName}</p>
                      <span className="rounded-md border border-slate-700 px-2 py-0.5 text-xs text-slate-400">
                        {account.role}
                      </span>
                      <span className={`rounded-md border px-2 py-0.5 text-xs ${
                        account.verified
                          ? 'border-cyan-300/30 text-cyan-200'
                          : 'border-amber-300/30 text-amber-200'
                      }`}>
                        {account.verified ? 'Verified' : 'Pending'}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-slate-500">
                      {account.email} · Trust {account.trustScore}/10 · Joined {new Date(account.createdAt).toLocaleDateString()}
                    </p>
                  </div>
                  <button
                    onClick={() => verifyUser.mutate({ userId: account.id, verified: !account.verified })}
                    disabled={verifyUser.isPending || account.role === 'ADMIN'}
                    className="rounded-md bg-cyan-300 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-cyan-200 disabled:bg-slate-800 disabled:text-slate-500"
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
