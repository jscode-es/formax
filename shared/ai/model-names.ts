/**
 * Names of the managed AI models (decision of the project owner, 2026-12-07). In the app each
 * model goes by a ForMax alias; the model it is built on stays visible where its license asks
 * for it: the license details of the model manager and the credits in Help > About.
 *
 * `cdnId` is the model's id in the CDN manifest and its folder there (models/<cdnId>/…). The
 * internal id (the key) never changes: installs on disk and saved options depend on it.
 */
import type { ManagedModelId } from '../types/ai-models'

export interface ModelNaming {
  /** Name shown everywhere in the app. */
  alias: string
  cdnId: string
  /** The model this is built on and who publishes it (credits and license details). */
  upstream: string
  /** License of the model's weights and code, as published. */
  license: { name: string; url: string }
}

const HUNYUAN_LICENSE = 'Tencent Hunyuan 3D 2.0 Community License'

export const MODEL_NAMES: Record<ManagedModelId, ModelNaming> = {
  'hunyuan3d-2mini': { alias: 'ForMax Shape Medium', cdnId: 'shape-medium', upstream: 'Hunyuan3D-2 mini (Tencent)', license: { name: HUNYUAN_LICENSE, url: 'https://huggingface.co/tencent/Hunyuan3D-2mini/blob/main/LICENSE' } },
  'hunyuan3d-21': { alias: 'ForMax Shape Ultra', cdnId: 'shape-ultra', upstream: 'Hunyuan3D-2.1 (Tencent)', license: { name: 'Tencent Hunyuan 3D 2.1 Community License', url: 'https://huggingface.co/tencent/Hunyuan3D-2.1/blob/main/LICENSE' } },
  triposg: { alias: 'ForMax Shape Pro', cdnId: 'shape-pro', upstream: 'TripoSG (VAST-AI Research)', license: { name: 'MIT', url: 'https://github.com/VAST-AI-Research/TripoSG/blob/main/LICENSE' } },
  'trellis-image-large': { alias: 'ForMax Shape Max', cdnId: 'shape-max', upstream: 'TRELLIS (Microsoft)', license: { name: 'MIT', url: 'https://github.com/microsoft/TRELLIS/blob/main/LICENSE' } },
  'hunyuan3d-2paint': { alias: 'ForMax Paint Pro', cdnId: 'paint-pro', upstream: 'Hunyuan3D-2 Paint (Tencent)', license: { name: HUNYUAN_LICENSE, url: 'https://huggingface.co/tencent/Hunyuan3D-2/blob/main/LICENSE' } },
  'z-image-turbo': { alias: 'ForMax Image Pro', cdnId: 'image-pro', upstream: 'Z-Image Turbo (Tongyi-MAI, Alibaba)', license: { name: 'Apache-2.0', url: 'https://huggingface.co/Tongyi-MAI/Z-Image-Turbo' } },
  'sdxl-image': { alias: 'ForMax Image Lite', cdnId: 'image-lite', upstream: 'Stable Diffusion XL base 1.0 (Stability AI)', license: { name: 'CreativeML Open RAIL++-M', url: 'https://github.com/Stability-AI/generative-models/blob/main/model_licenses/LICENSE-SDXL1.0' } },
  'hunyuan-image-3': { alias: 'ForMax Image Max', cdnId: 'image-max', upstream: 'HunyuanImage-3.0 (Tencent)', license: { name: 'Tencent Hunyuan Community License', url: 'https://huggingface.co/tencent/HunyuanImage-3.0/blob/main/LICENSE' } },
  'hunyuan3d-part': { alias: 'ForMax Parts', cdnId: 'parts', upstream: 'Hunyuan3D-Part: P3-SAM + X-Part (Tencent)', license: { name: 'Tencent Hunyuan 3D Community License', url: 'https://huggingface.co/tencent/Hunyuan3D-Part/blob/main/LICENSE.txt' } },
  'hy-motion': { alias: 'ForMax Motion Text', cdnId: 'motion-text', upstream: 'HY-Motion 1.0 Lite (Tencent)', license: { name: 'Tencent HY-Motion 1.0 Community License', url: 'https://huggingface.co/tencent/HY-Motion-1.0/blob/main/LICENSE.txt' } },
  'rtmw3d-pose': { alias: 'ForMax Motion', cdnId: 'motion', upstream: 'RTMW3D (Shanghai AI Laboratory) + YOLOX (Megvii), via rtmlib', license: { name: 'Apache-2.0', url: 'https://github.com/Tau-J/rtmlib/blob/main/LICENSE' } },
  'trellis2-texture': { alias: 'ForMax Paint Max', cdnId: 'paint-max', upstream: 'TRELLIS.2 (Microsoft) + DINOv3 (Meta)', license: { name: 'MIT (+ DINOv3 License)', url: 'https://github.com/microsoft/TRELLIS.2/blob/main/LICENSE' } },
  // B19.1 (ADR 0046): TRELLIS.2 image → shape + PBR. Provisional alias until the owner decides whether it replaces Shape Max.
  'trellis2-image': { alias: 'ForMax Shape Max 2', cdnId: 'shape-max-2', upstream: 'TRELLIS.2 (Microsoft) + DINOv3 (Meta)', license: { name: 'MIT (+ DINOv3 License)', url: 'https://github.com/microsoft/TRELLIS.2/blob/main/LICENSE' } },
}

