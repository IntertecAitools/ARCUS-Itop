import { useEffect } from 'react';
import { useFeature } from '@/features/feature-flags';
import { useTourStore } from '../model/tours';
import { HelpPanel } from './HelpPanel';
import { TourOverlay } from './TourOverlay';

/**
 * Mounted once in the agent shell: the help panel, the running tour, and
 * the welcome tour the first time someone signs in. All of it follows the
 * tenant's help_tours flag.
 */
export function HelpCenter() {
  const enabled = useFeature('help_tours');
  const seenWelcome = useTourStore((s) => s.seen.welcome === true);
  const active = useTourStore((s) => s.active);
  const start = useTourStore((s) => s.start);

  useEffect(() => {
    if (!enabled || seenWelcome || active) return;
    // After the shell has painted, so the tour can find what it points at.
    const id = window.setTimeout(() => start('welcome'), 600);
    return () => window.clearTimeout(id);
  }, [enabled, seenWelcome, active, start]);

  if (!enabled) return null;
  return (
    <>
      <HelpPanel />
      <TourOverlay />
    </>
  );
}

/** For the top bar's help button. */
export function useHelpToggle(): { enabled: boolean; open: () => void } {
  const enabled = useFeature('help_tours');
  const setOpen = useTourStore((s) => s.setHelpOpen);
  return { enabled, open: () => setOpen(true) };
}
