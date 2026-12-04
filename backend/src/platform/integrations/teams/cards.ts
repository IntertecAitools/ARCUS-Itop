import type { ApprovalSummary } from "../../approvals/approvals.types.js";

/**
 * Adaptive Cards (schema 1.4, what Teams renders) for the bot and for
 * channel notifications. Pure functions of their input: no I/O.
 */

const CARD = "application/vnd.microsoft.card.adaptive";

type Element = Record<string, unknown>;

function card(body: Element[], actions: Element[] = []): { contentType: string; content: unknown } {
  return {
    contentType: CARD,
    content: {
      type: "AdaptiveCard",
      $schema: "http://adaptivecards.io/schemas/adaptive-card.json",
      version: "1.4",
      body,
      ...(actions.length > 0 ? { actions } : {}),
    },
  };
}

const text = (value: string, extra: Element = {}): Element => ({ type: "TextBlock", text: value, wrap: true, ...extra });

function link(appBaseUrl: string, path: string): Element[] {
  return appBaseUrl ? [{ type: "Action.OpenUrl", title: "Open", url: `${appBaseUrl.replace(/\/+$/, "")}${path}` }] : [];
}

const VERB: Record<string, string> = { created: "New", updated: "Updated", status_changed: "Status changed:" };

/**
 * A webhook event as a Teams channel message, for a Workflows ("When a
 * Teams webhook request is received") address: { type: "message", attachments }.
 */
export function eventMessage(event: string, data: Record<string, unknown>, appBaseUrl: string, productName: string) {
  const [resource = "", action = ""] = event.split(".");
  const fields = (data["fields"] ?? {}) as Record<string, unknown>;
  const facts = [
    ["Status", fields["status"]],
    ["Priority", fields["priority"]],
    ["Organisation", fields["org_name"] ?? fields["organization_name"]],
    ["Caller", fields["caller_name"]],
    ["Team", fields["team_name"]],
    ["Assigned to", fields["agent_name"]],
  ]
    .filter(([, v]) => typeof v === "string" && v !== "")
    .map(([title, value]) => ({ title, value }));
  const title =
    event === "ping"
      ? `${productName}: test message`
      : `${VERB[action] ?? action} ${resource} ${String(fields["ref"] ?? "")} ${String(fields["title"] ?? data["label"] ?? "")}`.replace(/\s+/g, " ").trim();
  const path =
    typeof data["type"] === "string" && /^[A-Za-z0-9_]+$/.test(data["type"]) && typeof data["id"] === "number"
      ? `/records/${data["type"]}/${data["id"]}`
      : "";
  return {
    type: "message",
    attachments: [
      card(
        [
          text(title, { weight: "Bolder", size: "Medium" }),
          ...(event === "ping" ? [text("Notifications from the service desk will appear in this channel.")] : []),
          ...(facts.length > 0 ? [{ type: "FactSet", facts }] : []),
        ],
        path ? link(appBaseUrl, path) : [],
      ),
    ],
  };
}

export function helpCard(productName: string) {
  return card([
    text(`${productName} in Teams`, { weight: "Bolder", size: "Medium" }),
    text("**link <code>**: connect your account (get the code in the service desk: your profile, Microsoft Teams)."),
    text("**approvals**: requests waiting for your approval, to approve or reject here."),
    text("**new <title>**: raise a request. Just **new** opens a form."),
    text("**unlink**: disconnect your account."),
  ]);
}

export function raiseForm(title = "") {
  return card(
    [
      text("Raise a request", { weight: "Bolder", size: "Medium" }),
      { type: "Input.Text", id: "title", label: "Title", value: title, maxLength: 200, isRequired: true, errorMessage: "A title is required." },
      { type: "Input.Text", id: "description", label: "Description", isMultiline: true, maxLength: 4000, isRequired: true, errorMessage: "Describe the request." },
      {
        type: "Input.ChoiceSet",
        id: "urgency",
        label: "Urgency",
        value: "4",
        choices: [
          { title: "Critical", value: "1" },
          { title: "High", value: "2" },
          { title: "Medium", value: "3" },
          { title: "Low", value: "4" },
        ],
      },
    ],
    [{ type: "Action.Submit", title: "Raise", data: { action: "raise" } }],
  );
}

export function approvalCard(item: ApprovalSummary) {
  const r = item.request;
  return card(
    [
      text(`${r.ref} ${r.title}`, { weight: "Bolder" }),
      {
        type: "FactSet",
        facts: [
          { title: "Requested by", value: r.requester },
          { title: "Organisation", value: r.organization },
          { title: "Service", value: [r.service, r.subcategory].filter(Boolean).join(" / ") },
          { title: "Level", value: `${item.level} of ${item.levels}` },
        ].filter((f) => f.value),
      },
      { type: "Input.Text", id: "comment", placeholder: "Comment (required to reject)", isMultiline: true, maxLength: 2000 },
    ],
    [
      { type: "Action.Submit", title: "Approve", style: "positive", data: { action: "approve", approvalId: item.id } },
      { type: "Action.Submit", title: "Reject", style: "destructive", data: { action: "reject", approvalId: item.id } },
    ],
  );
}
