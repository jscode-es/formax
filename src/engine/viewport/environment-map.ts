import * as THREE from 'three'
import { EXRLoader } from 'three/addons/loaders/EXRLoader.js'
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js'
import type { TextureAsset } from '@/core/project/types'

/**
 * Decodes an environment map (B13.1) from the document: Radiance .hdr and OpenEXR keep their
 * high dynamic range (what makes image-based light look real); JPEG/PNG/WebP panoramas work too.
 * The result is an equirectangular texture with its pixels on the CPU, so each renderer (the
 * viewport, a final render) can prefilter it for itself.
 */
export async function decodeEnvironment(asset: TextureAsset): Promise<THREE.Texture> {
  const name = asset.name.toLowerCase()
  const buffer = asset.data.buffer.slice(asset.data.byteOffset, asset.data.byteOffset + asset.data.byteLength) as ArrayBuffer
  let texture: THREE.Texture
  if (name.endsWith('.hdr') || asset.mime === 'image/vnd.radiance') {
    const data = new HDRLoader().setDataType(THREE.HalfFloatType).parse(buffer)
    texture = new THREE.DataTexture(data.data, data.width, data.height, THREE.RGBAFormat, data.type)
  } else if (name.endsWith('.exr') || asset.mime === 'image/x-exr') {
    const data = new EXRLoader().setDataType(THREE.HalfFloatType).parse(buffer)
    texture = new THREE.DataTexture(data.data, data.width, data.height, data.format ?? THREE.RGBAFormat, data.type)
  } else {
    const bitmap = await createImageBitmap(new Blob([buffer], { type: asset.mime }), { imageOrientation: 'flipY' })
    texture = new THREE.Texture(bitmap as unknown as HTMLImageElement)
    texture.colorSpace = THREE.SRGBColorSpace
  }
  texture.mapping = THREE.EquirectangularReflectionMapping
  texture.magFilter = THREE.LinearFilter
  texture.minFilter = THREE.LinearFilter
  texture.generateMipmaps = false
  // Same orientation as three's own loaders: HDR rows are stored top-down (flip), EXR bottom-up;
  // image bitmaps were flipped when decoded (WebGL ignores flipY for them).
  texture.flipY = name.endsWith('.hdr') || asset.mime === 'image/vnd.radiance'
  texture.needsUpdate = true
  return texture
}

/** Prefiltered (PMREM) lighting from an equirectangular map, for one renderer. */
export function prefilterEnvironment(renderer: THREE.WebGLRenderer, map: THREE.Texture): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer)
  const env = pmrem.fromEquirectangular(map).texture
  pmrem.dispose()
  return env
}
