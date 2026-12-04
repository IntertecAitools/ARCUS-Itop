import { describe, expect, it } from 'vitest';
import { renderWithProviders, screen, within } from '@/test/render';
import { env } from '@/config/env';
import { PrivacyLink, PrivacyPage } from './PrivacyPage';
import { COOKIES, DRAFT } from './privacy-notice';

describe('PrivacyPage', () => {
  it('shows the privacy notice and the cookie notice, marked as a draft', () => {
    renderWithProviders(<PrivacyPage />, { route: '/privacy' });
    expect(screen.getByRole('heading', { level: 1, name: 'Privacy and cookie notice' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Privacy notice' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Cookie notice' })).toBeInTheDocument();
    expect(DRAFT).toBe(true);
    expect(screen.getByRole('note')).toHaveTextContent('Draft for review');
  });

  it('lists exactly the cookies and storage the product sets', () => {
    renderWithProviders(<PrivacyPage />, { route: '/privacy' });
    const table = screen.getByRole('table');
    expect(within(table).getAllByRole('row')).toHaveLength(COOKIES.length + 1);
    expect(within(table).getByText('intertec_sid')).toBeInTheDocument();
    expect(within(table).getByText('intertec_sso')).toBeInTheDocument();
  });

  it('names the installation’s company, never a placeholder', () => {
    const { container } = renderWithProviders(<PrivacyPage />, { route: '/privacy' });
    expect(container.textContent).not.toContain('{company}');
    expect(container.textContent).toContain(`${env.companyName} runs the service`);
  });

  it('is linked as "Privacy and cookies"', () => {
    renderWithProviders(<PrivacyLink />);
    expect(screen.getByRole('link', { name: 'Privacy and cookies' })).toHaveAttribute('href', '/privacy');
  });
});
