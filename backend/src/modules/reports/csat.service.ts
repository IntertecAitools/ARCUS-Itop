import { currentTenant } from "../../core/request-context.js";
import type { ItopClient } from "../../itop/client.js";
import { normalizeObjects, parseFoundCount, type FlatObject } from "../../itop/normalize.js";
import type { DocStore } from "../../shared/doc-store.js";
import { addDays, itopDay, itopTimeToIso, toItopTime, weekday } from "../../shared/itop-time.js";
import { str } from "../../shared/ticket-mapping.js";
import type { CsatComment, CsatGroup, CsatScore, CsatSummary } from "./reports.types.js";

/**
 * Customer satisfaction from the ratings requesters give when they confirm
 * a resolved request in the portal (score 1 to 4 and a comment, kept on the
 * request itself).
 *
 * The rating field has a default of "1" in the data model, so a closed
 * request nobody rated also reads "1". A response is therefore counted when
 * the score is 2 to 4, when it came with a comment, or when the portal
 * recorded that the requester actually rated it (markRated, kept in the
 * platform's own database). A bare "1" with none of those is an unrated
 * request and left out.
 *
 * Reads go through the tenant-scoped client like every other dashboard
 * query, so a customer only ever sees its own requests.
 */

/** Platform documents: one per rated request, key = request id. */
export const RATED_KIND = "csat-rated";
/** Most rated requests one summary reads. */
const CAP = 10_000;
const PAGE = 2_000;
const COMMENTS = 10;
const FIELDS = "ref,title,close_date,user_satisfaction,user_comment,team_id_friendlyname,agent_id_friendlyname";

interface Response {
  id: string;
  ref: string;
  title: string;
  score: CsatScore;
  comment: string;
  ratedAt: string;
  day: string;
  team: string;
  agent: string;
}

const round = (value: number, places = 2) => Math.round(value * 10 ** places) / 10 ** places;

function group(responses: Response[], key: (r: Response) => string): CsatGroup[] {
  const byName = new Map<string, Response[]>();
  for (const r of responses) {
    const name = key(r);
    if (!name) continue;
    byName.set(name, [...(byName.get(name) ?? []), r]);
  }
  return [...byName.entries()]
    .map(([name, rs]) => ({
      name,
      responses: rs.length,
      average: round(rs.reduce((s, r) => s + r.score, 0) / rs.length),
      satisfied: round(rs.filter((r) => r.score >= 3).length / rs.length, 4),
    }))
    .sort((a, b) => b.responses - a.responses || a.name.localeCompare(b.name));
}

/** Monday of the week a day falls in. */
export function weekStartOf(day: string): string {
  return addDays(day, -((weekday(day) + 6) % 7));
}

export class CsatService {
  constructor(
    private readonly client: ItopClient,
    private readonly timeZone: string,
    private readonly store: DocStore,
    private readonly now: () => number = Date.now,
  ) {}

  private tenantKey(): string {
    return currentTenant()?.id ?? "";
  }

  /** The portal calls this when a requester rates a request. */
  async markRated(id: string | number, score: string): Promise<void> {
    await this.store.put(this.tenantKey(), RATED_KIND, String(id), { score }, "");
  }

  /** Rated requests closed in the window, page by page. */
  private async read(fromItop: string): Promise<{ rows: FlatObject[]; truncated: boolean }> {
    const key = `SELECT UserRequest WHERE user_satisfaction IN ('1','2','3','4') AND close_date >= '${fromItop}'`;
    const rows: FlatObject[] = [];
    let total = 0;
    for (let page = 1; rows.length < CAP; page++) {
      const result = await this.client.call("core/get", {
        class: "UserRequest",
        key,
        output_fields: FIELDS,
        limit: PAGE,
        page,
      });
      const items = normalizeObjects(result.objects);
      total = parseFoundCount(result.message) ?? rows.length + items.length;
      rows.push(...items);
      if (items.length < PAGE || rows.length >= total) break;
    }
    return { rows: rows.slice(0, CAP), truncated: total > Math.min(rows.length, CAP) };
  }

