'use client'

import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from '@kivora/nextjs'
import { AssistantPanel } from '@/components/assistant/AssistantPanel'
import { Canvas2DEditor } from '@/components/canvas2d/Canvas2DEditor'
import { UvEditor } from '@/components/uv/UvEditor'
import { Viewport } from '@/components/viewport/Viewport'
import { useLayoutStore } from '@/stores/layout-store'
import { useWorkspaceStore } from '@/stores/workspace-store'
import { getWorkspace } from '@/workspaces/registry'
import { ActivityBar } from './ActivityBar'
import { BottomPanel } from './BottomPanel'
import { OptionsPanel } from './OptionsPanel'
import { SideBar } from './SideBar'

/**
 * Main layout:
 * activity bar | side bar | (viewport / bottom panel) | options panel | assistant
 * The bottom panel only exists in workspaces that declare one (animation → timeline).
 */
export function Workbench() {
  const panels = useLayoutStore((s) => s.panels)
  const epoch = useLayoutStore((s) => s.epoch)
  const workspace = getWorkspace(useWorkspaceStore((s) => s.active))
  const showBottom = Boolean(workspace.bottomPanel) && panels.bottom

  return (
    <div className="workbench">
      <ActivityBar />

      {/* key: "Reset layout" remounts the groups so they take their default sizes again. */}
      <ResizablePanelGroup key={epoch} direction="horizontal" autoSaveId="formax:layout:h" className="workbench-panels">
        {panels.left && (
          <>
            <ResizablePanel id="side-bar" order={1} defaultSize={18} minSize={12} maxSize={35}>
              <SideBar />
            </ResizablePanel>
            <ResizableHandle />
          </>
        )}

        <ResizablePanel id="center" order={2} minSize={30}>
          <ResizablePanelGroup direction="vertical" autoSaveId="formax:layout:v">
            <ResizablePanel id="viewport" order={1} minSize={30}>
              {/* Same tree in every workspace, so the 3D viewport is never remounted; only the editor beside it comes and goes. */}
              <ResizablePanelGroup direction="horizontal" autoSaveId="formax:layout:side">
                <ResizablePanel id="viewport-3d" order={1} minSize={25}>
                  <div className="viewport-stack">
                    <Viewport paused={Boolean(workspace.coversViewport)} />
                    {/* Design 2D covers the 3D view (kept mounted, not drawing). */}
                    {workspace.id === 'design-2d' && <Canvas2DEditor />}
                  </div>
                </ResizablePanel>
                {workspace.sidePanel === 'uvEditor' && (
                  <>
                    <ResizableHandle />
                    <ResizablePanel id="side-editor" order={2} defaultSize={45} minSize={20}>
                      <UvEditor />
                    </ResizablePanel>
                  </>
                )}
              </ResizablePanelGroup>
            </ResizablePanel>
            {showBottom && workspace.bottomPanel && (
              <>
                <ResizableHandle />
                <ResizablePanel id="bottom-panel" order={2} defaultSize={28} minSize={12} maxSize={60}>
                  <BottomPanel kind={workspace.bottomPanel} />
                </ResizablePanel>
              </>
            )}
          </ResizablePanelGroup>
        </ResizablePanel>

        {panels.right && (
          <>
            <ResizableHandle />
            <ResizablePanel id="options" order={3} defaultSize={22} minSize={15} maxSize={40}>
              <OptionsPanel />
            </ResizablePanel>
          </>
        )}

        {panels.assistant && (
          <>
            <ResizableHandle />
            <ResizablePanel id="assistant" order={4} defaultSize={20} minSize={14} maxSize={35}>
              <AssistantPanel />
            </ResizablePanel>
          </>
        )}
      </ResizablePanelGroup>
    </div>
  )
}
