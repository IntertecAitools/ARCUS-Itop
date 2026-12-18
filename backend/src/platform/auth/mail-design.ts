import { simpleParser } from "mailparser";
import { createTransport } from "nodemailer";

import type { Logger } from "../../itop/client.js";
import { MAIL_IMAGES, type MailImage } from "./mail-images.js";
import type { Mail, Mailer } from "./mailer.js";

/**
 * How every email looks: one header, one progress line for tickets, one
 * button. Applied at the very end, when an email leaves (DesignedMailer), so
 * our own emails and the engine's (mail-relay) get the same look, and texts
 * written on the Notifications screen stay plain texts.
 *
 * What a text has to do for it, in simple HTML:
 *   - the subject, without its [ref], is the headline ("English | Arabic");
 *   - a paragraph holding only a link becomes the button;
 *   - a <blockquote> becomes the message box;
 *   - a paragraph of dashes starts the second language.
 *
 * Tables and inline styles on purpose: Outlook for Windows knows little else.
 */
export interface MailBrand {
  /** The two lines beside the mark, e.g. "Intertec" / "Servicedesk". */
  name: string;
  platform: string;
  mark: "intertec" | "iraops";
}

/** What the ticket an email is about adds to it. */
export interface TicketCard {
  ref: string;
  title: string;
  /** Received, Assigned, In progress, Resolved; absent when none is true (a rejected request). */
  step?: 0 | 1 | 2 | 3;
  details: Array<[label: string, value: string]>;
}

/** What an email can say about its own design; everything is optional. */
export interface MailDesign {
  /** The headline, instead of the subject. */
  title?: string;
  /** The line under the headline. */
  lead?: string;
  details?: Array<[label: string, value: string]>;
  /** For tables that need room. */
  wide?: boolean;
}

const C = { page: "#edf1f7", navy: "#0c1b33", blue: "#2563eb", ink: "#14213a", mute: "#5b6880", line: "#e3e8f0", box: "#f3f6fb" };
const FONT = "font-family:'Segoe UI',-apple-system,'Helvetica Neue',Arial,sans-serif";
const STEPS = ["Received", "Assigned", "In progress", "Resolved"];
/** The link text of the ready-made and older rules; a button says it shorter. */
const PLAIN_LINK = "Open it in the helpdesk";

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
const TABLE = `role="presentation" cellpadding="0" cellspacing="0" border="0"`;
/** Outlook for Windows ignores the space around a div or between tables; this it keeps. */
const gap = (px: number) => `<div style="height:${px}px;line-height:${px}px;font-size:${px}px;mso-line-height-rule:exactly">&nbsp;</div>`;
const cid = (image: MailImage) => `${image}@mail.design`;
const image = (name: MailImage, size: number, alt: string) =>
  `<img src="cid:${cid(name)}" width="${size}" height="${size}" alt="${esc(alt)}" style="display:block;border:0;width:${size}px;height:${size}px">`;

/** "[I-000005] We received your request | استلمنا طلبك" to its headlines. */
export function headlines(subject: string): { title: string; second?: string } {
  const bare = subject
    .replace(/\[\s*[A-Z]{1,3}-\d+\s*\]/gi, " ")
    .replace(/\s*:\s*[A-Z]{1,3}-\d+\s*$/i, "")
    .replace(/\s+/g, " ")
    .trim();
  const cut = bare.lastIndexOf(" | ");
  const second = cut > 0 ? bare.slice(cut + 3) : "";
  return second && ARABIC.test(second) ? { title: bare.slice(0, cut), second } : { title: bare };
}

