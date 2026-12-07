/** Export presets per destination. Units: the document works in metres. */
export type ExportFormat = 'glb' | 'gltf' | 'obj' | 'stl' | 'ply' | 'fbx' | '3mf' | 'usd'
export type ExportProfileId = 'unity' | 'unreal' | 'godot' | 'web' | 'print'

export interface ExportProfile {
  format: ExportFormat
  upAxis: 'y' | 'z'
  scale: number
}

export const EXPORT_PROFILES: Record<ExportProfileId, ExportProfile> = {
  unity: { format: 'glb', upAxis: 'y', scale: 1 },
  godot: { format: 'glb', upAxis: 'y', scale: 1 },
  web: { format: 'glb', upAxis: 'y', scale: 1 },
  unreal: { format: 'glb', upAxis: 'z', scale: 100 }, // centimetres
  print: { format: '3mf', upAxis: 'z', scale: 1000 }, // millimetres (3MF: slicers' native format; STL still available)
}

/** Formats with a working exporter today. */
export const SUPPORTED_EXPORT_FORMATS: ExportFormat[] = ['glb', 'gltf', 'obj', 'stl', 'ply', 'fbx', '3mf', 'usd']

/** File extension written for a format (USD is exported as a USDZ package). */
export const exportExtension = (format: ExportFormat): string => (format === 'usd' ? 'usdz' : format)
