# Microsoft Teams integration

**Audience:** IT administrators of a customer, and the operators who set up an installation · **Status:** built behind `TEAMS=on` (FUN-09); not yet registered with a live Microsoft tenant

Two parts, usable separately:

1. **Channel notifications.** Ticket events posted as cards in a Teams channel. Needs only a Teams Workflows flow; no Azure registration.
2. **The bot.** In a chat with the bot, people approve or reject requests waiting for them and raise new requests. Needs an Azure app registration and an Azure Bot resource, as below.

## 1. Channel notifications

1. In the Teams channel, open **Workflows** and choose the template **"Post to a channel when a webhook request is received"**. Pick the team and channel. Copy the address it gives (it starts with `https://` and contains `logic.azure.com` or `powerplatform.com`).
2. In the service desk, add a webhook with that address, `"format": "teams"` and the events wanted, for example:

   ```json
   POST /api/admin/integrations/webhooks
   { "url": "https://prod-12.westeurope.logic.azure.com/workflows/…", "format": "teams", "events": ["incident.created", "incident.status_changed", "change.created"] }
   ```

3. `POST /api/admin/integrations/webhooks/{id}/ping` posts a test card in the channel.

Cards show the reference, title, status, priority, organisation and assignee, with an **Open** button to the record. Delivery, retries and the log work as for any [webhook](webhooks.md). Treat the Workflows address as a secret: anyone who has it can post in the channel.

## 2. The bot

### What it does

| Say to the bot | It does |
|---|---|
| `link <code>` | Connects your Teams account to your service desk account (see below) |
| `approvals` | Lists requests waiting for your approval, each with **Approve** and **Reject** (a comment is required to reject) |
| `new <title>` or `new` | Opens a form (title, description, urgency) and raises a service request for you, in your organisation |
| `unlink` | Disconnects |
| `help` | Lists these |

Every action runs as the connected person and is limited to their organisation, exactly as in the portal or the approvals screen. If the account is disabled, or the organisation's access is suspended, the bot stops acting for it.

**Connecting an account.** A signed-in user asks the service desk for a one-time code (`POST /api/me/teams/link-code`; valid 10 minutes, used once) and sends `link <code>` to the bot. Starting from the signed-in side means nobody can connect their own Teams identity to someone else's account by sending them a link. Five wrong codes in 10 minutes block further tries. `GET /api/me/teams` shows the connection; `DELETE /api/me/teams/link` removes it. (The profile screen button for this is a follow-up; until then the endpoints are API-only.)

### Azure setup (done once per installation, by the operator)

> **Nothing here has been created yet.** Creating the app registration and the Azure Bot touches the customer's Azure and Microsoft 365 tenant: agree it with the customer's IT and the service owner first. The Azure Bot resource with only the Teams channel is free of charge (standard channels); check the current Azure pricing before creating it.

1. **App registration** (Microsoft Entra admin center → App registrations → New registration)
   - Name: the product name, e.g. "Servicedesk bot".
   - Supported account types: **Single tenant** (accounts in this organisational directory only).
   - No redirect URI.
   - After creating: copy the **Application (client) ID** and the **Directory (tenant) ID**.
   - Certificates & secrets → New client secret (24 months at most). Copy the **value** at once; it is shown once. Put a reminder in the calendar to rotate it before it expires.
   - No API permissions are needed: the bot does not read Microsoft Graph.
2. **Azure Bot resource** (Azure portal → Create a resource → Azure Bot)
   - Bot handle: e.g. `servicedesk-bot`. Pricing tier: **Standard** (Teams is a standard channel: no charge).
   - Type of App: **Single Tenant**. Creation type: **Use existing app registration**, with the client ID and tenant ID from step 1.
   - Resource group and region: the installation's own (for the Azure installation, the existing resource group in UAE North; data stays in the tenant's Microsoft 365 for the Teams side).
   - After creating: Settings → Configuration → **Messaging endpoint**: `https://<service desk address>/api/integrations/teams/messages`.
   - Channels → **Microsoft Teams** → accept the terms → Apply.
3. **Teams app package**: a zip of `manifest.json` and two icons (`color.png` 192×192, `outline.png` 32×32 white on transparent):

   ```json
   {
     "$schema": "https://developer.microsoft.com/en-us/json-schemas/teams/v1.17/MicrosoftTeams.schema.json",
     "manifestVersion": "1.17",
     "version": "1.0.0",
     "id": "<Application (client) ID>",
     "developer": { "name": "<company>", "websiteUrl": "https://<service desk address>", "privacyUrl": "https://<service desk address>/privacy", "termsOfUseUrl": "https://<service desk address>/terms" },
     "name": { "short": "Servicedesk", "full": "Servicedesk" },
     "description": { "short": "Approvals and requests from Teams", "full": "Approve or reject requests waiting for you, and raise new service requests, without leaving Teams." },
     "icons": { "color": "color.png", "outline": "outline.png" },
     "accentColor": "#6D4AFF",
     "bots": [{
       "botId": "<Application (client) ID>",
       "scopes": ["personal"],
       "isNotificationOnly": false,
       "commandLists": [{ "scopes": ["personal"], "commands": [
         { "title": "approvals", "description": "Requests waiting for your approval" },
         { "title": "new", "description": "Raise a request" },
         { "title": "link", "description": "Connect your account: link <code>" },
         { "title": "help", "description": "What I can do" }
       ] }]
     }],
     "validDomains": ["<service desk host>"]
   }
   ```

   The customer's Teams administrator uploads it in the **Teams admin center → Manage apps → Upload new app** and allows it for the people who should have it (an app permission or setup policy).
4. **Service desk settings** (the BFF's environment, then restart):

   ```dotenv
   TEAMS=on
   TEAMS_APP_ID=<Application (client) ID>
   TEAMS_APP_PASSWORD=<client secret value>
   TEAMS_APP_TENANT_ID=<Directory (tenant) ID>   # "botframework.com" only for a legacy multi-tenant bot
   # TEAMS_SERVICE_URL_HOSTS=smba.trafficmanager.net,*.botframework.com   # the default
   ```

   Keep `TEAMS_APP_PASSWORD` in the secret store (AWS Secrets Manager / Azure Key Vault), never in the repository.
5. **Check:** in Teams, open the app, say `help`. Then sign in to the service desk, get a link code, say `link <code>`, then `approvals`.

### How it is secured

- Every message from Teams carries a token signed by the Microsoft Bot Framework. The service checks the signature against Microsoft's published keys, the issuer, that the audience is this bot's app id, the dates, the channel endorsement, and that the token names the same service address as the message. Anything else is refused with 401.
- Replies go only to Microsoft's Bot Connector hosts (`TEAMS_SERVICE_URL_HOSTS`): the bot's own token is never sent elsewhere, even if a message names another address.
- The bot holds no passwords: it acts for a connected person through the service account, held to that person's organisation, and only after checking the account is still enabled.
- Connections, approvals and requests made from Teams are recorded (the audit log; the request's history says "in Microsoft Teams").
