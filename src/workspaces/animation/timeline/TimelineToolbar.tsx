'use client'

import {
  ChevronDown, Circle, CircleDot, Diamond, FastForward, Pause, Play, Repeat, Rewind, SkipBack, SkipForward, Timer,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import {
  Button, Icon, Menu, MenuCheckboxItem, MenuContent, MenuItem, MenuLabel, MenuSeparator, MenuShortcut, MenuTrigger,
} from '@kivora/nextjs'
import { IconButton } from '@/components/ui/IconButton'
import { executeCommand } from '@/lib/commands/app-commands'
import { listClips } from '@/core/animation/clips'
import { useDocumentStore } from '@/stores/document-store'
import { FPS_OPTIONS, useTimelineStore } from '@/stores/timeline-store'
import { FrameField } from './FrameField'
import { TIMELINE_FIT_EVENT } from './timeline-events'


function ToolbarMenu({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <Menu>
      <MenuTrigger asChild>
        <Button variant="ghost" size="sm" className="timeline-menu">
          {label}
          <Icon icon={ChevronDown} size={11} />
        </Button>
      </MenuTrigger>
      <MenuContent align="start" sideOffset={4} className="menu-content">
        {children}
      </MenuContent>
    </Menu>
  )
}

export function TimelineToolbar() {
  const { t } = useTranslation()
  const s = useTimelineStore()
  const animation = useDocumentStore((d) => d.history.present.scene.animation)
  const clips = listClips(animation, t('clips.defaultName'))

  return (
    <div className="timeline-toolbar">
      <div className="timeline-group">
        <div className="timeline-view-switch" role="radiogroup" aria-label={t('curves.viewLabel')}>
          <Button size="sm" variant={s.view === 'keys' ? 'default' : 'ghost'} role="radio" aria-checked={s.view === 'keys'} onClick={() => s.setView('keys')}>
            {t('curves.viewKeys')}
          </Button>
          <Button size="sm" variant={s.view === 'curves' ? 'default' : 'ghost'} role="radio" aria-checked={s.view === 'curves'} onClick={() => s.setView('curves')}>
            {t('curves.viewCurves')}
          </Button>
        </div>
        <ToolbarMenu label={`${t('clips.label')}: ${clips[0]!.name}`}>
          {clips.map((c) => (
            <MenuCheckboxItem key={c.id} checked={c.active} onCheckedChange={() => executeCommand(`animation.clip:${c.id}`)}>
              {c.name}
            </MenuCheckboxItem>
          ))}
          <MenuSeparator />
          <MenuItem onSelect={() => executeCommand('animation.newClip')}>{t('clips.new')}</MenuItem>
          <MenuItem onSelect={() => executeCommand('animation.clip.rename')}>{t('clips.rename')}</MenuItem>
          <MenuItem onSelect={() => executeCommand('animation.clip.delete')}>{t('clips.delete')}</MenuItem>
        </ToolbarMenu>

        <ToolbarMenu label={t('timeline.view')}>
          <MenuItem onSelect={() => window.dispatchEvent(new Event(TIMELINE_FIT_EVENT))}>
            {t('timeline.frameAll')}
            <MenuShortcut>{t('timeline.doubleClick')}</MenuShortcut>
          </MenuItem>
          <MenuItem onSelect={() => s.setCurrent(s.start)}>{t('timeline.jumpToStart')}<MenuShortcut>Shift+←</MenuShortcut></MenuItem>
          <MenuItem onSelect={() => s.setCurrent(s.end)}>{t('timeline.jumpToEnd')}<MenuShortcut>Shift+→</MenuShortcut></MenuItem>
        </ToolbarMenu>

        <ToolbarMenu label={t('timeline.marker')}>
          <MenuItem onSelect={() => executeCommand('animation.marker.add')}>{t('timeline.addMarker')}<MenuShortcut>M</MenuShortcut></MenuItem>
          <MenuItem onSelect={() => executeCommand('animation.marker.rename')}>{t('timeline.renameMarker')}</MenuItem>
          <MenuItem onSelect={() => executeCommand('animation.marker.delete')}>{t('timeline.deleteMarker')}</MenuItem>
        </ToolbarMenu>

        <ToolbarMenu label={t('timeline.playback')}>
          <MenuCheckboxItem checked={s.loop} onCheckedChange={() => s.toggleLoop()}>{t('timeline.loop')}</MenuCheckboxItem>
          <MenuCheckboxItem checked={s.autoKey} onCheckedChange={() => s.toggleAutoKey()}>{t('timeline.autoKey')}</MenuCheckboxItem>
          <MenuSeparator />
          <MenuLabel>{t('timeline.fps')}</MenuLabel>
          {FPS_OPTIONS.map((fps) => (
            <MenuCheckboxItem key={fps} checked={s.fps === fps} onCheckedChange={() => s.setFps(fps)}>
              {fps} fps
            </MenuCheckboxItem>
          ))}
        </ToolbarMenu>
      </div>

      <div className="timeline-group timeline-transport">
        <IconButton icon={s.autoKey ? CircleDot : Circle} label={t('timeline.autoKey')} active={s.autoKey} onClick={s.toggleAutoKey} />
        <span className="timeline-divider" />
        <IconButton icon={SkipBack} label={t('timeline.jumpToStart')} shortcut="Shift+←" onClick={s.jumpToStart} />
        <IconButton icon={Rewind} label={t('timeline.prevKeyframe')} shortcut="↓" onClick={() => s.jumpToKeyframe(-1)} />
        <span className="flip-x-wrap">
          <IconButton
            icon={s.playing && s.reverse ? Pause : Play}
            label={t('timeline.playReverse')}
            onClick={() => (s.playing && s.reverse ? s.pause() : s.play(true))}
          />
        </span>
        <IconButton
          icon={s.playing && !s.reverse ? Pause : Play}
          label={t(s.playing && !s.reverse ? 'timeline.pause' : 'timeline.play')}
          shortcut={t('timeline.space')}
          active={s.playing && !s.reverse}
          onClick={() => (s.playing && !s.reverse ? s.pause() : s.play(false))}
        />
        <IconButton icon={FastForward} label={t('timeline.nextKeyframe')} shortcut="↑" onClick={() => s.jumpToKeyframe(1)} />
        <IconButton icon={SkipForward} label={t('timeline.jumpToEnd')} shortcut="Shift+→" onClick={s.jumpToEnd} />
        <span className="timeline-divider" />
        <IconButton
          icon={Diamond}
          label={t('timeline.toggleKeyframe')}
          shortcut="I"
          active={s.keyframes.includes(s.current)}
          onClick={() => executeCommand('animation.toggleKey')}
        />
        <IconButton icon={Repeat} label={t('timeline.loop')} active={s.loop} onClick={s.toggleLoop} />
      </div>

      <div className="timeline-group">
        <FrameField value={s.current} ariaLabel={t('timeline.currentFrame')} onCommit={s.setCurrent} wide />
        <span className="timeline-fps" title={t('timeline.fps')}>
          <Icon icon={Timer} size={13} />
          {s.fps} fps
        </span>
        <FrameField label={t('timeline.start')} value={s.start} ariaLabel={t('timeline.start')} onCommit={(v) => s.setRange(v, s.end)} />
        <FrameField label={t('timeline.end')} value={s.end} ariaLabel={t('timeline.end')} onCommit={(v) => s.setRange(s.start, v)} />
      </div>
    </div>
  )
}
