import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, Wrench, XCircle } from 'lucide-react';
import { Logo } from '@/components/layout';
import { PublicTheme, PublicThemeToggle, SkipLink } from '@/components/public';
import { LanguagePicker } from '@/features/auth/components/LanguagePicker';
import { useProductName } from '@/features/branding';
import { friendlyDateTime } from '@/lib/utils/format';
import { useServiceStatus } from './api/status.api';
import type { ComponentStatus, StatusIncident, StatusMaintenance } from './types';

const TONE: Record<ComponentStatus, string> = {
  operational: 'text-good-ink',
  maintenance: 'text-info-ink',
  degraded: 'text-warning-ink',
  partial_outage: 'text-serious-ink',
  major_outage: 'text-critical-ink',
};

function StatusIcon({ status }: { status: ComponentStatus }) {
  const Icon =
    status === 'operational' ? CheckCircle2 : status === 'maintenance' ? Wrench : status === 'major_outage' ? XCircle : AlertTriangle;
  return <Icon className={`size-5 shrink-0 ${TONE[status]}`} aria-hidden />;
}

function Incident({ incident }: { incident: StatusIncident }) {
  const { t } = useTranslation();
  return (
    <article className="rounded-card border border-line bg-surface p-4" aria-labelledby={`incident-${incident.id}`}>
      <h3 id={`incident-${incident.id}`} className="text-[16px] font-semibold text-ink">
        {incident.title}
      </h3>
      <p className="mt-0.5 text-[13px] text-ink-muted">
        {t(`status.impact.${incident.impact}`)}
        {incident.components.length > 0 ? ` · ${incident.components.join(', ')}` : ''}
      </p>
      <ol className="mt-3 space-y-2">
        {incident.updates.map((u) => (
          <li key={`${u.at}-${u.state}`} className="text-[14px] text-ink-secondary">
            <span className="font-medium text-ink">{t(`status.state.${u.state}`)}</span> — {u.message}
            <span className="block text-[12px] text-ink-muted">{friendlyDateTime(u.at)}</span>
          </li>
        ))}
      </ol>
    </article>
  );
}

function Maintenance({ item }: { item: StatusMaintenance }) {
  return (
    <article className="rounded-card border border-line bg-surface p-4">
      <h3 className="text-[16px] font-semibold text-ink">{item.title}</h3>
      <p className="mt-0.5 text-[13px] text-ink-muted">
        {friendlyDateTime(item.start)} – {friendlyDateTime(item.end)}
        {item.components.length > 0 ? ` · ${item.components.join(', ')}` : ''}
      </p>
      {item.description ? <p className="mt-2 text-[14px] text-ink-secondary">{item.description}</p> : null}
    </article>
  );
}

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="mt-10">
      <h2 id={id} className="text-[20px] font-semibold tracking-tight text-ink">
        {title}
      </h2>
      <div className="mt-3 space-y-3">{children}</div>
    </section>
  );
}

/**
 * The service status page, at /status. Public: people look here exactly when
 * they cannot sign in. Incidents and planned maintenance only, from the
 * operations team's status file; no availability figures.
 */
export function StatusPage() {
  const { t } = useTranslation();
  const productName = useProductName().full;
  const { data, isLoading, isError } = useServiceStatus();

  return (
    <PublicTheme className="flex flex-col">
      <SkipLink />
      <header className="border-b border-line">
        <div className="mx-auto flex h-16 max-w-3xl items-center gap-4 px-5 sm:px-8">
          <Link to="/" aria-label={productName}>
            <Logo collapsed />
          </Link>
          <div className="ms-auto flex items-center gap-1">
            <LanguagePicker />
            <PublicThemeToggle />
          </div>
        </div>
      </header>

      <main id="main" tabIndex={-1} className="mx-auto w-full max-w-3xl flex-1 px-5 py-10 outline-none sm:px-8 md:py-14">
        <h1 className="display text-[32px] text-ink sm:text-[38px]">{t('status.title', { product: productName })}</h1>

        {isLoading ? <p className="mt-6 text-ink-muted">{t('status.loading')}</p> : null}
        {isError ? (
          <div role="alert" className="mt-6 rounded-control border border-warning/40 bg-warning-soft px-3 py-2.5 text-[14px] text-warning-ink">
            {t('status.unavailable')}
          </div>
        ) : null}

        {data ? (
          <>
            <div role="status" className="mt-6 flex items-center gap-3 rounded-card border border-line bg-surface px-4 py-3">
              <StatusIcon status={data.overall} />
              <p className="text-[16px] font-medium text-ink">{t(`status.overall.${data.overall}`)}</p>
            </div>

            {data.components.length > 0 ? (
              <ul className="mt-4 divide-y divide-line rounded-card border border-line" aria-label={t('status.components')}>
                {data.components.map((c) => (
                  <li key={c.name} className="flex items-center gap-3 px-4 py-2.5 text-[14px]">
                    <span className="flex-1 text-ink">{c.name}</span>
                    <span className={TONE[c.status]}>{t(`status.component.${c.status}`)}</span>
                  </li>
                ))}
              </ul>
            ) : null}

            {data.activeIncidents.length > 0 ? (
              <Section id="status-active" title={t('status.activeIncidents')}>
                {data.activeIncidents.map((i) => (
                  <Incident key={i.id} incident={i} />
                ))}
              </Section>
            ) : null}

            {data.maintenanceNow.length > 0 ? (
              <Section id="status-maintenance-now" title={t('status.maintenanceNow')}>
                {data.maintenanceNow.map((m) => (
                  <Maintenance key={m.id} item={m} />
                ))}
              </Section>
            ) : null}

            <Section id="status-upcoming" title={t('status.upcoming')}>
              {data.upcomingMaintenance.length > 0 ? (
                data.upcomingMaintenance.map((m) => <Maintenance key={m.id} item={m} />)
              ) : (
                <p className="text-[14px] text-ink-muted">{t('status.noUpcoming')}</p>
              )}
            </Section>

            <Section id="status-recent" title={t('status.recent')}>
              {data.recentIncidents.length > 0 ? (
                data.recentIncidents.map((i) => <Incident key={i.id} incident={i} />)
              ) : (
                <p className="text-[14px] text-ink-muted">{t('status.noRecent')}</p>
              )}
            </Section>

            <p className="mt-10 text-[12px] text-ink-muted">{t('status.updated', { time: friendlyDateTime(data.generatedAt) })}</p>
          </>
        ) : null}
      </main>
    </PublicTheme>
  );
}
