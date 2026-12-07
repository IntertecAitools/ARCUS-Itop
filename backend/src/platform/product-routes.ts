import type { FastifyInstance } from "fastify";

import type { Services } from "../services.js";
import { registerConfigPackageRoutes } from "./config-package/config-package.routes.js";
import { registerEvaluationRoutes } from "./evaluations/evaluations.routes.js";
import { registerOrderRoutes } from "./orders/orders.routes.js";
import { registerMigrationRoutes } from "./migration/migration.routes.js";
import { registerAiNoticeRoutes } from "./ai-notices/ai-notices.routes.js";
import { registerFeatureFlagRoutes } from "./feature-flags/feature-flags.routes.js";
import { registerFieldEncryptionRoutes } from "./field-encryption/field-encryption.routes.js";

/**
 * The platform features added for the product readiness tracker, each
 * behind its feature flag (platform/feature-flags). One registration
 * point keeps app.ts to a single line for all of them.
 */
export function registerProductRoutes(app: FastifyInstance, services: Services): void {
  registerFeatureFlagRoutes(app, services);
  registerFieldEncryptionRoutes(app, services);
  registerConfigPackageRoutes(app, services);
  registerOrderRoutes(app, services);
  registerEvaluationRoutes(app, services);
  registerMigrationRoutes(app, services);
  registerAiNoticeRoutes(app, services);
}
