import { create } from 'zustand'
import type { TransferProgress } from '@shared/cdn/transfer'
import type { UpdateInfo } from '@shared/update/version'

/** Installer download of the Updates dialog (kept here so closing the dialog does not lose it). */
export type UpdateDownloadState =
  | { kind: 'idle' }
  | { kind: 'downloading'; progress: TransferProgress | null }
  | { kind: 'ready' }
  | { kind: 'failed' }

interface UpdateState {
  /** Set by the startup check when the installed version is below the minimum supported one. */
  mandatory: UpdateInfo | null
  download: UpdateDownloadState
  setMandatory: (info: UpdateInfo | null) => void
  setDownload: (download: UpdateDownloadState) => void
}

export const useUpdateStore = create<UpdateState>((set) => ({
  mandatory: null,
  download: { kind: 'idle' },
  setMandatory: (mandatory) => set({ mandatory }),
  setDownload: (download) => set({ download }),
}))
