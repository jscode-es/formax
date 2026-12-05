import { describe, expect, it, vi } from 'vitest'

const info = vi.fn()
vi.mock('@/lib/notify/toast', () => ({ toast: { info: (msg: string) => info(msg) } }))
vi.mock('@/i18n', () => ({ default: { t: (key: string) => key } }))

const { exclusiveAiTask } = await import('@/lib/ai/busy')
const { useAiStore } = await import('@/stores/ai-store')

describe('exclusiveAiTask', () => {
  it('marks the task busy while it runs and frees it afterwards', async () => {
    let seen: unknown = null
    await exclusiveAiTask('generate', async () => {
      seen = useAiStore.getState().busy
    })
    expect(seen).toBe('generate')
    expect(useAiStore.getState().busy).toBeNull()
  })

  it('refuses a second task while one runs (double click, assistant, shortcut)', async () => {
    let release!: () => void
    const first = exclusiveAiTask('generate', () => new Promise<void>((r) => (release = r)))
    const second = vi.fn(async () => {})
    await exclusiveAiTask('texture', second)
    expect(second).not.toHaveBeenCalled()
    expect(info).toHaveBeenCalledWith('ai.busyGenerate')
    release()
    await first
    expect(useAiStore.getState().busy).toBeNull()
  })

  it('frees the lock when the task fails', async () => {
    await expect(exclusiveAiTask('texture', async () => { throw new Error('boom') })).rejects.toThrow('boom')
    expect(useAiStore.getState().busy).toBeNull()
  })
})
