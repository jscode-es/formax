import { create } from 'zustand'

export interface AppNotification {
  id: string
  message: string
  read: boolean
}

interface NotificationState {
  items: AppNotification[]
}

export const useNotificationStore = create<NotificationState>(() => ({ items: [] }))
