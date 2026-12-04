import type { FastifyInstance } from "fastify";

import { AppError } from "../../../core/errors.js";
import { currentCaller, currentTenant } from "../../../core/request-context.js";
import { BotAuthError, type BotTokenVerifier } from "./bot-auth.js";
import type { TeamsActivity } from "./connector.js";
import type { TeamsService } from "./teams.service.js";

/** The bot's messaging endpoint, as set in the Azure Bot resource. Public: the Bot Framework's token is its check. */
export const TEAMS_MESSAGES_PATH = "/api/integrations/teams/messages";

export function registerTeamsRoutes(app: FastifyInstance, teams: TeamsService, verifier: BotTokenVerifier): void {
  app.post(TEAMS_MESSAGES_PATH, async (request, reply) => {
    const activity = (request.body ?? {}) as TeamsActivity;
    if (typeof activity !== "object" || typeof activity.type !== "string") {
      return reply.code(400).send({ error: { code: "bad_request", message: "Not a Bot Framework activity." } });
    }
    try {
      await verifier.verify(request.headers.authorization, activity);
    } catch (error) {
      if (error instanceof BotAuthError) {
        request.log.warn({ reason: error.message }, "Teams activity refused");
        return reply.code(401).send({ error: { code: "unauthorized", message: "Not from the Bot Framework." } });
      }
      throw error;
    }
    await teams.handle(activity);
    return reply.code(200).send({});
  });

  /** Signed-in users (staff and end users): their connection to Teams. */
  const signedIn = () => {
    const caller = currentCaller();
    if (!caller) throw new AppError("unauthorized", "Sign in to continue.");
    return { caller, tenantId: currentTenant()?.id ?? "" };
  };

  app.get("/api/me/teams", async () => {
    const { caller, tenantId } = signedIn();
    const links = await teams.linksOf(tenantId, caller.userId);
    return { enabled: true, links: links.map((l) => ({ teamsName: l.teamsName, linkedAt: l.linkedAt })) };
  });

  app.post("/api/me/teams/link-code", async () => {
    const { caller, tenantId } = signedIn();
    return teams.startLink(caller, tenantId);
  });

  app.delete("/api/me/teams/link", async (_request, reply) => {
    const { caller, tenantId } = signedIn();
    await teams.unlinkUser(tenantId, caller.userId);
    reply.code(204);
  });

}
