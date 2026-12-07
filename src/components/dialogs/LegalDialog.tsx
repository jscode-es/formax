'use client'

import { ExternalLink } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Icon, ScrollArea } from '@kivora/nextjs'
import { useDialogStore } from '@/stores/dialog-store'
import { BUNDLED_COMPONENTS, MODEL_NAMES, MODEL_NOTICES } from '@shared/ai/model-names'

/** License of ForMax itself, in the repository. */
const APP_LICENSE = 'https://github.com/jscode-es/formax/blob/main/LICENSE'

const Link = ({ href, children }: { href: string; children: string }) => (
  <a href={href} target="_blank" rel="noreferrer">
    {children}
  </a>
)

/**
 * Help › Legal: the license of the app, the models behind each ForMax AI model with their
 * licenses and the notices those require, open-source credits and what the app sends out.
 * The model table comes from shared/ai/model-names.ts, the same source the recipes use.
 */
export function LegalDialog() {
  const { t } = useTranslation()
  const open = useDialogStore((s) => s.help === 'legal')
  const openHelp = useDialogStore((s) => s.openHelp)
  return (
    <Dialog open={open} onOpenChange={(next) => !next && openHelp(null)}>
      <DialogContent className="help-dialog legal-dialog">
        <DialogHeader>
          <DialogTitle>{t('legal.title')}</DialogTitle>
          <DialogDescription>{t('legal.description')}</DialogDescription>
        </DialogHeader>

        <ScrollArea className="legal-scroll">
          <section className="legal-section">
            <h4>{t('legal.app.title')}</h4>
            <p>
              {t('legal.app.body')} <Link href={APP_LICENSE}>{t('legal.app.link')}</Link>
            </p>
          </section>

          <section className="legal-section">
            <h4>{t('legal.models.title')}</h4>
            <p>{t('legal.models.body')}</p>
            <table className="legal-table">
              <thead>
                <tr>
                  <th>{t('legal.models.model')}</th>
                  <th>{t('legal.models.basedOn')}</th>
                  <th>{t('legal.models.license')}</th>
                </tr>
              </thead>
              <tbody>
                {Object.values(MODEL_NAMES).map((m) => (
                  <tr key={m.cdnId}>
                    <td>{m.alias}</td>
                    <td>{m.upstream}</td>
                    <td>
                      <Link href={m.license.url}>{m.license.name}</Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            <p>{t('legal.models.components')}</p>
            <table className="legal-table">
              <thead>
                <tr>
                  <th>{t('legal.models.component')}</th>
                  <th>{t('legal.models.usedBy')}</th>
                  <th>{t('legal.models.license')}</th>
                </tr>
              </thead>
              <tbody>
                {BUNDLED_COMPONENTS.map((c) => (
                  <tr key={c.name}>
                    <td>{c.name}</td>
                    <td>{MODEL_NAMES[c.usedBy].alias}</td>
                    <td>
                      <Link href={c.license.url}>{c.license.name}</Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p>{t('legal.models.restrictions')}</p>
            {/* Notices the licenses require to be shown as they are. */}
            <p className="legal-notice">{MODEL_NOTICES.join(' · ')}</p>
          </section>

          <section className="legal-section">
            <h4>{t('legal.openSource.title')}</h4>
            <p>{t('about.credits')}</p>
          </section>

          <section className="legal-section">
            <h4>{t('legal.privacy.title')}</h4>
            <ul>
              <li>{t('legal.privacy.local')}</li>
              <li>{t('legal.privacy.errors')}</li>
              <li>{t('legal.privacy.network')}</li>
              <li>{t('legal.privacy.cloud')}</li>
            </ul>
          </section>
        </ScrollArea>

        <DialogFooter>
          <Button variant="ghost" size="sm" onClick={() => useDialogStore.getState().setModelsOpen(true)}>
            <Icon icon={ExternalLink} size={14} />
            {t('legal.manageModels')}
          </Button>
          <Button size="sm" autoFocus onClick={() => openHelp(null)}>
            {t('common.close')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
