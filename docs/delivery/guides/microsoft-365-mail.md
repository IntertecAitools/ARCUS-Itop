# Connecting your Microsoft 365 mailbox

For your Microsoft 365 administrator. Arcus Service Desk can read your support mailbox and send its emails through **Microsoft Graph**, signing in as an application with no user password. Emails sent to the mailbox become tickets, replies are added to the same ticket, and password-reset links, acknowledgements and updates are sent from the mailbox.

## What you set up

1. **The support mailbox**, for example `servicedesk@yourcompany.com`. A shared mailbox works and needs no licence.
2. **An app registration** in Microsoft Entra ID (Entra admin center → App registrations → New registration). Single tenant; no redirect URI.
3. **A client secret** on it (Certificates & secrets). Note its expiry date and plan to renew it before then.
4. **API permissions**: Add a permission → Microsoft Graph → **Application permissions**:
   - `Mail.ReadWrite`, to read new emails and mark them read;
   - `Mail.Send`, to send emails from the mailbox.

   Then select **Grant admin consent**.
5. **Limit the application to the support mailbox.** Application permissions otherwise reach every mailbox in your organisation. In Exchange Online PowerShell:

   ```powershell
   # A mail-enabled security group holding only the support mailbox
   New-DistributionGroup -Name "Service desk app scope" -Type Security -Members servicedesk@yourcompany.com
   New-ApplicationAccessPolicy -AppId <application (client) id> `
     -PolicyScopeGroupId "Service desk app scope" -AccessRight RestrictAccess `
     -Description "Service desk app: support mailbox only"
   # Check: Granted for the support mailbox, Denied for anyone else
   Test-ApplicationAccessPolicy -Identity servicedesk@yourcompany.com -AppId <application (client) id>
   Test-ApplicationAccessPolicy -Identity someone.else@yourcompany.com -AppId <application (client) id>
   ```

   The policy can take up to an hour to apply. Microsoft's newer role-based access control for applications in Exchange Online achieves the same and may be used instead.

## What you send us

Send these through the secure channel agreed with your implementation team, never by plain email:

| Item | Where to find it |
|---|---|
| Directory (tenant) ID | App registration → Overview |
| Application (client) ID | App registration → Overview |
| Client secret value, and its expiry date | Certificates & secrets (the value is shown only once) |
| The support mailbox address | |

## After it is connected

- Send a test email to the support mailbox: a ticket appears within a minute or two and the sender receives an acknowledgement with the ticket reference.
- Reply to that acknowledgement: the reply is added to the same ticket.
- Emails the service desk has handled are marked as read in the mailbox. Leave them unread only if you want them processed again.
- Automatic replies, bounces and mailing-list mail are never turned into tickets.

When the client secret is renewed, send us the new value before the old one expires so email keeps flowing.
