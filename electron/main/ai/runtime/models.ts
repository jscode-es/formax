import type { ManagedModelId, ManagedModelInfo } from '../../../../shared/types/ai-models'

/**
 * Install recipes for managed models. Everything lives under <userData>/ai/:
 *   uv/          the uv tool (Python + package manager), downloaded on demand
 *   envs/<id>/   isolated virtual environment per model
 *   src/<id>/    model source code (GitHub archive)
 *   weights/     model weights (Hugging Face)
 */
export interface Recipe {
  info: ManagedModelInfo
  python: string
  sourceZip: string
  /** Folder name inside the archive. */
  sourceDir: string
  torchIndex: string
  /** Extra pip packages after requirements.txt. */
  extraPackages: string[]
  /** Install the source as a package (pip install -e). */
  editable: boolean
  /** Hugging Face weights to prefetch: [repo, allow-pattern subfolders]. */
  weights: { repo: string; subfolders: string[] }[]
  /** Engine command (relative to the source dir) and readiness check. */
  start: (port: number, weightsDir: string) => { script: string; args: string[]; env: Record<string, string> }
}

export const RECIPES: Record<ManagedModelId, Recipe> = {
  'hunyuan3d-2mini': {
    info: { id: 'hunyuan3d-2mini', provider: 'hunyuan3d', name: 'Hunyuan3D-2 mini', diskGb: 12, vramGb: 6, experimental: false },
    python: '3.10',
    sourceZip: 'https://github.com/Tencent-Hunyuan/Hunyuan3D-2/archive/refs/heads/main.zip',
    sourceDir: 'Hunyuan3D-2-main',
    torchIndex: 'https://download.pytorch.org/whl/cu124',
    extraPackages: ['huggingface_hub'],
    editable: true,
    weights: [{ repo: 'tencent/Hunyuan3D-2mini', subfolders: ['hunyuan3d-dit-v2-mini', 'hunyuan3d-vae-v2-mini'] }],
    start: (port, weightsDir) => ({
      script: 'api_server.py',
      args: ['--host', '127.0.0.1', '--port', String(port), '--model_path', 'tencent/Hunyuan3D-2mini'],
      // hy3dgen looks for weights in $HY3DGEN_MODELS/<repo>/<subfolder> before downloading.
      env: { HY3DGEN_MODELS: weightsDir },
    }),
  },
  'trellis-image-large': {
    info: { id: 'trellis-image-large', provider: 'trellis', name: 'TRELLIS image large', diskGb: 16, vramGb: 16, experimental: true },
    python: '3.10',
    sourceZip: 'https://github.com/microsoft/TRELLIS/archive/refs/heads/main.zip',
    sourceDir: 'TRELLIS-main',
    torchIndex: 'https://download.pytorch.org/whl/cu124',
    extraPackages: ['huggingface_hub', 'gradio==4.44.1', 'gradio_litmodel3d', 'xformers'],
    editable: false,
    weights: [{ repo: 'microsoft/TRELLIS-image-large', subfolders: [] }],
    start: (port) => ({
      script: 'app.py',
      args: [],
      env: { GRADIO_SERVER_NAME: '127.0.0.1', GRADIO_SERVER_PORT: String(port), ATTN_BACKEND: 'xformers', SPCONV_ALGO: 'native' },
    }),
  },
}

export const MANAGED_MODELS = Object.values(RECIPES).map((r) => r.info)
