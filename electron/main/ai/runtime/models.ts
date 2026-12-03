import path from 'node:path'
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
  /**
   * Bump whenever the recipe changes in a way an existing install must pick up
   * (packages, versions). Installs with an older revision show as "outdated"
   * and are repaired in place (downloads and weights are reused).
   */
  revision: number
  python: string
  sourceZip: string
  /** Folder name inside the archive. */
  sourceDir: string
  torchIndex: string
  /** Packages installed from the PyTorch index (so their CUDA build matches torch). */
  torchPackages: string[]
  /** Extra pip packages after requirements.txt. */
  extraPackages: string[]
  /** Install the source as a package (pip install -e). */
  editable: boolean
  /** Hugging Face weights to prefetch: [repo, allow-pattern subfolders]. */
  weights: { repo: string; subfolders: string[] }[]
  /** ForMax engine script (resources/ai-engines, stdio protocol), its arguments and environment. Runs with cwd = source dir. */
  start: (weightsDir: string) => { script: string; args: string[]; env: Record<string, string> }
}

export const RECIPES: Record<ManagedModelId, Recipe> = {
  'hunyuan3d-2mini': {
    info: { id: 'hunyuan3d-2mini', provider: 'hunyuan3d', name: 'Hunyuan3D-2 mini', diskGb: 12, vramGb: 6, experimental: false },
    python: '3.10',
    sourceZip: 'https://github.com/Tencent-Hunyuan/Hunyuan3D-2/archive/refs/heads/main.zip',
    sourceDir: 'Hunyuan3D-2-main',
    revision: 2,
    // CUDA 12.8 builds: required for RTX 50 series (Blackwell, sm_120) and still run on older NVIDIA GPUs.
    torchIndex: 'https://download.pytorch.org/whl/cu128',
    torchPackages: ['torch', 'torchvision'],
    // transformers 5 renamed the DINOv2 layers: the published Hunyuan3D-2 checkpoints need 4.x.
    extraPackages: ['huggingface_hub', 'transformers>=4.46,<5'],
    editable: true,
    weights: [{ repo: 'tencent/Hunyuan3D-2mini', subfolders: ['hunyuan3d-dit-v2-mini', 'hunyuan3d-vae-v2-mini'] }],
    start: (weightsDir) => ({
      script: 'hunyuan_engine.py',
      args: ['--model_path', 'tencent/Hunyuan3D-2mini', '--subfolder', 'hunyuan3d-dit-v2-mini'],
      // hy3dgen looks for weights in $HY3DGEN_MODELS/<repo>/<subfolder> before downloading.
      env: { HY3DGEN_MODELS: weightsDir },
    }),
  },
  'trellis-image-large': {
    info: { id: 'trellis-image-large', provider: 'trellis', name: 'TRELLIS image large', diskGb: 16, vramGb: 16, experimental: true },
    python: '3.10',
    sourceZip: 'https://github.com/microsoft/TRELLIS/archive/refs/heads/main.zip',
    sourceDir: 'TRELLIS-main',
    revision: 2,
    torchIndex: 'https://download.pytorch.org/whl/cu128',
    torchPackages: ['torch', 'torchvision', 'xformers'],
    extraPackages: ['huggingface_hub', 'transformers>=4.46,<5'],
    editable: false,
    weights: [{ repo: 'microsoft/TRELLIS-image-large', subfolders: [] }],
    start: (weightsDir) => ({
      script: 'trellis_engine.py',
      // from_pretrained accepts the local snapshot the installer downloaded (weights/<repo>).
      args: ['--model_path', path.join(weightsDir, 'microsoft', 'TRELLIS-image-large')],
      env: { ATTN_BACKEND: 'xformers', SPCONV_ALGO: 'native' },
    }),
  },
}

export const MANAGED_MODELS = Object.values(RECIPES).map((r) => r.info)
