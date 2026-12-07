/**
 * Screenshots that illustrate the documentation topics (Help › Documentation). One image per
 * topic and interface language, in `public/images/docs/<language>/<topic id>.png`, taken from the
 * real app by `npm run docs:screenshots` (tests/screenshots/docs.spec.ts). Pure TS.
 */
export type DocsLanguage = 'es' | 'en'

/** Folder under `public/` (and URL prefix) where the screenshots live. */
export const DOCS_SCREENSHOT_DIR = 'images/docs'

export const docsLanguage = (language: string): DocsLanguage => (language.startsWith('es') ? 'es' : 'en')

/** URL of a topic's screenshot. The file may be missing: the dialog then shows the text alone. */
export function topicScreenshot(topicId: string, language: string): string {
  return `/${DOCS_SCREENSHOT_DIR}/${docsLanguage(language)}/${topicId}.png`
}
