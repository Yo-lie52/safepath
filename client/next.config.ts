import type { NextConfig } from 'next'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const clientDir = dirname(fileURLToPath(import.meta.url))

const nextConfig: NextConfig = {
  allowedDevOrigins: ['192.168.100.107', '192.168.45.120'],
  outputFileTracingRoot: clientDir,
}

export default nextConfig
