import { WebIO } from '@gltf-transform/core'
import { KHRDracoMeshCompression, KHRMeshQuantization } from '@gltf-transform/extensions'
import * as draco3d from 'draco3dgltf'

/**
 * Draco compression of a GLB (KHR_draco_mesh_compression), in the main process where the Node
 * build of the encoder (with its .wasm) loads directly. The encoder module is created once.
 */
let encoder: Promise<unknown> | null = null
let decoder: Promise<unknown> | null = null

async function io(): Promise<WebIO> {
  encoder ??= draco3d.createEncoderModule()
  decoder ??= draco3d.createDecoderModule()
  return new WebIO()
    .registerExtensions([KHRDracoMeshCompression, KHRMeshQuantization])
    .registerDependencies({ 'draco3d.encoder': await encoder, 'draco3d.decoder': await decoder })
}

export async function compressGlbDraco(glb: Uint8Array): Promise<Uint8Array> {
  const reader = await io()
  const document = await reader.readBinary(glb)
  // What @gltf-transform/functions' draco() does, without that package (it pulls in sharp).
  document.createExtension(KHRDracoMeshCompression).setRequired(true).setEncoderOptions({ method: KHRDracoMeshCompression.EncoderMethod.EDGEBREAKER })
  return reader.writeBinary(document)
}
