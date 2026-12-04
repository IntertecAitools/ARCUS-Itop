import { Smile } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Card, CardBody, CardHeader, Skeleton } from "@/components/ui";
import { EmptyState } from "@/components/feedback";
import { cn, longDate, percent, shortDateTime } from "@/lib/utils";
import { intlLocale } from "@/lib/i18n";
import { useCsatSummary } from "../api/useCsatSummary";
import type { CsatScore, CsatSummary, DateRange } from "../types";

/** The dashboard's range as the CSAT window: a week at least (one day has too few ratings to mean much). */
const RANGE_DAYS: Record<DateRange, number> = {
  "24h": 7,
  "7d": 7,
  "30d": 30,
  "90d": 90,
};

/** Scores are states (unhappy … happy), so they wear the status roles, never categorical hues. */
const SCORE_BAR: Record<CsatScore, string> = {
  1: "bg-critical",
  2: "bg-warning",
  3: "bg-good/70",
  4: "bg-good",
};

const decimal = (value: number) =>
  new Intl.NumberFormat(intlLocale(), {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  }).format(value);

/**
 * Customer satisfaction: what requesters said when they confirmed a resolved
 * request in the portal (1 to 4). Its own request, so a slow count never holds
 * up the rest of the dashboard.
 */
export function CsatCard({ range }: { range: DateRange }) {
  const days = RANGE_DAYS[range] ?? 30;
  const { data, isLoading, isError } = useCsatSummary(days);
  const { t } = useTranslation();

  return (
    <Card className="h-full">
      <CardHeader
        title={t("dashboard.csat.title")}
        subtitle={t("dashboard.csat.subtitle", { days })}
      />
      <CardBody>
        {isError ? (
          <p role="alert" className="text-[13px] text-critical-ink">
            {t("dashboard.csat.loadError")}
          </p>
        ) : isLoading || !data ? (
          <Skeleton className="h-[180px] w-full" />
        ) : data.responses === 0 ? (
          <EmptyState
            className="h-[180px] py-0"
            icon={<Smile className="size-5" />}
            title={t("dashboard.csat.emptyTitle")}
            description={t("dashboard.csat.emptyLead")}
          />
        ) : (
          <CsatBody data={data} />
        )}
      </CardBody>
    </Card>
  );
}

