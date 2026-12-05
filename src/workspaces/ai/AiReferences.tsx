'use client'

import { ImagePlus, Sparkles, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Button, Icon, Tabs, TabsContent, TabsList, TabsTrigger, Textarea } from '@kivora/nextjs'
import { executeCommand } from '@/lib/commands/app-commands'
import { getProvider } from '@/ai/providers/registry'
import { AiTaskButton } from '@/components/ai/AiTaskButton'
import { effectiveTab, pickReference, supportedTabs } from '@/lib/ai/generate'
import { useOptionsStore } from '@/stores/options-store'
import { useAiStore, type AiInputTab, type ReferenceImage, type ReferenceView } from '@/stores/ai-store'

const VIEWS: ReferenceView[] = ['front', 'back', 'left', 'right', 'top']

function DropSlot({ label, image, onPick, onClear, tall }: { label: string; image?: ReferenceImage | null; onPick: () => void; onClear: () => void; tall?: boolean }) {
  const { t } = useTranslation()
  return (
    <div className={tall ? 'drop-slot-wrap tall' : 'drop-slot-wrap'}>
      <button type="button" className={image ? 'drop-slot filled' : 'drop-slot'} onClick={onPick} title={image?.name}>
        {image ? (
          // eslint-disable-next-line @next/next/no-img-element -- local object URL preview
          <img src={image.previewUrl} alt={label} draggable={false} />
        ) : (
          <Icon icon={ImagePlus} size={18} strokeWidth={1.5} />
        )}
        <span>{label}</span>
      </button>
      {image && (
        <button type="button" className="drop-slot-clear" aria-label={t('ai.removeImage')} onClick={onClear}>
          <Icon icon={X} size={12} />
        </button>
      )}
    </div>
  )
}

/** "References" block of the AI workspace: text, single image or multiview input. */
export function AiReferences() {
  const { t } = useTranslation()
  const { tab: chosenTab, prompt, single, views, setTab, setPrompt, setSingle, setView } = useAiStore()
  // The inputs follow the selected model: a tab it can't use is disabled and falls back.
  const provider = getProvider(useOptionsStore((s) => (s.values['ai.aiShapeModel'] as string | undefined) ?? 'hunyuan3d'))
  const tabs = supportedTabs(provider)
  const tab = effectiveTab(chosenTab, provider)
  const trigger = (value: AiInputTab, label: string) => (
    <TabsTrigger value={value} size="sm" disabled={!tabs.includes(value)} title={tabs.includes(value) ? undefined : t('ai.inputUnsupported', { name: provider.name })}>
      {label}
    </TabsTrigger>
  )

  return (
    <div className="ai-references">
      <Tabs value={tab} onValueChange={(v) => setTab(v as AiInputTab)}>
        <TabsList fullWidth size="sm">
          {trigger('text', t('ai.fromText'))}
          {trigger('single', t('ai.singleView'))}
          {trigger('multiview', t('ai.multiview'))}
        </TabsList>

        <TabsContent value="text" className="ai-tab">
          <Textarea
            value={prompt}
            onChange={(e) => setPrompt(e.currentTarget.value)}
            placeholder={t('ai.promptPlaceholder')}
            minRows={5}
            autoResize
            showCount
            maxLength={1000}
          />
          <p className="option-note">{t('ai.textNote')}</p>
        </TabsContent>

        <TabsContent value="single" className="ai-tab">
          <DropSlot label={t('ai.dropImage')} image={single} tall onPick={() => void pickReference().then((img) => img && setSingle(img))} onClear={() => setSingle(null)} />
        </TabsContent>

        <TabsContent value="multiview" className="ai-tab">
          <div className="drop-grid">
            {VIEWS.map((v) => (
              <DropSlot
                key={v}
                label={t(`ai.views.${v}`)}
                image={views[v]}
                onPick={() => void pickReference().then((img) => img && setView(v, img))}
                onClear={() => setView(v, null)}
              />
            ))}
          </div>
        </TabsContent>
      </Tabs>

      <AiTaskButton task="generate" className="ai-generate" onClick={() => executeCommand('ai.generate')}>
        <Icon icon={Sparkles} size={14} />
        {t('ai.generate')}
      </AiTaskButton>
    </div>
  )
}
