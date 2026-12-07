declare module 'draco3dgltf' {
  /** Emscripten module factories (opaque here: glTF-Transform only passes them along). */
  export function createEncoderModule(options?: object): Promise<unknown>
  export function createDecoderModule(options?: object): Promise<unknown>
}
