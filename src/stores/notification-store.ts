import { create } from 'zustand'

export type NotificationLevel = 'success' | 'error' | 'warning' | 'info'

export interface AppNotification {
  id: string
  level: NotificationLevel
  message: string
  description?: string
  /** Epoch ms. */
  time: number
  read: boolean
}

export const MAX_NOTIFICATIONS = 100

interface NotificationState {
  items: AppNotification[]
  panelOpen: boolean
  setPanelOpen: (open: boolean) => void
  add: (n: Omit<AppNotification, 'id' | 'time' | 'read'>) => void
  markAllRead: () => void
  remove: (id: string) => void
  clear: () => void
}

let seq = 0

/** History of the app's toasts (session only), newest first; shown from the status-bar bell. */
export const useNotificationStore = create<NotificationState>((set) => ({
  items: [],
  panelOpen: false,
  // Opening the panel marks everything as read.
  setPanelOpen: (panelOpen) => set((s) => ({ panelOpen, items: panelOpen ? s.items.map((n) => (n.read ? n : { ...n, read: true })) : s.items })),
  add: (n) =>
    set((s) => ({
      items: [{ ...n, id: `n${++seq}`, time: Date.now(), read: s.panelOpen }, ...s.items].slice(0, MAX_NOTIFICATIONS),
    })),
  markAllRead: () => set((s) => ({ items: s.items.map((n) => (n.read ? n : { ...n, read: true })) })),
  remove: (id) => set((s) => ({ items: s.items.filter((n) => n.id !== id) })),
  clear: () => set({ items: [] }),
}))
