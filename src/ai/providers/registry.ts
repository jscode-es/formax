/**
 * AI 3D generation providers. Local ones run as HTTP servers on the user's machine and are
 * called from the Electron main process; remote ones are listed but not implemented yet.
 */
export type AiProviderId = 'hunyuan3d' | 'trellis' | 'tripo' | 'meshy' | 'rodin'

export interface AiProviderInfo {
  id: AiProviderId
  name: string
  kind: 'local' | 'remote'
  /** False = shown in the UI as "pending implementation". */
  available: boolean
  capabilities: { text: boolean; image: boolean; multiview: boolean; texture: boolean }
  /** Default base URL of the local server. */
  defaultUrl?: string
  docsUrl: string
}

export const AI_PROVIDERS: AiProviderInfo[] = [
  {
    id: 'hunyuan3d',
    name: 'Hunyuan3D-2',
    kind: 'local',
    available: true,
    // The stock api_server.py has its text-to-image pipeline disabled.
    capabilities: { text: false, image: true, multiview: false, texture: true },
    defaultUrl: 'http://127.0.0.1:8081',
    docsUrl: 'https://github.com/Tencent-Hunyuan/Hunyuan3D-2',
  },
  {
    id: 'trellis',
    name: 'TRELLIS',
    kind: 'local',
    available: true,
    capabilities: { text: false, image: true, multiview: true, texture: true },
    defaultUrl: 'http://127.0.0.1:7860',
    docsUrl: 'https://github.com/microsoft/TRELLIS',
  },
  { id: 'tripo', name: 'Tripo', kind: 'remote', available: false, capabilities: { text: true, image: true, multiview: true, texture: true }, docsUrl: 'https://platform.tripo3d.ai/docs' },
  { id: 'meshy', name: 'Meshy', kind: 'remote', available: false, capabilities: { text: true, image: true, multiview: true, texture: true }, docsUrl: 'https://docs.meshy.ai' },
  { id: 'rodin', name: 'Rodin (Hyper3D)', kind: 'remote', available: false, capabilities: { text: true, image: true, multiview: true, texture: true }, docsUrl: 'https://developer.hyper3d.ai' },
]

export const getProvider = (id: string): AiProviderInfo => AI_PROVIDERS.find((p) => p.id === id) ?? AI_PROVIDERS[0]!
