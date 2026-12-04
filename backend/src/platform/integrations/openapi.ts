import type { CmdbSchema } from "../../schema/load.js";
import { EVENT_TYPES, RESOURCES, SCOPES, type PublicResource } from "./resources.js";

type Json = Record<string, unknown>;

const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` });
const errors = (...codes: number[]) =>
  Object.fromEntries(codes.map((c) => [String(c), { $ref: `#/components/responses/E${c}` }]));
const secured = (scope?: string) => [{ oauth2: scope ? [scope] : [] }];
const idParam = { name: "id", in: "path", required: true, schema: { type: "integer", minimum: 1 } };

function recordSchema(resource: PublicResource, schema: CmdbSchema): Json {
  const info = schema.get(resource.className);
  const fieldNames = info ? resource.summaryFields.filter((f) => info.fields[f]) : resource.summaryFields;
  return {
    type: "object",
    required: ["id", "type", "label", "fields"],
    properties: {
      id: { type: "integer" },
      type: {
        type: "string",
        description: resource.createClasses ? `The ${resource.noun}'s type: ${resource.createClasses.join(", ")}.` : `Always ${resource.className}.`,
      },
      label: { type: "string", description: "A human-readable name." },
      fields: {
        type: "object",
        additionalProperties: true,
        description:
          `The ${resource.noun}'s attributes by code. A list returns ${fieldNames.join(", ")} unless \`fields\` asks for others; ` +
          "a single read returns every attribute. Dates are ISO 8601 with an offset; references to other records are their numeric id.",
      },
    },
  };
}

function resourcePaths(resource: PublicResource, schema: CmdbSchema): Json {
  const name = resource.path.charAt(0).toUpperCase() + resource.path.slice(1);
  const recordRef = ref(`${name}Record`);
  const tag = name;
  const paths: Json = {};
  const list: Json = {
    get: {
      tags: [tag],
      operationId: `list${name}`,
      summary: `List ${resource.noun}s`,
      security: secured(resource.readScope),
      parameters: [
        { name: "page", in: "query", schema: { type: "integer", minimum: 1, default: 1 } },
        { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: 200, default: 50 } },
        { name: "q", in: "query", description: "Free text, matched against the searchable text attributes.", schema: { type: "string", maxLength: 200 } },
        { name: "fields", in: "query", description: "Comma-separated attribute codes to return, or `full`.", schema: { type: "string" } },
        { name: "sort", in: "query", description: "An attribute code to sort by.", schema: { type: "string" } },
        { name: "order", in: "query", schema: { type: "string", enum: ["asc", "desc"], default: "asc" } },
        ...resource.filters.map((f) => ({ name: f, in: "query", description: `Exact match on \`${f}\`.`, schema: { type: "string" } })),
      ],
      responses: {
        "200": {
          description: "One page.",
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["data", "page", "limit", "total", "hasMore"],
                properties: {
                  data: { type: "array", items: recordRef },
                  page: { type: "integer" },
                  limit: { type: "integer" },
                  total: { type: "integer" },
                  hasMore: { type: "boolean" },
                },
              },
            },
          },
        },
        ...errors(400, 401, 403, 429),
      },
    },
  };
  const one = (summary: string, scope: string, extra: Json = {}): Json => ({
    tags: [tag],
    summary,
    security: secured(scope),
    responses: {
      "200": { description: "The record.", content: { "application/json": { schema: { type: "object", properties: { data: recordRef } } } } },
      ...errors(400, 401, 403, 404, 429),
    },
    ...extra,
  });
  const item: Json = {
    get: one(`Read one ${resource.noun}`, resource.readScope, {
      operationId: `get${name}`,
      parameters: [idParam, { name: "fields", in: "query", schema: { type: "string" } }],
    }),
  };
  if (resource.writeScope) {
    const fieldsBody = {
      type: "object",
      required: ["fields"],
      properties: {
        ...(resource.createClasses ? { type: { type: "string", enum: resource.createClasses } } : {}),
        fields: { type: "object", additionalProperties: true, description: "Attribute codes and their values." },
      },
    };
    list["post"] = {
      tags: [tag],
      operationId: `create${name}`,
      summary: `Create a ${resource.noun}`,
      security: secured(resource.writeScope),
      requestBody: {
        required: true,
        content: {
          "application/json": {
            schema: resource.createClasses ? { ...fieldsBody, required: ["type", "fields"] } : fieldsBody,
          },
        },
      },
      responses: {
        "201": {
          description: "Created.",
          headers: { Location: { schema: { type: "string" } } },
          content: { "application/json": { schema: { type: "object", properties: { data: recordRef } } } },
        },
        ...errors(400, 401, 403, 409, 429),
      },
    };
    item["patch"] = one(`Update a ${resource.noun}`, resource.writeScope, {
      operationId: `update${name}`,
      parameters: [idParam],
      requestBody: {
        required: true,
        content: { "application/json": { schema: { type: "object", required: ["fields"], properties: { fields: { type: "object", additionalProperties: true } } } } },
      },
    });
    const info = schema.get(resource.className);
    const actions = new Set<string>([
      ...(info?.lifecycle?.userActions ?? []),
      ...schema.descendants(resource.className).flatMap((c) => c.lifecycle?.userActions ?? []),
    ]);
    if (actions.size > 0) {
      paths[`/${resource.path}/{id}/actions/{action}`] = {
        post: one(`Apply a lifecycle action to a ${resource.noun}`, resource.writeScope, {
          operationId: `act${name}`,
          description: "Moves the record through its lifecycle (assign, resolve, close...). Some actions need fields, e.g. a resolution.",
          parameters: [idParam, { name: "action", in: "path", required: true, schema: { type: "string", enum: [...actions].sort() } }],
          requestBody: {
            content: {
              "application/json": {
                schema: { type: "object", properties: { fields: { type: "object", additionalProperties: true }, comment: { type: "string", maxLength: 2000 } } },
              },
            },
          },
        }),
      };
    }
  }
  paths[`/${resource.path}`] = list;
  paths[`/${resource.path}/{id}`] = item;
  return paths;
}

