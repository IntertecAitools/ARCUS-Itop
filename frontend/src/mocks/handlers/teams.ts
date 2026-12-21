import { http, HttpResponse } from 'msw';
import { env } from '@/config/env';
import type { RecordList } from '@/features/records';
import type { TeamMember } from '@/features/records/types';

const url = (path: string) => `${env.bffUrl}${path}`;

const notFound = (message: string) =>
  HttpResponse.json({ error: { code: 'not_found', message } }, { status: 404 });

/** Mock team "Network" (7): two members, one of them its team leader. */
const members: TeamMember[] = [
  { id: '1', name: 'Mock Administrator', teamLeader: false },
  { id: '2', name: 'Ravi Kumar', role: 'Team leader', teamLeader: true },
];

const team = () => ({
  id: '7',
  name: 'Network',
  status: 'active',
  organization: { id: '1', name: 'Demo Company' },
  members,
  memberCount: members.length,
});

/** A team's members: the list its Members tab shows, and who leads the team. */
export const teamHandlers = [
  http.get(url('/teams/:id'), ({ params }) =>
    params.id === '7' ? HttpResponse.json(team()) : notFound(`Team ${String(params.id)} was not found.`),
  ),
  http.patch(url('/teams/:id/members/:personId'), async ({ params, request }) => {
    const member = params.id === '7' ? members.find((m) => m.id === params.personId) : undefined;
    if (!member) return notFound(`Person ${String(params.personId)} is not in team ${String(params.id)}.`);
    const { teamLeader } = (await request.json()) as { teamLeader: boolean };
    member.teamLeader = teamLeader;
    if (teamLeader) member.role = 'Team leader';
    else delete member.role;
    return HttpResponse.json(team());
  }),
  http.get(url('/objects/Team/:id/links/persons_list'), ({ params }) =>
    HttpResponse.json<RecordList>({
      items:
        params.id === '7'
          ? members.map((m, i) => ({
              class: 'lnkPersonToTeam',
              id: 70 + i,
              label: `Network ${m.name}`,
              fields: { person_id: m.id, person_id_friendlyname: m.name },
            }))
          : [],
      page: 1,
      limit: 100,
      total: params.id === '7' ? members.length : 0,
      pages: 1,
      hasMore: false,
      sortedInBff: false,
    }),
  ),
];
