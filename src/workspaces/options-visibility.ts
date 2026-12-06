/**
 * Which option fields are shown: a field with `showIf` only appears while another field of the same
 * workspace has one of the listed values (its stored value, or its default). Pure, so it is tested.
 */
import type { OptionField, OptionValue } from './options-types'

export function isFieldShown(field: OptionField, fields: readonly OptionField[], values: Readonly<Record<string, OptionValue | undefined>>, workspace: string): boolean {
  if (!field.showIf) return true
  const ref = fields.find((f) => f.id === field.showIf!.field)
  const stored = values[`${workspace}.${field.showIf.field}`]
  const value = stored ?? (ref && 'default' in ref ? ref.default : undefined)
  return typeof value === 'string' && field.showIf.is.includes(value)
}
