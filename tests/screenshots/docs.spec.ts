import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { copyFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { HELP_TOPICS } from '../../src/help'
import { DOCS_SCREENSHOT_DIR, type DocsLanguage } from '../../src/help/screenshots'
import { launchApp, quitApp } from '../e2e/app'

/**
 * Takes the screenshots shown in Help › Documentation: one per topic and language, from the real
 * app with a small scene. Run it with `npm run docs:screenshots` after changing the interface.
 * A shot that fails is reported at the end and the others are still taken; the dialog shows a
 * topic without its image as text alone.
 */

/** Window size of the screenshots: the smallest comfortable layout, so the text stays readable when scaled down. */
const SIZE = { width: 1360, height: 850 }

const WORKSPACES = ['ai', 'modeling', 'sculpt', 'design-2d', 'retopology', 'uv-textures', 'paint-materials', 'rigging', 'animation', 'render', 'print-3d', 'export'] as const

interface Studio {
  page: Page
  /** Interface text for a key of the locale file ("workspaces.sculpt"). */
  t: (key: string) => string
  workspace: (id: (typeof WORKSPACES)[number]) => Promise<void>
  palette: (query: string) => Promise<void>
  /** Closes dialogs and popovers left open by a previous shot. */
  reset: () => Promise<void>
}

/** A shot prepares the screen and may return the selector to capture instead of the whole window. */
type Shot = (s: Studio) => Promise<string | void>

const workspaceShot = (id: (typeof WORKSPACES)[number]): Shot => async (s) => {
  await s.workspace(id)
}

const SHOTS: Record<string, Shot> = {
  'getting-started': async (s) => {
    await s.workspace('modeling')
    await s.page.keyboard.press('Control+Shift+P')
    await s.page.getByPlaceholder(s.t('palette.placeholder')).waitFor()
  },
  interface: workspaceShot('modeling'),
  viewport: async (s) => {
    await s.workspace('modeling')
    return '.viewport'
  },
  ...Object.fromEntries(WORKSPACES.map((id) => [`ws-${id}`, workspaceShot(id)])),
  'ai-models': async (s) => {
    await s.workspace('ai')
    await s.palette(s.t('menu.aiModels'))
    await s.page.getByRole('dialog').first().waitFor()
  },
  'assistant-agents': async (s) => {
    await s.workspace('ai')
    await s.palette(s.t('menu.aiAssistant'))
  },
  'files-library': async (s) => {
    await s.page.getByRole('button', { name: s.t('library.title'), exact: true }).first().click()
  },
  plugins: async (s) => {
    await s.page.keyboard.press('Control+,')
    const dialog = s.page.getByRole('dialog').first()
    await dialog.getByRole('button', { name: s.t('settings.sections.plugins'), exact: true }).click()
  },
  'settings-help': async (s) => {
    await s.page.keyboard.press('Control+,')
    await s.page.getByRole('dialog').first().waitFor()
  },
}

/** Shots whose state must be undone before the next one (a panel that stays open). */
const AFTER: Record<string, Shot> = {
  'assistant-agents': async (s) => s.palette(s.t('menu.aiAssistant')),
}

function translator(language: DocsLanguage): (key: string) => string {
  const file = path.join(process.cwd(), 'src', 'i18n', 'locales', language, 'common.json')
  const texts: unknown = JSON.parse(readFileSync(file, 'utf8'))
  return (key) => {
    let node: unknown = texts
    for (const part of key.split('.')) node = node && typeof node === 'object' ? (node as Record<string, unknown>)[part] : undefined
    if (typeof node !== 'string') throw new Error(`Missing text "${key}" in ${language}`)
    return node
  }
}

function studio(page: Page, language: DocsLanguage): Studio {
  const t = translator(language)
  const settle = () => page.waitForTimeout(700)
  const palette = async (query: string) => {
    await page.keyboard.press('Control+Shift+P')
    const input = page.getByPlaceholder(t('palette.placeholder'))
    await input.fill(query)
    await page.getByRole('option').first().waitFor()
    await page.keyboard.press('Enter')
    await input.waitFor({ state: 'detached' })
  }
  return {
    page,
    t,
    palette,
    workspace: async (id) => {
      const button = page.getByRole('button', { name: t(`workspaces.${id}`), exact: true }).first()
      // A second click on the active workspace would fold the side panel.
      if ((await button.getAttribute('aria-pressed')) !== 'true') await button.click()
      await settle()
    },
    reset: async () => {
      for (let i = 0; i < 3 && (await page.getByRole('dialog').count()) > 0; i++) {
        await page.keyboard.press('Escape')
        await page.waitForTimeout(300)
      }
    },
  }
}

async function resize(app: ElectronApplication): Promise<void> {
  await app.evaluate(({ BrowserWindow }, size) => {
    const win = BrowserWindow.getAllWindows()[0]
    if (!win) return
    if (win.isMaximized()) win.unmaximize()
    win.setContentSize(size.width, size.height)
    win.center()
  }, SIZE)
}

test('every help topic has a shot', () => {
  expect(Object.keys(SHOTS).sort()).toEqual(HELP_TOPICS.es.map((topic) => topic.id).sort())
})

for (const language of ['es', 'en'] as const) {
  test(`documentation screenshots (${language})`, async () => {
    const out = path.join(process.cwd(), 'public', DOCS_SCREENSHOT_DIR, language)
    mkdirSync(out, { recursive: true })
    const { app, page } = await launchApp({ language, showOnboarding: false })
    const failed: string[] = []
    try {
      await resize(app)
      const s = studio(page, language)
      // A small scene, so the panels and the viewport have something to show.
      await s.workspace('modeling')
      await s.palette(s.t('tools.torus'))
      await page.keyboard.press('f')
      await page.waitForTimeout(700)

      for (const topic of HELP_TOPICS[language]) {
        await test.step(topic.id, async () => {
          try {
            await s.reset()
            const target = await SHOTS[topic.id]!(s)
            await page.waitForTimeout(700)
            const file = path.join(out, `${topic.id}.png`)
            if (target) await page.locator(target).first().screenshot({ path: file })
            else await page.screenshot({ path: file })
            await AFTER[topic.id]?.(s)
          } catch (error) {
            failed.push(`${topic.id}: ${error instanceof Error ? error.message.split('\n')[0] : String(error)}`)
          }
        })
      }

      // The welcome dialog uses three of these (it draws an illustration while they are missing).
      if (language === 'es') {
        const onboarding = path.join(process.cwd(), 'public', 'images', 'onboarding')
        mkdirSync(onboarding, { recursive: true })
        for (const [name, topic] of [['ai', 'ws-ai'], ['workspaces', 'interface'], ['agents', 'assistant-agents']] as const) {
          const from = path.join(out, `${topic}.png`)
          const to = path.join(onboarding, `${name}.png`)
          if (existsSync(from) && !existsSync(to)) copyFileSync(from, to)
        }
      }
    } finally {
      await quitApp(app)
    }
    expect(failed, 'shots that could not be taken').toEqual([])
  })
}
