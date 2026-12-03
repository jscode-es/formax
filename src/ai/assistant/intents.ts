import type { AssistantAction, AssistantContext, AssistantReply } from './types'

/**
 * Pure: understands short instructions in Spanish or English ("texturiza esto",
 * "exporta para Unity", "add a sphere") and maps them to app commands.
 * Matching is accent- and case-insensitive on word stems; nothing runs without a click.
 */
interface Intent {
  /** Every group must match (any of its stems). */
  groups: string[][]
  action: AssistantAction
  /** Tie-breaker: more specific intents first. */
  weight?: number
  /** Only when this holds (e.g. something selected). */
  when?: (ctx: AssistantContext) => boolean
}

const VERB_ADD = ['anad', 'agreg', 'crea', 'pon', 'inserta', 'nuevo', 'nueva', 'add', 'create', 'insert', 'new']
const VERB_GO = ['ve ', 'ir ', 'abre', 'abrir', 'cambia', 'modo', 'espacio', 'go ', 'open', 'switch', 'workspace']

const PRIMITIVES: [string, string[]][] = [
  ['cube', ['cubo', 'caja', 'cube', 'box']],
  ['sphere', ['esfera', 'bola', 'sphere', 'ball']],
  ['cylinder', ['cilindro', 'cylinder']],
  ['cone', ['cono', 'cone']],
  ['torus', ['toro', 'donut', 'dona', 'torus']],
  ['plane', ['plano', 'suelo', 'plane', 'floor']],
]

const WORKSPACES: [string, string[]][] = [
  ['ai', ['generacion', 'generar con ia', 'ia ', 'generation']],
  ['modeling', ['modelado', 'modelar', 'modeling', 'modelling']],
  ['sculpt', ['escult', 'sculpt']],
  ['design-2d', ['2d', 'dibujo', 'drawing']],
  ['retopology', ['retopo', 'optimiz', 'reducir poligonos', 'decimat']],
  ['uv-textures', ['uv', 'desplegar', 'unwrap']],
  ['paint-materials', ['pintar', 'pintado', 'material', 'paint']],
  ['rigging', ['rig', 'esqueleto', 'huesos', 'skeleton', 'bones']],
  ['animation', ['anima']],
  ['render', ['render']],
  ['print-3d', ['imprimir', 'impresion', 'impresora', 'print']],
  ['export', ['exporta', 'export']],
]

const PROFILES: [string, string[]][] = [
  ['unity', ['unity']],
  ['unreal', ['unreal']],
  ['godot', ['godot']],
  ['web', ['web', 'navegador', 'browser']],
  ['print', ['imprimir', 'impresion', 'impresora', 'print']],
]

const hasSelection = (ctx: AssistantContext) => !!ctx.selection
const hasMesh = (ctx: AssistantContext) => ctx.selection?.kind === 'mesh'

