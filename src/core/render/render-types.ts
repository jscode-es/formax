/** Settings of a final render (B13.2), shared by the app and the viewport engine. */
export interface RenderRequest {
  width: number
  height: number
  /** Scene camera node to render from (null = the viewport's view). */
  cameraId: string | null
  background: 'environment' | 'color' | 'transparent'
  backgroundColor: string
  /** Exposure in EV (0 = neutral). */
  exposure: number
  shadows: boolean
  /** Studio environment lighting (image-based). */
  environment: boolean
  environmentIntensity: number
  /** Raster: more than 4 = supersampling. Path tracing: samples per pixel. */
  samples: number
  /** Rasterised (WebGL) or path traced (three-gpu-pathtracer, WebGL 2; stills and turntables). */
  engine?: 'raster' | 'pathtracing'
  /** Turntable: rotation around the target, degrees (0 = a single still). */
  turntableDegrees?: number
}
