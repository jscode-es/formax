import { expect, test } from '@playwright/test'
import { launchApp, quitApp, runFromPalette } from './app'

test.describe('ForMax smoke', () => {
  test('opens with an empty scene, adds objects and switches workspaces', async () => {
    const { app, page } = await launchApp()
    try {
      // New projects start empty (no default cube).
      await expect(page.getByText('0 vértices').first()).toBeVisible()

      await runFromPalette(page, 'Cubo')
      await expect(page.getByText('Cubo', { exact: true }).first()).toBeVisible()
      await expect(page.getByText('24 vértices').first()).toBeVisible()

      // Undo removes it again.
      await page.keyboard.press('Control+Z')
      await expect(page.getByText('0 vértices').first()).toBeVisible()

      await page.getByRole('button', { name: 'Escultura' }).click()
      await expect(page.getByText('Grupos de polígonos').first()).toBeVisible()
      await page.getByRole('button', { name: 'Animación' }).click()
      await expect(page.getByText('Captura de movimiento').first()).toBeVisible()
    } finally {
      await quitApp(app)
    }
  })

  test('loads the bundled plugin and runs one of its commands', async () => {
    const { app, page } = await launchApp()
    try {
      await runFromPalette(page, 'Cubo')
      await page.keyboard.press('Control+Shift+P')
      await page.getByRole('combobox').fill('Estadísticas de la selección')
      await expect(page.getByRole('option', { name: /Estadísticas de la selección/ })).toBeVisible()
      await page.keyboard.press('Enter')
      await expect(page.getByText(/24 vertices · 12 triangles/)).toBeVisible()
    } finally {
      await quitApp(app)
    }
  })

  test('generates a walk on an auto-rigged skeleton', async () => {
    const { app, page } = await launchApp()
    try {
      await runFromPalette(page, 'Cubo')
      await page.getByRole('button', { name: 'Rigging' }).click()
      await page.getByRole('button', { name: 'Generar esqueleto' }).click()
      await page.getByRole('button', { name: 'Animación' }).click()
      await page.getByRole('button', { name: 'Generar animación' }).click()
      await expect(page.getByText(/Caminar: \d+ fotogramas/)).toBeVisible()
    } finally {
      await quitApp(app)
    }
  })
})
