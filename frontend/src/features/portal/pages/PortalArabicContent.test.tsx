import { afterEach, describe, expect, it } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { i18n } from '@/lib/i18n';
import { localize } from '@/lib/content-language';
import { renderWithProviders, screen } from '@/test/render';
import { useCatalog } from '../api/portal.api';
import { PortalFaqsPage } from './PortalMiscPages';

/** FUN-06: catalogue and help articles in the reader's language. */
afterEach(async () => {
  await i18n.changeLanguage('en');
});

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })}>{children}</QueryClientProvider>
);

describe('second-language content', () => {
  it('shows Arabic catalogue names to an Arabic reader, English where there is no translation', async () => {
    await i18n.changeLanguage('ar');
    const { result } = renderHook(() => useCatalog(), { wrapper });
    await waitFor(() => expect(result.current.data).toBeDefined(), { timeout: 10_000 });
    const [network, hardware] = result.current.data!;
    expect(network!.name).toBe('الوصول إلى الشبكة');
    expect(network!.subcategories.map((s) => s.name)).toEqual(['الشبكة الافتراضية الخاصة', 'Wi-Fi']);
    expect(hardware!.name).toBe('Hardware');
  });

  it('keeps the English catalogue for an English reader', async () => {
    const { result } = renderHook(() => useCatalog(), { wrapper });
    await waitFor(() => expect(result.current.data).toBeDefined(), { timeout: 10_000 });
    expect(result.current.data![0]!.name).toBe('Network access');
  });

  it('lists help articles in Arabic', async () => {
    await i18n.changeLanguage('ar');
    renderWithProviders(<PortalFaqsPage />, { route: '/portal/help' });
    expect(await screen.findByRole('link', { name: 'كيف أعيد تعيين كلمة المرور؟' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'How do I connect to the VPN?' })).toBeInTheDocument();
  });

  it('localize replaces only the mapped, translated fields', () => {
    const row = { id: 3, name: 'Email', description: 'Mail' };
    expect(localize(row, 3, { '3': { name: 'البريد' } }, { name: 'name', description: 'description' })).toEqual({ id: 3, name: 'البريد', description: 'Mail' });
    expect(localize(row, 4, { '3': { name: 'البريد' } }, { name: 'name' })).toBe(row);
  });
});
