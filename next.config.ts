import type { NextConfig } from 'next'

const isProd = process.env.NODE_ENV === 'production'

const nextConfig: NextConfig = {
  // In production the UI is exported as static files and served by Electron (app:// protocol).
  output: isProd ? 'export' : undefined,
  images: { unoptimized: true },
  reactStrictMode: true,
  // Kivora UI ships untranspiled sources.
  transpilePackages: ['@kivora/nextjs', '@kivora/theme'],
}

export default nextConfig