const INTENTS: Intent[] = [
  ...PRIMITIVES.map(([kind, words]): Intent => ({ groups: [VERB_ADD, words], action: { command: `add.mesh.${kind}`, labelKey: `assistant.i.add`, labelParams: { what: kind } }, weight: 3 })),
  ...PROFILES.map(([id, words]): Intent => ({ groups: [['export', 'exporta', 'guardar para', 'para '], words], action: { command: `export.profile:${id}`, labelKey: 'assistant.i.exportProfile', labelParams: { profile: id } }, weight: 4 })),
  { groups: [['textur', 'colorea', 'pinta con ia', 'texture', 'paint it']], action: { command: 'ai.texture', labelKey: 'assistant.i.texture' }, weight: 3, when: hasMesh },
  { groups: [['genera', 'generate', 'crea un modelo', 'create a model', 'imagen a 3d', 'image to 3d']], action: { command: 'ai.generate', labelKey: 'assistant.i.generate' }, weight: 2 },
  { groups: [['modelos de ia', 'instalar modelo', 'descargar modelo', 'ai models', 'install model', 'download model']], action: { command: 'ai.models', labelKey: 'assistant.i.models' }, weight: 3 },
  { groups: [['importa', 'abrir archivo', 'cargar', 'import', 'load']], action: { command: 'io.import', labelKey: 'assistant.i.import' }, weight: 2 },
  { groups: [['guarda', 'save']], action: { command: 'project.save', labelKey: 'assistant.i.save' }, weight: 1 },
  { groups: [['versiones', 'historial de versiones', 'versions']], action: { command: 'project.versions', labelKey: 'assistant.i.versions' }, weight: 2 },
  { groups: [['deshac', 'undo']], action: { command: 'edit.undo', labelKey: 'assistant.i.undo' }, weight: 2 },
  { groups: [['rehac', 'redo']], action: { command: 'edit.redo', labelKey: 'assistant.i.redo' }, weight: 2 },
  { groups: [['duplica', 'copia', 'duplicate', 'copy']], action: { command: 'edit.duplicate', labelKey: 'assistant.i.duplicate' }, weight: 2, when: hasSelection },
  { groups: [['borra', 'elimina', 'quita', 'delete', 'remove']], action: { command: 'edit.delete', labelKey: 'assistant.i.delete' }, weight: 2, when: hasSelection },
  { groups: [['encuadra', 'centra', 'enfoca', 'frame', 'focus', 'zoom']], action: { command: 'view.frameSelection', labelKey: 'assistant.i.frame' }, weight: 2 },
  { groups: [['suaviza', 'smooth']], action: { command: 'modeling.smoothNormals', labelKey: 'assistant.i.smooth' }, weight: 2, when: hasMesh },
  { groups: [['plano', 'facet', 'flat']], action: { command: 'modeling.flatNormals', labelKey: 'assistant.i.flat' }, weight: 1, when: hasMesh },
  { groups: [['fusiona', 'vertices duplicados', 'merge', 'weld']], action: { command: 'modeling.mergeByDistance', labelKey: 'assistant.i.merge' }, weight: 2, when: hasMesh },
  { groups: [['despliega', 'desplegar', 'unwrap', 'uv auto', 'mapea']], action: { command: 'uv-textures.smartUnwrap', labelKey: 'assistant.i.unwrap' }, weight: 3, when: hasMesh },
  { groups: [['empaqueta', 'pack']], action: { command: 'uv-textures.packIslands', labelKey: 'assistant.i.pack' }, weight: 3, when: hasMesh },
  { groups: [['biblioteca', 'library']], action: { command: 'view.library', labelKey: 'assistant.i.library' }, weight: 2 },
  { groups: [['comprueba', 'revisa', 'check'], ['impres', 'print']], action: { command: 'print-3d.runChecks', labelKey: 'assistant.i.printChecks' }, weight: 4 },
  ...WORKSPACES.map(([id, words]): Intent => ({ groups: [VERB_GO, words], action: { command: `workspace:${id}`, labelKey: 'assistant.i.workspace', labelParams: { workspace: id } }, weight: 1 })),
]

/** Lowercase, no accents, single spaces, padded so word-start stems like "ve " work. */
export function normalize(text: string): string {
  return ` ${text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9ñ\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()} `
}

/** Stem matched at the start of a word ("textur" matches "texturiza", "rig" does not match "origen"). */
const contains = (text: string, stem: string) => text.includes(` ${stem.trimStart()}`)

/** Commands that match the text, best first (at most `limit`). */
export function matchIntents(text: string, ctx: AssistantContext, limit = 3): AssistantAction[] {
  const t = normalize(text)
  const scored: { action: AssistantAction; score: number }[] = []
  for (const intent of INTENTS) {
    if (intent.when && !intent.when(ctx)) continue
    if (!intent.groups.every((g) => g.some((stem) => contains(t, stem)))) continue
    scored.push({ action: intent.action, score: intent.groups.length * 10 + (intent.weight ?? 0) })
  }
  scored.sort((a, b) => b.score - a.score)
  const seen = new Set<string>()
  return scored.filter((s) => !seen.has(s.action.command) && seen.add(s.action.command)).slice(0, limit).map((s) => s.action)
}

/** Built-in reply: matched commands as buttons, or help with examples. */
export function replyTo(text: string, ctx: AssistantContext): AssistantReply {
  if (!normalize(text).trim()) return { textKey: 'assistant.r.empty', actions: [] }
  const actions = matchIntents(text, ctx)
  if (actions.length) return { textKey: actions.length === 1 ? 'assistant.r.one' : 'assistant.r.many', actions }
  return { textKey: 'assistant.r.unknown', actions: [] }
}
