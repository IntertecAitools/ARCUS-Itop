/**
 * A team member's role, as iTop holds it: the member link (lnkPersonToTeam)
 * points its `role_id` at a ContactType, a plain named value.
 *
 * One role means something to the platform: a member whose role is the
 * ContactType named exactly "Team leader" is one of the team's team leads.
 * The Teams screen sets it (modules/directory, which creates the ContactType
 * the first time it is needed); notification rules email "the team's team
 * leads" by it (platform/admin/notifications), and approval rules may route
 * to them. Everything reads the name from here, so they cannot drift apart.
 */
export const TEAM_LEADER_ROLE = "Team leader";

/** The ContactType holding the role, in iTop's datamodel. */
export const TEAM_ROLE_CLASS = "ContactType";
