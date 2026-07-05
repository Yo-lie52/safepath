import type { Metadata } from 'next'
import './globals.css'
import Providers from './providers'

export const metadata: Metadata = {
  title: 'SafePath',
  description: 'Community safety monitoring system',
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="en">
      <body className="bg-[var(--background)] font-sans text-[var(--text)] antialiased">
        <Providers>
          {children}
        </Providers>
      </body>
    </html>
  )
}
