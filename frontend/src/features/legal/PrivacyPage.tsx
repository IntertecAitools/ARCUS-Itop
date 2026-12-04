import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { Logo } from '@/components/layout';
import { PublicTheme, PublicThemeToggle, SkipLink } from '@/components/public';
import { env } from '@/config/env';
// Not '@/features/auth': its sign-in card links here, so that would be a cycle.
import { LanguagePicker } from '@/features/auth/components/LanguagePicker';
import { useProductName } from '@/features/branding';
import { currentLanguage } from '@/lib/i18n';
import { COOKIE_INTRO, COOKIES, DRAFT, LAST_UPDATED, PRIVACY_SECTIONS, withCompany } from './privacy-notice';

/**
 * The privacy and cookie notice, at /privacy. Public: people should be able to
 * read it before they sign in or register, so it is outside RequireAuth.
 * Linked from the portal footer and the sign-in screens.
 */
export function PrivacyPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const productName = useProductName().full;
  const company = env.companyName;
  const text = (s: string) => withCompany(s, company);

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
        <button
          type="button"
          onClick={() => (window.history.length > 1 ? navigate(-1) : navigate('/'))}
          className="mb-6 inline-flex items-center gap-1.5 text-[13px] text-ink-secondary hover:text-ink"
        >
          <ArrowLeft className="size-4 rtl:-scale-x-100" aria-hidden />
          {t('legal.back')}
        </button>

        <h1 className="display text-[32px] text-ink sm:text-[38px]">{t('legal.privacyTitle')}</h1>
        <p className="mt-2 text-[13px] text-ink-muted">{LAST_UPDATED}</p>

        {DRAFT ? (
          <div role="note" className="mt-6 rounded-control border border-warning/40 bg-warning-soft px-3 py-2.5 text-[13px] text-warning-ink">
            {t('legal.draftBanner')}
          </div>
        ) : null}
        {currentLanguage() !== 'en' ? <p className="mt-4 text-[13px] text-ink-secondary">{t('legal.englishOnly')}</p> : null}

        {/* The notice itself is English until an approved translation exists. */}
        <div lang="en" dir="ltr" className="mt-8 space-y-8 text-[15px] leading-7 text-ink-secondary">
          <section aria-labelledby="privacy-notice">
            <h2 id="privacy-notice" className="text-[22px] font-semibold tracking-tight text-ink">
              Privacy notice
            </h2>
            {PRIVACY_SECTIONS.map((s) => (
              <div key={s.heading} className="mt-5">
                <h3 className="text-[16px] font-semibold text-ink">{s.heading}</h3>
                {s.paragraphs.map((p) => (
                  <p key={p} className="mt-1.5">
                    {text(p)}
                  </p>
                ))}
              </div>
            ))}
          </section>

          <section aria-labelledby="cookie-notice">
            <h2 id="cookie-notice" className="text-[22px] font-semibold tracking-tight text-ink">
              Cookie notice
            </h2>
            <p className="mt-3">{COOKIE_INTRO}</p>
            <div className="mt-4 overflow-x-auto rounded-card border border-line">
              <table className="w-full text-start text-[14px]">
                <thead className="bg-surface-hover text-ink">
                  <tr>
                    <th scope="col" className="px-3 py-2 text-start font-medium">Name</th>
                    <th scope="col" className="px-3 py-2 text-start font-medium">Type</th>
                    <th scope="col" className="px-3 py-2 text-start font-medium">Purpose</th>
                    <th scope="col" className="px-3 py-2 text-start font-medium">How long</th>
                  </tr>
                </thead>
                <tbody>
                  {COOKIES.map((c) => (
                    <tr key={c.name} className="border-t border-line align-top">
                      <td className="px-3 py-2 font-mono text-[13px] text-ink">{c.name}</td>
                      <td className="px-3 py-2">{c.kind}</td>
                      <td className="px-3 py-2">{c.purpose}</td>
                      <td className="px-3 py-2">{c.lifetime}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      </main>
    </PublicTheme>
  );
}

/** The footer link to the notice, used by the portal and the sign-in screens. */
export function PrivacyLink({ className }: { className?: string }) {
  const { t } = useTranslation();
  return (
    <Link to="/privacy" className={className ?? 'hover:text-ink hover:underline'}>
      {t('legal.privacyLink')}
    </Link>
  );
}
