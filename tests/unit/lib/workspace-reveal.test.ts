import { beforeEach, describe, expect, it } from 'vitest'
import { useWorkspaceStore } from '@/stores/workspace-store'

describe('revealViewport', () => {
  beforeEach(() => useWorkspaceStore.setState({ active: 'modeling', lastViewport: 'modeling' }))

  it('goes back from Design 2D to the last workspace that shows the 3D viewport', () => {
    const ws = useWorkspaceStore.getState()
    ws.setActive('sculpt')
    ws.setActive('design-2d')
    useWorkspaceStore.getState().revealViewport()
    expect(useWorkspaceStore.getState().active).toBe('sculpt')
  })

  it('falls back to Modeling when the app started in Design 2D', () => {
    useWorkspaceStore.getState().setActive('design-2d')
    useWorkspaceStore.getState().revealViewport()
    expect(useWorkspaceStore.getState().active).toBe('modeling')
  })

  it('does nothing in a workspace that already shows the viewport', () => {
    useWorkspaceStore.getState().setActive('render')
    useWorkspaceStore.getState().revealViewport()
    expect(useWorkspaceStore.getState().active).toBe('render')
  })
})