function webhookPaths(): Json {
  const tag = "Webhooks";
  const scope = "webhooks:manage";
  const whId = { name: "id", in: "path", required: true, schema: { type: "string", pattern: "^wh_[0-9a-f]{24}$" } };
  const body = (required: boolean) => ({ required, content: { "application/json": { schema: ref("WebhookInput") } } });
  const ok = (schema: Json, code = "200") => ({ [code]: { description: "OK", content: { "application/json": { schema } } } });
  const sub = { type: "object", properties: { data: ref("Webhook") } };
  const withSecret = { type: "object", properties: { data: ref("Webhook"), secret: { type: "string", description: "The signing secret (whsec_...). Shown only now." } } };
  return {
    "/events": { get: { tags: [tag], operationId: "listEvents", summary: "Event types a webhook can subscribe to", security: secured(), responses: { ...ok({ type: "object", properties: { data: { type: "array", items: { type: "string", enum: EVENT_TYPES } } } }), ...errors(401) } } },
    "/webhooks": {
      get: { tags: [tag], operationId: "listWebhooks", summary: "List webhooks", security: secured(scope), responses: { ...ok({ type: "object", properties: { data: { type: "array", items: ref("Webhook") } } }), ...errors(401, 403) } },
      post: { tags: [tag], operationId: "createWebhook", summary: "Create a webhook", security: secured(scope), requestBody: body(true), responses: { ...ok(withSecret, "201"), ...errors(400, 401, 403) } },
    },
    "/webhooks/{id}": {
      get: { tags: [tag], operationId: "getWebhook", summary: "Read a webhook", security: secured(scope), parameters: [whId], responses: { ...ok(sub), ...errors(401, 403, 404) } },
      patch: { tags: [tag], operationId: "updateWebhook", summary: "Update a webhook", security: secured(scope), parameters: [whId], requestBody: body(true), responses: { ...ok(sub), ...errors(400, 401, 403, 404) } },
      delete: { tags: [tag], operationId: "deleteWebhook", summary: "Delete a webhook and its delivery log", security: secured(scope), parameters: [whId], responses: { "204": { description: "Deleted." }, ...errors(401, 403, 404) } },
    },
    "/webhooks/{id}/rotate-secret": { post: { tags: [tag], operationId: "rotateWebhookSecret", summary: "Replace the signing secret", security: secured(scope), parameters: [whId], responses: { ...ok(withSecret), ...errors(401, 403, 404) } } },
    "/webhooks/{id}/ping": { post: { tags: [tag], operationId: "pingWebhook", summary: "Send a test `ping` delivery now", security: secured(scope), parameters: [whId], responses: { ...ok({ type: "object", properties: { data: ref("WebhookDelivery") } }), ...errors(401, 403, 404) } } },
    "/webhooks/{id}/deliveries": {
      get: {
        tags: [tag], operationId: "listWebhookDeliveries", summary: "The delivery log, newest first (30 days)", security: secured(scope),
        parameters: [whId, { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: 200, default: 50 } }],
        responses: { ...ok({ type: "object", properties: { data: { type: "array", items: ref("WebhookDelivery") } } }), ...errors(401, 403, 404) },
      },
    },
    "/webhooks/{id}/deliveries/{deliveryId}/redeliver": {
      post: {
        tags: [tag], operationId: "redeliverWebhook", summary: "Send a delivery again (same webhook-id)", security: secured(scope),
        parameters: [whId, { name: "deliveryId", in: "path", required: true, schema: { type: "string" } }],
        responses: { ...ok({ type: "object", properties: { data: ref("WebhookDelivery") } }), ...errors(401, 403, 404) },
      },
    },
  };
}

