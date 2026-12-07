import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Compass, X } from 'lucide-react';
import { Button, IconButton } from '@/components/ui';
import { topicFor } from '../model/topics';
import { useTourStore } from '../model/tours';

/**
 * The help panel (DOC-07): what the current page is for, short tips, and
 * the guided tours to replay. Opens from the top bar's help button, at the
 * end side of the window (the right in English, the left in Arabic).
 */
export function HelpPanel() {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const open = useTourStore((s) => s.helpOpen);
  const setOpen = useTourStore((s) => s.setHelpOpen);
  const start = useTourStore((s) => s.start);
  const topic = topicFor(pathname);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, setOpen]);

  if (!open) return null;
  return (
    <>
      <div aria-hidden className="fixed inset-0 z-40 bg-[var(--arcus-scrim)] opacity-40" onClick={() => setOpen(false)} />
      <aside
        role="dialog"
        aria-modal="true"
        aria-labelledby="help-title"
        className="fixed inset-y-0 end-0 z-50 flex w-full max-w-sm flex-col border-s border-line bg-surface text-ink shadow-card"
        data-testid="help-panel"
      >
        <div className="flex items-center justify-between border-b border-line px-5 py-4">
          <h2 id="help-title" className="text-lg font-semibold">
            {t('help.panelTitle')}
          </h2>
          <IconButton label={t('help.close')} icon={<X className="size-4" />} onClick={() => setOpen(false)} />
        </div>
        <div className="flex-1 space-y-6 overflow-y-auto px-5 py-5">
          <section>
            <p className="text-xs font-medium uppercase tracking-wide text-ink-muted">{t('help.onThisPage')}</p>
            <h3 className="mt-2 text-base font-semibold">{t(`help.topics.${topic}.title`)}</h3>
            <p className="mt-1 text-sm leading-6 text-ink-secondary">{t(`help.topics.${topic}.body`)}</p>
          </section>
          <section>
            <p className="text-xs font-medium uppercase tracking-wide text-ink-muted">{t('help.tours')}</p>
            <div className="mt-2 flex flex-col items-start gap-2">
              <Button variant="secondary" size="sm" onClick={() => start('page')}>
                <Compass className="size-4" aria-hidden />
                {t('help.startPage')}
              </Button>
              <Button variant="secondary" size="sm" onClick={() => start('welcome')}>
                <Compass className="size-4" aria-hidden />
                {t('help.startWelcome')}
              </Button>
            </div>
          </section>
          <section>
            <p className="text-xs font-medium uppercase tracking-wide text-ink-muted">{t('help.tipsTitle')}</p>
            <ul className="mt-2 list-disc space-y-1 ps-5 text-sm text-ink-secondary">
              <li>{t('help.tipSearch')}</li>
              <li>{t('help.tipLanguage')}</li>
              <li>{t('help.tipShortcuts')}</li>
            </ul>
          </section>
          <p className="text-sm text-ink-muted">{t('help.contactAdmin')}</p>
        </div>
      </aside>
    </>
  );
}
