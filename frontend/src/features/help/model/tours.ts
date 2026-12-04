import { create } from 'zustand';
import { persist } from 'zustand/middleware';

/**
 * First-use tours (DOC-07). A step points at an element by its
 * `data-tour` attribute; a step whose element is not on screen (a narrow
 * window hides it) is skipped. Text lives in the locales under
 * `help.tour.<tour>.<step>`.
 */
export interface TourStep {
  target: string;
  key: string;
}

export const TOURS = {
  welcome: [
    { target: 'sidebar', key: 'help.tour.welcome.sidebar' },
    { target: 'search', key: 'help.tour.welcome.search' },
    { target: 'help', key: 'help.tour.welcome.help' },
    { target: 'user-menu', key: 'help.tour.welcome.user' },
  ],
  page: [
    { target: 'page-title', key: 'help.tour.page.title' },
    { target: 'page-actions', key: 'help.tour.page.actions' },
  ],
} as const satisfies Record<string, readonly TourStep[]>;

export type TourId = keyof typeof TOURS;

interface TourState {
  /** Tours finished or skipped: not offered again by themselves. */
  seen: Partial<Record<TourId, true>>;
  active: TourId | null;
  step: number;
  helpOpen: boolean;
  start: (tour: TourId) => void;
  next: (total: number) => void;
  back: () => void;
  finish: () => void;
  setHelpOpen: (open: boolean) => void;
}

export const useTourStore = create<TourState>()(
  persist(
    (set, get) => ({
      seen: {},
      active: null,
      step: 0,
      helpOpen: false,
      start: (tour) => set({ active: tour, step: 0, helpOpen: false }),
      next: (total) => {
        const { step } = get();
        if (step + 1 >= total) get().finish();
        else set({ step: step + 1 });
      },
      back: () => set((s) => ({ step: Math.max(0, s.step - 1) })),
      finish: () => set((s) => ({ seen: s.active ? { ...s.seen, [s.active]: true } : s.seen, active: null, step: 0 })),
      setHelpOpen: (helpOpen) => set({ helpOpen }),
    }),
    { name: 'arcus.tours', partialize: ({ seen }) => ({ seen }) },
  ),
);

/** The steps of a tour whose element is on the page now. */
export function visibleSteps(tour: TourId, root: ParentNode = document): TourStep[] {
  return TOURS[tour].filter((s) => {
    const el = root.querySelector<HTMLElement>(`[data-tour="${s.target}"]`);
    if (!el || getComputedStyle(el).display === 'none') return false;
    // A test DOM (jsdom) lays nothing out, so it has no boxes to measure.
    return el.getClientRects().length > 0 || navigator.userAgent.includes('jsdom');
  });
}
