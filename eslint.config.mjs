import { defineConfig, globalIgnores } from 'eslint/config'
import nextVitals from 'eslint-config-next/core-web-vitals'

export default defineConfig([
  ...nextVitals,
  {
    rules: {
      // Toasts go through src/lib/notify/toast.ts so they reach the notification history.
      'no-restricted-imports': [
        'error',
        { paths: [{ name: '@kivora/nextjs', importNames: ['toast'], message: "Use `toast` from '@/lib/notify/toast'." }] },
      ],
    },
  },
  {
    files: ['src/lib/notify/toast.ts'],
    rules: { 'no-restricted-imports': 'off' },
  },
  globalIgnores(['.next/**', 'out/**', 'build/**', 'dist-electron/**', 'release/**', 'next-env.d.ts', 'public/draco/**']),
])
