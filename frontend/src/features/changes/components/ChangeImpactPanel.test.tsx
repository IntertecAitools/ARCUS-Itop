import { beforeAll, describe, expect, it } from 'vitest';
import userEvent from '@testing-library/user-event';
import { configure, renderWithProviders, screen, within } from '@/test/render';
import { CabQueuePage } from '../pages/CabQueuePage';
import { impactSummary } from '../lib/impact';
import type { ChangeImpact } from '../types';
import { ChangeImpactPanel } from './ChangeImpactPanel';
import { RiskCard } from './RiskCard';

beforeAll(() => configure({ asyncUtilTimeout: 10_000 }));

describe('ChangeImpactPanel', () => {
  it('shows the reach, the figures, the graph and what is affected', async () => {
    renderWithProviders(<ChangeImpactPanel id="701" />);

    expect(await screen.findByText('What this change affects')).toBeInTheDocument();
    expect(screen.getByText('The whole business or customers')).toBeInTheDocument();
    expect(screen.getByText('It reaches 2 customers.')).toBeInTheDocument();

    // The first match is the figure; "Services and applications" also titles a list.
    const figure = (label: string) => screen.getAllByText(label)[0]!.parentElement!;
    expect(within(figure('CIs being changed')).getByText('1')).toBeInTheDocument();
    expect(within(figure('CIs affected')).getByText('5')).toBeInTheDocument();
    expect(within(figure('Services and applications')).getByText('4')).toBeInTheDocument();

    // The graph starts from the change's CI and draws what it impacts.
    expect(screen.getByRole('img', { name: 'Impact graph of C-000701' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'db01 (Server)' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Payroll (ApplicationSolution)' })).toBeInTheDocument();

    expect(screen.getByRole('link', { name: 'Acme' })).toHaveAttribute('href', '/records/Organization/3');
    expect(screen.getByText('Acme gold · Payroll service')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'I-000300 · Payroll run is slow' })).toHaveAttribute('href', '/records/Incident/300');
    expect(screen.getByRole('link', { name: 'C-000088 · Patch vm-hr' })).toHaveAttribute('href', '/records/NormalChange/88');
    expect(screen.getByText(/works on an affected CI: vm-hr/)).toBeInTheDocument();
  });

  it('asks for CIs when the change has none', async () => {
    renderWithProviders(<ChangeImpactPanel id="77" />);
    expect(await screen.findByText(/No CIs are linked to this change yet/)).toBeInTheDocument();
    expect(screen.getByText('One team or a single CI')).toBeInTheDocument();
    expect(screen.queryByRole('img', { name: /Impact graph/ })).not.toBeInTheDocument();
  });
});

describe('the impact in other screens', () => {
  it('suggests the risk answer from the impact, and fills it in on request', async () => {
    const user = userEvent.setup();
    renderWithProviders(<RiskCard id="702" />);

    const hint = await screen.findByTestId('impact-hint');
    expect(hint).toHaveTextContent('From the change’s impact: The whole business. It reaches 2 customers.');
    await user.click(within(hint).getByRole('button', { name: 'Use this answer' }));
    expect(screen.getByRole('radio', { name: 'The whole business' })).toBeChecked();
    expect(within(screen.getByTestId('impact-hint')).queryByRole('button')).not.toBeInTheDocument();
  });

  it('shows each change’s reach in the CAB queue', async () => {
    renderWithProviders(<CabQueuePage />);
    expect(await screen.findByRole('columnheader', { name: 'Impact' })).toBeInTheDocument();
    expect((await screen.findAllByText('5 CIs affected · 4 services · 2 customers · 1 open incident · 1 clash')).length).toBeGreaterThan(0);
  });

  it('summarises a change without CIs in a few words', () => {
    expect(impactSummary({ cis: [] } as unknown as ChangeImpact)).toBe('No CIs yet');
  });
});
