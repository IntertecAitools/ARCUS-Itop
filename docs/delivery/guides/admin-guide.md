# Arcus Service Desk — Administrator guide

**Version:** draft 0.1 (English) · **For:** administrators of a customer's service desk · **Arabic version:** follow-up

This guide is being written section by section. It covers the screens under **Administration** in the sidebar, which only administrators see.

---

## Scheduled reports and customer satisfaction

### Customer satisfaction on the dashboard

When requesters confirm that a resolved request is fixed in the self-service portal, they can rate it from 1 (unhappy) to 4 (very happy) and leave a comment. The **Customer Satisfaction** card on the dashboard sums these ratings up for the period chosen at the top of the dashboard (at least the last 7 days):

- **Average score**, out of 4.
- **Satisfied**: the share of ratings that scored 3 or 4.
- **Responses**: how many ratings were given.
- **Ratings by score**, a **weekly average**, the busiest **teams** with their average, share satisfied and number of ratings, and the **most recent comments**.

Only real ratings count: a request that was closed without a rating is left out. Each customer only ever sees its own requests.

### Emailing reports on a schedule

**Administration → Scheduled reports** emails a built-in report to a list of people every day, week or month. Each email has a short summary in its body; tick **Attach the rows as a CSV file** to also get the rows as a spreadsheet file.

The reports:

| Report | What it covers |
|---|---|
| SLA & volume summary | Incidents and requests raised and resolved in the period, how many are open now, resolution-time breaches and the share that met the target. |
| Customer satisfaction summary | The ratings given in the period: average, share satisfied, count per score, per team, and the comments. |
| Open backlog by team | Open incidents and requests per team, by priority, with the age of the oldest one. |

A daily report covers the last 24 hours, a weekly one the last 7 days and a monthly one the last 30 days, counted back from when it is sent.

To add a schedule, select **New schedule** and fill in:

- **Name**: it is also the email's subject.
- **Report** and **Frequency**. A weekly report goes on the **day of the week** you pick; a monthly one on the **day of the month** (1 to 31). In a month without that day (31 in April, 30 in February) it goes on the month's last day.
- **Time** (24-hour) and **Time zone** (for example `Asia/Dubai`). The time stays the same when clocks change for daylight saving.
- **Recipients**: email addresses, separated by commas or new lines.
- **Send on schedule**: untick it to pause a schedule without deleting it.

The list shows when each schedule sends next and how its last send went. **Send now** emails the report straight away (useful to check it) and does not change the next scheduled send. If an address could not be reached, the last send shows **Failed** with the address that failed; the others still get the report.

If the page says no mail server is configured, or that the background sender is off, ask your platform operator: reports can only be emailed once outgoing email is set up.
