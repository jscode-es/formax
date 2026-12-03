import { useAppStore } from '@/stores/app-store'
import { BOOT_STEPS } from './boot-steps'

/** Minimum time the splash stays visible, to avoid a flash on fast machines. */
const MIN_SPLASH_MS = 1200

let started = false

export async function runBoot(): Promise<void> {
  if (started) return
  started = true

  const { setStep, setReady, setError } = useAppStore.getState()
  const startedAt = performance.now()

  try {
    for (const [index, step] of BOOT_STEPS.entries()) {
      setStep(step.labelKey, index / BOOT_STEPS.length)
      await step.run()
    }
    setStep('boot.done', 1)

    const elapsed = performance.now() - startedAt
    if (elapsed < MIN_SPLASH_MS) {
      await new Promise((r) => setTimeout(r, MIN_SPLASH_MS - elapsed))
    }
    setReady()
  } catch (err) {
    setError(err instanceof Error ? err.message : String(err))
  }
}
