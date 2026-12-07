/** Event intake (ARC-17, PRF-08): public API. */
export { registerEventRoutes, EVENTS_INGEST_PATH } from "./events.routes.js";
export {
  correlationKey,
  DEFAULT_EVENTS,
  EventIntakeService,
  parseEvents,
  urgencyImpact,
  type EventsConfig,
  type IncidentSink,
} from "./events.service.js";
export { MemoryEventQueue, MySqlEventQueue, type EventQueue, type InboundEvent } from "./event-queue.js";
