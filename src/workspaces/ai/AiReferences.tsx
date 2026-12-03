'use client'

import { ImagePlus, Sparkles } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Button, Icon, Tabs, TabsContent, TabsList, TabsTrigger, Textarea } from '@kivora/nextjs'
import { executeCommand } from '@/lib/commands/app-commands'

const VIEWS = ['front', 'back', 'left', 'right', 'top'] as const

function DropSlot({ label, tall }: { label: string; tall?: boolean }) {
  return (
    <button type="button" className={tall ? 'drop-slot tall' : 'drop-slot'} onClick={() => executeCommand('ai.pickReference')}>
      <Icon icon={ImagePlus} size={18} strokeWidth={1.5} />
      <span>{label}</span>
    </button>
  )
}

/** "References" block of the AI workspace: text, single image or multiview input. */
export function AiReferences() {
  const { t } = useTranslation()

  return (
    <div className="ai-references">
      <Tabs defaultValue="multiview">
        <TabsList fullWidth size="sm">
          <TabsTrigger value="text" size="sm">{t('ai.fromText')}</TabsTrigger>
          <TabsTrigger value="single" size="sm">{t('ai.singleView')}</TabsTrigger>
          <TabsTrigger value="multiview" size="sm">{t('ai.multiview')}</TabsTrigger>
        </TabsList>

        <TabsContent value="text" className="ai-tab">
          <Textarea placeholder={t('ai.promptPlaceholder')} minRows={5} autoResize showCount maxLength={1000} />
        </TabsContent>

        <TabsContent value="single" className="ai-tab">
          <DropSlot label={t('ai.dropImage')} tall />
        </TabsContent>

        <TabsContent value="multiview" className="ai-tab">
          <div className="drop-grid">
            {VIEWS.map((v) => (
              <DropSlot key={v} label={t(`ai.views.${v}`)} />
            ))}
          </div>
        </TabsContent>
      </Tabs>

      <Button className="ai-generate" onClick={() => executeCommand('ai.generate')}>
        <Icon icon={Sparkles} size={14} />
        {t('ai.generate')}
      </Button>
    </div>
  )
}
