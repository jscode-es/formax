'use client'

import { Box, Camera, ChartScatter, ChevronRight, Copy, Eye, EyeOff, Folder, FolderPlus, Lightbulb, type LucideIcon, PackagePlus, Pencil, Trash2, Bone as BoneIcon, PersonStanding } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuShortcut, ContextMenuTrigger, Icon,
} from '@kivora/nextjs'
import { IconButton } from '@/components/ui/IconButton'
import { addGroup, deleteNodes, duplicateNodes, moveNode, renameNode, setVisibility } from '@/core/commands/scene-commands'
import { isWithin } from '@/core/project/scene-ops'
import { executeCommand } from '@/lib/commands/app-commands'
import type { NodeKind, SceneNode } from '@/core/project/types'
import { getScene, useDocumentStore } from '@/stores/document-store'

const KIND_ICON: Record<NodeKind, LucideIcon> = { mesh: Box, points: ChartScatter, group: Folder, light: Lightbulb, camera: Camera, armature: PersonStanding, bone: BoneIcon }
const DRAG_NODE = 'application/x-formax-node'

function OutlinerRow({ node, depth, collapsed, onToggle }: { node: SceneNode; depth: number; collapsed: boolean; onToggle: () => void }) {
  const { t } = useTranslation()
  const selected = useDocumentStore((s) => s.selection.ids.includes(node.id))
  const active = useDocumentStore((s) => s.selection.activeId === node.id)
  const select = useDocumentStore((s) => s.select)
  const execute = useDocumentStore((s) => s.execute)
  const [renaming, setRenaming] = useState(false)
  const [dropTarget, setDropTarget] = useState(false)

  const commitRename = (value: string) => {
    setRenaming(false)
    const name = value.trim()
    if (name && name !== node.name) execute(renameNode(node.id, name))
  }

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <div
          role="treeitem"
          aria-selected={selected}
          aria-expanded={node.children.length ? !collapsed : undefined}
          className={['outliner-row', selected && 'selected', active && 'active', dropTarget && 'drop-target', !node.visible && 'hidden-node']
            .filter(Boolean)
            .join(' ')}
          style={{ paddingLeft: 6 + depth * 14 }}
          draggable={!renaming}
          onDragStart={(e) => {
            e.dataTransfer.setData(DRAG_NODE, node.id)
            e.dataTransfer.effectAllowed = 'move'
          }}
          onDragOver={(e) => {
            if (!e.dataTransfer.types.includes(DRAG_NODE)) return
            e.preventDefault()
            e.stopPropagation()
            setDropTarget(true)
          }}
          onDragLeave={() => setDropTarget(false)}
          onDrop={(e) => {
            e.preventDefault()
            e.stopPropagation()
            setDropTarget(false)
            const id = e.dataTransfer.getData(DRAG_NODE)
            if (id && id !== node.id && !isWithin(getScene(), node.id, id)) execute(moveNode(id, node.id))
          }}
          onClick={(e) => select(node.id, e.shiftKey || e.ctrlKey ? 'toggle' : 'replace')}
          onDoubleClick={() => setRenaming(true)}
        >
          <button
            type="button"
            className={node.children.length ? 'outliner-twisty' : 'outliner-twisty empty'}
            aria-label={collapsed ? t('outliner.expand') : t('outliner.collapse')}
            onClick={(e) => {
              e.stopPropagation()
              onToggle()
            }}
          >
            {node.children.length > 0 && <Icon icon={ChevronRight} size={12} className={collapsed ? '' : 'rotated'} />}
          </button>
          <Icon icon={KIND_ICON[node.kind]} size={13} className={`outliner-kind kind-${node.kind}`} />
          {renaming ? (
            <input
              className="outliner-rename"
              defaultValue={node.name}
              autoFocus
              onFocus={(e) => e.currentTarget.select()}
              onClick={(e) => e.stopPropagation()}
              onBlur={(e) => commitRename(e.currentTarget.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') commitRename(e.currentTarget.value)
                if (e.key === 'Escape') setRenaming(false)
              }}
            />
          ) : (
            <span className="outliner-name">{node.name}</span>
          )}
          <button
            type="button"
            className="outliner-eye"
            aria-label={t(node.visible ? 'outliner.hide' : 'outliner.show')}
            onClick={(e) => {
              e.stopPropagation()
              execute(setVisibility([node.id], !node.visible))
            }}
          >
            <Icon icon={node.visible ? Eye : EyeOff} size={13} />
          </button>
        </div>
      </ContextMenuTrigger>

      <ContextMenuContent className="menu-content">
        <ContextMenuItem onSelect={() => setRenaming(true)}>
          <Icon icon={Pencil} size={14} />
          {t('outliner.rename')}
          <ContextMenuShortcut>{t('library.doubleClick')}</ContextMenuShortcut>
        </ContextMenuItem>
        <ContextMenuItem onSelect={() => execute(duplicateNodes(getScene(), [node.id]))}>
          <Icon icon={Copy} size={14} />
          {t('menu.duplicate')}
          <ContextMenuShortcut>Shift+D</ContextMenuShortcut>
        </ContextMenuItem>
        <ContextMenuItem
          onSelect={() => {
            select(node.id, 'replace')
            executeCommand('library.addSelection')
          }}
        >
          <Icon icon={PackagePlus} size={14} />
          {t('library.addToLibrary')}
        </ContextMenuItem>
        <ContextMenuItem onSelect={() => execute(moveNode(node.id, null))} disabled={!node.parentId}>
          <Icon icon={Folder} size={14} />
          {t('outliner.unparent')}
        </ContextMenuItem>
        <ContextMenuSeparator />
        <ContextMenuItem className="danger" onSelect={() => execute(deleteNodes([node.id]))}>
          <Icon icon={Trash2} size={14} />
          {t('menu.delete')}
          <ContextMenuShortcut>Supr</ContextMenuShortcut>
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  )
}

