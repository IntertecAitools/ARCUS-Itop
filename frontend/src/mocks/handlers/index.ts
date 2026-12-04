import { approvalHandlers } from './approvals';
import { autoCloseHandlers } from './auto-close';
import { authHandlers } from './auth';
import { changeHandlers } from './changes';
import { dashboardHandlers } from './dashboard';
import { dataImportHandlers } from './data-import';
import { dispatchHandlers } from './dispatch';
import { featureHandlers } from './features';
import { ticketHandlingHandlers } from './ticket-handling';
import { inboxHandlers } from './inbox';
import { mailIntakeHandlers } from './mail-intake';
import { incidentHandlers } from './incidents';
import { knowledgeHandlers } from './knowledge';
import { contentLanguageHandlers, eventConsoleHandlers } from './content-language';
import { licensingHandlers } from './licensing';
import { licenceDeskHandlers } from './licence-desk';
import { notificationHandlers } from './notifications';
import { portalHandlers } from './portal';
import { problemHandlers } from './problems';
import { recordHandlers } from './records';
import { requestFormHandlers } from './request-forms';
import { reportScheduleHandlers } from './report-schedules';
import { businessHoursHandlers, slaHandlers } from './sla';
import { serviceLevelHandlers } from './service-levels';
import { tenantAdminHandlers } from './tenant-admin';
import { statusHandlers } from './status';

/** Every mock handler in the app. Append a module's handlers as it lands. */
export const handlers = [...approvalHandlers, ...authHandlers, ...autoCloseHandlers, ...changeHandlers, ...dashboardHandlers, ...dataImportHandlers, ...dispatchHandlers, ...inboxHandlers, ...incidentHandlers, ...knowledgeHandlers, ...contentLanguageHandlers, ...eventConsoleHandlers, ...licensingHandlers, ...licenceDeskHandlers, ...mailIntakeHandlers, ...notificationHandlers, ...portalHandlers, ...problemHandlers, ...recordHandlers, ...requestFormHandlers, ...reportScheduleHandlers, ...slaHandlers, ...businessHoursHandlers, ...serviceLevelHandlers, ...ticketHandlingHandlers, ...tenantAdminHandlers, ...featureHandlers, ...statusHandlers];
