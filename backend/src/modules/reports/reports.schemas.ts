import { z } from "zod";

import { intParam } from "../../core/validate.js";
import { REPORT_KINDS } from "./reports.types.js";

export const csatQuerySchema = z.object({
  days: intParam(7, 365, 30),
});

const email = z.string().trim().max(254).email("is not an email address");

export const reportScheduleSchema = z
  .object({
    name: z.string().trim().min(1, "is required").max(120),
    report: z.enum(REPORT_KINDS),
    frequency: z.enum(["daily", "weekly", "monthly"]),
    time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "must be HH:MM (24-hour)"),
    dayOfWeek: z.number().int().min(0).max(6).optional(),
    dayOfMonth: z.number().int().min(1).max(31).optional(),
    timeZone: z.string().trim().max(64).optional(),
    recipients: z.array(email).min(1, "needs at least one address").max(50),
    attachCsv: z.boolean().default(true),
    enabled: z.boolean().default(true),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.frequency === "weekly" && value.dayOfWeek === undefined) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["dayOfWeek"], message: "is required for a weekly report" });
    }
    if (value.frequency === "monthly" && value.dayOfMonth === undefined) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["dayOfMonth"], message: "is required for a monthly report" });
    }
  });

export const scheduleIdSchema = z.object({ id: z.string().uuid() });