/** Scene hierarchy (outliner). */
export function Outliner() {
  const { t } = useTranslation()
  const scene = useDocumentStore((s) => s.history.present.scene)
  const execute = useDocumentStore((s) => s.execute)
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set())
  const [rootDrop, setRootDrop] = useState(false)

  const rows: { node: SceneNode; depth: number }[] = []
  const walk = (ids: readonly string[], depth: number) => {
    for (const id of ids) {
      const node = scene.nodes[id]
      if (!node) continue
      rows.push({ node, depth })
      if (!collapsed.has(id)) walk(node.children, depth + 1)
    }
  }
  walk(scene.rootIds, 0)

  const toggle = (id: string) =>
    setCollapsed((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  return (
    <section className="outliner">
      <div className="outliner-header">
        <span>{t('outliner.title')}</span>
        <IconButton
          icon={FolderPlus}
          label={t('outliner.newGroup')}
          onClick={() => execute(addGroup(t('outliner.group'), useDocumentStore.getState().selection.ids))}
        />
      </div>
      <div
        role="tree"
        aria-label={t('outliner.title')}
        className={rootDrop ? 'outliner-tree drop-target' : 'outliner-tree'}
        onDragOver={(e) => {
          if (!e.dataTransfer.types.includes(DRAG_NODE)) return
          e.preventDefault()
          setRootDrop(true)
        }}
        onDragLeave={() => setRootDrop(false)}
        onDrop={(e) => {
          e.preventDefault()
          setRootDrop(false)
          const id = e.dataTransfer.getData(DRAG_NODE)
          if (id) execute(moveNode(id, null))
        }}
        onClick={(e) => {
          if (e.target === e.currentTarget) useDocumentStore.getState().clearSelection()
        }}
      >
        {rows.length === 0 ? (
          <p className="option-note outliner-empty">{t('outliner.empty')}</p>
        ) : (
          rows.map(({ node, depth }) => (
            <OutlinerRow key={node.id} node={node} depth={depth} collapsed={collapsed.has(node.id)} onToggle={() => toggle(node.id)} />
          ))
        )}
      </div>
    </section>
  )
}
