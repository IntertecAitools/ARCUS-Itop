import { AppError, badRequest, notFound } from "../../core/errors.js";
import type { ItopClient } from "../../itop/client.js";
import { normalizeObjects, type FlatObject } from "../../itop/normalize.js";
import { quoteString } from "../../itop/oql.js";
import type { MfaStore } from "../auth/mfa.store.js";
import type { SessionStore } from "../auth/session.store.js";
import type { BffRecords, PersonKeys } from "./bff-records.js";

/**
 * Data subject requests (readiness DPP-10): find a person, hand over what is
 * held about them, correct it, and erase it by anonymisation.
 *
 * Erasure anonymises rather than deletes the person: tickets must keep a
 * caller (the field is mandatory), and the history of who handled what is
 * the customer's business record. After it, nothing left names the person
 * except free text people typed (descriptions, log entries, attachments);
 * the answer lists the tickets to review for that by hand.
 * docs/operations/data-subject-requests.md is the procedure.
 *
 * Everything runs with the administrator's own rights and through the
 * tenant guard: a customer's administrator reaches only their own people.
 */

/** Person fields a correction may change. */
export const CORRECTABLE_FIELDS = ["name", "first_name", "email", "phone", "mobile_phone", "function", "employee_number"] as const;
export type CorrectableField = (typeof CORRECTABLE_FIELDS)[number];

/** Never handed over: credentials and iTop internals. */
const ACCOUNT_SECRET_FIELDS = new Set(["password", "reset_pwd_token", "password_renewed_date", "expiration", "token"]);

const PERSON_FIELDS = "name,first_name,email,phone,mobile_phone,function,employee_number,org_id_friendlyname,status,notify,location_id_friendlyname,manager_id_friendlyname";
const CALLER_TICKET_FIELDS = "ref,title,description,status,start_date,close_date,org_id_friendlyname,public_log";
const AGENT_TICKET_FIELDS = "ref,title,operational_status,start_date,close_date";

export interface PersonMatch {
  id: number;
  name: string;
  email: string;
  organization: string;
  status: string;
}

export interface SubjectExport {
  generatedAt: string;
  personId: number;
  person: Record<string, unknown>;
  accounts: Record<string, unknown>[];
  teams: Record<string, unknown>[];
  ticketsAsCaller: Record<string, unknown>[];
  ticketsAsAgent: Record<string, unknown>[];
  /** What the platform itself keeps, table by table. */
  platform: Record<string, Record<string, unknown>[]>;
  notes: string[];
}

export interface ErasureReport {
  personId: number;
  dryRun: boolean;
  pseudonym: string;
  /** Accounts disabled and renamed. */
  accounts: { id: number; login: string }[];
  /** Rows touched in the platform's own tables. */
  platform: Record<string, number>;
  /** Tickets whose free text may still name the person: review by hand. */
  reviewTickets: string[];
}

function plain(row: FlatObject): Record<string, unknown> {
  return { id: row.id, class: row.class, ...row.fields };
}

export class SubjectRequestService {
  constructor(
    private readonly client: ItopClient,
    private readonly records: BffRecords,
    private readonly sessions: SessionStore,
    private readonly mfa: MfaStore,
    private readonly now: () => Date = () => new Date(),
  ) {}

  private async get(cls: string, oql: string, fields: string, limit = 1000): Promise<FlatObject[]> {
    const result = await this.client.call("core/get", { class: cls, key: oql, output_fields: fields, limit, page: 1 });
    return normalizeObjects(result.objects);
  }

  /** People whose email is this one (case as stored; iTop compares case-insensitively). */
  async find(email: string): Promise<PersonMatch[]> {
    const value = email.trim();
    if (!value || value.length > 255) throw badRequest("Give the person's email address.");
    const rows = await this.get("Person", `SELECT Person WHERE email = ${quoteString(value)}`, "name,first_name,email,org_id_friendlyname,status", 20);
    return rows.map((r) => ({
      id: r.id,
      name: [r.fields["first_name"], r.fields["name"]].filter(Boolean).join(" "),
      email: String(r.fields["email"] ?? ""),
      organization: String(r.fields["org_id_friendlyname"] ?? ""),
      status: String(r.fields["status"] ?? ""),
    }));
  }

  private async person(personId: number): Promise<FlatObject> {
    const [row] = await this.get("Person", `SELECT Person WHERE id = ${Number(personId)}`, PERSON_FIELDS, 1);
    if (!row) throw notFound(`Person ${personId} not found.`);
    return row;
  }

  private async accounts(personId: number): Promise<FlatObject[]> {
    return this.get("User", `SELECT User WHERE contactid = ${Number(personId)}`, "login,status,finalclass,language,profile_list", 50);
  }

  private keys(person: FlatObject, accounts: FlatObject[]): PersonKeys {
    const first = String(person.fields["first_name"] ?? "").trim();
    const last = String(person.fields["name"] ?? "").trim();
    const names = [...new Set([`${first} ${last}`.trim(), `${last} ${first}`.trim(), last].filter((n) => n.length > 0))];
    return {
      userIds: accounts.map((a) => a.id),
      logins: accounts.map((a) => String(a.fields["login"] ?? "")).filter(Boolean),
      names,
    };
  }

