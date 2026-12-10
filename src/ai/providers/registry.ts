/**
 * AI 3D generation providers. Local ones run as HTTP servers on the user's machine and are
 * called from the Electron main process; remote ones are optional cloud services that use the
 * user's own API key (ADR 0023, shared/ai/remote-providers).
 */
import type { GenerationStage } from '@shared/ai/engine-protocol'
import { MODEL_NAMES } from '@shared/ai/model-names'

export type AiProviderId = 'hunyuan3d' | 'hunyuan3d21' | 'trellis' | 'trellis2' | 'triposg' | 'tripo' | 'meshy' | 'rodin'

/** What a provider can report while generating — the preview adapts to this (no invented progress). */
export interface ProviderCapabilities {
  /** Stages the model really goes through, in order. */
  stages: GenerationStage[]
  /** Real percentage per denoising step. */
  stepProgress: boolean
  /** Real intermediate geometry it can stream. */
  intermediatePoints: ('voxels' | 'gaussians' | 'surface')[]
}

export interface AiProviderInfo {
  id: AiProviderId
  name: string
  kind: 'local' | 'remote'
  /** False = shown in the UI as "pending implementation". */
  available: boolean
  capabilities: { text: boolean; image: boolean; multiview: boolean; texture: boolean }
  generation: ProviderCapabilities
  /** Default base URL of the local server. */
  defaultUrl?: string
  docsUrl: string
  /** Official website of a cloud service (shown in the model manager). */
  website?: string
}

export const AI_PROVIDERS: AiProviderInfo[] = [
  {
    id: 'hunyuan3d',
    name: MODEL_NAMES['hunyuan3d-2mini'].alias,
    kind: 'local',
    available: true,
    // Text goes through text → image (HunyuanDiT, installed with the model since recipe revision 4).
    capabilities: { text: true, image: true, multiview: false, texture: true },
    generation: { stages: ['preprocess', 'condition', 'latent', 'mesh', 'done'], stepProgress: true, intermediatePoints: ['surface'] },
    defaultUrl: 'http://127.0.0.1:8081',
    docsUrl: 'https://github.com/Tencent-Hunyuan/Hunyuan3D-2',
  },
  {
    // Hunyuan3D-2.1, shape only (ADR 0043): image → 3D; textures come from Texture with AI.
    id: 'hunyuan3d21',
    name: MODEL_NAMES['hunyuan3d-21'].alias,
    kind: 'local',
    available: true,
    capabilities: { text: false, image: true, multiview: false, texture: false },
    generation: { stages: ['preprocess', 'condition', 'latent', 'mesh', 'done'], stepProgress: true, intermediatePoints: ['surface'] },
    docsUrl: 'https://github.com/Tencent-Hunyuan/Hunyuan3D-2.1',
  },
  {
    id: 'trellis',
    name: MODEL_NAMES['trellis-image-large'].alias,
    kind: 'local',
    available: true,
    // Text uses TRELLIS-text-large (installed with the model since recipe revision 4).
    capabilities: { text: true, image: true, multiview: true, texture: true },
    generation: { stages: ['preprocess', 'condition', 'structure', 'latent', 'decode', 'mesh', 'done'], stepProgress: false, intermediatePoints: ['voxels', 'gaussians'] },
    defaultUrl: 'http://127.0.0.1:7860',
    docsUrl: 'https://github.com/microsoft/TRELLIS',
  },
  {
    // B19.1 (ADR 0046): TRELLIS.2 image → shape with PBR materials (base colour, roughness, metallic)
    // in one pass. One image for now; several views come with B19.5.
    id: 'trellis2',
    name: MODEL_NAMES['trellis2-image'].alias,
    kind: 'local',
    available: true,
    capabilities: { text: false, image: true, multiview: false, texture: true },
    generation: { stages: ['preprocess', 'condition', 'structure', 'latent', 'texture', 'mesh', 'done'], stepProgress: true, intermediatePoints: ['voxels'] },
    docsUrl: 'https://github.com/microsoft/TRELLIS.2',
  },
  {
    id: 'triposg',
    name: MODEL_NAMES.triposg.alias,
    kind: 'local',
    available: true,
    // MIT, no territorial restriction (ADR 0025). Text goes through SDXL (text → image) first.
    // Shape only; the texture comes from Texture with AI. Streams its estimated surface every few
    // steps (early shape, triposg_engine.py).
    capabilities: { text: true, image: true, multiview: false, texture: false },
    generation: { stages: ['preprocess', 'condition', 'latent', 'mesh', 'done'], stepProgress: true, intermediatePoints: ['surface'] },
    docsUrl: 'https://github.com/VAST-AI-Research/TripoSG',
  },
  { id: 'tripo', name: 'Tripo', kind: 'remote', available: true, capabilities: { text: true, image: true, multiview: true, texture: true }, generation: { stages: ['done'], stepProgress: false, intermediatePoints: [] }, docsUrl: 'https://platform.tripo3d.ai/docs', website: 'https://www.tripo3d.ai' },
  { id: 'meshy', name: 'Meshy', kind: 'remote', available: true, capabilities: { text: true, image: true, multiview: true, texture: true }, generation: { stages: ['done'], stepProgress: false, intermediatePoints: [] }, docsUrl: 'https://docs.meshy.ai', website: 'https://www.meshy.ai' },
  { id: 'rodin', name: 'Rodin (Hyper3D)', kind: 'remote', available: true, capabilities: { text: true, image: true, multiview: true, texture: true }, generation: { stages: ['done'], stepProgress: false, intermediatePoints: [] }, docsUrl: 'https://developer.hyper3d.ai', website: 'https://hyper3d.ai' },
]

export const getProvider = (id: string): AiProviderInfo => AI_PROVIDERS.find((p) => p.id === id) ?? AI_PROVIDERS[0]!
