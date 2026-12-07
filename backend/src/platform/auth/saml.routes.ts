import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";

import { AppError } from "../../core/errors.js";
import { parse } from "../../core/validate.js";
import type { Services } from "../../services.js";
import { readCookie } from "./auth.routes.js";
import type { SignInFlow } from "./sign-in.flow.js";

const STATE_COOKIE = "intertec_saml";
const STATE_COOKIE_PATH = "/api/auth/saml";

/** The paths SAML adds; public (no session), and the ACS takes a cross-site POST. */
export const SAML_PUBLIC_PATHS = ["/api/auth/saml/metadata", "/api/auth/saml/start", "/api/auth/saml/acs"];
export const SAML_ACS_PATH = "/api/auth/saml/acs";

/**
 * SAML 2.0 single sign-on, when SAML=on (SEC-09):
 *
 * - `GET /api/auth/saml/metadata`: our SP metadata, to register at the IdP.
 * - `GET /api/auth/saml/start?returnTo=/path`: sends the browser to the
 *   site's IdP (its tenant's, else the deployment's) with an AuthnRequest.
 * - `POST /api/auth/saml/acs`: the IdP posts the signed response here. It
 *   lands the browser as the OIDC callback does: at `returnTo`, at
 *   `/login?next=` for an authenticator code, or at `/login?sso_error=`.
 *
 * The ACS is the one write that comes from another origin (the IdP's page
 * posts the form): the guard lets it through without an Origin check, since
 * the signed assertion bound to this browser's sealed cookie is its check.
 */
export function registerSamlRoutes(app: FastifyInstance, services: Services, flow: SignInFlow): void {
  const { saml, auth, signInAudit, config, tenancy } = services;
  if (!saml) return;

  function stateCookie(value: string, maxAgeSeconds: number): string {
    return [
      `${STATE_COOKIE}=${value}`,
      `Path=${STATE_COOKIE_PATH}`,
      "HttpOnly",
      // The IdP posts the response cross-site: a Lax cookie would not come
      // back with it. None needs Secure, so plain-http development keeps Lax
      // (there the IdP is usually on the same site anyway).
      config.auth.cookieSecure ? "SameSite=None" : "SameSite=Lax",
      `Max-Age=${maxAgeSeconds}`,
      ...(config.auth.cookieSecure ? ["Secure"] : []),
    ].join("; ");
  }

  async function siteTenant(request: FastifyRequest): Promise<string | undefined> {
    return (await tenancy.resolve(request.host, undefined)).tenant?.id;
  }

  app.get("/api/auth/saml/metadata", async (request, reply) => {
    const xml = saml.metadata(await siteTenant(request));
    return reply.header("Content-Type", "application/samlmetadata+xml; charset=utf-8").send(xml);
  });

  app.get("/api/auth/saml/start", async (request, reply) => {
    const query = parse(z.object({ returnTo: z.string().max(500).optional() }), request.query, "query parameters");
    try {
      const { url, cookie } = await saml.start(await siteTenant(request), query.returnTo);
      reply.header("Set-Cookie", stateCookie(cookie, 600));
      return reply.redirect(url, 302);
    } catch (error) {
      request.log.error({ err: error }, "SAML sign-in could not start");
      return reply.redirect(saml.landing("/", "Sign-in with your organisation is not available here."), 302);
    }
  });

  // The IdP posts application/x-www-form-urlencoded, which Fastify does not
  // parse by default: a parser for this route only (an encapsulated scope).
  app.register(async (scope) => {
    scope.addContentTypeParser("application/x-www-form-urlencoded", { parseAs: "string", bodyLimit: 512 * 1024 }, (_request, body, done) => {
      done(null, Object.fromEntries(new URLSearchParams(String(body))));
    });

    scope.post(SAML_ACS_PATH, async (request, reply) => {
      const clearState = stateCookie("", 0);
      let email = "";
      try {
        const body = (request.body ?? {}) as Record<string, string>;
        const { identity, returnTo, tenant } = await saml.finish(body, readCookie(request, STATE_COOKIE));
        email = identity.email;
        // The IdP a tenant set up speaks for that tenant's site only.
        if (tenant && tenant !== (await siteTenant(request))) {
          throw new AppError("forbidden", "This sign-in belongs to another site. Sign in at your organisation's address.");
        }
        let caller;
        try {
          caller = await auth.signInWithSso(identity);
        } catch (error) {
          if (!(error instanceof AppError) || !error.message.startsWith("No helpdesk account")) throw error;
          if (!(await services.registration.provision(identity.email))) throw error;
          caller = await auth.signInWithSso(identity);
        }
        // SSO_MFA=idp applies to SAML too: staff must have used a second factor at the IdP.
        if (services.sso?.config.mfa === "idp" && caller.kind === "staff" && !identity.mfa) {
          throw new AppError("forbidden", "Your sign-in did not use multi-factor authentication. Sign in again with it.");
        }
        const outcome = await flow.begin(request, reply, caller, identity.mfa);
        reply.header("Set-Cookie", clearState);
        return reply.redirect("mfa" in outcome ? saml.landing(`/login?next=${encodeURIComponent(returnTo)}`) : saml.landing(returnTo), 303);
      } catch (error) {
        const message =
          error instanceof AppError && error.status < 500 ? error.message : "Single sign-on failed. Try again, or ask an administrator.";
        request.log.warn({ err: error }, "SAML sign-in refused");
        await signInAudit
          .record({ event: "sign_in_refused", login: email || "(unknown)", method: "sso", address: request.ip, detail: `SAML: ${message}` })
          .catch((auditError: unknown) => request.log.error({ err: auditError }, "Could not write the sign-in audit log"));
        reply.header("Set-Cookie", clearState);
        return reply.redirect(saml.landing("/", message), 303);
      }
    });
  });
}
