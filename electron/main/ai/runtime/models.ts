import path from 'node:path'
import type { TorchBackend } from '../../../../shared/ai/compatibility'
import type { ManagedModelId, ManagedModelInfo } from '../../../../shared/types/ai-models'
import { MODEL_NAMES } from '../../../../shared/ai/model-names'

/** GitHub archive of one commit (the code is pinned: a moving branch could break an install). */
const githubArchive = (repo: string, commit: string) => `https://github.com/${repo}/archive/${commit}.zip`

/** torch device name for a backend (ROCm builds use the "cuda" device). */
export const torchDevice = (backend: TorchBackend) => (backend === 'rocm' ? 'cuda' : backend)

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
  /**
   * Source archive, pinned to a commit (githubArchive) so every install gets the same code.
   * None for models that run on pip packages alone (image models on diffusers): src/<id>/<sourceDir>
   * is then an empty working folder.
   */
  sourceZip?: string
  /**
   * Folder the source is kept in (src/<id>/<sourceDir>). The archive's own top folder is renamed
   * to it, so pinning a new commit does not move an existing install.
   */
  sourceDir: string
  /** Extra packages installed with torch from its index, per backend (their builds must match torch). */
  torchExtras: Partial<Record<TorchBackend, string[]>>
  /** Skip the source's requirements.txt (when it pins something that cannot install everywhere); list packages in extraPackages. */
  skipRequirements?: boolean
  /** Extra pip packages after requirements.txt. */
  extraPackages: string[]
  /** Extra pip packages for one backend only (e.g. onnxruntime-gpu on CUDA). */
  backendPackages?: Partial<Record<TorchBackend, string[]>>
  /** Packages installed without their dependencies (when they pin something that clashes, e.g. the CPU onnxruntime). */
  noDepsPackages?: string[]
  /**
   * Git submodules of the source (a GitHub archive leaves them empty): archive URL pinned to the
   * commit the parent points at, unpacked into `path` (relative to the source dir) before patches.
   */
  submodules?: { path: string; zip: string }[]
  /** Install the source as a package (pip install -e). */
  editable: boolean
  /** Native extensions compiled after the packages (cwd relative to the source dir), with `python <args>`. */
  buildSteps?: { cwd: string; args: string[] }[]
  /**
   * Source fixes applied before building (file relative to the source dir). Idempotent: skipped
   * when `replace` is already there; logged (not fatal) when `find` is missing (upstream changed).
   */
  patches?: { file: string; find: string; replace: string; why: string }[]
  /**
   * Hugging Face weights to prefetch: [repo, allow-pattern subfolders], or explicit file patterns; `dataset` for dataset repos.
   * `dir`: folder under weights/ when it cannot be the repo id (HunyuanImage-3.0's remote code breaks on a dot in the path).
   */
  weights: { repo: string; subfolders: string[]; patterns?: string[]; repoType?: 'dataset'; dir?: string }[]
  /** ForMax engine script (resources/ai-engines, stdio protocol), its arguments and environment. Runs with cwd = source dir. */
  start: (weightsDir: string, backend: TorchBackend) => { script: string; args: string[]; env: Record<string, string> }
}

/**
 * TRELLIS.2 build shared by ForMax Paint Max (texturing) and ForMax Shape Max 2 (image → 3D, B19.1):
 * same pinned source, packages and native extensions. Each model still gets its own environment.
 */
const TRELLIS2_BUILD = {
  python: '3.10',
  sourceZip: githubArchive('microsoft/TRELLIS.2', '75fbf0183001ed9876c8dbb35de6b68552ee08bd'),
  sourceDir: 'TRELLIS.2-main',
  // flash-attn has no Windows wheels: sparse attention runs on xformers (ATTN_BACKEND below).
  torchExtras: { cuda: ['xformers'] },
  skipRequirements: true,
  extraPackages: [
    'pip', 'setuptools', 'wheel', 'ninja', 'huggingface_hub', 'safetensors', 'transformers>=4.56',
    'imageio', 'tqdm', 'easydict', 'opencv-python-headless', 'trimesh', 'kornia', 'timm', 'pillow',
    'zstandard', 'rembg', 'onnxruntime',
    'utils3d @ git+https://github.com/EasternJournalist/utils3d.git@9a4eb15e4021b67b12c460c7057d642626897ec8',
  ],
  editable: false,
  // Native CUDA extensions (setup.sh flags), built with pip inside the Visual Studio environment.
  // pip clones them with their submodules (needs git on PATH).
  buildSteps: [
    { cwd: '.', args: ['-m', 'pip', 'install', '--no-build-isolation', 'git+https://github.com/NVlabs/nvdiffrast.git@v0.4.0'] },
    { cwd: '.', args: ['-m', 'pip', 'install', '--no-build-isolation', 'git+https://github.com/JeffreyXiang/CuMesh.git@12289e1062f0603f2f0d0771b02e1395d247f26f'] },
    // FlexGEMM, pinned and fixed: nvcc + MSVC reject `x.data_ptr<T>()` inside a generic lambda
    // ("type name is not allowed"); `x.template data_ptr<T>()` is the portable spelling.
    {
      cwd: '.',
      args: [
        '{scripts}/build_git_extension.py', 'https://github.com/JeffreyXiang/FlexGEMM.git', '6dd94a859c26ee8246888502eada3dd8ad85532e', '_ext/FlexGEMM',
        '--fix', 'flex_gemm/kernels/cuda/spconv/sparse_neighbor_map.cu::expanded_keys.data_ptr<T>()::expanded_keys.template data_ptr<T>()',
        '--fix', 'flex_gemm/kernels/cuda/spconv/sparse_neighbor_map.cu::valid_keys.data_ptr<T>()::valid_keys.template data_ptr<T>()',
      ],
    },
    // o-voxel, pinned and fixed for MSVC: narrowing size_t → int64 in brace-initialised tensor
    // sizes (C2398), the non-standard `1e-6d` literal suffix (C3688), and <torch/extension.h> in
    // CUDA files, which pulls compiled_autograd.h and fails with C2872 'std' ambiguous (as in Hunyuan Paint).
    {
      cwd: '.',
      args: [
        '{scripts}/build_git_extension.py', 'https://github.com/microsoft/TRELLIS.2.git', '75fbf0183001ed9876c8dbb35de6b68552ee08bd', '_ext/TRELLIS.2', '--sub', 'o-voxel',
        '--fix', 'o-voxel/src/io/svo.cpp::{svo.size()}::{(int64_t)svo.size()}',
        '--fix', 'o-voxel/src/io/svo.cpp::{codes.size()}::{(int64_t)codes.size()}',
        '--fix', 'o-voxel/src/io/filter_parent.cpp::{N_leaf, C}::{(int64_t)N_leaf, (int64_t)C}',
        '--fix', 'o-voxel/src/io/filter_neighbor.cpp::{N, C}::{(int64_t)N, (int64_t)C}',
        '--fix', 'o-voxel/src/convert/flexible_dual_grid.cpp::1e-6d::1e-6',
        '--fix', 'o-voxel/src/convert/flexible_dual_grid.cpp::0.0d)::0.0)',
        ...['o-voxel/src/hash/api.h', 'o-voxel/src/rasterize/api.h', 'o-voxel/src/serialize/api.h', 'o-voxel/src/serialize/api.cu', 'o-voxel/src/hash/hash.cu'].flatMap((f) => [
          '--fix',
          `${f}::#include <torch/extension.h>::#ifdef __CUDACC__\\n#include <torch/types.h>\\n#else\\n#include <torch/extension.h>\\n#endif`,
        ]),
      ],
    },
  ],
} satisfies Partial<Recipe>