const ARABIC = /[؀-ۿ]/;
const DASHES = /<p\b[^>]*>\s*(?:—|&mdash;|&#8212;){2,}\s*<\/p>/i;

function button(href: string, label: string, rtl: boolean): string {
  const side = rtl ? "right" : "left";
  return (
    `<table ${TABLE} class="b" align="${side}" style="margin:10px 0 18px"><tr>` +
    `<td align="center" bgcolor="${C.blue}" style="background:${C.blue};border-radius:9px;padding:14px 30px">` +
    `<a href="${href}" style="${FONT};font-size:16px;font-weight:600;color:#ffffff;text-decoration:none;display:block">${label}</a>` +
    `</td></tr></table><div style="clear:both;font-size:0;line-height:0">&nbsp;</div>`
  );
}

/** Simple HTML to ours: paragraphs with margins, message boxes, one clear button. */
function content(html: string, rtl: boolean): string {
  return html
    // First, so it never recolours a button.
    .replace(/<a (?![^>]*style=)/gi, `<a style="color:${C.blue}" `)
    .replace(/<blockquote\b[^>]*>([\s\S]*?)<\/blockquote>/gi, (_w, inner: string) =>
      `<table ${TABLE} width="100%" style="margin:4px 0 0"><tr><td dir="auto" bgcolor="${C.box}" style="background:${C.box};border-radius:10px;` +
      `padding:16px 20px;${FONT};font-size:15px;line-height:1.6;color:${C.ink}">${inner.trim().replace(/<p(?=[\s>])(?![\s\S]*<p[\s>])/i, '<p style="margin:0"')}</td></tr></table>${gap(18)}`)
    .replace(/<p\b[^>]*>\s*<a\b[^>]*\bhref="([^"]+)"[^>]*>([^<]*)<\/a>\s*\.?\s*<\/p>/gi, (_w, href: string, label: string) =>
      button(href, label.trim() === PLAIN_LINK ? (rtl ? "عرض التذكرة" : "View the ticket") : label, rtl))
    .replace(/<p(\s[^>]*)?>/gi, (_w, attributes = "") => {
      const style = /style="([^"]*)"/i.exec(attributes as string)?.[1] ?? "";
      const rest = (attributes as string).replace(/\s*style="[^"]*"/i, "");
      return `<p${rest} style="margin:0 0 14px${style ? `;${style}` : ""}">`;
    });
}

function progress(step: number): string {
  const bar = (on: boolean, hidden: boolean) =>
    `<td width="50%" style="padding:0"><table ${TABLE} width="100%"><tr><td height="3"${hidden ? "" : ` bgcolor="${on ? C.blue : "#d7dee9"}"`} ` +
    `style="height:3px;font-size:0;line-height:0${hidden ? "" : `;background:${on ? C.blue : "#d7dee9"}`}">&nbsp;</td></tr></table></td>`;
  const last = STEPS.length - 1;
  const cells = STEPS.map((name, i) => {
    const done = i < step || (i === step && i === last);
    const picture = done ? image("done", 26, "Done") : i === step ? image("now", 26, "Now") : image("next", 26, "");
    return (
      `<td width="25%" align="center" valign="top" style="padding:0"><table ${TABLE} width="100%"><tr>${bar(i <= step, i === 0)}` +
      `<td width="26" style="padding:0;width:26px">${picture}</td>${bar(i < step, i === last)}</tr></table>` +
      `<div class="st" style="${FONT};font-size:13px;padding-top:8px;color:${i <= step ? C.ink : C.mute};` +
      `font-weight:${i === step ? 700 : 400}">${name}</div></td>`
    );
  });
  return `<table ${TABLE} width="100%" style="table-layout:fixed"><tr>${cells.join("")}</tr></table>`;
}

function detailRows(details: Array<[string, string]>): string {
  const cell = (d: [string, string] | undefined, right: boolean) =>
    `<td class="c" width="50%" valign="top" style="${FONT};padding:13px ${right ? 0 : 12}px 13px ${right ? 12 : 0}px;border-top:1px solid ${C.line}">` +
    (d
      ? `<div style="font-size:13px;color:${C.mute}">${esc(d[0])}</div><div style="font-size:15px;font-weight:600;color:${C.ink};padding-top:2px">${esc(d[1])}</div>`
      : "&nbsp;") +
    `</td>`;
  const rows: string[] = [];
  for (let i = 0; i < details.length; i += 2) rows.push(`<tr>${cell(details[i], false)}${cell(details[i + 1], true)}</tr>`);
  return `<table ${TABLE} width="100%" style="border-bottom:1px solid ${C.line}">${rows.join("")}</table>`;
}

export interface RenderInput {
  brand: MailBrand;
  subject: string;
  /** The email's own simple HTML. */
  html: string;
  design?: MailDesign;
  ticket?: TicketCard;
  /** Replies reach the support mailbox, which files them by the reference. */
  repliesFiled?: boolean;
}