/** Other models that come with the ones above (encoders and image generators), with their own licenses. */
export const BUNDLED_COMPONENTS: readonly { name: string; usedBy: ManagedModelId; license: { name: string; url: string } }[] = [
  { name: 'DINOv3 ViT-L/16 (Meta)', usedBy: 'trellis2-texture', license: { name: 'DINOv3 License', url: 'https://ai.meta.com/resources/models-and-libraries/dinov3-license' } },
  { name: 'HunyuanDiT (Tencent)', usedBy: 'hunyuan3d-2mini', license: { name: 'Tencent Hunyuan Community License', url: 'https://huggingface.co/Tencent-Hunyuan/HunyuanDiT-v1.1-Diffusers-Distilled' } },
  { name: 'Stable Diffusion XL base 1.0 (Stability AI)', usedBy: 'triposg', license: { name: 'CreativeML Open RAIL++-M', url: 'https://github.com/Stability-AI/generative-models/blob/main/model_licenses/LICENSE-SDXL1.0' } },
  { name: 'Qwen3-4B text encoder (Alibaba Qwen)', usedBy: 'z-image-turbo', license: { name: 'Apache-2.0', url: 'https://huggingface.co/Qwen/Qwen3-4B' } },
  { name: 'SDXL VAE fp16 fix (madebyollin)', usedBy: 'sdxl-image', license: { name: 'MIT', url: 'https://huggingface.co/madebyollin/sdxl-vae-fp16-fix' } },
  { name: 'IP-Adapter Plus SDXL (h94)', usedBy: 'sdxl-image', license: { name: 'Apache-2.0', url: 'https://huggingface.co/h94/IP-Adapter' } },
  { name: 'OpenCLIP ViT-H/14 image encoder (LAION)', usedBy: 'sdxl-image', license: { name: 'MIT', url: 'https://huggingface.co/laion/CLIP-ViT-H-14-laion2B-s32B-b79K' } },
  { name: 'Sonata (Meta)', usedBy: 'hunyuan3d-part', license: { name: 'Sonata License (see the model card)', url: 'https://huggingface.co/facebook/sonata' } },
  { name: 'Qwen3-8B text encoder (Alibaba Qwen)', usedBy: 'hy-motion', license: { name: 'Apache-2.0', url: 'https://huggingface.co/Qwen/Qwen3-8B' } },
  { name: 'CLIP ViT-L/14 (OpenAI)', usedBy: 'hy-motion', license: { name: 'MIT', url: 'https://github.com/openai/CLIP/blob/main/LICENSE' } },
  { name: 'CLIP ViT-L/14 (OpenAI)', usedBy: 'trellis-image-large', license: { name: 'MIT', url: 'https://github.com/openai/CLIP/blob/main/LICENSE' } },
]

/** Notices some licenses require to be displayed as they are (DINOv3 License). */
export const MODEL_NOTICES = ['Built with DINOv3'] as const

/** Id of a model in the CDN manifest (unknown ids pass through). */
export const cdnModelId = (id: string): string => (MODEL_NAMES as Record<string, ModelNaming | undefined>)[id]?.cdnId ?? id
