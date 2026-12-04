/**
 * Writes docs/api/openapi.json: the public API's OpenAPI document, as the
 * BFF serves it at /api/public/v1/openapi.json. A test fails when the two
 * differ, so run this after changing a public route or the schema:
 *
 *   npm run api:openapi
 */
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";

import { buildOpenApi } from "../src/platform/integrations/index.js";
import { CmdbSchema } from "../src/schema/load.js";

const root = resolve(import.meta.dirname, "..", "..");
const schema = CmdbSchema.fromFile(resolve(root, "cmdb-schema", "cmdb-schema.json"));
const out = resolve(root, "docs", "api", "openapi.json");
writeFileSync(out, `${JSON.stringify(buildOpenApi(schema, "Servicedesk"), null, 2)}\n`);
console.log(`Wrote ${out}`);
