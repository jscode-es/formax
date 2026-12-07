/**
 * Paint brushes (B8.4) from the app side: the presets panel picks one (its settings go to the
 * options), custom brushes are made from an image and kept in userData/brushes.json, and the
 * painting brush state reads the tip and settings from here.
 */
import { newId } from '@/core/project/factory'
import { BUILTIN_BRUSHES, DEFAULT_BRUSH, presetSettings, type BrushPreset } from '@/geometry/paint/brush-presets'
import { builtinTip, tipFromBytes, tipFromImage, tipToBytes, type BrushTip } from '@/geometry/paint/brush-tips'
import i18n from '@/i18n'
import { toast } from '@/lib/notify/toast'
import { useBrushStore, type CustomBrush } from '@/stores/brush-store'
import { useDialogStore } from '@/stores/dialog-store'
import { useOptionsStore } from '@/stores/options-store'

const KEY = 'paint-materials.'
const opt = <T>(key: string, fallback: T): T => (useOptionsStore.getState().values[KEY + key] as T | undefined) ?? fallback
const set = (key: string, value: string | number | boolean) => useOptionsStore.getState().setValue(KEY + key, value)

export const activeBrushId = () => opt<string>('brushPreset', DEFAULT_BRUSH)

export function allBrushes(): BrushPreset[] {
  return [...BUILTIN_BRUSHES, ...useBrushStore.getState().custom]
}

export function findBrush(id: string): BrushPreset | undefined {
  return allBrushes().find((b) => b.id === id)
}

const customTips = new Map<Uint8Array, BrushTip>()
/** The tip of a preset (null = round). */
export function brushTip(p: BrushPreset | undefined): BrushTip | null {
  if (!p?.tip) return null
  if (p.custom) {
    const c = p as CustomBrush
    let tip = customTips.get(c.tipBytes)
    if (!tip) {
      tip = tipFromBytes(c.tipBytes, c.tipSize)
      customTips.set(c.tipBytes, tip)
    }
    return tip
  }
  return builtinTip(p.tip)
}

/** Picks a preset: its settings are copied into the options (percentages and degrees for the sliders). */
export function selectBrush(id: string): void {
  const p = findBrush(id)
  if (!p) return
  const s = presetSettings(p)
  set('brushPreset', id)
  set('brushHardness', s.hardness)
  set('brushSpacing', Math.round(s.spacing * 100))
  set('brushAngle', s.angle)
  set('brushFollow', s.followStroke)
  set('brushScatter', Math.round(s.scatter * 100))
  set('brushSizeJitter', Math.round(s.sizeJitter * 100))
  set('brushAngleJitter', s.angleJitter)
  set('brushOpacityJitter', Math.round(s.opacityJitter * 100))
  set('brushPressureSize', s.pressureSize)
  if (p.size) set('brushSize', p.size)
}

/** The painting brush settings from the options (tip from the active preset). */
export function brushDynamics() {
  return {
    tip: brushTip(findBrush(activeBrushId())),
    spacing: Math.max(1, opt('brushSpacing', 10)) / 100,
    angle: opt('brushAngle', 0),
    followStroke: opt('brushFollow', false),
    scatter: opt('brushScatter', 0) / 100,
    sizeJitter: opt('brushSizeJitter', 0) / 100,
    angleJitter: opt('brushAngleJitter', 0),
    opacityJitter: opt('brushOpacityJitter', 0) / 100,
    pressureSize: opt('brushPressureSize', false),
  }
}

// ── Custom brushes (userData/brushes.json) ─────────────────────────────────
interface StoredBrush extends Omit<CustomBrush, 'tipBytes'> {
  tip64: string
}

const b64 = (bytes: Uint8Array) => {
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))

async function brushesFile(): Promise<string | null> {
  const api = window.formax
  if (!api) return null
  const { userData } = await api.app.getPaths()
  return `${userData}/brushes.json`
}

export async function loadCustomBrushes(): Promise<void> {
  if (useBrushStore.getState().loaded) return
  try {
    const file = await brushesFile()
    const bytes = file ? await window.formax!.fs.readFileIfExists(file) : null
    const list = bytes ? (JSON.parse(new TextDecoder().decode(bytes)) as StoredBrush[]) : []
    const custom = list.filter((b) => b && typeof b.tip64 === 'string').map(({ tip64, ...b }) => ({ ...b, custom: true as const, tipBytes: unb64(tip64) }))
    useBrushStore.setState({ custom, loaded: true })
  } catch (err) {
    console.error('[brushes] load failed', err)
    useBrushStore.setState({ loaded: true })
  }
}

async function saveCustomBrushes(): Promise<void> {
  const file = await brushesFile()
  if (!file) return
  const list: StoredBrush[] = useBrushStore.getState().custom.map(({ tipBytes, ...b }) => ({ ...b, tip64: b64(tipBytes) }))
  await window.formax!.fs.writeFile(file, new TextEncoder().encode(JSON.stringify(list)))
}

/** Paint › Brushes › Import tip: a PNG/JPEG becomes a custom brush (black or opaque = paint). */
export async function importBrushTip(): Promise<void> {
  const api = window.formax
  if (!api) return void toast.error(i18n.t('project.desktopOnly'))
  const [file] = await api.fs.showOpenDialog({ title: i18n.t('paint.brushes.importTitle'), multiple: false, filters: [{ name: i18n.t('paint.brushes.images'), extensions: ['png', 'jpg', 'jpeg', 'webp'] }] })
  if (!file) return
  try {
    const bytes = await api.fs.readFile(file)
    const ext = file.split('.').pop()?.toLowerCase() ?? 'png'
    const bitmap = await createImageBitmap(new Blob([bytes.slice()], { type: ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : `image/${ext}` }))
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!
    ctx.drawImage(bitmap, 0, 0)
    const img = ctx.getImageData(0, 0, bitmap.width, bitmap.height)
    bitmap.close()
    const tip = tipFromImage(img.data, img.width, img.height)
    const name = file.split(/[\\/]/).pop()!.replace(/\.[^.]+$/, '')
    const brush: CustomBrush = {
      ...presetSettings(BUILTIN_BRUSHES[0]!),
      spacing: 0.25,
      id: `custom-${newId('brush')}`,
      name,
      tip: 'custom',
      custom: true,
      tipSize: tip.size,
      tipBytes: tipToBytes(tip),
    }
    useBrushStore.setState((s) => ({ custom: [...s.custom, brush] }))
    await saveCustomBrushes()
    selectBrush(brush.id)
    toast.success(i18n.t('paint.brushes.imported', { name }))
  } catch (err) {
    console.error(err)
    toast.error(i18n.t('paint.brushes.importFailed'))
  }
}

/** Deletes a custom brush (after confirming). */
export async function deleteCustomBrush(id: string): Promise<void> {
  const brush = useBrushStore.getState().custom.find((b) => b.id === id)
  if (!brush) return
  const ok = await useDialogStore.getState().askConfirm({ title: i18n.t('paint.brushes.deleteTitle', { name: brush.name }), confirmLabel: i18n.t('paint.brushes.delete'), danger: true })
  if (!ok) return
  useBrushStore.setState((s) => ({ custom: s.custom.filter((b) => b.id !== id) }))
  await saveCustomBrushes()
  if (activeBrushId() === id) selectBrush(DEFAULT_BRUSH)
}
