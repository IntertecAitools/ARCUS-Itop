import type { FastifyInstance } from "fastify";

import type { Services } from "../services.js";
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
}
