import Link from 'next/link'

export default function Home() {
  return (
    <div className="min-h-screen bg-[#080b10] text-slate-50 flex flex-col">
      <header className="w-full border-b border-slate-800/80 px-6 py-4 flex justify-between items-center">
        <div className="flex items-center gap-3">
          <div className="h-8 w-8 rounded-md border border-cyan-300/30 bg-cyan-300/10 flex items-center justify-center text-xs font-semibold text-cyan-200">
            SP
          </div>
          <h1 className="text-sm font-semibold tracking-[0.18em] uppercase">SafePath</h1>
        </div>
        <Link href="/login" className="px-4 py-2 rounded-md bg-cyan-300 text-slate-950 text-sm font-semibold hover:bg-cyan-200 transition-colors">
          Login
        </Link>
      </header>

      <main id="safe-path-overview" className="flex-1 flex flex-col items-center justify-center text-center px-6">
        <p className="text-xs font-semibold tracking-[0.22em] uppercase text-cyan-200 mb-4">
          Community safety network
        </p>
        <h2 className="text-4xl md:text-6xl font-semibold tracking-tight mb-5">
          Walk with a verified Shadow
        </h2>
        <p className="text-slate-400 max-w-xl mb-8 leading-7">
          Real-time journey monitoring with privacy masking, anomaly detection,
          and trust scoring built into every session.
        </p>

        <div className="flex gap-4">
          <Link href="/register" className="px-6 py-3 rounded-md bg-cyan-300 text-slate-950 text-sm font-semibold hover:bg-cyan-200 transition-colors">
            Get Started
          </Link>
          <Link href="#features" className="px-6 py-3 rounded-md border border-slate-700 text-sm font-semibold text-slate-200 hover:border-slate-500 transition-colors">
            Learn More
          </Link>
        </div>
      </main>

      <section id="features" className="border-t border-slate-800 px-6 py-8">
        <div className="mx-auto grid max-w-5xl gap-3 md:grid-cols-3">
          {[
            ['Live monitoring', 'GPS updates stream to a matched Shadow in real time.'],
            ['Privacy masking', 'Tracking stops before the final destination is exposed.'],
            ['SOS escalation', 'Emergency contacts can be notified when SOS is triggered.'],
          ].map(([title, body]) => (
            <div key={title} className="rounded-md border border-slate-800 bg-slate-950 px-4 py-4">
              <p className="text-sm font-semibold text-white">{title}</p>
              <p className="mt-2 text-xs leading-5 text-slate-400">{body}</p>
            </div>
          ))}
        </div>
      </section>

      <footer className="text-center text-xs text-slate-500 py-4">
        SafePath {new Date().getFullYear()}
      </footer>
    </div>
  )
}