/** The whole email, and the pictures it uses. */
export function renderMail(input: RenderInput): { html: string; images: MailImage[] } {
  const { brand, ticket, design = {} } = input;
  const named = headlines(input.subject);
  const title = design.title ?? named.title;
  const lead = design.lead ?? ticket?.title ?? "";
  const details: Array<[string, string]> = design.details ?? (ticket ? [["Ticket number", ticket.ref], ...ticket.details] : []);
  const body = (/<body[^>]*>([\s\S]*)<\/body>/i.exec(input.html)?.[1] ?? input.html)
    .replace(/<(style|script|title)\b[\s\S]*?<\/\1>/gi, "")
    // The engine wraps its text in one div, which must not straddle the two languages.
    .replace(/^\s*<div class="email-is-html-content">([\s\S]*)<\/div>\s*$/i, "$1");
  const split = DASHES.exec(body);
  const first = split ? body.slice(0, split.index) : body;
  const second = split ? body.slice(split.index + split[0].length) : "";
  const pad = (top: number, bottom: number) => `class="p" style="padding:${top}px 40px ${bottom}px"`;
  const text = `${FONT};font-size:16px;line-height:1.6;color:${C.ink}`;
  const width = design.wide ? 760 : 600;
  const foot =
    `Sent by ${esc([brand.name, brand.platform].filter(Boolean).join(" "))}` +
    (ticket ? ` about ticket ${esc(ticket.ref)}.${input.repliesFiled ? `<br>Keep [${esc(ticket.ref)}] in the subject when you reply.` : ""}` : ".");

  const html =
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">` +
    `<meta name="color-scheme" content="light"><title>${esc(title)}</title><style>@media(max-width:520px){` +
    `.p{padding-left:22px!important;padding-right:22px!important}.h{font-size:26px!important}.o{padding:16px 8px!important}` +
    `.st{font-size:12px!important}.b{width:100%!important}}</style></head>` +
    `<body style="margin:0;padding:0;background:${C.page}">` +
    `<table ${TABLE} width="100%" bgcolor="${C.page}" style="background:${C.page}"><tr><td align="center" class="o" style="padding:32px 16px">` +
    `<!--[if mso]><table ${TABLE} width="${width}" align="center"><tr><td><![endif]-->` +
    `<table ${TABLE} width="100%" bgcolor="#ffffff" style="max-width:${width}px;background:#ffffff;border-radius:14px;overflow:hidden">` +
    `<tr><td class="p" bgcolor="${C.navy}" align="left" style="background:${C.navy};padding:26px 40px 34px">` +
    `<table ${TABLE} width="100%"><tr><td width="50" style="width:50px">${image(brand.mark, 38, "")}</td>` +
    `<td align="left" style="${FONT};color:#ffffff;font-size:17px;font-weight:600;line-height:1.25">${esc(brand.name)}` +
    (brand.platform ? `<div style="font-size:13px;font-weight:400;color:#b7c4da">${esc(brand.platform)}</div>` : "") +
    `</td>${ticket ? `<td align="right" style="${FONT};font-size:14px;color:#dbe4f3;white-space:nowrap">${esc(ticket.ref)}</td>` : ""}</tr></table>` +
    gap(28) +
    `<div class="h" style="${FONT};font-size:32px;line-height:1.2;font-weight:600;color:#ffffff">${esc(title)}</div>` +
    (lead ? `<div style="${FONT};font-size:17px;line-height:1.5;color:#c7d3e8;padding-top:8px">${esc(lead)}</div>` : "") +
    `</td></tr>` +
    (ticket?.step !== undefined ? `<tr><td ${pad(28, 0)}>${progress(ticket.step)}</td></tr>` : "") +
    // An email's own figures are its point, so they lead; a ticket's are for reference.
    (design.details?.length ? `<tr><td align="left" ${pad(28, 0)}>${detailRows(details)}</td></tr>` : "") +
    `<tr><td align="left" class="p" style="${text};padding:28px 40px 8px">${content(first, false)}</td></tr>` +
    (details.length && !design.details ? `<tr><td align="left" ${pad(0, 28)}>${detailRows(details)}</td></tr>` : "") +
    (second.trim()
      ? `<tr><td dir="rtl" align="right" class="p" style="${text};padding:22px 40px 10px;background:#f8fafd;text-align:right" bgcolor="#f8fafd">` +
        (named.second ? `<div style="font-size:20px;font-weight:600;padding-bottom:10px">${esc(named.second)}</div>` : "") +
        `${content(second, true)}</td></tr>`
      : "") +
    `</table><!--[if mso]></td></tr></table><![endif]-->` +
    `<div style="${FONT};font-size:13px;line-height:1.6;color:${C.mute};padding:18px 12px 0">${foot}</div>` +
    `</td></tr></table></body></html>`;
  const images = (Object.keys(MAIL_IMAGES) as MailImage[]).filter((name) => html.includes(`cid:${cid(name)}`));
  return { html, images };
}

const plainText = (html: string) =>
  html
    .replace(/<(style|script|head)\b[\s\S]*?<\/\1>/gi, "")
    .replace(/<a\b[^>]*\bhref="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi, "$2: $1")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|tr|blockquote|h[1-6])>/gi, "\n\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&amp;/g, "&")
    .replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();

/** The header lines of a raw message and where its body starts. */
function headOf(raw: string): { lines: string[]; body: string } {
  const split = /\r?\n\r?\n/.exec(raw);
  const head = split ? raw.slice(0, split.index) : raw;
  return { lines: head.split(/\r?\n(?![ \t])/), body: split ? raw.slice(split.index + split[0].length) : "" };
}
const BODY_HEADER = /^(content-|mime-version)/i;