  /** Everything held about the person, as one JSON document. */
  async export(personId: number): Promise<SubjectExport> {
    const person = await this.person(personId);
    const accounts = await this.accounts(personId);
    const id = Number(personId);
    const [teams, requests, incidents, asAgent] = await Promise.all([
      this.get("lnkPersonToTeam", `SELECT lnkPersonToTeam WHERE person_id = ${id}`, "team_id_friendlyname,role_id_friendlyname"),
      this.get("UserRequest", `SELECT UserRequest WHERE caller_id = ${id}`, CALLER_TICKET_FIELDS),
      this.get("Incident", `SELECT Incident WHERE caller_id = ${id}`, CALLER_TICKET_FIELDS),
      this.get("Ticket", `SELECT Ticket WHERE agent_id = ${id}`, AGENT_TICKET_FIELDS),
    ]);
    const platform = await this.records.exportPerson(this.keys(person, accounts));
    const notes = [
      "Tickets list those the person raised or handled. Other tickets may mention the person in free text; search for the name if that is needed.",
      "Attachments are not included; they belong to the tickets listed and can be downloaded from each ticket.",
    ];
    if (requests.length + incidents.length >= 1000) notes.push("Only the first 1000 tickets of a kind are listed.");
    return {
      generatedAt: this.now().toISOString(),
      personId: id,
      person: plain(person),
      accounts: accounts.map((a) => {
        const out = plain(a);
        for (const key of Object.keys(out)) if (ACCOUNT_SECRET_FIELDS.has(key)) delete out[key];
        return out;
      }),
      teams: teams.map(plain),
      ticketsAsCaller: [...requests, ...incidents].map(plain),
      ticketsAsAgent: asAgent.map(plain),
      platform,
      notes,
    };
  }

  /** Corrects the person's record: only the listed fields, nothing else. */
  async correct(personId: number, fields: Partial<Record<CorrectableField, string>>): Promise<Record<string, unknown>> {
    const changes: Record<string, string> = {};
    for (const [key, value] of Object.entries(fields)) {
      if (!(CORRECTABLE_FIELDS as readonly string[]).includes(key)) throw badRequest(`"${key}" cannot be corrected here.`);
      if (typeof value !== "string") throw badRequest(`"${key}" must be text.`);
      changes[key] = value.trim();
    }
    if (Object.keys(changes).length === 0) throw badRequest("Nothing to correct.");
    if (changes["name"] === "") throw badRequest("The last name cannot be empty.");
    await this.person(personId);
    await this.client.call("core/update", {
      class: "Person",
      key: Number(personId),
      fields: changes,
      output_fields: "id",
      comment: "Data subject request: correction",
    });
    return plain(await this.person(personId));
  }

  /**
   * Erases the person by anonymisation. `confirm` must repeat the person's
   * id, so a wrong id in a URL cannot erase someone else.
   */
  async anonymise(personId: number, options: { confirm: string; dryRun: boolean }): Promise<ErasureReport> {
    const id = Number(personId);
    if (options.confirm.trim() !== String(id)) {
      throw badRequest("Type the person's id to confirm the erasure.");
    }
    const person = await this.person(id);
    if (String(person.fields["name"]) === "Erased" && String(person.fields["first_name"]) === `Person ${id}`) {
      throw new AppError("conflict", `Person ${id} is already anonymised.`);
    }
    const accounts = await this.accounts(id);
    const keys = this.keys(person, accounts);
    const pseudonym = `erased-person-${id}`;

    const [requests, incidents] = await Promise.all([
      this.get("UserRequest", `SELECT UserRequest WHERE caller_id = ${id}`, "ref"),
      this.get("Incident", `SELECT Incident WHERE caller_id = ${id}`, "ref"),
    ]);
    const reviewTickets = [...requests, ...incidents].map((t) => String(t.fields["ref"] ?? t.id));

    const platform = await this.records.erasePerson(keys, pseudonym, options.dryRun);
    const report: ErasureReport = {
      personId: id,
      dryRun: options.dryRun,
      pseudonym,
      accounts: accounts.map((a) => ({ id: a.id, login: String(a.fields["login"] ?? "") })),
      platform,
      reviewTickets,
    };
    if (options.dryRun) return report;

    for (const account of accounts) {
      await this.client.call("core/update", {
        class: "User",
        key: account.id,
        fields: { status: "disabled", login: `${pseudonym}-${account.id}` },
        output_fields: "id",
        comment: "Data subject request: erasure",
      });
      await this.sessions.deleteForUser(account.id);
      await this.mfa.delete(account.id);
    }
    await this.client.call("core/update", {
      class: "Person",
      key: id,
      fields: {
        name: "Erased",
        first_name: `Person ${id}`,
        email: "",
        phone: "",
        mobile_phone: "",
        function: "",
        employee_number: "",
        notify: "no",
        status: "inactive",
      },
      output_fields: "id",
      comment: "Data subject request: erasure",
    });
    return report;
  }
}