export const RECIPES: Record<ManagedModelId, Recipe> = {
  'hunyuan3d-2mini': {
    info: {
      id: 'hunyuan3d-2mini',
      provider: 'hunyuan3d',
      task: 'shape',
      name: MODEL_NAMES['hunyuan3d-2mini'].alias,
      upstream: MODEL_NAMES['hunyuan3d-2mini'].upstream,
      // + HunyuanDiT v1.1 distilled (~14.5 GB) for text → image → 3D, + the turbo weights (~2 GB).
      diskGb: 29,
      vramGb: 6,
      experimental: false,
      // NVIDIA CUDA is the reference; Apple Silicon (MPS) works but is not official; CPU works, very slowly.
      license: {
        ...MODEL_NAMES['hunyuan3d-2mini'].license,
        restrictions: ['territorial'],
      },
      requirements: {
        backends: ['cuda', 'mps', 'cpu'],
        experimentalBackends: ['mps'],
        platforms: ['win32', 'linux', 'darwin'],
        minGpuMemoryMb: 6 * 1024,
        minRamMb: 16 * 1024,
        diskMb: 32 * 1024,
      },
    },
    python: '3.10',
    sourceZip: githubArchive('Tencent-Hunyuan/Hunyuan3D-2', 'f8db63096c8282cb27354314d896feba5ba6ff8a'),
    sourceDir: 'Hunyuan3D-2-main',
    // 4: text → 3D through text → image (HunyuanDiT v1.1 distilled, same Tencent Hunyuan community license).
    // 5: turbo weights for the fast mode (FlashVDM, ADR 0043).
    revision: 5,
    // The PyTorch build (CUDA line / ROCm / MPS / CPU) is chosen from the detected hardware (shared/ai/compatibility.ts).
    torchExtras: {},
    // transformers 5 renamed the DINOv2 layers: the published Hunyuan3D-2 checkpoints need 4.x.
    // sentencepiece + protobuf: HunyuanDiT's mT5 tokenizer ships only spiece.model.
    extraPackages: ['huggingface_hub', 'transformers>=4.46,<5', 'sentencepiece', 'protobuf'],
    editable: true,
    weights: [
      // + the distilled turbo DiT and its VAE for the fast mode (FlashVDM, ADR 0043).
      { repo: 'tencent/Hunyuan3D-2mini', subfolders: ['hunyuan3d-dit-v2-mini', 'hunyuan3d-vae-v2-mini', 'hunyuan3d-dit-v2-mini-turbo', 'hunyuan3d-vae-v2-mini-turbo'] },
      // Text → image for text → 3D (diffusers layout: safetensors, configs and both tokenizers).
      { repo: 'Tencent-Hunyuan/HunyuanDiT-v1.1-Diffusers-Distilled', subfolders: [], patterns: ['*.json', '*.txt', '*.model', '*.safetensors'] },
    ],
    start: (weightsDir, backend) => ({
      script: 'hunyuan_engine.py',
      args: [
        '--model_path', 'tencent/Hunyuan3D-2mini', '--subfolder', 'hunyuan3d-dit-v2-mini', '--turbo_subfolder', 'hunyuan3d-dit-v2-mini-turbo',
        '--device', torchDevice(backend),
        '--t2i_model_path', path.join(weightsDir, 'Tencent-Hunyuan', 'HunyuanDiT-v1.1-Diffusers-Distilled'),
      ],
      // hy3dgen looks for weights in $HY3DGEN_MODELS/<repo>/<subfolder> before downloading.
      // On Apple Silicon, ops MPS lacks fall back to the CPU instead of failing.
      env: { HY3DGEN_MODELS: weightsDir, ...(backend === 'mps' ? { PYTORCH_ENABLE_MPS_FALLBACK: '1' } : {}) },
    }),
  },
  // ForMax Shape Ultra (ADR 0043): Hunyuan3D-2.1 shape only (3.3B DiT, ~10 GB of VRAM). Its PBR
  // painter needs ~21 GB and stays out (evaluated in docs/specs/ai-texturing-evaluation.md).
  'hunyuan3d-21': {
    info: {
      id: 'hunyuan3d-21',
      provider: 'hunyuan3d21',
      task: 'shape',
      name: MODEL_NAMES['hunyuan3d-21'].alias,
      upstream: MODEL_NAMES['hunyuan3d-21'].upstream,
      // DiT checkpoint (~7.4 GB, with its VAE and image encoder) + torch and dependencies.
      diskGb: 16,
      vramGb: 10,
      experimental: true,
      license: { ...MODEL_NAMES['hunyuan3d-21'].license, restrictions: ['territorial'] },
      requirements: {
        backends: ['cuda', 'mps', 'cpu'],
        experimentalBackends: ['mps'],
        platforms: ['win32', 'linux', 'darwin'],
        minGpuMemoryMb: 10 * 1024,
        minRamMb: 24 * 1024,
        diskMb: 18 * 1024,
      },
    },
    python: '3.10',
    sourceZip: githubArchive('Tencent-Hunyuan/Hunyuan3D-2.1', '82920d643c0dc2f7bfd7255f45f62d386edfe60c'),
    sourceDir: 'Hunyuan3D-2.1-main',
    revision: 1,
    torchExtras: {},
    // The repository's requirements.txt is for the whole demo (bpy, deepspeed, cupy, gradio, the
    // painter): only what the shape pipeline (hy3dshape) imports.
    skipRequirements: true,
    extraPackages: [
      'huggingface_hub', 'transformers>=4.46,<5', 'diffusers>=0.30,<0.36', 'accelerate', 'safetensors', 'einops', 'omegaconf', 'pyyaml',
      'numpy<2', 'scipy', 'scikit-image', 'opencv-python-headless', 'trimesh', 'pymeshlab', 'rembg', 'onnxruntime', 'tqdm',
      'pytorch-lightning', 'timm', 'torchdiffeq',
    ],
    // hy3dshape is imported from its folder (hunyuan_engine.py adds it to sys.path).
    editable: false,
    weights: [{ repo: 'tencent/Hunyuan3D-2.1', subfolders: ['hunyuan3d-dit-v2-1'] }],
    start: (weightsDir, backend) => ({
      script: 'hunyuan_engine.py',
      args: ['--package', 'hy3dshape', '--model_path', 'tencent/Hunyuan3D-2.1', '--subfolder', 'hunyuan3d-dit-v2-1', '--checkpoint', 'ckpt', '--device', torchDevice(backend)],
      // Same lookup as Hunyuan3D-2: $HY3DGEN_MODELS/<repo>/<subfolder>. The published checkpoint is a
      // pickled .ckpt (no safetensors): torch 2.6+ loads only tensors by default, and these
      // checkpoints from Tencent's repository need the full loader.
      env: {
        HY3DGEN_MODELS: weightsDir,
        TORCH_FORCE_NO_WEIGHTS_ONLY_LOAD: '1',
        ...(backend === 'mps' ? { PYTORCH_ENABLE_MPS_FALLBACK: '1' } : {}),
      },
    }),
  },
  'trellis-image-large': {
    info: {
      id: 'trellis-image-large',
      provider: 'trellis',
      task: 'shape',
      name: MODEL_NAMES['trellis-image-large'].alias,
      upstream: MODEL_NAMES['trellis-image-large'].upstream,
      // + text-large (text → 3D) and its CLIP text encoder.
      diskGb: 21,
      vramGb: 16,
      experimental: true,
      // Custom CUDA extensions (spconv, xformers…): NVIDIA only; official on Linux, experimental on Windows.
      // Code and weights MIT; to_glb uses nvdiffrast (NVIDIA Source Code License, non-commercial).
      license: {
        ...MODEL_NAMES['trellis-image-large'].license,
        restrictions: ['nonCommercialDependency'],
      },
      requirements: {
        backends: ['cuda'],
        platforms: ['linux', 'win32'],
        experimentalPlatforms: ['win32'],
        minGpuMemoryMb: 16 * 1024,
        minRamMb: 16 * 1024,
        diskMb: 26 * 1024,
        // nvdiffrast and diff-gaussian-rasterization are compiled on install (to_glb bakes the texture with them).
        needsToolchain: { cxx: true, nvcc: true },
      },
    },
    python: '3.10',
    sourceZip: githubArchive('microsoft/TRELLIS', '193e0502b5cb3eb5997ec457d5340e95d09b158e'),
    sourceDir: 'TRELLIS-main',
    // FlexiCubes (Apache-2.0), at the commit TRELLIS pins; the mesh decoder imports it.
    submodules: [{ path: path.join('trellis', 'representations', 'mesh', 'flexicubes'), zip: githubArchive('MaxtirError/FlexiCubes', '815e075a2a400d06c48d94c347674344ed6ae5c5') }],
    // 4: text → 3D (TRELLIS-text-large + CLIP weights). 5: the packages of setup.sh (--basic, spconv,
    // nvdiffrast, mip-splatting): TRELLIS has no requirements.txt, so only torch was installed and the
    // engine failed on `import easydict`.
    revision: 5,
    torchExtras: { cuda: ['xformers'] },
    extraPackages: [
      'pip', 'setuptools', 'wheel', 'ninja', 'huggingface_hub', 'transformers>=4.46,<5',
      // setup.sh --basic, without what only training or the Gradio demo uses (open3d, tensorboard…).
      'pillow', 'imageio', 'imageio-ffmpeg', 'tqdm', 'easydict', 'opencv-python-headless', 'scipy', 'rembg', 'onnxruntime',
      'trimesh', 'xatlas', 'pyvista', 'pymeshfix', 'igraph', 'plyfile',
      'utils3d @ git+https://github.com/EasternJournalist/utils3d.git@9a4eb15e4021b67b12c460c7057d642626897ec8',
      // Sparse convolutions (SPCONV_ALGO=native): prebuilt wheels for Windows and Linux; the newest CUDA
      // build runs with the cu128 torch (spconv ships its own kernels).
      'spconv-cu126',
    ],
    editable: false,
    // open3d (~300 MB) is imported at the top of the text pipeline but only its voxelize() uses it
    // (mesh variants, which ForMax does not call): make the import optional. Annotations are
    // postponed so `mesh: o3d.geometry.TriangleMesh` does not fail without it.
    patches: [
      {
        file: path.join('trellis', 'pipelines', 'trellis_text_to_3d.py'),
        find: 'import open3d as o3d\n',
        replace: 'try:\n    import open3d as o3d  # ForMax: optional, only voxelize() uses it\nexcept ImportError:\n    o3d = None\n',
        why: 'open3d only needed by voxelize() (mesh variants)',
      },
      {
        file: path.join('trellis', 'pipelines', 'trellis_text_to_3d.py'),
        find: 'from typing import *\nimport torch\n',
        replace: 'from __future__ import annotations  # ForMax: o3d annotations without open3d\nfrom typing import *\nimport torch\n',
        why: 'annotations reference o3d, which may be missing',
      },
      // kaolin (no Windows wheels for current torch) is only used for check_tensor's shape asserts.
      {
        file: path.join('trellis', 'representations', 'mesh', 'flexicubes', 'flexicubes.py'),
        find: 'from kaolin.utils.testing import check_tensor\n',
        replace:
          'try:\n    from kaolin.utils.testing import check_tensor\nexcept ImportError:  # ForMax: same shape check without kaolin\n' +
          '    def check_tensor(tensor, shape=None, dtype=None, device=None, throw=True):\n' +
          '        ok = shape is None or (tensor.dim() == len(shape) and all(s is None or s == d for s, d in zip(shape, tensor.shape)))\n' +
          '        if not ok and throw:\n            raise ValueError(f"tensor shape {tuple(tensor.shape)} != {shape}")\n' +
          '        return ok\n',
        why: 'kaolin only provides check_tensor here',
      },
    ],
    // Native CUDA extensions of setup.sh, built with pip inside the Visual Studio environment (needs git).
    buildSteps: [
      { cwd: '.', args: ['-m', 'pip', 'install', '--no-build-isolation', 'git+https://github.com/NVlabs/nvdiffrast.git@v0.4.0'] },
      // Gaussian rasterizer (mip-splatting's, with the kernel_size TRELLIS passes), pinned. Inria license:
      // non-commercial (already flagged by nonCommercialDependency). <torch/extension.h> in CUDA files fails
      // with nvcc + MSVC (C2872 'std' ambiguous), as in o-voxel and Hunyuan Paint.
      {
        cwd: '.',
        args: [
          '{scripts}/build_git_extension.py', 'https://github.com/autonomousvision/mip-splatting.git', 'dda02ab5ecf45d6edb8c540d9bb65c7e451345a9', '_ext/mip-splatting',
          '--sub', 'submodules/diff-gaussian-rasterization',
          ...['submodules/diff-gaussian-rasterization/rasterize_points.cu', 'submodules/diff-gaussian-rasterization/rasterize_points.h'].flatMap((f) => [
            '--fix',
            `${f}::#include <torch/extension.h>::#ifdef __CUDACC__\\n#include <torch/types.h>\\n#else\\n#include <torch/extension.h>\\n#endif`,
          ]),
        ],
      },
    ],
    weights: [
      { repo: 'microsoft/TRELLIS-image-large', subfolders: [] },
      { repo: 'microsoft/TRELLIS-text-large', subfolders: [] },
      // Text encoder of TRELLIS-text (MIT): safetensors + tokenizer only (the repo also has TF/Flax copies).
      { repo: 'openai/clip-vit-large-patch14', subfolders: [], patterns: ['*.json', '*.txt', 'model.safetensors'] },
    ],
    start: (weightsDir) => ({
      script: 'trellis_engine.py',
      // from_pretrained accepts the local snapshot the installer downloaded (weights/<repo>).
      args: [
        '--model_path', path.join(weightsDir, 'microsoft', 'TRELLIS-image-large'),
        '--text_model_path', path.join(weightsDir, 'microsoft', 'TRELLIS-text-large'),
        '--weights_dir', weightsDir,
      ],
      env: { ATTN_BACKEND: 'xformers', SPCONV_ALGO: 'native' },
    }),
  },
  'hunyuan3d-2paint': {
    info: {
      id: 'hunyuan3d-2paint',
      provider: 'hunyuan3d-paint',
      task: 'texture',
      name: MODEL_NAMES['hunyuan3d-2paint'].alias,
      upstream: MODEL_NAMES['hunyuan3d-2paint'].upstream,
      diskGb: 20,
      vramGb: 12,
      experimental: true,
      // Its rasterizer / mesh painter are compiled on install: NVIDIA + C++ compiler + CUDA Toolkit.
      license: {
        ...MODEL_NAMES['hunyuan3d-2paint'].license,
        restrictions: ['territorial'],
      },
      requirements: {
        backends: ['cuda'],
        platforms: ['win32', 'linux'],
        experimentalPlatforms: ['win32'],
        minGpuMemoryMb: 12 * 1024,
        minRamMb: 16 * 1024,
        diskMb: 25 * 1024,
        needsToolchain: { cxx: true, nvcc: true },
      },
    },
    python: '3.10',
    sourceZip: githubArchive('Tencent-Hunyuan/Hunyuan3D-2', 'f8db63096c8282cb27354314d896feba5ba6ff8a'),
    sourceDir: 'Hunyuan3D-2-main',
    revision: 2,
    torchExtras: {},
    extraPackages: ['huggingface_hub', 'transformers>=4.46,<5', 'setuptools', 'wheel', 'ninja', 'pybind11'],
    patches: [
      {
        file: path.join('hy3dgen', 'texgen', 'custom_rasterizer', 'lib', 'custom_rasterizer_kernel', 'rasterizer.h'),
        find: '#include <torch/extension.h>\n',
        replace:
          '// ForMax: with nvcc + MSVC, <torch/extension.h> pulls torch/csrc/dynamo/compiled_autograd.h, which fails\n' +
          "// with C2872 'std' ambiguous symbol. The CUDA kernel only needs tensors and factories.\n" +
          '#ifdef __CUDACC__\n#include <torch/types.h>\n#else\n#include <torch/extension.h>\n#endif\n',
        why: 'nvcc/MSVC C2872 in compiled_autograd.h (PyTorch ≥ 2.4 on Windows)',
      },
    ],
    editable: true,
    buildSteps: [
      { cwd: path.join('hy3dgen', 'texgen', 'custom_rasterizer'), args: ['setup.py', 'install'] },
      { cwd: path.join('hy3dgen', 'texgen', 'differentiable_renderer'), args: ['setup.py', 'install'] },
    ],
    weights: [{ repo: 'tencent/Hunyuan3D-2', subfolders: ['hunyuan3d-paint-v2-0-turbo', 'hunyuan3d-delight-v2-0'] }],
    start: (weightsDir) => ({
      script: 'hunyuan_paint_engine.py',
      args: ['--model_path', 'tencent/Hunyuan3D-2', '--subfolder', 'hunyuan3d-paint-v2-0-turbo'],
      env: { HY3DGEN_MODELS: weightsDir },
    }),
  },
  triposg: {
    info: {
      id: 'triposg',
      provider: 'triposg',
      task: 'shape',
      name: MODEL_NAMES['triposg'].alias,
      upstream: MODEL_NAMES['triposg'].upstream,
      // + SDXL base 1.0 fp16 (~7 GB) to draw the description for text → 3D.
      diskGb: 17,
      vramGb: 8,
      experimental: true,
      // Code and weights MIT. Background removal with rembg/U²-Net (Apache-2.0) instead of the repo's
      // RMBG-1.4 (non-commercial); marching cubes instead of the diso CUDA extension (ADR 0025).
      // Text → image with SDXL 1.0 (CreativeML Open RAIL++-M: commercial use allowed with use-based
      // restrictions, no territorial exclusion) and its fp16 VAE fix (MIT).
      license: { ...MODEL_NAMES.triposg.license, restrictions: [] },
      requirements: {
        // Its image preprocessing calls .cuda(): NVIDIA only.
        backends: ['cuda'],
        platforms: ['win32', 'linux'],
        minGpuMemoryMb: 8 * 1024,
        minRamMb: 16 * 1024,
        diskMb: 20 * 1024,
      },
    },
    python: '3.10',
    sourceZip: githubArchive('VAST-AI-Research/TripoSG', 'fc5c40990181e2a756c4e0b1c2f4d6b5202faf8c'),
    sourceDir: 'TripoSG-main',
    // 2: text → 3D through SDXL (weights + accelerate for its CPU offload).
    revision: 2,
    torchExtras: {},
    // requirements.txt pins numpy==1.22.3 and needs diso (a CUDA build): the same set without them.
    skipRequirements: true,
    extraPackages: [
      'huggingface_hub', 'diffusers', 'transformers>=4.46,<5', 'einops', 'opencv-python', 'trimesh', 'omegaconf',
      'scikit-image', 'numpy<2', 'peft', 'jaxtyping', 'typeguard', 'pymeshlab', 'rembg', 'onnxruntime', 'accelerate',
    ],
    editable: false,
    patches: [
      {
        file: path.join('triposg', 'inference_utils.py'),
        find: 'from diso import DiffDMC\n',
        replace: 'try:\n    from diso import DiffDMC  # optional CUDA build: only the flash decoder needs it\nexcept ImportError:  # ForMax uses use_flash_decoder=False (marching cubes)\n    DiffDMC = None\n',
        why: 'diso needs a CUDA compiler on Windows; the hierarchical decoder does not use it',
      },
    ],
    weights: [
      { repo: 'VAST-AI/TripoSG', subfolders: [] },
      // fp16 safetensors, configs and tokenizers only (the repo also has fp32, ONNX and OpenVINO copies).
      { repo: 'stabilityai/stable-diffusion-xl-base-1.0', subfolders: [], patterns: ['model_index.json', '*/config.json', 'scheduler/*', 'tokenizer/*', 'tokenizer_2/*', '*/*.fp16.safetensors'] },
      { repo: 'madebyollin/sdxl-vae-fp16-fix', subfolders: [], patterns: ['config.json', 'diffusion_pytorch_model.safetensors'] },
    ],
    start: (weightsDir) => ({
      script: 'triposg_engine.py',
      args: [
        '--model_path', path.join(weightsDir, 'VAST-AI', 'TripoSG'),
        '--t2i_model_path', path.join(weightsDir, 'stabilityai', 'stable-diffusion-xl-base-1.0'),
        '--t2i_vae_path', path.join(weightsDir, 'madebyollin', 'sdxl-vae-fp16-fix'),
      ],
      env: {},
    }),
  },
  'trellis2-texture': {
    info: {
      id: 'trellis2-texture',
      provider: 'trellis2-paint',
      task: 'texture',
      name: MODEL_NAMES['trellis2-texture'].alias,
      upstream: MODEL_NAMES['trellis2-texture'].upstream,
      diskGb: 20,
      vramGb: 12,
      experimental: true,
      // Code and weights MIT. Image encoder DINOv3 (Meta's DINOv3 License: commercial use allowed with
      // conditions; served from the ForMax CDN, ADR 0047). Background removal with
      // rembg/U²-Net instead of the repo's RMBG-2.0 (non-commercial). nvdiffrast: NVIDIA license (see licensing.md).
      license: { ...MODEL_NAMES['trellis2-texture'].license, restrictions: [] },
      requirements: {
        backends: ['cuda'],
        platforms: ['win32', 'linux'],
        experimentalPlatforms: ['win32'],
        // Upstream recommends 24 GB; low_vram mode at 512/1024 is what the test measures (B6.8).
        minGpuMemoryMb: 12 * 1024,
        minRamMb: 16 * 1024,
        diskMb: 25 * 1024,
        needsToolchain: { cxx: true, nvcc: true },
      },
    },
    ...TRELLIS2_BUILD,
    // 2: FlexGEMM built from a pinned commit with an nvcc/MSVC fix. 3: o-voxel too.
    revision: 3,
    weights: [
      {
        repo: 'microsoft/TRELLIS.2-4B',
        subfolders: [],
        patterns: [
          'texturing_pipeline.json',
          'ckpts/shape_enc_next_dc_f16c32_fp16.*',
          'ckpts/tex_dec_next_dc_f16c32_fp16.*',
          'ckpts/slat_flow_imgshape2tex_dit_1_3B_512_bf16.*',
          'ckpts/slat_flow_imgshape2tex_dit_1_3B_1024_bf16.*',
        ],
      },
      // Gated on Hugging Face: only the maintainer's token fetches it; users get it from the ForMax CDN (ADR 0047).
      { repo: 'facebook/dinov3-vitl16-pretrain-lvd1689m', subfolders: [], patterns: ['*.json', '*.safetensors'] },
    ],
    start: (weightsDir) => ({
      script: 'trellis2_paint_engine.py',
      args: [
        '--model_path', path.join(weightsDir, 'microsoft', 'TRELLIS.2-4B'),
        '--dino_path', path.join(weightsDir, 'facebook', 'dinov3-vitl16-pretrain-lvd1689m'),
      ],
      env: { ATTN_BACKEND: 'xformers', SPARSE_ATTN_BACKEND: 'xformers', SPARSE_CONV_BACKEND: 'flex_gemm', HF_HUB_OFFLINE: '1', PYTORCH_CUDA_ALLOC_CONF: 'expandable_segments:True' },
    }),
  },
  // B19.1 (ADR 0046): TRELLIS.2 image → shape with PBR materials in one pass. Same build as Paint Max;
  // the texture checkpoints and DINOv3 are shared through weights/ (downloaded once).
  'trellis2-image': {
    info: {
      id: 'trellis2-image',
      provider: 'trellis2',
      task: 'shape',
      name: MODEL_NAMES['trellis2-image'].alias,
      upstream: MODEL_NAMES['trellis2-image'].upstream,
      // Environment (~8 GB) + 4B weights at 512 and 1024 (~16 GB, ~6 GB of them shared with Paint Max).
      diskGb: 25,
      vramGb: 12,
      experimental: true,
      // As Paint Max: code and weights MIT, DINOv3 License (from the ForMax CDN), rembg instead of RMBG-2.0 (non-commercial).
      license: { ...MODEL_NAMES['trellis2-image'].license, restrictions: [] },
      requirements: {
        backends: ['cuda'],
        platforms: ['win32', 'linux'],
        experimentalPlatforms: ['win32'],
        // Upstream asks for 24 GB; low_vram (each model on the GPU only while it runs) at 512/1024 fits 12 GB.
        minGpuMemoryMb: 12 * 1024,
        minRamMb: 24 * 1024,
        diskMb: 28 * 1024,
        needsToolchain: { cxx: true, nvcc: true },
      },
    },
    ...TRELLIS2_BUILD,
    revision: 1,
    weights: [
      {
        repo: 'microsoft/TRELLIS.2-4B',
        subfolders: [],
        patterns: [
          'pipeline.json',
          'ckpts/ss_flow_img_dit_1_3B_64_bf16.*',
          'ckpts/shape_dec_next_dc_f16c32_fp16.*',
          'ckpts/slat_flow_img2shape_dit_1_3B_512_bf16.*',
          'ckpts/slat_flow_img2shape_dit_1_3B_1024_bf16.*',
          'ckpts/tex_dec_next_dc_f16c32_fp16.*',
          'ckpts/slat_flow_imgshape2tex_dit_1_3B_512_bf16.*',
          'ckpts/slat_flow_imgshape2tex_dit_1_3B_1024_bf16.*',
        ],
      },
      // The sparse-structure decoder TRELLIS.2 reuses from TRELLIS (MIT); the engine points the pipeline at it.
      { repo: 'microsoft/TRELLIS-image-large', subfolders: [], patterns: ['ckpts/ss_dec_conv3d_16l8_fp16.*'] },
      { repo: 'facebook/dinov3-vitl16-pretrain-lvd1689m', subfolders: [], patterns: ['*.json', '*.safetensors'] },
    ],
    start: (weightsDir) => ({
      script: 'trellis2_engine.py',
      args: [
        '--model_path', path.join(weightsDir, 'microsoft', 'TRELLIS.2-4B'),
        '--dino_path', path.join(weightsDir, 'facebook', 'dinov3-vitl16-pretrain-lvd1689m'),
        '--weights_dir', weightsDir,
      ],
      env: { ATTN_BACKEND: 'xformers', SPARSE_ATTN_BACKEND: 'xformers', SPARSE_CONV_BACKEND: 'flex_gemm', HF_HUB_OFFLINE: '1', PYTORCH_CUDA_ALLOC_CONF: 'expandable_segments:True' },
    }),
  },
  // Image models (ADR 0034): draw pictures from a description with diffusers; no source archive.
  'z-image-turbo': {
    info: {
      id: 'z-image-turbo',
      provider: 'image',
      task: 'image',
      name: MODEL_NAMES['z-image-turbo'].alias,
      upstream: MODEL_NAMES['z-image-turbo'].upstream,
      // The published transformer is fp32 (~25 GB, cast to bf16 on load) + Qwen3-4B text encoder
      // (~8 GB) + VAE, plus torch and diffusers.
      diskGb: 40,
      // Under ~20 GB of VRAM the transformer is loaded in 4-bit (bitsandbytes) and the rest is
      // offloaded to system memory: 8 GB is enough, at some quality and speed cost.
      vramGb: 8,
      experimental: true,
      // Code, weights and the Qwen3 text encoder: Apache-2.0.
      license: { ...MODEL_NAMES['z-image-turbo'].license, restrictions: [] },
      requirements: {
        // bitsandbytes and bf16 on CUDA; other backends would need 24 GB+ of unified memory.
        backends: ['cuda'],
        platforms: ['win32', 'linux'],
        minGpuMemoryMb: 8 * 1024,
        minRamMb: 32 * 1024,
        diskMb: 42 * 1024,
      },
    },
    python: '3.11',
    sourceDir: 'z-image',
    revision: 1,
    torchExtras: {},
    // ZImagePipeline arrived in diffusers 0.36; the Qwen3 text encoder needs transformers 4.51+.
    extraPackages: ['huggingface_hub', 'diffusers>=0.36', 'transformers>=4.51', 'accelerate', 'safetensors', 'sentencepiece', 'bitsandbytes>=0.45', 'pillow'],
    editable: false,
    weights: [{ repo: 'Tongyi-MAI/Z-Image-Turbo', subfolders: [], patterns: ['model_index.json', '*/*.json', '*/*.txt', '*/*.safetensors', 'tokenizer/*'] }],
    start: (weightsDir, backend) => ({
      script: 'image_engine.py',
      args: ['--kind', 'zimage', '--model_path', path.join(weightsDir, 'Tongyi-MAI', 'Z-Image-Turbo'), '--device', torchDevice(backend)],
      env: {},
    }),
  },
  'sdxl-image': {
    info: {
      id: 'sdxl-image',
      provider: 'image',
      task: 'image',
      name: MODEL_NAMES['sdxl-image'].alias,
      upstream: MODEL_NAMES['sdxl-image'].upstream,
      // fp16 weights (~7 GB, shared with ForMax Shape Pro) + its fp16 VAE fix, the style adapter
      // (IP-Adapter Plus + its ViT-H image encoder, ~3.4 GB, B6.7), plus torch and diffusers.
      diskGb: 15,
      vramGb: 6,
      experimental: false,
      // CreativeML Open RAIL++-M: commercial use allowed with use-based restrictions; VAE fix MIT.
      license: { ...MODEL_NAMES['sdxl-image'].license, restrictions: [] },
      requirements: {
        backends: ['cuda', 'mps', 'cpu'],
        experimentalBackends: ['mps'],
        platforms: ['win32', 'linux', 'darwin'],
        minGpuMemoryMb: 6 * 1024,
        minRamMb: 16 * 1024,
        diskMb: 17 * 1024,
      },
    },
    python: '3.11',
    sourceDir: 'sdxl',
    // 2: style image (IP-Adapter, ADR 0041).
    revision: 2,
    torchExtras: {},
    extraPackages: ['huggingface_hub', 'diffusers>=0.30', 'transformers>=4.46', 'accelerate', 'safetensors', 'pillow'],
    editable: false,
    // The same files ForMax Shape Pro downloads (weights/ is shared: installed once).
    weights: [
      { repo: 'stabilityai/stable-diffusion-xl-base-1.0', subfolders: [], patterns: ['model_index.json', '*/config.json', 'scheduler/*', 'tokenizer/*', 'tokenizer_2/*', '*/*.fp16.safetensors'] },
      { repo: 'madebyollin/sdxl-vae-fp16-fix', subfolders: [], patterns: ['config.json', 'diffusion_pytorch_model.safetensors'] },
      // Style image (B6.7): IP-Adapter Plus for SDXL with the ViT-H image encoder (Apache-2.0).
      { repo: 'h94/IP-Adapter', subfolders: [], patterns: ['models/image_encoder/config.json', 'models/image_encoder/model.safetensors', 'sdxl_models/ip-adapter-plus_sdxl_vit-h.safetensors'] },
    ],
    start: (weightsDir, backend) => ({
      script: 'image_engine.py',
      args: [
        '--kind', 'sdxl',
        '--ip_adapter_path', path.join(weightsDir, 'h94', 'IP-Adapter'),
        '--model_path', path.join(weightsDir, 'stabilityai', 'stable-diffusion-xl-base-1.0'),
        '--vae_path', path.join(weightsDir, 'madebyollin', 'sdxl-vae-fp16-fix'),
        '--device', torchDevice(backend),
      ],
      env: backend === 'mps' ? { PYTORCH_ENABLE_MPS_FALLBACK: '1' } : ({} as Record<string, string>),
    }),
  },
  // ForMax Image Max (ADR 0043): HunyuanImage-3.0, an 80B-parameter mixture of experts (13B active).
  // Tencent asks for at least 3 × 80 GB GPUs: it installs only where the NVIDIA cards add up to that
  // (multiGpu), on every other machine it shows as not compatible.
  'hunyuan-image-3': {
    info: {
      id: 'hunyuan-image-3',
      provider: 'image',
      task: 'image',
      name: MODEL_NAMES['hunyuan-image-3'].alias,
      upstream: MODEL_NAMES['hunyuan-image-3'].upstream,
      // ~170 GB of bf16 weights + torch and transformers.
      diskGb: 180,
      vramGb: 230,
      experimental: true,
      license: { ...MODEL_NAMES['hunyuan-image-3'].license, restrictions: ['territorial'] },
      requirements: {
        backends: ['cuda'],
        platforms: ['linux', 'win32'],
        experimentalPlatforms: ['win32'],
        // 3 × 80 GB cards report ~3 × 79.6 GB.
        minGpuMemoryMb: 230 * 1024,
        multiGpu: true,
        minRamMb: 192 * 1024,
        diskMb: 190 * 1024,
      },
    },
    python: '3.12',
    sourceDir: 'hunyuan-image-3',
    revision: 1,
    torchExtras: {},
    // The model's own code comes with its weights (trust_remote_code).
    extraPackages: ['huggingface_hub', 'transformers>=4.56,<5', 'accelerate>=1.0', 'diffusers>=0.32', 'einops', 'safetensors', 'sentencepiece', 'tokenizers', 'pillow'],
    editable: false,
    weights: [{ repo: 'tencent/HunyuanImage-3.0', subfolders: [], dir: 'tencent/HunyuanImage-3' }],
    start: (weightsDir, backend) => ({
      script: 'image_engine.py',
      args: ['--kind', 'hunyuanimage3', '--model_path', path.join(weightsDir, 'tencent', 'HunyuanImage-3'), '--device', torchDevice(backend)],
      env: { PYTORCH_CUDA_ALLOC_CONF: 'expandable_segments:True' },
    }),
  },
  // ForMax Parts (ADR 0045): Hunyuan3D-Part. P3-SAM labels the triangles of a mesh with parts;
  // X-Part (light release) generates each part as a new closed mesh. One pipeline for both.
  'hunyuan3d-part': {
    info: {
      id: 'hunyuan3d-part',
      provider: 'parts',
      task: 'parts',
      name: MODEL_NAMES['hunyuan3d-part'].alias,
      upstream: MODEL_NAMES['hunyuan3d-part'].upstream,
      // P3-SAM + X-Part + their VAE and conditioner (~9.5 GB) and Sonata, plus torch.
      diskGb: 18,
      // Not published: X-Part is a Hunyuan3D-2-sized DiT (to measure on the first test).
      vramGb: 12,
      experimental: true,
      license: { ...MODEL_NAMES['hunyuan3d-part'].license, restrictions: ['territorial'] },
      requirements: {
        // spconv (Sonata) and bfloat16 autocast on CUDA.
        backends: ['cuda'],
        platforms: ['win32', 'linux'],
        experimentalPlatforms: ['win32'],
        minGpuMemoryMb: 12 * 1024,
        minRamMb: 24 * 1024,
        diskMb: 20 * 1024,
      },
    },
    python: '3.10',
    sourceZip: githubArchive('Tencent-Hunyuan/Hunyuan3D-Part', 'e96be065375438962375b55326416291342958a7'),
    sourceDir: 'Hunyuan3D-Part-main',
    revision: 1,
    torchExtras: {},
    // No requirements.txt at the root. Sonata's packages (spconv, addict, timm) and what P3-SAM and
    // X-Part import; torch_scatter is replaced by a PyTorch stand-in (shims/torch_scatter) and
    // FlashAttention is optional (parts_engine.py).
    skipRequirements: true,
    extraPackages: [
      'huggingface_hub', 'safetensors', 'transformers>=4.46,<5', 'diffusers>=0.30,<0.36', 'accelerate', 'einops', 'omegaconf', 'pyyaml',
      'easydict', 'addict', 'timm', 'numpy<2', 'scipy', 'scikit-learn', 'trimesh', 'pymeshlab', 'numba', 'fpsample', 'pytorch-lightning', 'tqdm',
      // Same build as ForMax Shape Max: spconv ships its own kernels and runs with the cu128 torch.
      'spconv-cu126',
    ],
    editable: false,
    weights: [
      { repo: 'tencent/Hunyuan3D-Part', subfolders: ['p3sam', 'model', 'conditioner', 'scheduler', 'shapevae'], patterns: ['config.json'] },
      { repo: 'facebook/sonata', subfolders: [] },
    ],
    start: (weightsDir, backend) => ({
      script: 'parts_engine.py',
      args: ['--model_path', path.join(weightsDir, 'tencent', 'Hunyuan3D-Part'), '--sonata_dir', path.join(weightsDir, 'facebook', 'sonata'), '--device', torchDevice(backend)],
      env: { HY3DGEN_MODELS: weightsDir, SPCONV_ALGO: 'native', PYTORCH_CUDA_ALLOC_CONF: 'expandable_segments:True' },
    }),
  },
  // ForMax Motion Text (ADR 0045): HY-Motion 1.0 Lite, text → SMPL-H motion. Low-memory mode: the
  // text encoders (Qwen3-8B + CLIP) run on the CPU, the 0.46B motion network on the GPU.
  'hy-motion': {
    info: {
      id: 'hy-motion',
      provider: 'motion',
      task: 'motion',
      name: MODEL_NAMES['hy-motion'].alias,
      upstream: MODEL_NAMES['hy-motion'].upstream,
      // Lite motion network (~1.8 GB) + Qwen3-8B (~16 GB) + CLIP ViT-L/14 (~1.7 GB, shared with
      // ForMax Shape Max), plus torch.
      diskGb: 26,
      // Tencent asks for 24 GB with everything on the GPU; with the encoders on the CPU the motion
      // network needs far less (a community port runs it on 12 GB cards).
      vramGb: 8,
      experimental: true,
      license: { ...MODEL_NAMES['hy-motion'].license, restrictions: ['territorial'] },
      requirements: {
        backends: ['cuda', 'cpu'],
        platforms: ['win32', 'linux', 'darwin'],
        minGpuMemoryMb: 8 * 1024,
        // Qwen3-8B in bf16 lives in system memory.
        minRamMb: 32 * 1024,
        diskMb: 28 * 1024,
      },
    },
    python: '3.11',
    sourceZip: githubArchive('Tencent-Hunyuan/HY-Motion-1.0', 'c71ea6c694d8f221c742ff435d9447fa88f91707'),
    sourceDir: 'HY-Motion-1.0-main',
    revision: 1,
    torchExtras: {},
    // requirements.txt pins torch 2.5.1 (no Blackwell support) and the FBX SDK (not used: ForMax
    // takes the joint positions): its other packages, unpinned where the pin is only a snapshot.
    skipRequirements: true,
    extraPackages: [
      'huggingface_hub', 'torchdiffeq', 'accelerate>=0.30', 'diffusers>=0.26,<0.36', 'transformers>=4.53,<5', 'einops', 'safetensors',
      'numpy<2', 'scipy', 'transforms3d', 'pyyaml', 'omegaconf', 'click', 'requests', 'openai', 'sentencepiece',
    ],
    editable: false,
    // Some files of the repository (body model assets) are Git LFS pointers in the archive.
    buildSteps: [{ cwd: '.', args: ['{scripts}/fetch_lfs.py', 'Tencent-Hunyuan/HY-Motion-1.0', 'c71ea6c694d8f221c742ff435d9447fa88f91707'] }],
    weights: [
      { repo: 'tencent/HY-Motion-1.0', subfolders: ['HY-Motion-1.0-Lite'] },
      { repo: 'Qwen/Qwen3-8B', subfolders: [], patterns: ['*.json', '*.safetensors', '*.txt', 'merges.txt', 'tokenizer*'] },
      { repo: 'openai/clip-vit-large-patch14', subfolders: [], patterns: ['*.json', '*.txt', 'model.safetensors'] },
    ],
    start: (weightsDir, backend) => ({
      script: 'motion_engine.py',
      args: [
        '--model_dir', path.join(weightsDir, 'tencent', 'HY-Motion-1.0', 'HY-Motion-1.0-Lite'),
        '--qwen_dir', path.join(weightsDir, 'Qwen', 'Qwen3-8B'),
        '--clip_dir', path.join(weightsDir, 'openai', 'clip-vit-large-patch14'),
        '--device', backend === 'cuda' ? 'cuda' : 'cpu',
      ],
      env: { USE_HF_MODELS: '0', DISABLE_PROMPT_ENGINEERING: 'True' },
    }),
  },
  // Motion from video (B12.3, ADR 0040): a person detector and a 3D whole-body pose model on ONNX.
  'rtmw3d-pose': {
    info: {
      id: 'rtmw3d-pose',
      provider: 'pose',
      task: 'pose',
      name: MODEL_NAMES['rtmw3d-pose'].alias,
      upstream: MODEL_NAMES['rtmw3d-pose'].upstream,
      // RTMW3D-x (~370 MB) + YOLOX-m (~100 MB), plus torch (its CUDA libraries serve onnxruntime-gpu).
      diskGb: 6,
      vramGb: 2,
      experimental: true,
      // rtmlib, RTMW3D and YOLOX: Apache-2.0. Part of RTMW3D's training data (Human3.6M) is for research.
      license: { ...MODEL_NAMES['rtmw3d-pose'].license, restrictions: [] },
      requirements: {
        backends: ['cuda', 'cpu'],
        platforms: ['win32', 'linux', 'darwin'],
        // Runs on the CPU too (slower): the GPU memory is a recommendation, not a requirement.
        minGpuMemoryMb: 2 * 1024,
        minRamMb: 8 * 1024,
        diskMb: 6 * 1024,
      },
    },
    python: '3.11',
    sourceDir: 'pose',
    revision: 1,
    torchExtras: {},
    extraPackages: ['huggingface_hub', 'numpy', 'opencv-python-headless', 'tqdm'],
    backendPackages: { cuda: ['onnxruntime-gpu>=1.20'], cpu: ['onnxruntime>=1.20'], mps: ['onnxruntime>=1.20'], rocm: ['onnxruntime>=1.20'] },
    // rtmlib pins the CPU onnxruntime and opencv with GUI: its own code needs neither.
    noDepsPackages: ['rtmlib>=0.0.16'],
    editable: false,
    weights: [
      { repo: 'Soykaf/RTMW3D-x', subfolders: [], patterns: ['onnx/rtmw3d-x_8xb64_cocktail14-384x288-b0a0eab7_20240626.onnx'] },
      // OpenMMLab's download servers closed in June 2026: the rtmlib models mirror (YOLOX itself is Apache-2.0).
      { repo: 'DavidPagnon/rtmlib_models', repoType: 'dataset', subfolders: [], patterns: ['YOLOX/yolox_m.onnx'] },
    ],
    start: (weightsDir, backend) => ({
      script: 'pose_engine.py',
      args: [
        '--det', path.join(weightsDir, 'DavidPagnon', 'rtmlib_models', 'YOLOX', 'yolox_m.onnx'),
        '--pose', path.join(weightsDir, 'Soykaf', 'RTMW3D-x', 'onnx', 'rtmw3d-x_8xb64_cocktail14-384x288-b0a0eab7_20240626.onnx'),
        '--device', backend === 'cuda' ? 'cuda' : 'cpu',
      ],
      env: {},
    }),
  },
}

export const MANAGED_MODELS = Object.values(RECIPES).map((r) => r.info)