  /** Which of these bare-"1" requests the portal saw being rated. */
  private async ratedIds(ids: string[]): Promise<Set<string>> {
    if (ids.length === 0) return new Set();
    const tenant = this.tenantKey();
    if (ids.length > 100) {
      const all = await this.store.list(tenant, RATED_KIND);
      const wanted = new Set(ids);
      return new Set(all.map((d) => d.key).filter((k) => wanted.has(k)));
    }
    const found = await Promise.all(ids.map(async (id) => ((await this.store.get(tenant, RATED_KIND, id)) ? id : "")));
    return new Set(found.filter(Boolean));
  }

  /**
   * The last `days` calendar days, today included; or, with `from` (the
   * scheduled reports' rolling window), everything rated since that instant.
   */
  async summary(days: number, from?: Date): Promise<CsatSummary> {
    const today = itopDay(new Date(this.now()), this.timeZone);
    const since = from ? itopDay(from, this.timeZone) : addDays(today, -(days - 1));
    const { rows, truncated } = await this.read(from ? toItopTime(from, this.timeZone) : `${since} 00:00:00`);

    const bareOnes = rows
      .filter((r) => str(r.fields["user_satisfaction"]) === "1" && !str(r.fields["user_comment"]).trim())
      .map((r) => String(r.id));
    const rated = await this.ratedIds(bareOnes);

    const responses: Response[] = [];
    for (const r of rows) {
      const score = Number(str(r.fields["user_satisfaction"]));
      if (![1, 2, 3, 4].includes(score)) continue;
      const comment = str(r.fields["user_comment"]).trim();
      if (score === 1 && !comment && !rated.has(String(r.id))) continue;
      const closed = str(r.fields["close_date"]);
      responses.push({
        id: String(r.id),
        ref: str(r.fields["ref"]) || `#${r.id}`,
        title: str(r.fields["title"]),
        score: score as CsatScore,
        comment,
        ratedAt: itopTimeToIso(closed, this.timeZone),
        day: closed.slice(0, 10),
        team: str(r.fields["team_id_friendlyname"]),
        agent: str(r.fields["agent_id_friendlyname"]),
      });
    }

    const count = responses.length;
    const sum = responses.reduce((s, r) => s + r.score, 0);

    // Every week of the window, quiet ones as zero.
    const weeks = new Map<string, Response[]>();
    for (let w = weekStartOf(since); w <= today; w = addDays(w, 7)) weeks.set(w, []);
    for (const r of responses) weeks.get(weekStartOf(r.day))?.push(r);

    const recentComments: CsatComment[] = responses
      .filter((r) => r.comment)
      .sort((a, b) => b.ratedAt.localeCompare(a.ratedAt) || Number(b.id) - Number(a.id))
      .slice(0, COMMENTS)
      .map(({ id, ref, title, score, comment, ratedAt, team, agent }) => ({
        id,
        ref,
        title,
        score,
        comment,
        ratedAt,
        team,
        agent,
      }));

    return {
      days,
      since,
      responses: count,
      average: count ? round(sum / count) : null,
      satisfied: count ? round(responses.filter((r) => r.score >= 3).length / count, 4) : null,
      distribution: ([1, 2, 3, 4] as const).map((score) => ({
        score,
        count: responses.filter((r) => r.score === score).length,
      })),
      trend: [...weeks.entries()].map(([weekStart, rs]) => ({
        weekStart,
        responses: rs.length,
        average: rs.length ? round(rs.reduce((s, r) => s + r.score, 0) / rs.length) : null,
      })),
      byTeam: group(responses, (r) => r.team),
      byAgent: group(responses, (r) => r.agent),
      recentComments,
      truncated,
    };
  }
}
