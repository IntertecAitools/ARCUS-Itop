import { Badge } from '@/components/ui';
import { errorMessage } from '@/lib/api-client';
import { useSessionStore } from '@/stores/session.store';
import { useSetTeamLeader, useTeamMembers } from '../api/useRecords';
import type { ClassInfo } from '../types';
import { RelatedTab } from './RelatedTab';

/**
 * A team's Members tab: the related list, with each member's role in the team.
 *
 * Everyone sees the roles; an administrator marks who leads the team. Team
 * leaders are who a notification rule means by "The team’s team leads".
 */
export function TeamMembersTab({ info, id, attcode }: { info: ClassInfo; id: string; attcode: string }) {
  const isAdmin = useSessionStore((s) => s.user?.isAdmin ?? false);
  const { data: members, error: loadError } = useTeamMembers(id);
  const setLeader = useSetTeamLeader(id);
  const error = setLeader.error ?? loadError;

  return (
    <>
      <p className="mb-3 text-[13px] text-ink-secondary">
        Team leaders receive the notifications sent to “The team’s team leads”.
        {isAdmin
          ? ' Tick Team leader to make a member one; it replaces any other role they have in this team.'
          : ' An administrator chooses them.'}
      </p>
      {error ? (
        <div
          role="alert"
          className="mb-3 rounded-card border border-critical/30 bg-critical-soft px-3 py-2 text-[13px] text-critical-ink"
        >
          {setLeader.error ? 'The role was not saved. ' : 'Couldn’t load the members’ roles. '}
          {errorMessage(error)}
        </div>
      ) : null}
      <RelatedTab
        info={info}
        id={id}
        attcode={attcode}
        rowExtra={(personId, name) => {
          const member = members?.find((m) => m.id === String(personId));
          if (!member) return null;
          return (
            <>
              {/* An administrator's tick box already says "Team leader". */}
              {member.role && !(isAdmin && member.teamLeader) ? (
                <Badge tone={member.teamLeader ? 'brand' : 'neutral'}>{member.role}</Badge>
              ) : null}
              {isAdmin ? (
                <label className="flex items-center gap-2 text-ink">
                  <input
                    type="checkbox"
                    aria-label={`${name} is a team leader`}
                    checked={member.teamLeader}
                    disabled={setLeader.isPending}
                    onChange={(e) => setLeader.mutate({ personId: member.id, teamLeader: e.target.checked })}
                  />
                  Team leader
                </label>
              ) : null}
            </>
          );
        }}
      />
    </>
  );
}
