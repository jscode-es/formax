import { beforeEach, describe, expect, it } from 'vitest'
import { MAX_NOTIFICATIONS, useNotificationStore } from '@/stores/notification-store'

const s = () => useNotificationStore.getState()

describe('notification history', () => {
  beforeEach(() => useNotificationStore.setState({ items: [], panelOpen: false }))

  it('keeps the newest first, unread, and caps the history', () => {
    for (let i = 0; i < MAX_NOTIFICATIONS + 5; i++) s().add({ level: 'info', message: `m${i}` })
    expect(s().items).toHaveLength(MAX_NOTIFICATIONS)
    expect(s().items[0]!.message).toBe(`m${MAX_NOTIFICATIONS + 4}`)
    expect(s().items.every((n) => !n.read)).toBe(true)
  })

  it('opening the panel marks everything read, and new items arrive read while it is open', () => {
    s().add({ level: 'error', message: 'a' })
    s().setPanelOpen(true)
    expect(s().items[0]!.read).toBe(true)
    s().add({ level: 'success', message: 'b' })
    expect(s().items[0]!.read).toBe(true)
    s().setPanelOpen(false)
    s().add({ level: 'warning', message: 'c' })
    expect(s().items[0]!.read).toBe(false)
  })

  it('removes one or clears all', () => {
    s().add({ level: 'info', message: 'a' })
    s().add({ level: 'info', message: 'b' })
    s().remove(s().items[0]!.id)
    expect(s().items.map((n) => n.message)).toEqual(['a'])
    s().clear()
    expect(s().items).toEqual([])
  })
})