const errorResponse = (description: string) => ({
  description,
  content: { "application/json": { schema: ref("Error") } },
});

/** The OpenAPI 3.1 description of API v1, served at /api/public/v1/openapi.json and kept in docs/api/openapi.json. */
export function buildOpenApi(schema: CmdbSchema, productName: string): Json {
  const resources = RESOURCES.filter((r) => schema.get(r.className));
  const paths: Json = {};
  for (const resource of resources) Object.assign(paths, resourcePaths(resource, schema));
  Object.assign(paths, webhookPaths());

  const schemas: Json = {
    Error: {
      type: "object",
      required: ["error"],
      properties: {
        error: {
          type: "object",
          required: ["code", "message"],
          properties: {
            code: { type: "string", examples: ["bad_request", "unauthorized", "forbidden", "not_found", "rate_limited"] },
            message: { type: "string" },
            details: {},
          },
        },
      },
    },
    WebhookInput: {
      type: "object",
      properties: {
        url: { type: "string", format: "uri", description: "https only." },
        description: { type: "string", maxLength: 500 },
        events: { type: "array", items: { type: "string", enum: ["*", ...EVENT_TYPES] }, default: ["*"] },
        format: { type: "string", enum: ["standard", "teams"], default: "standard", description: "`teams` posts an Adaptive Card to a Microsoft Teams channel (a Workflows webhook address)." },
        status: { type: "string", enum: ["active", "disabled"] },
      },
    },
    Webhook: {
      type: "object",
      properties: {
        id: { type: "string" },
        url: { type: "string" },
        description: { type: "string" },
        events: { type: "array", items: { type: "string" } },
        format: { type: "string", enum: ["standard", "teams"] },
        status: { type: "string", enum: ["active", "disabled"] },
        secretHint: { type: "string", description: "The last four characters of the secret." },
        createdAt: { type: "string", format: "date-time" },
        updatedAt: { type: "string", format: "date-time" },
      },
    },
    WebhookDelivery: {
      type: "object",
      properties: {
        id: { type: "string", description: "The webhook-id header." },
        subscriptionId: { type: "string" },
        event: { type: "string" },
        createdAt: { type: "string", format: "date-time" },
        status: { type: "string", enum: ["pending", "succeeded", "failed"] },
        nextAttemptAt: { type: "string", format: "date-time" },
        attempts: {
          type: "array",
          items: { type: "object", properties: { at: { type: "string", format: "date-time" }, statusCode: { type: "integer" }, error: { type: "string" }, durationMs: { type: "integer" } } },
        },
        body: { type: "string", description: "The exact body that was signed and sent." },
      },
    },
    WebhookEvent: {
      type: "object",
      required: ["type", "timestamp", "data"],
      properties: {
        type: { type: "string", enum: EVENT_TYPES },
        timestamp: { type: "string", format: "date-time" },
        data: {
          type: "object",
          properties: {
            resource: { type: "string", enum: resources.filter((r) => r.event).map((r) => r.path) },
            id: { type: "integer" },
            type: { type: "string" },
            label: { type: "string" },
            action: { type: "string", description: "For *.status_changed: the lifecycle action applied." },
            fields: { type: "object", additionalProperties: true },
          },
        },
      },
    },
  };
  for (const resource of resources) {
    const name = resource.path.charAt(0).toUpperCase() + resource.path.slice(1);
    schemas[`${name}Record`] = recordSchema(resource, schema);
  }

  return {
    openapi: "3.1.0",
    info: {
      title: `${productName} API`,
      version: "1.0.0",
      description:
        "The public REST API: tickets (incidents, service requests, problems, changes), contacts, organisations, " +
        "configuration items and knowledge, plus webhooks. Authenticate with OAuth 2.0 client credentials " +
        "(see the token endpoint); every call sees only your organisation's records. " +
        "Rate limits are per client: watch the RateLimit-Limit and RateLimit-Remaining headers and honour Retry-After on 429. " +
        "Deprecated endpoints answer with Deprecation and Sunset headers at least 12 months before they are removed.",
    },
    servers: [{ url: "/api/public/v1" }],
    security: [{ oauth2: [] }],
    tags: [
      ...resources.map((r) => ({ name: r.path.charAt(0).toUpperCase() + r.path.slice(1) })),
      { name: "Webhooks", description: "Signed per Standard Webhooks: webhook-id, webhook-timestamp, webhook-signature (v1, HMAC-SHA256)." },
    ],
    paths,
    webhooks: Object.fromEntries(
      EVENT_TYPES.map((type) => [
        type,
        {
          post: {
            summary: `The ${type} event`,
            parameters: [
              { name: "webhook-id", in: "header", required: true, schema: { type: "string" } },
              { name: "webhook-timestamp", in: "header", required: true, schema: { type: "string" } },
              { name: "webhook-signature", in: "header", required: true, schema: { type: "string" } },
            ],
            requestBody: { content: { "application/json": { schema: ref("WebhookEvent") } } },
            responses: { "2XX": { description: "Received. Anything else is retried with backoff for about 30 hours." } },
          },
        },
      ]),
    ),
    components: {
      securitySchemes: {
        oauth2: {
          type: "oauth2",
          description: "Client credentials from your administrator (Administration > Integrations).",
          flows: { clientCredentials: { tokenUrl: "/api/public/oauth/token", scopes: { ...SCOPES } } },
        },
      },
      schemas,
      responses: {
        E400: errorResponse("The request is malformed or a field is invalid."),
        E401: errorResponse("No valid access token."),
        E403: errorResponse("The token lacks the scope, the address is not allowed, or the licence is read-only."),
        E404: errorResponse("No such record in your organisation."),
        E409: errorResponse("The change conflicts with the record's state."),
        E429: {
          description: "Over the client's rate limit.",
          headers: { "Retry-After": { schema: { type: "integer" } } },
          content: { "application/json": { schema: ref("Error") } },
        },
      },
    },
  };
}
