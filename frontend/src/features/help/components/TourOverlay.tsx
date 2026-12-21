import { useEffect, useLayoutEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { overlayHost } from '@/lib/overlay-host';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui';
import { useTourStore, visibleSteps } from '../model/tours';

interface Box {
  top: number;
  left: number;
  width: number;
  height: number;
}

const CARD_WIDTH = 320;
const GAP = 12;

/**
 * The running tour: a ring around the step's element and a card beside it
 * with Back / Next / Skip. Esc skips. The card stays inside the window, so
 * it works the same right to left.
 */
export function TourOverlay() {
  const { t } = useTranslation();
  const active = useTourStore((s) => s.active);
  const step = useTourStore((s) => s.step);
  const next = useTourStore((s) => s.next);
  const back = useTourStore((s) => s.back);
  const finish = useTourStore((s) => s.finish);
  const [box, setBox] = useState<Box | null>(null);

  const steps = active ? visibleSteps(active) : [];
  const current = steps[step];

  useLayoutEffect(() => {
    if (!current) return;
    const el = document.querySelector<HTMLElement>(`[data-tour="${current.target}"]`);
    if (!el) return;
    const measure = () => {
      const r = el.getBoundingClientRect();
      setBox({ top: r.top, left: r.left, width: r.width, height: r.height });
    };
    el.scrollIntoView?.({ block: 'nearest' });
    measure();
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => {
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
    };
  }, [current]);

  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && finish();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [active, finish]);

  // Nothing of the tour is on this screen: end it rather than show an empty card.
  useEffect(() => {
    if (active && steps.length === 0) finish();
  }, [active, steps.length, finish]);

  if (!active || !current) return null;

  const vw = typeof window === 'undefined' ? 1024 : window.innerWidth;
  const vh = typeof window === 'undefined' ? 768 : window.innerHeight;
  const b = box ?? { top: vh / 3, left: vw / 2 - CARD_WIDTH / 2, width: 0, height: 0 };
  const below = b.top + b.height + GAP + 180 < vh;
  const cardTop = below ? b.top + b.height + GAP : Math.max(GAP, b.top - GAP - 180);
  const cardLeft = Math.min(Math.max(GAP, b.left), vw - CARD_WIDTH - GAP);
  const last = step + 1 >= steps.length;

  return createPortal(
    <div className="fixed inset-0 z-50" data-testid="tour">
      <div className="absolute inset-0 bg-[var(--arcus-scrim)] opacity-60" onClick={finish} aria-hidden />
      {box ? (
        <div
          aria-hidden
          className="pointer-events-none absolute rounded-control ring-2 ring-brand ring-offset-2 ring-offset-surface"
          style={{ top: b.top - 4, left: b.left - 4, width: b.width + 8, height: b.height + 8 }}
        />
      ) : null}
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="tour-title"
        className="absolute rounded-card border border-line bg-surface p-4 text-ink shadow-card"
        style={{ top: cardTop, left: cardLeft, width: CARD_WIDTH }}
      >
        <p className="text-xs text-ink-muted">{t('help.tour.stepOf', { step: step + 1, total: steps.length })}</p>
        <h2 id="tour-title" className="mt-1 text-base font-semibold">
          {t(`${current.key}.title`)}
        </h2>
        <p className="mt-1 text-sm text-ink-secondary">{t(`${current.key}.body`)}</p>
        <div className="mt-4 flex items-center justify-between gap-2">
          <button type="button" className="text-sm text-ink-muted underline-offset-2 hover:underline" onClick={finish}>
            {t('help.tour.skip')}
          </button>
          <div className="flex gap-2">
            {step > 0 ? (
              <Button variant="secondary" size="sm" onClick={back}>
                {t('help.tour.back')}
              </Button>
            ) : null}
            <Button size="sm" onClick={() => next(steps.length)} autoFocus>
              {last ? t('help.tour.done') : t('help.tour.next')}
            </Button>
          </div>
        </div>
      </div>
    </div>,
    overlayHost(),
  );
}
