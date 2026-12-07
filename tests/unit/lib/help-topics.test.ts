import { describe, expect, it } from 'vitest'
import { HELP_TOPICS } from '@/help'
import { docsLanguage, topicScreenshot } from '@/help/screenshots'
import { normalizeText, searchTopics, topicForWorkspace, type HelpTopic } from '@/help/topics'
import { WORKSPACE_IDS } from '@/workspaces/registry'

const topics: HelpTopic[] = [
  { id: 'a', section: 'start', title: 'Primeros pasos', body: 'Crea un cubo y guárdalo.' },
  { id: 'b', section: 'workspaces', title: 'Animación', body: 'Fotogramas clave y curvas.', workspace: 'animation' },
  { id: 'c', section: 'workspaces', title: 'Escultura', body: 'Pinceles; la animación no se toca aquí.', workspace: 'sculpt' },
]

describe('help topics', () => {
  it('searches without accents or case, all words, title matches first', () => {
    expect(normalizeText('Animación')).toBe('animacion')
    expect(searchTopics(topics, 'ANIMACION').map((t) => t.id)).toEqual(['b', 'c'])
    expect(searchTopics(topics, 'cubo guardalo').map((t) => t.id)).toEqual(['a'])
    expect(searchTopics(topics, 'cubo curvas')).toEqual([])
    expect(searchTopics(topics, '  ')).toHaveLength(3)
  })

  it('opens on the topic of the active workspace', () => {
    expect(topicForWorkspace(topics, 'sculpt')?.id).toBe('c')
    expect(topicForWorkspace(topics, 'render')?.id).toBe('a')
    expect(topicForWorkspace(topics, null)?.id).toBe('a')
  })

  it('has the same topics in Spanish and English, with one per workspace', () => {
    const es = HELP_TOPICS.es, en = HELP_TOPICS.en
    expect(en.map((t) => [t.id, t.section, t.workspace])).toEqual(es.map((t) => [t.id, t.section, t.workspace]))
    expect(new Set(es.map((t) => t.id)).size).toBe(es.length)
    for (const w of WORKSPACE_IDS) expect(es.filter((t) => t.workspace === w)).toHaveLength(1)
    for (const t of [...es, ...en]) expect(t.body.trim().length).toBeGreaterThan(80)
  })

  it('points each topic to its screenshot in the interface language', () => {
    expect(docsLanguage('es-ES')).toBe('es')
    expect(docsLanguage('fr')).toBe('en')
    expect(topicScreenshot('ws-sculpt', 'es')).toBe('/images/docs/es/ws-sculpt.png')
    expect(topicScreenshot('ws-sculpt', 'en-GB')).toBe('/images/docs/en/ws-sculpt.png')
  })
})
