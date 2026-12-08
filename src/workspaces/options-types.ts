import type { AiTask } from '@/stores/ai-store'
/**
 * Declarative options for the right-hand panel. Each workspace lists sections of fields;
 * values live in useOptionsStore under "<workspace>.<field id>".
 * Labels: options.sections.<section id>, options.fields.<field id>.
 */
export interface SelectChoice {
  value: string
  /** Literal label (model names, sizes…). */
  label?: string
  /** i18n key, used when there is no literal label. */
  labelKey?: string
  /** Shown but not selectable (e.g. providers pending implementation). */
  disabled?: boolean
  /** Paid cloud service: not selectable while paid models are turned off. */
  paid?: boolean
  /** Accepts several views of the object (shown as a badge in the list). */
  multiview?: boolean
}

interface FieldBase {
  id: string
  /** Optional i18n key for a help tooltip. */
  helpKey?: string
  /** Shown only while another field of the same workspace has one of these values (e.g. options of one model). */
  showIf?: { field: string; is: readonly string[] }
}

export type OptionField =
  | (FieldBase & { type: 'number'; default: number; min?: number; max?: number; step?: number; unit?: string })
  | (FieldBase & { type: 'slider'; default: number; min: number; max: number; step?: number; unit?: string })
  | (FieldBase & { type: 'select'; default: string; choices: SelectChoice[] })
  | (FieldBase & { type: 'switch'; default: boolean })
  | (FieldBase & { type: 'text'; default: string; placeholder?: string })
  | (FieldBase & { type: 'color'; default: string })
  | (FieldBase & {
      type: 'vector3'
      default: [number, number, number]
      step?: number
      unit?: string
      /** Bind to the active object's transform instead of a stored option value. */
      bind?: TransformBinding
    })
  | (FieldBase & { type: 'button'; command: string; variant?: 'primary' | 'outline'; /** AI task it starts: disabled while one runs, shows progress. */ aiTask?: AiTask })
  | (FieldBase & { type: 'note' })
  /** Field rendered by a dedicated component (see CUSTOM_FIELDS in OptionControl). */
  | (FieldBase & { type: 'custom'; component: 'modifiers' | 'pointCloud' | 'meshReport' | 'material' | 'paintLayers' | 'brushes' | 'paintTexture' | 'lightCamera' | 'layers2d' | 'bone' | 'weightPaint' | 'environment' | 'compare' })

/** Transform property of the active document node a vector field can edit. */
export type TransformBinding = 'position' | 'rotation' | 'scale' | 'dimensions'

export type OptionValue = number | string | boolean | [number, number, number]

export interface OptionSection {
  id: string
  fields: OptionField[]
  /** Collapsed by default. */
  collapsed?: boolean
  /** AI workspace: shown only in that tab of the AI panel ("3D model" or "Image"). */
  studio?: 'model' | 'image'
}

export interface OptionsDefinition {
  sections: OptionSection[]
}

/** Shorthands for choices. */
export const lit = (value: string, label = value): SelectChoice => ({ value, label })
export const key = (value: string, labelKey: string): SelectChoice => ({ value, labelKey })