export interface MailDesignOptions {
  brand: MailBrand;
  repliesFiled?: boolean;
  /** The ticket a subject names, as it is now; undefined when there is none or it cannot be read. */
  ticket?: (subject: string) => Promise<TicketCard | undefined>;
  logger?: Logger;
  /** How long to wait for the ticket before sending without it. */
  ticketTimeoutMs?: number;
}

/**
 * Gives each email its design just before `transport` sends it. An email is
 * worth more than its looks: whatever goes wrong here is logged, and the
 * email leaves as it was written.
 */
export class DesignedMailer implements Mailer {
  private readonly composer = createTransport({
    streamTransport: true,
    buffer: true,
    newline: "windows",
    disableFileAccess: true,
    disableUrlAccess: true,
  });

  constructor(
    private readonly transport: Mailer,
    private readonly options: MailDesignOptions,
  ) {}

  async send(mail: Mail): Promise<void> {
    let designed = mail;
    try {
      designed = mail.relayed ? await this.relayed(mail) : await this.own(mail);
    } catch (error) {
      this.options.logger?.warn?.({ err: error, subject: mail.subject }, "an email could not be given its design; sent as written");
    }
    const { design: _design, ...rest } = designed;
    await this.transport.send(rest);
  }

  private async render(subject: string, html: string, design?: MailDesign) {
    const { brand, repliesFiled } = this.options;
    const ticket = design?.details ? undefined : await this.ticketOf(subject);
    const { html: full, images } = renderMail({
      brand,
      subject,
      html,
      ...(design ? { design } : {}),
      ...(ticket ? { ticket } : {}),
      ...(repliesFiled ? { repliesFiled } : {}),
    });
    const attachments = images.map((name) => ({
      filename: `${name}.png`,
      content: Buffer.from(MAIL_IMAGES[name], "base64"),
      contentType: "image/png",
      cid: cid(name),
      contentDisposition: "inline" as const,
    }));
    return { html: full, attachments };
  }

  private async own(mail: Mail): Promise<Mail> {
    const { html, attachments } = await this.render(mail.subject, mail.html, mail.design);
    return { ...mail, html, attachments: [...(mail.attachments ?? []), ...attachments] };
  }

  /** The engine's message: its headers as they are, its text in our design. */
  private async relayed(mail: Mail): Promise<Mail> {
    const relayed = mail.relayed!;
    const raw = Buffer.from(relayed.mime, "base64");
    const parsed = await simpleParser(raw);
    const written = typeof parsed.html === "string" ? parsed.html : parsed.text ? `<p>${esc(parsed.text.trim()).replace(/\r?\n/g, "<br>")}</p>` : "";
    // Meeting invitations and signed messages depend on their exact form.
    const special = parsed.attachments.some((a) => /calendar|pkcs7|pgp/i.test(a.contentType));
    if (!written || special) return mail;
    const { html, attachments } = await this.render(parsed.subject ?? "", written);
    const built = await this.composer.sendMail({
      html,
      text: plainText(written),
      attachments: [
        ...parsed.attachments.map((a) => ({
          filename: a.filename || (false as const),
          content: a.content,
          contentType: a.contentType,
          ...(a.cid ? { cid: a.cid } : {}),
          contentDisposition: a.related ? ("inline" as const) : ("attachment" as const),
        })),
        ...attachments,
      ],
    });
    const before = headOf(raw.toString("latin1"));
    const after = headOf((built.message as Buffer).toString("latin1"));
    const lines = [...before.lines.filter((l) => !BODY_HEADER.test(l)), ...after.lines.filter((l) => BODY_HEADER.test(l))];
    const mime = Buffer.from(`${lines.map((l) => l.replace(/\r?\n/g, "\r\n")).join("\r\n")}\r\n\r\n${after.body}`, "latin1");
    return { ...mail, relayed: { ...relayed, mime: mime.toString("base64") } };
  }

  private async ticketOf(subject: string): Promise<TicketCard | undefined> {
    if (!this.options.ticket) return undefined;
    let timer: NodeJS.Timeout | undefined;
    try {
      return await Promise.race([
        this.options.ticket(subject),
        new Promise<undefined>((resolve) => {
          timer = setTimeout(() => resolve(undefined), this.options.ticketTimeoutMs ?? 10_000);
        }),
      ]);
    } catch (error) {
      this.options.logger?.warn?.({ err: error, subject }, "the ticket an email is about could not be read; sent without its details");
      return undefined;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
}
