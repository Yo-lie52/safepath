export default function Home() {
  return (
    <div className="min-h-screen bg-zinc-50 dark:bg-black flex flex-col">
      {/* Navbar */}
      <header className="w-full border-b border-zinc-200 dark:border-zinc-800 px-6 py-4 flex justify-between items-center">
        <h1 className="text-lg font-semibold">SafePath</h1>
        <button className="px-4 py-2 rounded-lg bg-black text-white dark:bg-white dark:text-black">
          Login
        </button>
      </header>

      {/* Main Content */}
      <main className="flex-1 flex flex-col items-center justify-center text-center px-6">
        <h2 className="text-4xl font-bold tracking-tight mb-4">
          Navigate Safely
        </h2>
        <p className="text-zinc-600 dark:text-zinc-400 max-w-md mb-6">
          SafePath helps you find safer routes, track locations, and stay aware
          of your surroundings in real time.
        </p>

        <div className="flex gap-4">
          <button className="px-6 py-3 rounded-xl bg-black text-white dark:bg-white dark:text-black">
            Get Started
          </button>
          <button className="px-6 py-3 rounded-xl border border-zinc-300 dark:border-zinc-700">
            Learn More
          </button>
        </div>
      </main>

      {/* Footer */}
      <footer className="text-center text-sm text-zinc-500 py-4">
        © {new Date().getFullYear()} SafePath
      </footer>
    </div>
  );
}