function CsatBody({ data }: { data: CsatSummary }) {
  const { t } = useTranslation();
  const max = Math.max(1, ...data.distribution.map((d) => d.count));

  return (
    // Three columns on a wide screen (it has a row of its own), stacked otherwise.
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
      <div className="space-y-5">
        <dl className="grid grid-cols-3 gap-3">
          <div>
            <dt className="text-[12px] text-ink-muted">
              {t("dashboard.csat.average")}
            </dt>
            <dd
              className="text-[22px] leading-8 font-semibold text-ink"
              data-testid="csat-average"
            >
              {data.average === null ? "—" : decimal(data.average)}
              <span className="ms-1 text-[12px] font-normal text-ink-muted">
                {t("dashboard.csat.outOf")}
              </span>
            </dd>
          </div>
          <div>
            <dt className="text-[12px] text-ink-muted">
              {t("dashboard.csat.satisfied")}
            </dt>
            <dd
              className="text-[22px] leading-8 font-semibold text-ink"
              data-testid="csat-satisfied"
            >
              {data.satisfied === null ? "—" : percent(data.satisfied)}
            </dd>
            <dd className="text-[11.5px] text-ink-muted">
              {t("dashboard.csat.satisfiedHint")}
            </dd>
          </div>
          <div>
            <dt className="text-[12px] text-ink-muted">
              {t("dashboard.csat.responses")}
            </dt>
            <dd
              className="text-[22px] leading-8 font-semibold text-ink"
              data-testid="csat-responses"
            >
              {new Intl.NumberFormat(intlLocale()).format(data.responses)}
            </dd>
          </div>
        </dl>

        <section aria-label={t("dashboard.csat.distribution")}>
          <h3 className="mb-2 text-[12.5px] font-medium text-ink-secondary">
            {t("dashboard.csat.distribution")}
          </h3>
          <ul className="space-y-1.5">
            {[...data.distribution].reverse().map((d) => (
              <li
                key={d.score}
                className="flex items-center gap-2 text-[12.5px]"
                aria-label={t("dashboard.csat.scoreCount", {
                  score: d.score,
                  count: d.count,
                })}
              >
                <span className="w-16 shrink-0 text-ink-secondary">
                  {t("dashboard.csat.score", { score: d.score })}
                </span>
                <span className="h-2 flex-1 overflow-hidden rounded-full bg-surface-sunken">
                  {/* Width grows from the start edge, so the bar reads right to left in Arabic. */}
                  <span
                    className={cn(
                      "block h-full rounded-full",
                      SCORE_BAR[d.score],
                    )}
                    style={{ width: `${(d.count / max) * 100}%` }}
                  />
                </span>
                <span className="w-8 shrink-0 text-end text-ink tabular-nums">
                  {d.count}
                </span>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <div className="space-y-5">
        {data.trend.length > 1 ? (
          <section aria-label={t("dashboard.csat.trend")}>
            <h3 className="mb-2 text-[12.5px] font-medium text-ink-secondary">
              {t("dashboard.csat.trend")}
            </h3>
            <ol className="flex h-12 items-end gap-1">
              {data.trend.map((w) => (
                <li
                  key={w.weekStart}
                  className="flex h-full flex-1 items-end"
                  title={`${t("dashboard.csat.week", { date: longDate(w.weekStart) })}: ${
                    w.average === null
                      ? t("dashboard.csat.noRating")
                      : decimal(w.average)
                  }`}
                >
                  <span
                    className={cn(
                      "block w-full rounded-t-sm",
                      w.average === null ? "bg-line" : "bg-brand",
                    )}
                    style={{
                      height:
                        w.average === null
                          ? "2px"
                          : `${(w.average / 4) * 100}%`,
                    }}
                  />
                </li>
              ))}
            </ol>
          </section>
        ) : null}

        {data.byTeam.length > 0 ? (
          <section aria-label={t("dashboard.csat.byTeam")}>
            <h3 className="mb-2 text-[12.5px] font-medium text-ink-secondary">
              {t("dashboard.csat.byTeam")}
            </h3>
            <ul className="space-y-1 text-[12.5px]">
              {data.byTeam.slice(0, 4).map((g) => (
                <li
                  key={g.name}
                  className="flex items-center justify-between gap-2"
                >
                  <span className="truncate text-ink">{g.name}</span>
                  <span className="shrink-0 text-ink-secondary tabular-nums">
                    {decimal(g.average)} · {percent(g.satisfied)} ·{" "}
                    {g.responses}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </div>

      <div className="space-y-5">
        <section aria-label={t("dashboard.csat.comments")}>
          <h3 className="mb-2 text-[12.5px] font-medium text-ink-secondary">
            {t("dashboard.csat.comments")}
          </h3>
          {data.recentComments.length === 0 ? (
            <p className="text-[12.5px] text-ink-muted">
              {t("dashboard.csat.noComments")}
            </p>
          ) : (
            <ul className="space-y-2">
              {data.recentComments.slice(0, 3).map((c) => (
                <li
                  key={c.id}
                  className="rounded-control border border-line px-3 py-2 text-[12.5px]"
                >
                  <p className="text-ink">“{c.comment}”</p>
                  <p className="mt-1 text-[11.5px] text-ink-muted">
                    {c.ref} · {t("dashboard.csat.score", { score: c.score })}
                    {c.team ? ` · ${c.team}` : ""} · {shortDateTime(c.ratedAt)}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </section>

        {data.truncated ? (
          <p className="text-[11.5px] text-warning-ink">
            {t("dashboard.csat.truncated")}
          </p>
        ) : null}
      </div>
    </div>
  );
}
