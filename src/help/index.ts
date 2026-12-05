import { HELP_EN } from './en'
import { HELP_ES } from './es'
import type { HelpTopic } from './topics'

/** Documentation per interface language. */
export const HELP_TOPICS: Record<'es' | 'en', HelpTopic[]> = { es: HELP_ES, en: HELP_EN }

export function helpTopics(language: string): HelpTopic[] {
  return language.startsWith('es') ? HELP_ES : HELP_EN
}
